import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

// Shared server-side Gemini client for multimodal OCR (text/photo reading).
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

// Dedicated v1beta client for Gemini 3.8 TTS (audio models require v1beta).
// Fail fast (1 attempt, 12s timeout) so the UI never hangs on "Loading voice…" during rate limits.
const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    timeout: 12000,
    retryOptions: {
      attempts: 1,
    },
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const ALLOWED_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/heic',
  'image/heif',
]);

const ALLOWED_VOICES = new Set(['Charon', 'Fenrir', 'Puck', 'Kore', 'Zephyr']);

const ALLOWED_VOICE_LANGS = new Map<string, { bcp47: string; styleLabel: string }>([
  ['telugu', { bcp47: 'te-IN', styleLabel: 'Authentic traditional Telugu Vedic guru chanting pronunciation, clear crisp syllables, calm devotional cadence' }],
  ['sanskrit', { bcp47: 'hi-IN', styleLabel: 'Authentic classical Sanskrit Vedic guru chanting pronunciation with precise visarga, anusvara, and consonant clarity, reverent measured cadence' }],
  ['english', { bcp47: 'en-IN', styleLabel: 'Clear Indian Sanskrit scholar pronunciation reading transliterated Vedic mantras calmly and accurately' }],
  ['tamil', { bcp47: 'ta-IN', styleLabel: 'Authentic Tamil Vedic scholar chanting pronunciation, clear syllables, steady devotional pace' }],
  ['kannada', { bcp47: 'kn-IN', styleLabel: 'Authentic Kannada Vedic scholar chanting pronunciation, clear syllables, steady devotional pace' }],
]);

const SVARA_STYLE_HINTS = new Map<string, string>([
  ['udatta', 'neutral steady base pitch (udatta)'],
  ['anudatta', 'slightly lower grounded chest pitch (anudatta)'],
  ['svarita', 'slightly raised stressed pitch with gentle fall (svarita)'],
  ['dirgha-svarita', 'sustained slightly higher pitch with lengthened graceful fall (dirgha svarita)'],
]);

function extractApiError(err: unknown): { status: number; message: string } {
  const errObj = err as { status?: number; message?: string; error?: { message?: string; code?: number } };
  const status =
    typeof errObj?.status === 'number'
      ? errObj.status
      : typeof errObj?.error?.code === 'number'
      ? errObj.error.code
      : 500;
  const rawMessage = errObj?.error?.message || errObj?.message || 'Unexpected server error.';

  if (!process.env.GEMINI_API_KEY) {
    return {
      status: 503,
      message: 'Cloud voice & photo reading requires GEMINI_API_KEY in Settings > Secrets. Offline Device Voice still works.',
    };
  }
  if (status === 429) {
    return {
      status: 429,
      message: 'Rate limit reached. Please wait a moment or switch to Device Voice for uninterrupted chanting.',
    };
  }
  if (status === 401 || status === 403) {
    return {
      status: status,
      message: 'Please check your GEMINI_API_KEY in Settings > Secrets to use Studio Voice and Photo reading.',
    };
  }
  return {
    status: status >= 400 && status < 600 ? status : 500,
    message: rawMessage.slice(0, 240),
  };
}

const app = express();
app.use(express.json({ limit: '14mb' }));

// Health check
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    hasGeminiKey: Boolean(process.env.GEMINI_API_KEY),
  });
});

