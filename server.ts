import 'dotenv/config';
import { GoogleGenAI } from '@google/genai';
import express from 'express';
import type { Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

// Audio TTS requires v1beta (@google/genai 3.x defaults to v1).
const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

// Standard client for multimodal photo/screenshot OCR preserving Vedic svara marks
const visionAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const ALLOWED_VOICES = new Set(['Charon', 'Kore', 'Puck', 'Fenrir', 'Zephyr']);
const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/heic',
  'image/heif',
]);

function normalizeImageMime(rawMime: string, fileName: string): string {
  const mime = rawMime.trim().toLowerCase();
  if (mime === 'image/jpg') return 'image/jpeg';
  if (ALLOWED_IMAGE_MIME_TYPES.has(mime)) return mime;
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.heic')) return 'image/heic';
  if (lower.endsWith('.heif')) return 'image/heif';
  return '';
}

function hasVedicSvaraMarks(text: string): boolean {
  return /[\u0951-\u0954\u1CD0-\u1CFF↑↓⇑ˈ]/.test(text);
}

function extractUpstreamStatus(err: unknown): number {
  const anyErr = err as { status?: number; code?: number; message?: string } | null;
  if (typeof anyErr?.status === 'number' && anyErr.status >= 400 && anyErr.status < 600) {
    return anyErr.status;
  }
  const msg = anyErr?.message || '';
  const match = msg.match(/\b(400|401|403|404|413|422|429|500|502|503|504)\b/);
  return match ? Number(match[1]) : 500;
}

const app = express();
app.use(express.json({ limit: '25mb' }));

// Health check
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ ok: true });
});

let ttsQuotaCooldownUntil = 0;

function splitForServerTts(rawText: string, maxChars = 170): string[] {
  const cleaned = rawText
    .replace(/[|‖]+/g, ' ')
    .replace(/[।॥]+/g, '. ')
    .replace(/\s{2,}/g, ' ')
    .trim();
  if (!cleaned) return [];
  const out: string[] = [];
  let cursor = 0;
  while (cursor < cleaned.length) {
    let end = Math.min(cleaned.length, cursor + maxChars);
    if (end < cleaned.length) {
      const win = cleaned.slice(cursor, end);
      const breakAt = Math.max(
        win.lastIndexOf('. '),
        win.lastIndexOf(', '),
        win.lastIndexOf('; '),
        win.lastIndexOf(' ')
      );
      if (breakAt > Math.floor(maxChars * 0.35)) {
        end = cursor + breakAt + 1;
      }
    }
    const part = cleaned.slice(cursor, end).trim();
    if (part) out.push(part);
    cursor = end;
  }
  return out;
}

