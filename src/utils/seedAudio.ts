import { computeWaveformPeaks } from './audioUtils';

interface MelodyNote {
  startSec: number;
  freq: number;
  durationSec: number;
  gain: number;
}

/**
 * Generates a warm, authentic meditative WAV audio blob (tanpura drone + gentle
 * Vedic harmonic phrase) so seeded slokas are immediately playable inside the
 * app offline without external URLs.
 */
export function synthesizeMeditativeWavBlob(
  rootFreq: number,
  durationSec: number,
  pattern: number[]
): { blob: Blob; peaks: number[]; durationSec: number } {
  const sampleRate = 22050;
  const totalSamples = Math.floor(sampleRate * durationSec);
  const floatData = new Float32Array(totalSamples);

  const notes: MelodyNote[] = [];
  const stepDur = durationSec / Math.max(pattern.length, 1);

  pattern.forEach((ratio, idx) => {
    notes.push({
      startSec: idx * stepDur + 0.15,
      freq: rootFreq * 2 * ratio,
      durationSec: Math.min(2.6, stepDur * 1.15),
      gain: 0.2,
    });
  });

  // Tanpura Sa - Pa - Sa(oct) base
  const droneVoices = [
    { freq: rootFreq, gain: 0.14, phaseOffset: 0.0 },
    { freq: rootFreq * 1.5, gain: 0.085, phaseOffset: 1.1 }, // Pa
    { freq: rootFreq * 2.0, gain: 0.06, phaseOffset: 2.3 }, // Upper Sa
    { freq: rootFreq * 0.5, gain: 0.07, phaseOffset: 0.6 }, // Lower Sa
  ];

  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate;

    // Gentle fade in / fade out envelope
    const fadeIn = Math.min(1, t / 0.8);
    const fadeOut = Math.min(1, (durationSec - t) / 1.2);
    const masterEnv = Math.max(0, Math.min(fadeIn, fadeOut));

    // Soft tanpura drone shimmer
    let sample = 0;
    for (let v = 0; v < droneVoices.length; v++) {
      const voice = droneVoices[v];
      const slowPulse = 0.72 + 0.28 * Math.sin(2 * Math.PI * (0.18 + v * 0.04) * t + voice.phaseOffset);
      sample +=
        voice.gain *
        slowPulse *
        (0.75 * Math.sin(2 * Math.PI * voice.freq * t + voice.phaseOffset) +
          0.2 * Math.sin(2 * Math.PI * voice.freq * 2 * t) +
          0.05 * Math.sin(2 * Math.PI * voice.freq * 3 * t));
    }

    // Gentle singing-bowl / melodic syllables
    for (let n = 0; n < notes.length; n++) {
      const note = notes[n];
      const dt = t - note.startSec;
      if (dt >= 0 && dt <= note.durationSec) {
        const attack = Math.min(1, dt / 0.08);
        const decay = Math.exp(-dt * 1.7);
        const env = attack * decay;
        sample +=
          note.gain *
          env *
          (0.8 * Math.sin(2 * Math.PI * note.freq * dt) +
            0.16 * Math.sin(2 * Math.PI * note.freq * 2.003 * dt) +
            0.04 * Math.sin(2 * Math.PI * note.freq * 3.01 * dt));
      }
    }

    floatData[i] = Math.max(-0.95, Math.min(0.95, sample * masterEnv));
  }

  const peaks = computeWaveformPeaks(floatData, 84);
  const wavBuffer = encodeMonoPcmWav(floatData, sampleRate);
  const blob = new Blob([wavBuffer], { type: 'audio/wav' });

  return { blob, peaks, durationSec };
}

function encodeMonoPcmWav(samples: Float32Array, sampleRate: number): ArrayBuffer {
  const numChannels = 1;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const dataSize = samples.length * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true); // bits per sample
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }

  return buffer;
}

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
}