// Extract Vedic chant text & svara annotations from a mobile photo or screenshot
app.post('/api/vedic/ocr', async (req: Request, res: Response) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error: 'Photo text reading needs GEMINI_API_KEY configured in Settings > Secrets.',
      });
      return;
    }

    const body = req.body as { imageBase64?: unknown; mimeType?: unknown; fileName?: unknown };
    const imageBase64 = typeof body?.imageBase64 === 'string' ? body.imageBase64.trim() : '';
    const rawMime = typeof body?.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : 'image/jpeg';
    const normalizedMime = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;

    if (!imageBase64 || imageBase64.length > 12_000_000) {
      res.status(400).json({ error: 'Please upload a valid photo or screenshot under 8 MB.' });
      return;
    }
    if (!ALLOWED_IMAGE_MIMES.has(normalizedMime)) {
      res.status(400).json({
        error: 'Unsupported image format. Please use JPG, PNG, WebP, GIF, or HEIC.',
      });
      return;
    }

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction:
        'You are an expert Vedic scholar and OCR transcriber. Read the attached photo or mobile screenshot accurately. ' +
        'Extract ONLY the Vedic chant, sloka, stotram, or mantra text line by line, ignoring phone status bars, browser URL bars, navigation buttons, audio player bars, logos, and website headers. ' +
        'CRITICAL: Preserve Vedic svara pitch annotations using standard Unicode combining characters whenever visible: ' +
        'vertical line above a syllable = U+0951 (॑, svarita), horizontal underline below a syllable = U+0952 (॒, anudatta), double vertical line above = U+1CDA (᳚, dirgha svarita). ' +
        'Preserve single and double danda delimiters (| or || or । or ॥). Keep the exact script shown in the image (Telugu, Devanagari, Tamil, Kannada, or English).',
      input: [
        {
          type: 'image',
          mime_type: normalizedMime,
          data: imageBase64,
        },
        {
          type: 'text',
          text: 'Transcribe the Vedic chant lines from this photo/screenshot faithfully with all visible Vedic svara marks preserved. Also provide a short descriptive title and detect the primary script.',
        },
      ],
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            title: { type: 'string', description: 'Short chant title (3-6 words)' },
            script: {
              type: 'string',
              enum: ['telugu', 'devanagari', 'english', 'tamil', 'kannada'],
              description: 'Primary script visible in the image',
            },
            text: {
              type: 'string',
              description: 'Newline-separated Vedic chant lines with Unicode svara marks preserved',
            },
          },
          required: ['title', 'script', 'text'],
        },
      },
      store: false,
    });

    const rawJson = interaction.output_text?.trim() || '';
    if (!rawJson) {
      res.status(422).json({
        error: 'No readable Vedic chant text was detected in this photo. Try a clearer, well-lit screenshot.',
      });
      return;
    }

    const parsed = JSON.parse(rawJson) as { title?: string; script?: string; text?: string };
    const extractedText = typeof parsed.text === 'string' ? parsed.text.trim() : '';
    if (!extractedText) {
      res.status(422).json({
        error: 'Could not find chant text in that image. Crop closer to the sloka lines and retry.',
      });
      return;
    }

    const allowedScripts = new Set(['telugu', 'devanagari', 'english', 'tamil', 'kannada']);
    const detectedScript =
      typeof parsed.script === 'string' && allowedScripts.has(parsed.script)
        ? parsed.script
        : 'telugu';

    res.json({
      title: (typeof parsed.title === 'string' && parsed.title.trim()) || 'Photo Vedic Chant',
      script: detectedScript,
      text: extractedText,
    });
  } catch (err) {
    const info = extractApiError(err);
    res.status(info.status).json({ error: info.message });
  }
});

// Synthesize authentic Telugu or Sanskrit Vedic Guru voice pronunciation
app.post('/api/vedic/tts', async (req: Request, res: Response) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error: 'Studio Voice requires GEMINI_API_KEY in Settings > Secrets. Switch to Device Voice to chant offline.',
      });
      return;
    }

    const body = req.body as {
      text?: unknown;
      voiceLang?: unknown;
      svara?: unknown;
      voiceName?: unknown;
      rate?: unknown;
    };

    const text = typeof body?.text === 'string' ? body.text.trim().slice(0, 500) : '';
    if (!text) {
      res.status(400).json({ error: 'Text is required for speech pronunciation.' });
      return;
    }

    const voiceLangKey =
      typeof body?.voiceLang === 'string' && ALLOWED_VOICE_LANGS.has(body.voiceLang)
        ? body.voiceLang
        : 'telugu';
    const langInfo = ALLOWED_VOICE_LANGS.get(voiceLangKey)!;

    const voiceName =
      typeof body?.voiceName === 'string' && ALLOWED_VOICES.has(body.voiceName)
        ? body.voiceName
        : 'Charon';

    const svaraKey = typeof body?.svara === 'string' ? body.svara : 'udatta';
    const svaraHint = SVARA_STYLE_HINTS.get(svaraKey) ?? SVARA_STYLE_HINTS.get('udatta')!;

    const rateNum = typeof body?.rate === 'number' && Number.isFinite(body.rate) ? body.rate : 0.9;
    const paceHint =
      rateNum <= 0.78
        ? 'very slow teaching pace'
        : rateNum <= 0.95
        ? 'slow deliberate guru teaching pace'
        : rateNum <= 1.1
        ? 'moderate steady chanting pace'
        : 'flowing crisp chanting pace';

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    let interaction;
    try {
      interaction = await Promise.race([
        audioAi.interactions.create({
          model: 'gemini-3.8-flash-lite-tts',
          input: [
            {
              type: 'text',
              text,
              annotations: [
                {
                  type: 'speech_metadata',
                  style: `${langInfo.styleLabel}, ${paceHint}, ${svaraHint}. Chant only the exact words given with no extra commentary.`,
                },
              ],
            },
          ],
          response_format: { type: 'audio' },
          generation_config: {
            speech_config: [
              {
                language: langInfo.bcp47,
                voice: voiceName,
              },
            ],
          },
          store: false,
        }),
        new Promise<never>((_resolve, reject) => {
          controller.signal.addEventListener('abort', () => {
            reject(Object.assign(new Error('Studio Voice timed out due to rate limit. Please use Device Voice for uninterrupted chanting.'), { status: 429 }));
          });
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }

    const audio = interaction.output_audio;
    if (!audio?.data) {
      res.status(502).json({ error: 'Voice model returned no audio. Try again or switch to Device Voice.' });
      return;
    }

    res.json({
      audioBase64: audio.data,
      mimeType: audio.mime_type || 'audio/wav',
    });
  } catch (err) {
    const info = extractApiError(err);
    res.status(info.status).json({ error: info.message });
  }
});

async function startServer() {
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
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