async function fetchSingleTeluguMp3(rawText: string, tl = 'te'): Promise<Buffer> {
  const chunks = splitForServerTts(rawText, 170);
  if (chunks.length === 0) {
    throw new Error('No speakable text provided.');
  }
  const buffers: Buffer[] = [];
  for (const chunk of chunks) {
    const url = `https://translate.google.com/translate_tts?ie=UTF-8&tl=${encodeURIComponent(
      tl
    )}&client=tw-ob&q=${encodeURIComponent(chunk)}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    try {
      const resp = await fetch(url, {
        headers: {
          'User-Agent': 'Mozilla/5.0',
          Referer: 'https://translate.google.com/',
        },
        signal: controller.signal,
      });
      if (!resp.ok) {
        throw new Error(`Telugu speech upstream failed (${resp.status}).`);
      }
      const arr = await resp.arrayBuffer();
      if (arr.byteLength > 0) {
        buffers.push(Buffer.from(arr));
      }
    } finally {
      clearTimeout(timer);
    }
  }
  if (buffers.length === 0) {
    throw new Error('Telugu voice returned empty audio.');
  }
  return Buffer.concat(buffers);
}

// Fast, consistent single Telugu voice endpoint (returns crisp audio/mpeg MP3)
app.post('/api/tts/telugu', async (req: Request, res: Response) => {
  try {
    const rawText = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    if (!rawText) {
      res.status(400).json({ error: 'Text is required for Telugu speech.' });
      return;
    }
    if (rawText.length > 4000) {
      res.status(400).json({ error: 'Text segment is too long. Please read shorter sentences.' });
      return;
    }
    const mp3Buffer = await fetchSingleTeluguMp3(rawText, 'te');
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.status(200).send(mp3Buffer);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to generate Telugu audio.';
    console.error('Single Telugu TTS error:', message);
    res.status(502).json({ error: message });
  }
});

// Single-voice natural Vedic chanting TTS endpoint (returns audio/wav or fallback audio/mpeg)
app.post('/api/vedic/tts', async (req: Request, res: Response) => {
  const rawText = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
  const requestedVoice = typeof req.body?.voice === 'string' ? req.body.voice : 'Charon';
  const voice = ALLOWED_VOICES.has(requestedVoice) ? requestedVoice : 'Charon';
  const language =
    typeof req.body?.language === 'string' && /^[a-z]{2}-[A-Z]{2}$/.test(req.body.language)
      ? req.body.language
      : 'te-IN';
  const style =
    typeof req.body?.style === 'string' && req.body.style.trim().length > 0
      ? req.body.style.trim().slice(0, 240)
      : 'Calm, reverent, clear single-voice Vedic guru chanting cadence with steady rhythm and crisp pronunciation';

  if (!rawText) {
    res.status(400).json({ error: 'Text is required for speech generation.' });
    return;
  }
  if (rawText.length > 1500) {
    res.status(400).json({ error: 'Text segment is too long. Please chant shorter lines or verses.' });
    return;
  }

  const fallbackTl = language.slice(0, 2).toLowerCase() || 'te';

  const sendFallbackMp3 = async () => {
    const mp3 = await fetchSingleTeluguMp3(rawText, fallbackTl);
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('X-TTS-Provider', 'google-tts-fallback');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.status(200).send(mp3);
  };

  if (!process.env.GEMINI_API_KEY || Date.now() < ttsQuotaCooldownUntil) {
    try {
      await sendFallbackMp3();
      return;
    } catch (fbErr) {
      const msg = fbErr instanceof Error ? fbErr.message : 'Speech service unavailable.';
      res.status(503).json({ error: msg });
      return;
    }
  }

  try {
    const interaction = await withTimeout(
      audioAi.interactions.create({
        model: 'gemini-3.8-flash-lite-tts',
        input: [
          {
            type: 'text',
            text: rawText,
            annotations: [
              {
                type: 'speech_metadata',
                style,
              },
            ],
          },
        ],
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: [
            {
              language,
              voice,
            },
          ],
        },
        store: false,
      }),
      10000,
      'Vedic TTS'
    );

    const audio = interaction.output_audio;
    if (!audio?.data) {
      await sendFallbackMp3();
      return;
    }

    const wavBuffer = Buffer.from(audio.data, 'base64');
    res.setHeader('Content-Type', 'audio/wav');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.status(200).send(wavBuffer);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to generate chanting audio.';
    const status = extractUpstreamStatus(err);
    console.error('Vedic TTS error (falling back to MP3):', status, message);
    if (status === 429 || message.toLowerCase().includes('quota')) {
      ttsQuotaCooldownUntil = Date.now() + 3 * 60 * 1000;
    } else if (status === 503 || message.toLowerCase().includes('timed out')) {
      ttsQuotaCooldownUntil = Date.now() + 90 * 1000;
    }
    try {
      await sendFallbackMp3();
    } catch (fbErr) {
      const fbMsg = fbErr instanceof Error ? fbErr.message : message;
      res.status(status >= 400 && status < 600 ? status : 502).json({ error: fbMsg });
    }
  }
});

// Photo / Screenshot OCR endpoint preserving Telugu & Devanāgarī Vedic svara marks
app.post('/api/vedic/ocr', async (req: Request, res: Response) => {
  try {
    const rawBase64 = typeof req.body?.imageBase64 === 'string' ? req.body.imageBase64.trim() : '';
    const fileName = typeof req.body?.fileName === 'string' ? req.body.fileName.trim() : '';
    const rawMime = typeof req.body?.mimeType === 'string' ? req.body.mimeType : '';

    const dataPrefixMatch = rawBase64.match(/^data:([^;]+);base64,(.+)$/s);
    const cleanedBase64 = dataPrefixMatch
      ? dataPrefixMatch[2].replace(/\s+/g, '')
      : rawBase64.replace(/\s+/g, '');
    const mimeType = normalizeImageMime(dataPrefixMatch ? dataPrefixMatch[1] : rawMime, fileName);

    if (!cleanedBase64) {
      res.status(400).json({ error: 'Image data is required.' });
      return;
    }
    if (!mimeType) {
      res.status(400).json({
        error: 'Unsupported image format. Please upload JPG, PNG, WebP, GIF, or HEIC.',
      });
      return;
    }
    const approxBytes = Math.floor((cleanedBase64.length * 3) / 4);
    if (approxBytes > 12 * 1024 * 1024) {
      res.status(413).json({
        error: 'Photo is too large. Please use an image smaller than 12 MB.',
      });
      return;
    }
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({ error: 'Photo reading service is not configured on this server.' });
      return;
    }

    const ocrPrompt = [
      'Transcribe all Vedic sloka, mantra, stotram, or prayer text visible in this photo or screenshot verbatim.',
      'Rules:',
      '1. Keep the exact original script (Telugu, Devanagari/Sanskrit, or IAST). Do NOT translate or transliterate.',
      '2. Carefully preserve EVERY Vedic svara accent mark visible in the image:',
      '   - For Devanagari: use Unicode combining marks (U+0951 ॑ for svarita/vertical stroke above, U+0952 ॒ for anudatta/horizontal bar below, U+1CDA ᳚ for dirgha svarita/double vertical mark above).',
      '   - For Telugu or printed texts showing svara marks above/below syllables (vertical lines, underlines, double bars, or arrows): preserve them faithfully using ↑ for raised/svarita, ↓ for lower/anudatta, ⇑ for double/dirgha svarita immediately after the marked syllable or keep combining marks if present.',
      '3. Put one verse phrase or chanting line per line, preserving logical stanza breaks.',
      '4. Omit page numbers, UI icons, battery/status bars, watermarks, or unrelated headers.',
      '5. Output ONLY the transcribed chant text — no markdown code fences, no explanations, no extra labels.',
    ].join('\n');

    const ocrModels = ['gemini-helium', 'gemini-3.5-flash-lite'] as const;
    let interaction: Awaited<ReturnType<typeof visionAi.interactions.create>> | null = null;
    let lastError: unknown = null;

    for (const modelName of ocrModels) {
      try {
        interaction = await visionAi.interactions.create({
          model: modelName,
          input: [
            {
              type: 'image',
              mime_type: mimeType,
              data: cleanedBase64,
            },
            {
              type: 'text',
              text: ocrPrompt,
            },
          ],
          system_instruction:
            'You are an expert Vedic philologist and OCR specialist for Telugu and Sanskrit manuscripts, books, and mobile screenshots. Preserve exact syllables, conjuncts, visargas, anusvaras, and Vedic svara marks without adding commentary.',
          generation_config: {
            thinking_level: modelName === 'gemini-helium' ? 'low' : 'minimal',
          },
          store: false,
        });
        break;
      } catch (modelErr) {
        lastError = modelErr;
        const st = extractUpstreamStatus(modelErr);
        if (st !== 503 && st !== 429 && st !== 500) {
          throw modelErr;
        }
        console.warn(`Vedic OCR model ${modelName} returned ${st}, trying fallback...`);
      }
    }

    if (!interaction) {
      throw lastError ?? new Error('Photo reading service is temporarily unavailable.');
    }

    const rawText = (interaction.output_text ?? '')
      .replace(/^```[\w-]*\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();

    if (!rawText) {
      res.status(422).json({
        error: 'Could not find readable sloka text in that photo. Try a clearer, brighter image.',
      });
      return;
    }

    const language = /[\u0C00-\u0C7F]/.test(rawText)
      ? 'te-IN'
      : /[\u0900-\u097F]/.test(rawText)
      ? 'hi-IN'
      : 'te-IN';
    const firstLine = rawText.split(/\r?\n/)[0]?.trim() || '';
    const detectedTitle = firstLine.slice(0, 64);

    res.status(200).json({
      text: rawText,
      language,
      detectedTitle,
      hasSvaraMarks: hasVedicSvaraMarks(rawText),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to read text from photo.';
    const status = extractUpstreamStatus(err);
    console.error('Vedic OCR error:', status, message);
    res.status(status).json({ error: message });
  }
});

// Helper: normalize uploaded audio MIME type for gemini-3.5-transcribe
const ALLOWED_AUDIO_MIMES = new Set([
  'audio/mp3',
  'audio/mpeg',
  'audio/wav',
  'audio/wave',
  'audio/x-wav',
  'audio/webm',
  'audio/ogg',
  'audio/mp4',
  'audio/x-m4a',
  'audio/m4a',
  'audio/aac',
  'audio/flac',
]);

function normalizeAudioMimeForApi(rawMime: string, fileName: string): string {
  const mime = rawMime.trim().toLowerCase().split(';')[0];
  if (mime === 'audio/mpeg') return 'audio/mp3';
  if (mime === 'audio/wave' || mime === 'audio/x-wav') return 'audio/wav';
  if (mime === 'audio/x-m4a' || mime === 'audio/m4a') return 'audio/mp4';
  if (ALLOWED_AUDIO_MIMES.has(mime)) return mime;

  const lower = fileName.toLowerCase();
  if (lower.endsWith('.mp3')) return 'audio/mp3';
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (lower.endsWith('.webm')) return 'audio/webm';
  if (lower.endsWith('.ogg')) return 'audio/ogg';
  if (lower.endsWith('.m4a') || lower.endsWith('.mp4')) return 'audio/mp4';
  if (lower.endsWith('.aac')) return 'audio/aac';
  if (lower.endsWith('.flac')) return 'audio/flac';
  return '';
}

// Pravachana: transcribe uploaded or in-app audio file via gemini-3.5-transcribe (v1beta)
app.post('/api/pravachana/transcribe', async (req: Request, res: Response) => {
  try {
    const rawBase64 = typeof req.body?.audioBase64 === 'string' ? req.body.audioBase64.trim() : '';
    const fileName = typeof req.body?.fileName === 'string' ? req.body.fileName.trim() : '';
    const rawMime = typeof req.body?.mimeType === 'string' ? req.body.mimeType : '';

    const dataPrefixMatch = rawBase64.match(/^data:([^;]+);base64,(.+)$/s);
    const cleanedBase64 = dataPrefixMatch
      ? dataPrefixMatch[2].replace(/\s+/g, '')
      : rawBase64.replace(/\s+/g, '');
    const mimeType = normalizeAudioMimeForApi(dataPrefixMatch ? dataPrefixMatch[1] : rawMime, fileName);

    if (!cleanedBase64) {
      res.status(400).json({ error: 'Audio data is required for transcription.' });
      return;
    }
    if (!mimeType) {
      res.status(400).json({
        error: 'Unsupported audio format. Please use MP3, WAV, M4A, OGG, WebM, AAC, or FLAC.',
      });
      return;
    }
    const approxBytes = Math.floor((cleanedBase64.length * 3) / 4);
    if (approxBytes > 18 * 1024 * 1024) {
      res.status(413).json({
        error: 'Audio file is too large to transcribe in one step (max 18 MB). Please trim or choose a shorter clip.',
      });
      return;
    }
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({ error: 'Transcription service is not configured on this server.' });
      return;
    }

    const interaction = await audioAi.interactions.create({
      model: 'gemini-3.5-transcribe',
      input: [
        {
          type: 'audio',
          data: cleanedBase64,
          mime_type: mimeType,
        },
        {
          type: 'text',
          text: 'Transcribe all slokas, mantras, Telugu, Sanskrit, or English speech in this audio accurately verbatim, keeping original script words clearly separated line by line. Do not add commentary.',
        },
      ],
      store: false,
    });

    const transcript = (interaction.output_text ?? '').trim();
    if (!transcript) {
      res.status(422).json({
        error: 'No clear speech or sloka words were detected in that audio file.',
      });
      return;
    }

    res.status(200).json({ text: transcript });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to transcribe audio file.';
    const status = extractUpstreamStatus(err);
    console.error('Pravachana transcribe error:', status, message);
    res.status(status).json({ error: message });
  }
});

