export type TtsLanguageChoice = 'auto' | 'te-IN' | 'hi-IN' | 'en-IN';

export type TtsStylePreset = 'chant' | 'narration' | 'learning';

export const TTS_STYLE_PROMPTS: Record<
  TtsStylePreset,
  { label: string; prompt: string }
> = {
  chant: {
    label: 'Devotional Chanting',
    prompt:
      'Calm, reverent, clear single-voice devotional chanting cadence with steady rhythm and crisp pronunciation',
  },
  narration: {
    label: 'Clear Narration',
    prompt:
      'Warm, natural, clear single-voice storytelling narration with gentle pauses at punctuation and easy-to-follow pacing',
  },
  learning: {
    label: 'Slow Learning',
    prompt:
      'Slow, deliberate, crystal-clear single-voice teaching pronunciation with slightly longer pauses between phrases for easy memorization',
  },
};

export function detectTtsLanguage(text: string): 'te-IN' | 'hi-IN' | 'en-IN' {
  const sample = text.slice(0, 4000);
  const teluguCount = (sample.match(/[\u0C00-\u0C7F]/g) || []).length;
  const devaCount = (sample.match(/[\u0900-\u097F]/g) || []).length;
  const latinCount = (sample.match(/[A-Za-z]/g) || []).length;

  if (teluguCount > 0 && teluguCount >= devaCount && teluguCount >= latinCount * 0.25) {
    return 'te-IN';
  }
  if (devaCount > 0 && devaCount >= teluguCount && devaCount >= latinCount * 0.25) {
    return 'hi-IN';
  }
  return 'en-IN';
}

export function resolveTtsLanguage(
  text: string,
  choice: TtsLanguageChoice
): 'te-IN' | 'hi-IN' | 'en-IN' {
  if (choice === 'auto') return detectTtsLanguage(text);
  return choice;
}

/**
 * Splits long text into natural TTS chunks under maxChars (server limit is 1500),
 * breaking cleanly on paragraphs, lines, sentence punctuation, or whitespace.
 */
export function splitTextIntoTtsChunks(rawText: string, maxChars = 900): string[] {
  const normalized = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!normalized) return [];

  const safeMax = Math.max(120, Math.min(1300, Math.floor(maxChars)));
  const paragraphs = normalized
    .split(/\n{2,}/)
    .map((p) => p.replace(/[ \t]+/g, ' ').trim())
    .filter((p) => p.length > 0);

  const chunks: string[] = [];
  let current = '';

  const pushCurrent = () => {
    const trimmed = current.trim();
    if (trimmed) chunks.push(trimmed);
    current = '';
  };

  const splitOversizedPiece = (piece: string) => {
    let cursor = 0;
    while (cursor < piece.length) {
      let end = Math.min(piece.length, cursor + safeMax);
      if (end < piece.length) {
        const windowText = piece.slice(cursor, end);
        const candidates = [
          windowText.lastIndexOf('॥'),
          windowText.lastIndexOf('।'),
          windowText.lastIndexOf('. '),
          windowText.lastIndexOf('! '),
          windowText.lastIndexOf('? '),
          windowText.lastIndexOf('\n'),
          windowText.lastIndexOf('; '),
          windowText.lastIndexOf(', '),
          windowText.lastIndexOf(' '),
        ];
        const bestRel = Math.max(...candidates);
        if (bestRel > Math.floor(safeMax * 0.35)) {
          end = cursor + bestRel + 1;
        }
      }
      const part = piece.slice(cursor, end).trim();
      if (part) chunks.push(part);
      cursor = end;
    }
  };

  for (const para of paragraphs) {
    if (para.length > safeMax) {
      pushCurrent();
      splitOversizedPiece(para);
      continue;
    }
    if (!current) {
      current = para;
      continue;
    }
    if (current.length + 2 + para.length <= safeMax) {
      current = `${current}\n\n${para}`;
    } else {
      pushCurrent();
      current = para;
    }
  }

  pushCurrent();
  return chunks;
}

