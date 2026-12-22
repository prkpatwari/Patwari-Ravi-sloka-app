import { clampNumber } from './audioUtils';

export type TrimMode = 'keep' | 'cut';

export interface TrimSelection {
  startSec: number;
  endSec: number;
}

export interface AudioProcessOptions {
  startSec: number;
  endSec: number;
  mode: TrimMode;
  gainDb: number;
  normalize: boolean;
  fadeInSec: number;
  fadeOutSec: number;
  mono: boolean;
  reverse: boolean;
}

export const MIN_SELECTION_SEC = 0.1;

/**
 * Formats seconds with two decimal places (e.g. "0:04.25" or "1:12.50")
 */
export function formatPreciseTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00.00';
  const mins = Math.floor(seconds / 60);
  const rem = seconds - mins * 60;
  const wholeSecs = Math.floor(rem);
  const hundredths = Math.round((rem - wholeSecs) * 100);
  const carry = hundredths === 100 ? 1 : 0;
  const finalSecs = wholeSecs + carry;
  const finalMins = mins + (finalSecs === 60 ? 1 : 0);
  const displaySecs = finalSecs % 60;
  const displayH = carry ? 0 : hundredths;
  return `${finalMins}:${String(displaySecs).padStart(2, '0')}.${String(displayH).padStart(2, '0')}`;
}

/**
 * Parses either plain seconds ("12.5") or mm:ss(.ms) ("1:05.25") or hh:mm:ss(.ms).
 * Returns null if input is invalid.
 */
export function parseTimeInput(raw: string): number | null {
  const cleaned = raw.trim();
  if (!cleaned) return null;

  if (/^\d+(\.\d+)?$/.test(cleaned)) {
    const val = Number(cleaned);
    return Number.isFinite(val) && val >= 0 ? val : null;
  }

  const parts = cleaned.split(':');
  if (parts.length < 2 || parts.length > 3) return null;
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => !Number.isFinite(n) || n < 0)) return null;

  if (parts.length === 2) {
    const [m, s] = nums;
    if (s >= 60) return null;
    return m * 60 + s;
  }

  const [h, m, s] = nums;
  if (m >= 60 || s >= 60) return null;
  return h * 3600 + m * 60 + s;
}

/**
 * Clamps start/end range safely within [0, duration] preserving minimum length.
 */
export function clampSelection(
  startSec: number,
  endSec: number,
  durationSec: number,
  anchor: 'start' | 'end' = 'start'
): TrimSelection {
  if (!Number.isFinite(durationSec) || durationSec <= 0) {
    return { startSec: 0, endSec: 0 };
  }
  const minGap = Math.min(MIN_SELECTION_SEC, durationSec);
  let s = clampNumber(startSec, 0, durationSec);
  let e = clampNumber(endSec, 0, durationSec);

  if (e - s < minGap) {
    if (anchor === 'start') {
      s = clampNumber(s, 0, Math.max(0, durationSec - minGap));
      e = Math.min(durationSec, s + minGap);
    } else {
      e = clampNumber(e, minGap, durationSec);
      s = Math.max(0, e - minGap);
    }
  }

  return {
    startSec: Number(s.toFixed(3)),
    endSec: Number(e.toFixed(3)),
  };
}

/**
 * Computes resulting output length in seconds for Keep vs Cut mode.
 */
export function computeOutputDuration(
  totalDurationSec: number,
  startSec: number,
  endSec: number,
  mode: TrimMode
): number {
  const safeTotal = Math.max(0, totalDurationSec);
  const clamped = clampSelection(startSec, endSec, safeTotal);
  const selLen = Math.max(0, clamped.endSec - clamped.startSec);
  return mode === 'keep' ? selLen : Math.max(0, safeTotal - selLen);
}

/**
 * Detects leading and trailing silence in mono sample array.
 */
export function detectSilenceBounds(
  samples: Float32Array,
  sampleRate: number,
  threshold = 0.015,
  paddingSec = 0.08
): TrimSelection {
  const totalSec = sampleRate > 0 ? samples.length / sampleRate : 0;
  if (samples.length === 0 || totalSec <= 0) return { startSec: 0, endSec: 0 };

  let firstLoud = -1;
  let lastLoud = -1;

  for (let i = 0; i < samples.length; i++) {
    if (Math.abs(samples[i]) >= threshold) {
      firstLoud = i;
      break;
    }
  }

  if (firstLoud === -1) {
    return { startSec: 0, endSec: Number(totalSec.toFixed(3)) };
  }

  for (let i = samples.length - 1; i >= firstLoud; i--) {
    if (Math.abs(samples[i]) >= threshold) {
      lastLoud = i;
      break;
    }
  }

  const startSec = Math.max(0, firstLoud / sampleRate - paddingSec);
  const endSec = Math.min(totalSec, (lastLoud + 1) / sampleRate + paddingSec);
  return clampSelection(startSec, endSec, totalSec);
}

/**
 * Applies Keep/Cut slicing, mono mixdown, reverse, gain/normalize, and linear fade in/out
 * onto raw channel Float32Arrays. Pure function (works in Node tests and Browser).
 */