// Helper: wrap raw PCM (24kHz mono 16-bit LE) chunks into a single valid WAV buffer
function wrapPcmAsWav(pcm: Buffer, sampleRate = 24000, channels = 1, bitsPerSample = 16): Buffer {
  const header = Buffer.alloc(44);
  const byteRate = (sampleRate * channels * bitsPerSample) / 8;
  const blockAlign = (channels * bitsPerSample) / 8;
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

// Short cooldown after a 429 quota hit so subsequent requests return Google Search results immediately
let geminiQuotaCooldownUntil = 0;

// Helper: translate text via public Google Translate endpoint (no Gemini tokens required)
async function translateViaGoogle(
  text: string,
  targetLang: 'te' | 'en',
  sourceLang: 'auto' | 'te' | 'sa' | 'en' = 'auto'
): Promise<string> {
  const cleaned = text.replace(/\s+/g, ' ').trim().slice(0, 1500);
  if (!cleaned) return '';
  try {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${sourceLang}&tl=${targetLang}&dt=t&q=${encodeURIComponent(cleaned)}`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return '';
    const data = (await res.json()) as unknown;
    if (!Array.isArray(data) || !Array.isArray(data[0])) return '';
    return data[0]
      .map((seg: unknown) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
      .join('')
      .trim();
  } catch {
    return '';
  }
}

interface WikiSearchResult {
  title: string;
  extract: string;
  url: string;
}

async function fetchWikiSearchExtracts(lang: 'en' | 'te', query: string): Promise<WikiSearchResult[]> {
  const q = query.replace(/\s+/g, ' ').trim().slice(0, 120);
  if (!q) return [];
  try {
    const url =
      `https://${lang}.wikipedia.org/w/api.php?action=query&generator=search` +
      `&gsrsearch=${encodeURIComponent(q)}&gsrlimit=2&prop=extracts|info` +
      `&exintro=1&explaintext=1&exchars=750&inprop=url&format=json`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'PatwariRaviSlokaPlayer/1.0' },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return [];
    const json = (await res.json()) as {
      query?: {
        pages?: Record<string, { title?: string; extract?: string; fullurl?: string; index?: number }>;
      };
    };
    const pages = Object.values(json?.query?.pages ?? {})
      .filter((p) => p.title && p.fullurl && p.extract && p.extract.trim().length > 40)
      .sort((a, b) => (a.index ?? 99) - (b.index ?? 99));
    return pages.slice(0, 2).map((p) => ({
      title: p.title!.trim(),
      extract: p.extract!.trim(),
      url: p.fullurl!,
    }));
  } catch {
    return [];
  }
}