export function sanitizeAudioDownloadName(rawTitle: string): string {
  const cleaned = rawTitle
    .replace(/\.[^.]+$/, '')
    .replace(/[<>:"/\\|?*\x00-\x1F]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return `${cleaned || 'text-to-audio'}.wav`;
}

export function estimateAudioDurationSec(
  text: string,
  style: TtsStylePreset = 'narration'
): number {
  const words = text
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 0).length;
  if (words === 0) return 0;
  const wordsPerMinute =
    style === 'learning' ? 85 : style === 'chant' ? 95 : 125;
  return Math.max(1, Math.round((words / wordsPerMinute) * 60));
}

interface ParsedWav {
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
  pcmData: Uint8Array;
}

function parseWavBuffer(bytes: Uint8Array): ParsedWav {
  if (bytes.byteLength < 44) {
    throw new Error('Invalid WAV audio data (too short).');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (offset: number) =>
    String.fromCharCode(
      view.getUint8(offset),
      view.getUint8(offset + 1),
      view.getUint8(offset + 2),
      view.getUint8(offset + 3)
    );

  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') {
    throw new Error('Unsupported audio stream format (expected RIFF/WAVE).');
  }

  let sampleRate = 24000;
  let channels = 1;
  let bitsPerSample = 16;
  let foundFmt = false;
  let pcmData: Uint8Array | null = null;

  let offset = 12;
  while (offset + 8 <= bytes.byteLength) {
    const chunkId = tag(offset);
    const chunkSize = view.getUint32(offset + 4, true);
    const dataStart = offset + 8;
    const dataEnd = Math.min(bytes.byteLength, dataStart + chunkSize);

    if (chunkId === 'fmt ' && chunkSize >= 16 && dataEnd <= bytes.byteLength) {
      channels = view.getUint16(dataStart + 2, true);
      sampleRate = view.getUint32(dataStart + 4, true);
      bitsPerSample = view.getUint16(dataStart + 14, true);
      foundFmt = true;
    } else if (chunkId === 'data') {
      pcmData = bytes.subarray(dataStart, dataEnd);
    }

    // Ignore trailing metadata chunks like C2PA/LIST so no static is played
    offset = dataStart + chunkSize + (chunkSize % 2);
  }

  if (!foundFmt || !pcmData) {
    throw new Error('Could not locate PCM audio data inside WAV chunk.');
  }

  return { sampleRate, channels, bitsPerSample, pcmData };
}

/**
 * Stitches multiple RIFF/WAVE PCM buffers into one clean, metadata-free WAV file
 * with an optional silence pause between chunks.
 */
export function concatWavBuffers(
  wavBuffers: Uint8Array[],
  gapMs = 300
): Uint8Array {
  if (wavBuffers.length === 0) {
    throw new Error('No audio chunks to combine.');
  }

  const parsed = wavBuffers.map(parseWavBuffer);
  const { sampleRate, channels, bitsPerSample } = parsed[0];
  const bytesPerSample = Math.max(1, bitsPerSample / 8);
  const blockAlign = channels * bytesPerSample;
  const byteRate = sampleRate * blockAlign;

  const gapSamples = Math.max(0, Math.round((sampleRate * gapMs) / 1000));
  const gapBytes = gapSamples * blockAlign;

  let totalDataBytes = 0;
  for (let i = 0; i < parsed.length; i++) {
    totalDataBytes += parsed[i].pcmData.byteLength;
    if (i < parsed.length - 1) totalDataBytes += gapBytes;
  }

  const out = new Uint8Array(44 + totalDataBytes);
  const view = new DataView(out.buffer);
  const writeTag = (offset: number, str: string) => {
    for (let i = 0; i < 4; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };

  // RIFF header
  writeTag(0, 'RIFF');
  view.setUint32(4, 36 + totalDataBytes, true);
  writeTag(8, 'WAVE');

  // fmt sub-chunk
  writeTag(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);

  // data sub-chunk
  writeTag(36, 'data');
  view.setUint32(40, totalDataBytes, true);

  let writeOffset = 44;
  for (let i = 0; i < parsed.length; i++) {
    const pcm = parsed[i].pcmData;
    out.set(pcm, writeOffset);
    writeOffset += pcm.byteLength;
    if (i < parsed.length - 1 && gapBytes > 0) {
      // Uint8Array is zero-initialized, so advancing creates pure silence
      writeOffset += gapBytes;
    }
  }

  return out;
}

export interface PcmSegment {
  samples: Float32Array;
  sampleRate: number;
}

function resampleMonoLinear(
  input: Float32Array,
  fromRate: number,
  toRate: number
): Float32Array {
  if (fromRate === toRate || input.length === 0) return input;
  const ratio = fromRate / toRate;
  const outLength = Math.max(1, Math.round(input.length / ratio));
  const out = new Float32Array(outLength);
  for (let i = 0; i < outLength; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const s0 = input[idx] ?? 0;
    const s1 = input[Math.min(idx + 1, input.length - 1)] ?? s0;
    out[i] = s0 + (s1 - s0) * frac;
  }
  return out;
}

/**
 * Encodes one or more mono Float32 PCM segments into a single clean,
 * metadata-free 16-bit little-endian RIFF/WAVE (.wav) file with a silence gap.
 */
export function encodePcm16MonoWav(
  segments: PcmSegment[],
  targetSampleRate = 24000,
  gapMs = 220
): Uint8Array {
  if (segments.length === 0) {
    throw new Error('No audio segments to encode as WAV.');
  }
  const safeRate = Math.max(8000, Math.min(96000, Math.round(targetSampleRate)));
  const resampled = segments.map((seg) =>
    resampleMonoLinear(seg.samples, seg.sampleRate, safeRate)
  );
  const gapSamples = Math.max(0, Math.round((safeRate * gapMs) / 1000));

  let totalSamples = 0;
  for (let i = 0; i < resampled.length; i++) {
    totalSamples += resampled[i].length;
    if (i < resampled.length - 1) totalSamples += gapSamples;
  }

  const totalDataBytes = totalSamples * 2;
  const out = new Uint8Array(44 + totalDataBytes);
  const view = new DataView(out.buffer);
  const writeTag = (offset: number, str: string) => {
    for (let i = 0; i < 4; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };

  writeTag(0, 'RIFF');
  view.setUint32(4, 36 + totalDataBytes, true);
  writeTag(8, 'WAVE');

  writeTag(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, safeRate, true);
  view.setUint32(28, safeRate * 2, true); // byteRate
  view.setUint16(32, 2, true); // blockAlign
  view.setUint16(34, 16, true); // bitsPerSample

  writeTag(36, 'data');
  view.setUint32(40, totalDataBytes, true);

  let sampleOffset = 0;
  for (let i = 0; i < resampled.length; i++) {
    const chunk = resampled[i];
    for (let j = 0; j < chunk.length; j++) {
      const clamped = Math.max(-1, Math.min(1, chunk[j]));
      const int16 = clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);
      view.setInt16(44 + sampleOffset * 2, int16, true);
      sampleOffset += 1;
    }
    if (i < resampled.length - 1 && gapSamples > 0) {
      // Uint8Array is zero-initialized, producing pure silence
      sampleOffset += gapSamples;
    }
  }

  return out;
}

/**
 * Strips decorative chant delimiters (|, ||, ॥, ।) into clean speech text
 * while keeping Telugu/Sanskrit characters intact.
 */
export function prepareTextForTeluguSpeech(rawText: string): string {
  return rawText
    .replace(/[|‖]+/g, ' ')
    .replace(/[।॥]+/g, '. ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * Splits a string safely into chunks <= maxChars for endpoints with strict query limits.
 */
export function splitForGoogleTts(rawText: string, maxChars = 170): string[] {
  const cleaned = prepareTextForTeluguSpeech(rawText);
  if (!cleaned) return [];
  const safeMax = Math.max(40, Math.min(190, Math.floor(maxChars)));
  const out: string[] = [];
  let cursor = 0;
  while (cursor < cleaned.length) {
    let end = Math.min(cleaned.length, cursor + safeMax);
    if (end < cleaned.length) {
      const slice = cleaned.slice(cursor, end);
      const breakAt = Math.max(
        slice.lastIndexOf('. '),
        slice.lastIndexOf(', '),
        slice.lastIndexOf('; '),
        slice.lastIndexOf(' ')
      );
      if (breakAt > Math.floor(safeMax * 0.35)) {
        end = cursor + breakAt + 1;
      }
    }
    const piece = cleaned.slice(cursor, end).trim();
    if (piece) out.push(piece);
    cursor = end;
  }
  return out;
}

/**
 * Splits Telugu, Sanskrit, or English text into readable sentences for the
 * Telugu Reader sentence-by-sentence display and playback progress tracker.
 * Handles newlines, vertical bar/pipe chant delimiters (|, ||), dandas (।, ॥),
 * and standard punctuation (. ! ?), and wraps very long runs cleanly.
 */
export function splitTextIntoSentences(rawText: string): string[] {
  const normalized = rawText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .trim();
  if (!normalized) return [];

  // Break on newlines or vertical bar/pipe separators commonly found in Telugu/Sanskrit stotram texts
  const blocks = normalized
    .split(/\n+|\s*[|‖]+\s*/)
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .filter((line) => line.length > 0);

  const sentences: string[] = [];
  const MAX_SENTENCE_CHARS = 240;

  const pushWrapped = (piece: string) => {
    const trimmed = piece.trim();
    if (!trimmed) return;
    if (trimmed.length <= MAX_SENTENCE_CHARS) {
      sentences.push(trimmed);
      return;
    }
    let cursor = 0;
    while (cursor < trimmed.length) {
      let end = Math.min(trimmed.length, cursor + MAX_SENTENCE_CHARS);
      if (end < trimmed.length) {
        const win = trimmed.slice(cursor, end);
        const breakAt = Math.max(
          win.lastIndexOf(', '),
          win.lastIndexOf('; '),
          win.lastIndexOf(' ')
        );
        if (breakAt > Math.floor(MAX_SENTENCE_CHARS * 0.4)) {
          end = cursor + breakAt + 1;
        }
      }
      const chunk = trimmed.slice(cursor, end).trim();
      if (chunk) sentences.push(chunk);
      cursor = end;
    }
  };

  for (const block of blocks) {
    // Split on sentence-ending punctuation (. ! ? । ॥) while preserving the punctuation mark
    const parts = block.match(/[^.!?।॥]+(?:[.!?।॥]+|$)/g);
    if (!parts) {
      pushWrapped(block);
      continue;
    }
    for (const rawPart of parts) {
      const cleaned = rawPart.trim();
      if (!cleaned) continue;
      // Keep very short punctuation fragments glued to the previous sentence
      if (cleaned.length <= 2 && /^[\)\]"'”’.,!?।॥]+$/.test(cleaned) && sentences.length > 0) {
        sentences[sentences.length - 1] = `${sentences[sentences.length - 1]}${cleaned}`;
      } else {
        pushWrapped(cleaned);
      }
    }
  }

  return sentences;
}

/**
 * Picks a single deterministic Telugu (te-IN) browser voice if available.
 * Returns null if the browser has no local Telugu voice installed.
 */
export function pickSingleTeluguVoice<T extends { lang: string; name: string }>(
  voices: readonly T[]
): T | null {
  if (!voices || voices.length === 0) return null;
  const exact = voices.filter((v) => v.lang.toLowerCase() === 'te-in');
  if (exact.length > 0) {
    return exact.find((v) => /google|natural|neural|microsoft/i.test(v.name)) ?? exact[0];
  }
  const prefix = voices.filter((v) => v.lang.toLowerCase().startsWith('te'));
  if (prefix.length > 0) {
    return prefix.find((v) => /google|natural|neural|microsoft/i.test(v.name)) ?? prefix[0];
  }
  return null;
}

