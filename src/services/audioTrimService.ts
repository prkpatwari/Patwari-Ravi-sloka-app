import { getAudioBlob } from './storageDb';
import {
  buildLoopClipFilename,
  clampSelection,
  encodeChannelsToWavArrayBuffer,
  processPcmChannels,
} from '../utils/audioLabUtils';

export interface TrimLoopResult {
  file: File;
  blob: Blob;
  fileName: string;
  startSec: number;
  endSec: number;
  durationSec: number;
}

/**
 * Reads an audio file from IndexedDB without modifying it, trims [startSec, endSec],
 * applies optional gentle fade-in/out to prevent clicks on repeat playback, and
 * encodes the resulting clip as a standard 16-bit PCM WAV File.
 */
export async function trimStoredAudioRangeToWav(input: {
  audioId: string;
  baseTitle: string;
  startSec: number;
  endSec: number;
  smoothFades: boolean;
}): Promise<TrimLoopResult> {
  const rec = await getAudioBlob(input.audioId);
  if (!rec?.blob) {
    throw new Error('Original audio file is not available offline. Restore it first and retry.');
  }

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    throw new Error('Your browser does not support Web Audio trimming.');
  }

  const rawBuffer = await rec.blob.arrayBuffer();
  const ctx = new AudioCtx();
  let decoded: AudioBuffer;
  try {
    decoded = await ctx.decodeAudioData(rawBuffer.slice(0));
  } finally {
    await ctx.close().catch(() => {});
  }

  const clamped = clampSelection(input.startSec, input.endSec, decoded.duration, 'start');
  const channels: Float32Array[] = [];
  for (let c = 0; c < decoded.numberOfChannels; c++) {
    channels.push(decoded.getChannelData(c));
  }

  const durationSec = Math.max(0, clamped.endSec - clamped.startSec);
  const fadeSec = input.smoothFades ? Math.min(0.15, durationSec * 0.15) : 0;

  const processed = processPcmChannels(channels, decoded.sampleRate, {
    startSec: clamped.startSec,
    endSec: clamped.endSec,
    mode: 'keep',
    gainDb: 0,
    normalize: false,
    fadeInSec: fadeSec,
    fadeOutSec: fadeSec,
    mono: false,
    reverse: false,
  });

  if (!processed[0] || processed[0].length === 0) {
    throw new Error('Selected audio portion is too short to trim. Pick a wider A–B range.');
  }

  const wavBuf = encodeChannelsToWavArrayBuffer(processed, decoded.sampleRate);
  const blob = new Blob([wavBuf], { type: 'audio/wav' });
  const fileName = buildLoopClipFilename(input.baseTitle, clamped.startSec, clamped.endSec);
  const file = new File([blob], fileName, { type: 'audio/wav' });

  return {
    file,
    blob,
    fileName,
    startSec: clamped.startSec,
    endSec: clamped.endSec,
    durationSec: processed[0].length / decoded.sampleRate,
  };
}