function extractKeyWordsForMeanings(text: string): string[] {
  const stripped = text
    .replace(/[\u0951-\u0954\u1CD0-\u1CFF↑↓⇑ˈ]/g, '')
    .replace(/[।॥.,!?;:"'()\[\]{}<>/\\|@#$%^&*+=~`—–-]+/g, ' ');
  const seen = new Set<string>();
  const words: string[] = [];
  for (const token of stripped.split(/\s+/)) {
    const w = token.trim();
    if (w.length < 2) continue;
    const key = w.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    words.push(w);
    if (words.length >= 16) break;
  }
  return words;
}

async function buildGoogleSearchFallbackPravachana(
  rawText: string,
  sourceLabel: string,
  guidance: string,
  notice: string
): Promise<{
  rawOutput: string;
  sources: Array<{ title: string; url: string }>;
  provider: 'google-search-fallback';
  notice: string;
}> {
  const shortQueryLine = rawText.split(/\r?\n/)[0]?.trim().slice(0, 90) || rawText.slice(0, 90);
  const querySnippet = shortQueryLine.replace(/[\u0951-\u0954\u1CD0-\u1CFF↑↓⇑ˈ]/g, '').trim();
  const isTelugu = /[\u0C00-\u0C7F]/.test(rawText);
  const isDevanagari = /[\u0900-\u097F]/.test(rawText);
  const srcLang = isTelugu ? 'te' : isDevanagari ? 'sa' : 'auto';

  // Translate full passage to Telugu and English + search Wikipedia in parallel
  const [teluguTranslation, englishTranslation, teWiki, words] = await Promise.all([
    translateViaGoogle(rawText, 'te', srcLang),
    translateViaGoogle(rawText, 'en', srcLang),
    fetchWikiSearchExtracts('te', querySnippet),
    Promise.resolve(extractKeyWordsForMeanings(rawText)),
  ]);

  // Search English Wikipedia using translated English phrase for much better accuracy
  const enSearchQuery = (englishTranslation || querySnippet).slice(0, 90);
  const enWiki = await fetchWikiSearchExtracts('en', enSearchQuery);

  // Translate individual words to Telugu & English (bounded concurrency on <=16 words)
  const wordMeanings = await Promise.all(
    words.map(async (word) => {
      const [enRaw, teRaw] = await Promise.all([
        translateViaGoogle(word, 'en', srcLang),
        translateViaGoogle(word, 'te', srcLang),
      ]);
      const meaning = enRaw && enRaw !== word ? enRaw : '';
      const teluguMeaning = teRaw && teRaw !== word ? teRaw : '';
      return {
        word,
        meaning: meaning || enRaw || word,
        teluguMeaning: teluguMeaning || teRaw || word,
        nuance: undefined as string | undefined,
      };
    })
  );

  // Translate English Wikipedia extract into Telugu if available
  const primaryEnWiki = enWiki[0];
  const primaryTeWiki = teWiki[0];
  const translatedEnExtract = primaryEnWiki
    ? await translateViaGoogle(primaryEnWiki.extract.slice(0, 900), 'te', 'en')
    : '';

  const discourseParagraphs: string[] = [];
  discourseParagraphs.push(
    'ప్రియమైన భక్తులారా మరియు శ్రోతలారా! ఈ పాఠ్యానికి సంబంధించిన ఆన్‌లైన్ సెర్చ్ మరియు గూగుల్ అనువాదం ఆధారంగా సేకరించిన వివరణను ఇక్కడ అందిస్తున్నాము.'
  );
  if (teluguTranslation && teluguTranslation !== rawText) {
    discourseParagraphs.push(`మూల పాఠ్యపు తెలుగు భావం:\n${teluguTranslation}`);
  }
  if (primaryTeWiki?.extract) {
    discourseParagraphs.push(`${primaryTeWiki.title} గురించిన వివరాలు:\n${primaryTeWiki.extract}`);
  }
  if (translatedEnExtract) {
    discourseParagraphs.push(
      `${primaryEnWiki.title} ఆధారంగా అదనపు జ్ఞానం:\n${translatedEnExtract}`
    );
  }
  if (guidance) {
    discourseParagraphs.push(`మీరు కోరిన అంశం ("${guidance}") గురించి పూర్తి వివరణ కోసం క్రింది గూగుల్ సెర్చ్ లింక్‌లను చూడవచ్చు.`);
  }
  discourseParagraphs.push(
    'ప్రతి పదాన్ని శ్రద్ధగా చదువుతూ, దాని తెలుగు భావాన్ని మనసులో నిలుపుకోవడం వల్ల ఈ శ్లోకం లేదా పాఠ్యం యొక్క ఆధ్యాత్మిక సందేశం మరింత స్పష్టంగా బోధపడుతుంది. మరింత లోతైన ప్రవచనం కోసం క్రింది Google Search లింక్‌లపై క్లిక్ చేయండి.'
  );

  const sources: Array<{ title: string; url: string }> = [
    {
      title: `Google Search: "${querySnippet}" meaning in Telugu`,
      url: `https://www.google.com/search?q=${encodeURIComponent(`${querySnippet} meaning in Telugu`)}`,
    },
    {
      title: `Google Search: "${querySnippet}" word by word meaning`,
      url: `https://www.google.com/search?q=${encodeURIComponent(`${querySnippet} word by word meaning`)}`,
    },
  ];
  for (const w of [...teWiki, ...enWiki]) {
    if (!sources.some((s) => s.url === w.url)) {
      sources.push({ title: `Wikipedia: ${w.title}`, url: w.url });
    }
  }

  const title = primaryTeWiki?.title
    ? `${primaryTeWiki.title} — ప్రవచన వివరణ`
    : `${querySnippet.slice(0, 42)} — తెలుగు వివరణ`;

  const bestSummary =
    primaryTeWiki?.extract?.slice(0, 260) ||
    translatedEnExtract.slice(0, 260) ||
    teluguTranslation.slice(0, 260) ||
    `${sourceLabel} ఆధారంగా Google Online Search మరియు అనువాదం ద్వారా రూపొందించిన వివరణ.`;

  const hasSvaraMarks = /[\u0951-\u0954\u1CD0-\u1CFF↑↓⇑ˈ]/.test(rawText);
  const detectedScript = isTelugu ? 'తెలుగు (Telugu)' : isDevanagari ? 'దేవనాగరి (Devanagari)' : 'English / IAST';

  const payload = {
    title,
    summary: bestSummary,
    originalText: rawText,
    vedicMeta: {
      script: detectedScript,
      source: primaryTeWiki?.title || primaryEnWiki?.title || sourceLabel,
      svaraNote: hasSvaraMarks
        ? 'స్వర చిహ్నాలు గుర్తించబడ్డాయి (ఉదాత్త/అనుదాత్త/స్వరిత మార్కులను గమనించి పఠించండి).'
        : 'ప్రతి పదాన్ని స్పష్టమైన దీర్ఘాలు, విసర్గ, అనుస్వారాలతో శాంతంగా పఠించండి.',
    },
    pronunciationGuide: hasSvaraMarks
      ? 'స్వర చిహ్నాలను గమనిస్తూ (↑ స్వరిత: కొంచెం ఎత్తైన స్వరం, ↓ అనుదాత్త: తక్కువ స్వరం, ⇑ దీర్ఘ స్వరిత: దీర్ఘ ఉన్నత స్వరం) ప్రతి పదాన్ని నెమ్మదిగా, స్పష్టంగా పఠించి ఆపై వరుసగా అభ్యసించండి.'
      : 'మొదట ప్రతి పదాన్ని విడివిడిగా (పదచ్చేదం), తర్వాత ప్రతి పాదాన్ని నెమ్మదిగా, అనంతరం పూర్తి శ్లోకాన్ని శాంతమైన లయతో పఠించండి.',
    wordMeanings: wordMeanings.filter((w) => w.word && (w.meaning || w.teluguMeaning)),
    teluguTranslation:
      (teluguTranslation && teluguTranslation !== rawText ? teluguTranslation : '') ||
      primaryTeWiki?.extract?.split(/[.।]/)[0]?.trim() ||
      englishTranslation ||
      rawText,
    pravachanaDiscourse: discourseParagraphs.join('\n\n'),
    keyTakeaways: [
      'పదార్థం పట్టిక ద్వారా ప్రతి పదం యొక్క తెలుగు మరియు ఆంగ్ల అర్థాలను అర్థం చేసుకోండి.',
      '@vedic-guru సూచనల ప్రకారం స్వర, విరామ, స్పష్టమైన ఉచ్చారణతో ప్రతిరోజూ పఠించండి.',
      'మరిన్ని సంప్రదాయ వ్యాఖ్యానాలు మరియు కథల కోసం క్రింది Google Search లింక్‌లను తెరవండి.',
    ],
  };

  return {
    rawOutput: JSON.stringify(payload),
    sources,
    provider: 'google-search-fallback',
    notice,
  };
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(Object.assign(new Error(`${label} timed out`), { status: 503 })), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

// Pravachana (@vedic-guru skill): Research online with Google Search grounding & compose formatted Vedic Guru + Telugu Pravachana Karta output
// Automatically falls back to live Google Translate + Wikipedia + direct Google Search results when Gemini tokens are exhausted
app.post('/api/pravachana/generate', async (req: Request, res: Response) => {
  try {
    const rawText = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    const guidance = typeof req.body?.guidance === 'string' ? req.body.guidance.trim().slice(0, 400) : '';
    const sourceLabel = typeof req.body?.sourceLabel === 'string' ? req.body.sourceLabel.trim().slice(0, 120) : 'Text Input';
    const preferWebSearch = req.body?.preferWebSearch === true;

    if (!rawText) {
      res.status(400).json({ error: 'Please provide text, PDF, screenshot, or audio content to explain.' });
      return;
    }
    if (rawText.length > 24000) {
      res.status(400).json({ error: 'Content is too long. Please keep input under 24,000 characters.' });
      return;
    }

    if (preferWebSearch || !process.env.GEMINI_API_KEY || Date.now() < geminiQuotaCooldownUntil) {
      const notice = preferWebSearch
        ? 'Showing live Google Online Search & translation results directly.'
        : !process.env.GEMINI_API_KEY
        ? 'Gemini AI key is not set — showing live Google Online Search & translation results.'
        : 'Gemini AI tokens/quota are currently over — showing live Google Online Search & translation results.';
      const fallback = await buildGoogleSearchFallbackPravachana(rawText, sourceLabel, guidance, notice);
      res.status(200).json(fallback);
      return;
    }

    const prompt = [
      'Skill: @vedic-guru',
      `Source type: ${sourceLabel}`,
      guidance ? `Listener guidance / focus: ${guidance}` : '',
      'Invoke the @vedic-guru discipline to teach, analyze, and explain the following sloka, mantra, verse, PDF excerpt, image transcription, or audio transcript thoroughly using Google Search for authentic classical meanings, commentaries, rishi/chandas/devata details, and etymology.',
      'Return ONLY a valid JSON object (no extra commentary outside the JSON) with this exact shape:',
      '{',
      '  "title": "Concise title in Telugu (with Sanskrit/English name in parentheses if helpful)",',
      '  "summary": "2-3 sentence warm opening summary in Telugu (పరిచయం)",',
      '  "originalText": "The cleaned original verse or transcript verbatim, preserving EVERY Vedic svara accent mark (↑ ↓ ⇑ or Unicode combining marks)",',
      '  "vedicMeta": {',
      '    "script": "Detected script (e.g., తెలుగు / దేవనాగరి / IAST)",',
      '    "source": "Traditional scripture or source if known (e.g., Guru Gita, Bhagavad Gita, Rigveda, Taittiriya Upanishad)",',
      '    "deity": "Presiding deity (దేవత) if applicable",',
      '    "meter": "Chandas/meter (ఛందస్సు) if known",',
      '    "svaraNote": "Brief note in Telugu about svara/pitch accents present"',
      '  },',
      '  "pronunciationGuide": "Warm, clear @vedic-guru chanting & pronunciation coaching in Telugu (స్వర, విరామ, ఉచ్చారణ, పదచ్చేద సూచనలు) explaining where to pause, lengthen vowels, and raise/lower pitch",',
      '  "wordMeanings": [',
      '    {',
      '      "word": "Each important word in original script (Padaccheda)",',
      '      "transliteration": "Clear IAST or simple English pronunciation guide",',
      '      "meaning": "Accurate concise English meaning",',
      '      "teluguMeaning": "Accurate clear meaning in Telugu (పదార్థం)",',
      '      "nuance": "Optional brief spiritual, svara, or grammatical note in Telugu"',
      '    }',
      '  ],',
      '  "teluguTranslation": "Complete, faithful, natural translation in Telugu (తెలుగు భావం)",',
      '  "pravachanaDiscourse": "Rich, heartfelt, easy-to-follow Telugu spiritual discourse spoken in the authentic warm voice of a respected @vedic-guru & Pravachana Karta (ప్రవచన కర్త వివరణ). Write 4 to 7 flowing paragraphs addressing listeners warmly (e.g., భక్తులారా / ప్రియమైన శ్రోతలారా), explaining the deeper spiritual meaning, traditional context, stories/analogies, and practical daily life application.",',
      '  "keyTakeaways": ["3 to 5 crisp practical life lessons and chanting practices in Telugu"]',
      '}',
      '',
      'Content to teach and explain with @vedic-guru:',
      rawText,
    ]
      .filter(Boolean)
      .join('\n');

    const models = ['gemini-helium', 'gemini-3.5-flash-lite'] as const;
    let interaction: Awaited<ReturnType<typeof visionAi.interactions.create>> | null = null;
    let lastError: unknown = null;

    for (const modelName of models) {
      try {
        interaction = await withTimeout(
          visionAi.interactions.create({
            model: modelName,
            input: prompt,
            tools: [{ type: 'google_search' }],
            system_instruction:
              'You are @vedic-guru — a revered Vedic scholar, traditional chanting guru, and eloquent Telugu Pravachana Karta. Preserve exact original syllables and Vedic svara marks, give authentic padaccheda word-by-word meanings with transliteration and Telugu meaning, teach clear chanting/svara guidance, cite classical context via Google Search, and deliver a deeply inspiring, warm, formatted Telugu discourse. Always respond with valid JSON matching the requested schema.',
            generation_config: {
              thinking_level: modelName === 'gemini-helium' ? 'low' : 'minimal',
            },
            store: false,
          }),
          10000,
          `Gemini (${modelName})`
        );
        break;
      } catch (modelErr) {
        lastError = modelErr;
        const st = extractUpstreamStatus(modelErr);
        if (st === 429 || st === 503) {
          geminiQuotaCooldownUntil = Date.now() + (st === 429 ? 3 * 60 * 1000 : 90 * 1000);
          console.warn(`Pravachana model ${modelName} returned ${st}; switching to Google Search fallback.`);
          break;
        }
        if (st !== 500) {
          throw modelErr;
        }
        console.warn(`Pravachana model ${modelName} returned ${st}, trying fallback...`);
      }
    }

    if (!interaction) {
      const status = extractUpstreamStatus(lastError);
      if (status === 429 || status === 503 || status === 500) {
        const fallback = await buildGoogleSearchFallbackPravachana(
          rawText,
          sourceLabel,
          guidance,
          status === 429
            ? 'Gemini AI tokens/quota are currently over — switched automatically to Google Online Search & translation results.'
            : 'Gemini AI is temporarily busy — switched automatically to Google Online Search & translation results.'
        );
        res.status(200).json(fallback);
        return;
      }
      throw lastError ?? new Error('Unable to generate pravachana right now.');
    }

    const rawOutput = (interaction.output_text ?? '').trim();
    if (!rawOutput) {
      const fallback = await buildGoogleSearchFallbackPravachana(
        rawText,
        sourceLabel,
        guidance,
        'Gemini returned an empty reply — showing live Google Online Search & translation results.'
      );
      res.status(200).json(fallback);
      return;
    }

    // Extract Google Search grounding URL citations
    const seenUrls = new Set<string>();
    const sources: Array<{ title: string; url: string }> = [];
    for (const step of interaction.steps ?? []) {
      if (step.type === 'model_output') {
        for (const block of step.content ?? []) {
          if (block.type === 'text') {
            for (const ann of block.annotations ?? []) {
              if (ann.type === 'url_citation' && ann.url && !seenUrls.has(ann.url)) {
                seenUrls.add(ann.url);
                sources.push({
                  url: ann.url,
                  title: ann.title?.trim() || ann.url,
                });
              }
            }
          }
        }
      }
    }

    res.status(200).json({
      rawOutput,
      sources,
      provider: 'gemini',
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to generate Pravachana.';
    const status = extractUpstreamStatus(err);
    console.error('Pravachana generate error:', status, message);
    const rawText = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    if (rawText && (status === 429 || status === 503 || status === 403 || status === 401)) {
      if (status === 429) {
        geminiQuotaCooldownUntil = Date.now() + 3 * 60 * 1000;
      }
      const guidance = typeof req.body?.guidance === 'string' ? req.body.guidance.trim().slice(0, 400) : '';
      const sourceLabel = typeof req.body?.sourceLabel === 'string' ? req.body.sourceLabel.trim().slice(0, 120) : 'Text Input';
      const fallback = await buildGoogleSearchFallbackPravachana(
        rawText,
        sourceLabel,
        guidance,
        'Gemini AI tokens are over — switched automatically to Google Online Search & translation results.'
      );
      res.status(200).json(fallback);
      return;
    }
    res.status(status).json({ error: message });
  }
});

// Pravachana: synthesize a single downloadable WAV audio file of the Telugu Pravachana
app.post('/api/pravachana/audio', async (req: Request, res: Response) => {
  try {
    const rawText = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    const requestedVoice = typeof req.body?.voice === 'string' ? req.body.voice : 'Charon';
    const voice = ALLOWED_VOICES.has(requestedVoice) ? requestedVoice : 'Charon';

    if (!rawText) {
      res.status(400).json({ error: 'Text is required for audio download.' });
      return;
    }
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({ error: 'Speech service is not configured on this server.' });
      return;
    }

    // Keep within safe per-request length for clean single WAV synthesis
    const clippedText = rawText.slice(0, 3800);
    const chunkSize = 1400;
    const chunks: string[] = [];
    let cursor = 0;
    while (cursor < clippedText.length) {
      let end = Math.min(clippedText.length, cursor + chunkSize);
      if (end < clippedText.length) {
        const lastBreak = Math.max(
          clippedText.lastIndexOf('\n', end),
          clippedText.lastIndexOf('.', end),
          clippedText.lastIndexOf('।', end),
          clippedText.lastIndexOf(' ', end)
        );
        if (lastBreak > cursor + 200) end = lastBreak + 1;
      }
      const part = clippedText.slice(cursor, end).trim();
      if (part) chunks.push(part);
      cursor = end;
    }

    if (chunks.length === 1) {
      const interaction = await audioAi.interactions.create({
        model: 'gemini-3.8-flash-lite-tts',
        input: [
          {
            type: 'text',
            text: chunks[0],
            annotations: [
              {
                type: 'speech_metadata',
                style:
                  'Warm, reverent, eloquent Telugu Pravachana Karta speaking calmly, clearly, and devotionally with natural pauses',
              },
            ],
          },
        ],
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: [{ language: 'te-IN', voice }],
        },
        store: false,
      });

      const audio = interaction.output_audio;
      if (!audio?.data) {
        res.status(502).json({ error: 'Voice generator returned empty audio.' });
        return;
      }
      const wavBuffer = Buffer.from(audio.data, 'base64');
      res.setHeader('Content-Type', 'audio/wav');
      res.setHeader('Content-Disposition', 'attachment; filename="pravachana.wav"');
      res.status(200).send(wavBuffer);
      return;
    }

    // Multiple chunks: request raw 24kHz PCM and wrap into a single continuous WAV file
    const pcmParts: Buffer[] = [];
    for (const part of chunks) {
      const interaction = await audioAi.interactions.create({
        model: 'gemini-3.8-flash-lite-tts',
        input: [
          {
            type: 'text',
            text: part,
            annotations: [
              {
                type: 'speech_metadata',
                style:
                  'Warm, reverent, eloquent Telugu Pravachana Karta speaking calmly, clearly, and devotionally with natural pauses',
              },
            ],
          },
        ],
        response_format: { type: 'audio', mime_type: 'audio/l16', sample_rate: 24000 },
        generation_config: {
          speech_config: [{ language: 'te-IN', voice }],
        },
        store: false,
      });
      const audio = interaction.output_audio;
      if (audio?.data) {
        pcmParts.push(Buffer.from(audio.data, 'base64'));
      }
    }

    if (pcmParts.length === 0) {
      res.status(502).json({ error: 'Voice generator returned empty audio.' });
      return;
    }

    const combinedWav = wrapPcmAsWav(Buffer.concat(pcmParts), 24000, 1, 16);
    res.setHeader('Content-Type', 'audio/wav');
    res.setHeader('Content-Disposition', 'attachment; filename="pravachana.wav"');
    res.status(200).send(combinedWav);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to generate downloadable audio.';
    const status = extractUpstreamStatus(err);
    console.error('Pravachana audio error:', status, message);
    res.status(status).json({ error: message });
  }
});

// Helper: fetch a real topic-matched sacred image from Wikipedia Commons (free, no paid API key required)
const DEFAULT_DEVOTIONAL_IMAGE = '/src/assets/images/vedic_guru_art_1798205000131.jpg';

async function fetchTopicDevotionalImage(
  query: string
): Promise<{ imageUrl: string; imageCaption: string; imageSourceUrl?: string }> {
  const cleaned = query
    .replace(/[\u0951-\u0954\u1CD0-\u1CFF↑↓⇑ˈ]/g, '')
    .replace(/[#*_`>[\]()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);

  if (cleaned) {
    // Check well-known deity/mantra titles first for high-accuracy iconic art
    const lower = cleaned.toLowerCase();
    const mappedTitles: Array<[RegExp, string]> = [
      [/\b(shiva|siva|rudra|mahadeva|nataraja|linga)\b|శివ|రుద్ర|शिव|रुद्र/, 'Shiva'],
      [/\b(vishnu|narayana|venkateswara|balaji|hari)\b|విష్ణు|నారాయణ|వెంకటేశ్వర|विष्णु|नारायण/, 'Vishnu'],
      [/\b(krishna|gita|govinda|madhava)\b|కృష్ణ|గీత|గోవింద|कृष्ण|गीता/, 'Krishna'],
      [/\b(rama|raghava|ramayana|ayodhya)\b|రామ|रामायण|राम/, 'Rama'],
      [/\b(ganesha|ganapati|vinayaka|vakratunda)\b|గణేశ|గణపతి|వినాయక|गणेश|गणपति/, 'Ganesha'],
      [/\b(hanuman|anjaneya|maruti)\b|హనుమాన్|ఆంజనేయ|हनुमान/, 'Hanuman'],
      [/\b(devi|durga|lalita|kali|shakti|parvati|ambika)\b|దేవి|దుర్గ|లలిత|పార్వతి|देवी|दुर्गा/, 'Durga'],
      [/\b(lakshmi|padmavati|mahalakshmi)\b|లక్ష్మి|పద్మావతి|लक्ष्मी/, 'Lakshmi'],
      [/\b(saraswati|sharada|vagdevi)\b|సరస్వతి|శారద|सरस्वती/, 'Saraswati'],
      [/\b(gayatri|savitr|surya|aditya)\b|గాయత్రీ|సూర్య|गायत्री|सूर्य/, 'Gayatri'],
      [/\b(guru|dakshina|dattatreya|shankara)\b|గురు|దత్తాత్రేయ|శంకర|गुरु|दत्तात्रेय/, 'Dakshinamurthy'],
    ];
    const matchedTitle = mappedTitles.find(([re]) => re.test(lower))?.[1];

    const searchUrls = [
      ...(matchedTitle
        ? [
            `https://en.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(matchedTitle)}&prop=pageimages|info&piprop=thumbnail&pithumbsize=960&inprop=url&format=json`,
          ]
        : []),
      `https://en.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(cleaned)}&gsrlimit=3&prop=pageimages|info&piprop=thumbnail&pithumbsize=960&inprop=url&format=json`,
      `https://te.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(cleaned)}&gsrlimit=2&prop=pageimages|info&piprop=thumbnail&pithumbsize=960&inprop=url&format=json`,
    ];

    for (const url of searchUrls) {
      try {
        const res = await fetch(url, {
          headers: { 'User-Agent': 'PatwariRaviSlokaPlayer/1.0' },
          signal: AbortSignal.timeout(5000),
        });
        if (!res.ok) continue;
        const json = (await res.json()) as {
          query?: {
            pages?: Record<
              string,
              {
                title?: string;
                fullurl?: string;
                index?: number;
                thumbnail?: { source?: string };
              }
            >;
          };
        };
        const candidates = Object.values(json?.query?.pages ?? {})
          .filter((p) => p.thumbnail?.source && !/\.svg(\?|$)/i.test(p.thumbnail.source))
          .sort((a, b) => (a.index ?? 99) - (b.index ?? 99));
        if (candidates[0]?.thumbnail?.source) {
          return {
            imageUrl: candidates[0].thumbnail.source,
            imageCaption: candidates[0].title || 'Sacred Reference Art',
            imageSourceUrl: candidates[0].fullurl,
          };
        }
      } catch {
        // try next source
      }
    }
  }

  return {
    imageUrl: DEFAULT_DEVOTIONAL_IMAGE,
    imageCaption: 'Sacred Temple Lamp & Palm-Leaf Manuscript',
  };
}

// Pravachana (@vedic-guru): accepts text + optional file (image, PDF, audio, or text) directly
app.post('/api/vedic-guru/run', async (req: Request, res: Response) => {
  try {
    const rawText = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    const file = req.body?.file as
      | { name?: string; mimeType?: string; base64?: string; kind?: string }
      | undefined;

    const hasFile = Boolean(file && typeof file.base64 === 'string' && file.base64.trim().length > 0);
    if (!rawText && !hasFile) {
      res.status(400).json({ error: 'Please enter text or add a file (image, PDF, audio, or text).' });
      return;
    }

    const fileName = typeof file?.name === 'string' ? file.name.trim() : 'uploaded-file';
    const fileKind = typeof file?.kind === 'string' ? file.kind : 'text';
    const rawBase64 = typeof file?.base64 === 'string' ? file.base64.trim() : '';
    const dataPrefixMatch = rawBase64.match(/^data:([^;]+);base64,(.+)$/s);
    const cleanedBase64 = dataPrefixMatch
      ? dataPrefixMatch[2].replace(/\s+/g, '')
      : rawBase64.replace(/\s+/g, '');
    const resolvedMime = (dataPrefixMatch ? dataPrefixMatch[1] : file?.mimeType || '').trim().toLowerCase();

    if (hasFile) {
      const approxBytes = Math.floor((cleanedBase64.length * 3) / 4);
      if (approxBytes > 18 * 1024 * 1024) {
        res.status(413).json({ error: 'File is too large (max 18 MB). Please choose a smaller file.' });
        return;
      }
    }

    const systemInstruction =
      'You are @vedic-guru — a revered Vedic scholar, chanting guru, and eloquent Telugu Pravachana Karta. Analyze whatever text, image, PDF document, or audio file is provided. Preserve exact original syllables and Vedic svara accent marks (↑ ↓ ⇑ or combining marks), give authentic context, padaccheda word-by-word meanings with Telugu and English meanings, chanting/svara guidance, complete Telugu translation, a warm Pravachana explanation in Telugu, and practical takeaways. Format cleanly with clear Markdown headings (##), bullet points, and readable paragraphs.';

    const buildFallbackOutput = async (notice: string) => {
      let queryText = rawText;
      if (!queryText && fileKind === 'text' && cleanedBase64) {
        queryText = Buffer.from(cleanedBase64, 'base64').toString('utf8').trim();
      }
      if (!queryText) {
        queryText = fileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
      }

      const fallbackData = await buildGoogleSearchFallbackPravachana(
        queryText.slice(0, 2400),
        hasFile ? `File: ${fileName}` : 'Text Input',
        '',
        notice
      );
      const parsed = JSON.parse(fallbackData.rawOutput) as {
        title?: string;
        summary?: string;
        originalText?: string;
        pronunciationGuide?: string;
        wordMeanings?: Array<{ word: string; meaning: string; teluguMeaning: string }>;
        teluguTranslation?: string;
        pravachanaDiscourse?: string;
        keyTakeaways?: string[];
      };

      const sections: string[] = [];
      sections.push(`# ${parsed.title || '@vedic-guru వివరణ'}`);
      if (parsed.summary) sections.push(`## పరిచయం\n${parsed.summary}`);
      if (parsed.originalText) sections.push(`## మూల పాఠ్యం\n> ${parsed.originalText.replace(/\n/g, '\n> ')}`);
      if (parsed.pronunciationGuide) sections.push(`## స్వర & ఉచ్చారణ మార్గదర్శకం\n${parsed.pronunciationGuide}`);
      if (Array.isArray(parsed.wordMeanings) && parsed.wordMeanings.length > 0) {
        sections.push(
          `## పదార్థం (Word-by-Word Meaning)\n` +
            parsed.wordMeanings
              .map((w) => `- **${w.word}** — ${w.teluguMeaning || w.meaning}${w.meaning && w.meaning !== w.teluguMeaning ? ` (${w.meaning})` : ''}`)
              .join('\n')
        );
      }
      if (parsed.teluguTranslation) sections.push(`## తెలుగు భావం\n${parsed.teluguTranslation}`);
      if (parsed.pravachanaDiscourse) sections.push(`## ప్రవచన కర్త వివరణ\n${parsed.pravachanaDiscourse}`);
      if (Array.isArray(parsed.keyTakeaways) && parsed.keyTakeaways.length > 0) {
        sections.push(`## ముఖ్య సందేశం\n` + parsed.keyTakeaways.map((t) => `- ${t}`).join('\n'));
      }
      const image = await fetchTopicDevotionalImage(
        `${parsed.title || ''} ${queryText.slice(0, 120)}`
      );
      return {
        output: sections.join('\n\n'),
        ...image,
        provider: 'google-search-fallback' as const,
        notice,
      };
    };

    if (!process.env.GEMINI_API_KEY || Date.now() < geminiQuotaCooldownUntil) {
      const notice = !process.env.GEMINI_API_KEY
        ? 'Gemini API key is not configured — showing live Google Search & @vedic-guru summary.'
        : 'Gemini AI quota is currently full — showing live Google Search & @vedic-guru summary.';
      const result = await buildFallbackOutput(notice);
      res.status(200).json(result);
      return;
    }

    // Build multimodal content blocks for @vedic-guru
    type ContentBlock =
      | { type: 'text'; text: string }
      | { type: 'image'; mime_type: string; data: string }
      | { type: 'document'; mime_type: string; data: string }
      | { type: 'audio'; mime_type: string; data: string };

    const blocks: ContentBlock[] = [];
    if (hasFile) {
      if (fileKind === 'image') {
        const mime = ALLOWED_IMAGE_MIME_TYPES.has(resolvedMime) ? resolvedMime : 'image/jpeg';
        blocks.push({ type: 'image', mime_type: mime, data: cleanedBase64 });
      } else if (fileKind === 'pdf') {
        blocks.push({ type: 'document', mime_type: 'application/pdf', data: cleanedBase64 });
      } else if (fileKind === 'audio') {
        const audioMime = normalizeAudioMimeForApi(resolvedMime, fileName) || 'audio/mp3';
        blocks.push({ type: 'audio', mime_type: audioMime, data: cleanedBase64 });
      } else {
        const decodedText = Buffer.from(cleanedBase64, 'base64').toString('utf8').trim().slice(0, 20000);
        if (decodedText) {
          blocks.push({
            type: 'text',
            text: `Uploaded text file (${fileName}):\n${decodedText}`,
          });
        }
      }
    }

    const userPrompt = rawText
      ? `Skill: @vedic-guru\n\n${rawText}\n\nProvide a complete, well-formatted @vedic-guru teaching and Telugu Pravachana explanation.`
      : `Skill: @vedic-guru\n\nRead and analyze the attached file (${fileName}) thoroughly. Preserve exact original text and any Vedic svara marks, give word-by-word meanings (Telugu & English), chanting/pronunciation guidance, Telugu translation, warm Pravachana Karta explanation in Telugu, and key takeaways.`;
    blocks.push({ type: 'text', text: userPrompt });

    const models = ['gemini-helium', 'gemini-3.5-flash-lite'] as const;
    let interaction: Awaited<ReturnType<typeof visionAi.interactions.create>> | null = null;
    let lastError: unknown = null;

    for (const modelName of models) {
      try {
        interaction = await withTimeout(
          visionAi.interactions.create({
            model: modelName,
            input: blocks,
            system_instruction: systemInstruction,
            generation_config: {
              thinking_level: modelName === 'gemini-helium' ? 'low' : 'minimal',
            },
            store: false,
          }),
          15000,
          `Gemini @vedic-guru (${modelName})`
        );
        break;
      } catch (modelErr) {
        lastError = modelErr;
        const st = extractUpstreamStatus(modelErr);
        if (st === 429 || st === 503) {
          geminiQuotaCooldownUntil = Date.now() + (st === 429 ? 3 * 60 * 1000 : 90 * 1000);
          console.warn(`@vedic-guru model ${modelName} returned ${st}; switching to Google Search fallback.`);
          break;
        }
        if (st !== 500) {
          throw modelErr;
        }
      }
    }

    if (!interaction || !(interaction.output_text ?? '').trim()) {
      const st = extractUpstreamStatus(lastError);
      const notice =
        st === 429
          ? 'Gemini AI quota is currently full — showing live Google Search & @vedic-guru summary.'
          : 'Gemini AI is temporarily unavailable — showing live Google Search & @vedic-guru summary.';
      const result = await buildFallbackOutput(notice);
      res.status(200).json(result);
      return;
    }

    const output = (interaction.output_text ?? '').trim();
    const imageQuery = `${rawText.slice(0, 80)} ${output.split('\n')[0] || ''}`.trim();
    const image = await fetchTopicDevotionalImage(imageQuery || fileName);

    res.status(200).json({
      output,
      ...image,
      provider: 'gemini',
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to run @vedic-guru.';
    const status = extractUpstreamStatus(err);
    console.error('@vedic-guru run error:', status, message);
    res.status(status).json({ error: message });
  }
});

// Scanned PDF text extraction fallback for the Text to Audio tab
app.post('/api/text-to-audio/extract-pdf', async (req: Request, res: Response) => {
  try {
    const rawBase64 = typeof req.body?.fileBase64 === 'string' ? req.body.fileBase64.trim() : '';
    const fileName = typeof req.body?.fileName === 'string' ? req.body.fileName.trim() : 'document.pdf';

    const dataPrefixMatch = rawBase64.match(/^data:([^;]+);base64,(.+)$/s);
    const cleanedBase64 = dataPrefixMatch
      ? dataPrefixMatch[2].replace(/\s+/g, '')
      : rawBase64.replace(/\s+/g, '');

    if (!cleanedBase64) {
      res.status(400).json({ error: 'PDF file data is required.' });
      return;
    }
    const approxBytes = Math.floor((cleanedBase64.length * 3) / 4);
    if (approxBytes > 16 * 1024 * 1024) {
      res.status(413).json({ error: 'PDF is too large for scanned reading. Please keep it under 16 MB.' });
      return;
    }
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({ error: 'PDF text extraction service is not configured on this server.' });
      return;
    }

    const extractPrompt = [
      `Extract all readable text verbatim from this PDF document (${fileName}) so it can be converted directly to spoken audio.`,
      'Rules:',
      '1. Keep the exact original language and script (Telugu, Devanagari/Sanskrit, English, etc.). Do NOT translate or summarize.',
      '2. Preserve logical paragraph and line breaks.',
      '3. Skip page numbers, headers/footers, and decorative watermarks.',
      '4. Output ONLY the extracted text with no markdown fences or commentary.',
    ].join('\n');

    const models = ['gemini-helium', 'gemini-3.5-flash-lite'] as const;
    let interaction: Awaited<ReturnType<typeof visionAi.interactions.create>> | null = null;
    let lastError: unknown = null;

    for (const modelName of models) {
      try {
        interaction = await visionAi.interactions.create({
          model: modelName,
          input: [
            { type: 'document', mime_type: 'application/pdf', data: cleanedBase64 },
            { type: 'text', text: extractPrompt },
          ],
          store: false,
        });
        if ((interaction.output_text ?? '').trim()) break;
      } catch (err) {
        lastError = err;
        const st = extractUpstreamStatus(err);
        if (st === 429 || st === 503 || st === 404) continue;
        throw err;
      }
    }

    const text = (interaction?.output_text ?? '').trim();
    if (!text) {
      const status = lastError ? extractUpstreamStatus(lastError) : 502;
      res.status(status).json({
        error:
          status === 429
            ? 'AI reading quota is temporarily full. Please upload a text-selectable PDF or .txt file.'
            : 'Could not extract readable text from this PDF.',
      });
      return;
    }

    res.status(200).json({ text });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to extract PDF text.';
    const status = extractUpstreamStatus(err);
    console.error('Text-to-audio PDF extract error:', status, message);
    res.status(status).json({ error: message });
  }
});

async function startServer() {
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });
    // Vite 8 injects /@vite/client with a fallback HMR port even when hmr/ws are false in middlewareMode.
    // Serve the transformed client without opening a WebSocket so the browser does not throw
    // "WebSocket closed without opened." while preserving CSS/style exports.
    app.get('/@vite/client', async (_req: Request, res: Response, next) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (!result?.code) {
          next();
          return;
        }
        const patched = result.code
          .replace('transport.connect(createHMRHandler(handleMessage));', '/* HMR WebSocket disabled */')
          .replace('else throw new SendBeforeConnectError("send was called before connect");', 'else return;')
          .replace('ws.send(JSON.stringify(data));', 'if (ws && ws.readyState === ws.OPEN) ws.send(JSON.stringify(data));');
        res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.send(patched);
      } catch {
        next();
      }
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Patwari Ravi Sloka Player running on http://localhost:${PORT}`);
  });
}

void startServer();