export function processPcmChannels(
  inputChannels: Float32Array[],
  sampleRate: number,
  options: AudioProcessOptions
): Float32Array[] {
  if (inputChannels.length === 0 || sampleRate <= 0) return [new Float32Array(0)];
  const totalSamples = inputChannels[0].length;
  const totalSec = totalSamples / sampleRate;
  const clamped = clampSelection(options.startSec, options.endSec, totalSec);

  const startIdx = Math.floor(clampNumber(clamped.startSec * sampleRate, 0, totalSamples));
  const endIdx = Math.floor(clampNumber(clamped.endSec * sampleRate, startIdx, totalSamples));

  const sliceChannel = (src: Float32Array): Float32Array => {
    if (options.mode === 'keep') {
      return src.slice(startIdx, endIdx);
    }
    const leftLen = startIdx;
    const rightLen = Math.max(0, totalSamples - endIdx);
    const out = new Float32Array(leftLen + rightLen);
    if (leftLen > 0) out.set(src.subarray(0, leftLen), 0);
    if (rightLen > 0) out.set(src.subarray(endIdx, totalSamples), leftLen);
    return out;
  };

  let channels = inputChannels.map(sliceChannel);
  if (channels[0].length === 0) return channels;

  // Optional Mono downmix
  if (options.mono && channels.length > 1) {
    const len = channels[0].length;
    const monoOut = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      let sum = 0;
      for (let c = 0; c < channels.length; c++) sum += channels[c][i];
      monoOut[i] = sum / channels.length;
    }
    channels = [monoOut];
  }

  // Optional Reverse
  if (options.reverse) {
    channels = channels.map((ch) => {
      const rev = new Float32Array(ch.length);
      for (let i = 0; i < ch.length; i++) rev[i] = ch[ch.length - 1 - i];
      return rev;
    });
  }

  // Linear gain from dB
  let gainFactor = Math.pow(10, clampNumber(options.gainDb, -24, 24) / 20);

  // Auto-normalize to -1 dB peak (~0.891)
  if (options.normalize) {
    let peak = 0;
    for (const ch of channels) {
      for (let i = 0; i < ch.length; i++) {
        const a = Math.abs(ch[i]);
        if (a > peak) peak = a;
      }
    }
    if (peak > 0.0001) {
      const targetPeak = 0.891;
      gainFactor = targetPeak / peak;
    }
  }

  const outLen = channels[0].length;
  const fadeInSamples = Math.min(Math.floor(Math.max(0, options.fadeInSec) * sampleRate), Math.floor(outLen / 2));
  const fadeOutSamples = Math.min(Math.floor(Math.max(0, options.fadeOutSec) * sampleRate), Math.floor(outLen / 2));

  for (const ch of channels) {
    for (let i = 0; i < ch.length; i++) {
      let env = 1;
      if (fadeInSamples > 0 && i < fadeInSamples) {
        env *= i / fadeInSamples;
      }
      if (fadeOutSamples > 0 && i >= outLen - fadeOutSamples) {
        env *= (outLen - 1 - i) / Math.max(1, fadeOutSamples - 1);
      }
      ch[i] = clampNumber(ch[i] * gainFactor * env, -1, 1);
    }
  }

  return channels;
}

/**
 * Encodes one or two Float32Array channels into a standard 16-bit PCM WAV Blob.
 */
export function encodeChannelsToWavArrayBuffer(
  channels: Float32Array[],
  sampleRate: number
): ArrayBuffer {
  const numChannels = Math.max(1, Math.min(2, channels.length));
  const frameCount = channels[0]?.length ?? 0;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const dataSize = frameCount * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < frameCount; i++) {
    for (let c = 0; c < numChannels; c++) {
      const s = clampNumber(channels[c][i] ?? 0, -1, 1);
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      offset += 2;
    }
  }

  return buffer;
}

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
}

export function buildTrimmedFilename(originalName: string, mode: TrimMode): string {
  const dot = originalName.lastIndexOf('.');
  const base = (dot > 0 ? originalName.slice(0, dot) : originalName)
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'sloka';
  return `${base}_${mode === 'keep' ? 'trimmed' : 'cut'}.wav`;
}

/**
 * Formats seconds as compact m:ss for clip titles (e.g. "0:04", "1:12").
 */
export function formatShortRangeStamp(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const totalSec = Math.round(seconds);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

/**
 * Generates a readable title for a trimmed A–B loop copy while keeping the original title intact.
 */
export function makeLoopClipTitle(baseTitle: string, startSec: number, endSec: number): string {
  const cleaned = baseTitle.trim() || 'Sloka';
  const safeStart = Math.max(0, Number.isFinite(startSec) ? startSec : 0);
  const safeEnd = Math.max(safeStart, Number.isFinite(endSec) ? endSec : safeStart);
  return `${cleaned} (Loop ${formatShortRangeStamp(safeStart)}–${formatShortRangeStamp(safeEnd)})`;
}

/**
 * Builds a filesystem-safe WAV filename for a trimmed A–B loop portion.
 */
export function buildLoopClipFilename(baseTitle: string, startSec: number, endSec: number): string {
  const stem = baseTitle
    .trim()
    .replace(/\.[a-z0-9]{2,5}$/i, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'sloka';
  const s = Math.max(0, Math.round(Number.isFinite(startSec) ? startSec : 0));
  const e = Math.max(s, Math.round(Number.isFinite(endSec) ? endSec : s));
  return `${stem}_loop_${s}s-${e}s.wav`;
}

