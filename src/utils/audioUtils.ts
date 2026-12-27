import type {
  DefaultSlokaCategory,
  DroneKey,
  EqPresetKey,
  FadeDurationSec,
  LearningStatus,
  LoopMode,
  SlokaEntry,
  SleepTimerMode,
  SortOption,
  SoundSettings,
} from '../types/sloka';

export const SUPPORTED_AUDIO_EXTENSIONS = [
  'mp3',
  'wav',
  'm4a',
  'aac',
  'ogg',
  'flac',
  'webm',
  'opus',
] as const;

export const MAX_AUDIO_FILE_BYTES = 200 * 1024 * 1024; // 200 MB per file

export const DEFAULT_CATEGORIES: DefaultSlokaCategory[] = [
  'Devi',
  'Shiva',
  'Vishnu',
  'Daily Chants',
  'Stotram',
  'Ashtakam',
  'Suprabhatam',
  'Bhagavad Gita',
  'Mantras',
];

export const LEARNING_STATUSES: LearningStatus[] = [
  'New',
  'Practicing',
  'Memorized',
];

export const EQ_BANDS = [
  { freq: 60, label: '60 Hz', name: 'Bass' },
  { freq: 230, label: '230 Hz', name: 'Warmth' },
  { freq: 910, label: '910 Hz', name: 'Chant Body' },
  { freq: 3600, label: '3.6 kHz', name: 'Clarity' },
  { freq: 14000, label: '14 kHz', name: 'Presence' },
] as const;

export const EQ_PRESETS: Record<
  EqPresetKey,
  { label: string; description: string; gains: [number, number, number, number, number] }
> = {
  flat: {
    label: 'Flat / Original',
    description: 'Neutral untouched playback',
    gains: [0, 0, 0, 0, 0],
  },
  'vocal-clarity': {
    label: 'Vocal Clarity',
    description: 'Lifts mids & presence for Sanskrit/Telugu diction',
    gains: [-2, 1, 3, 4.5, 2],
  },
  'warm-resonance': {
    label: 'Warm Resonance',
    description: 'Gentle low-mid warmth for devotional depth',
    gains: [2, 3.5, 1.5, -1, -2],
  },
  'bass-boost': {
    label: 'Bass Boost',
    description: 'Fuller low frequencies for bells & drone',
    gains: [6, 3.5, 0, 0.5, 1],
  },
  'soft-night': {
    label: 'Soft Night Mode',
    description: 'Tames harsh highs for quiet night chanting',
    gains: [1, 1.5, 0, -4, -6],
  },
};

export const DRONE_FREQUENCIES: Record<Exclude<DroneKey, 'off'>, number> = {
  C: 130.81,
  'C#': 138.59,
  D: 146.83,
  'D#': 155.56,
  E: 164.81,
  F: 174.61,
  'F#': 185.0,
  G: 196.0,
  'G#': 207.65,
  A: 220.0,
  'A#': 233.08,
  B: 246.94,
};

export const DRONE_KEYS: DroneKey[] = [
  'off',
  'C',
  'C#',
  'D',
  'D#',
  'E',
  'F',
  'F#',
  'G',
  'G#',
  'A',
  'A#',
  'B',
];

export const SPEED_OPTIONS = [0.5, 0.75, 0.85, 1.0, 1.15, 1.25, 1.5, 2.0] as const;

export const JAPA_TARGETS = [
  { value: 1, label: '1×' },
  { value: 3, label: '3×' },
  { value: 5, label: '5×' },
  { value: 10, label: '10×' },
  { value: 11, label: '11×' },
  { value: 20, label: '20×' },
  { value: 21, label: '21×' },
  { value: 30, label: '30×' },
  { value: 108, label: '108×' },
  { value: -1, label: 'Infinite' },
] as const;

export const FADE_OPTIONS: Array<{ value: FadeDurationSec; label: string }> = [
  { value: 0, label: '0s' },
  { value: 0.5, label: '0.5s' },
  { value: 1, label: '1s' },
  { value: 2, label: '2s' },
];

export const SLEEP_TIMER_OPTIONS: Array<{ value: SleepTimerMode; label: string }> = [
  { value: 'off', label: 'Off' },
  { value: '5', label: '5 min' },
  { value: '10', label: '10 min' },
  { value: '15', label: '15 min' },
  { value: '30', label: '30 min' },
  { value: '60', label: '60 min' },
  { value: 'end', label: 'End of track' },
];

export const DEFAULT_SOUND_SETTINGS: SoundSettings = {
  volume: 0.9,
  muted: false,
  playbackRate: 1.0,
  balance: 0,
  mono: false,
  eqGains: [0, 0, 0, 0, 0],
  eqPreset: 'flat',
  normalizer: true,
  fadeSec: 0.5,
  droneKey: 'off',
  droneVolume: 0.2,
  loopMode: 'off',
  shuffle: false,
  autoPlayNext: true,
  japaTarget: 1,
  bellOnComplete: true,
  sleepMode: 'off',
};

export function clampNumber(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export function getFileExtension(filename: string): string {
  const idx = filename.lastIndexOf('.');
  if (idx === -1 || idx === filename.length - 1) return '';
  return filename.slice(idx + 1).toLowerCase();
}

export function isSupportedAudioFile(file: { name: string; type?: string }): boolean {
  const ext = getFileExtension(file.name);
  if (ext && (SUPPORTED_AUDIO_EXTENSIONS as readonly string[]).includes(ext)) {
    return true;
  }
  if (file.type && file.type.startsWith('audio/')) {
    return true;
  }
  return false;
}

export function getAudioFormatLabel(filename: string, mimeType?: string): string {
  const ext = getFileExtension(filename);
  if (ext) return ext.toUpperCase();
  if (mimeType && mimeType.includes('/')) {
    const sub = mimeType.split('/')[1].split(';')[0].replace(/^x-/, '');
    if (sub === 'mpeg') return 'MP3';
    if (sub === 'mp4') return 'M4A';
    return sub.toUpperCase();
  }
  return 'AUDIO';
}

export function cleanTitleFromFilename(filename: string): string {
  const lastDot = filename.lastIndexOf('.');
  const withoutExt = lastDot >= 0 ? filename.slice(0, lastDot) : filename;
  const spaced = withoutExt
    .replace(/[_-]+/g, ' ')
    .replace(/^\s*\d{1,3}[\s.)\-]+/, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!spaced) return 'Untitled Sloka';

  return spaced
    .split(' ')
    .map((word) => {
      if (word.length <= 2 && /^[A-Z]+$/.test(word)) return word;
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    })
    .join(' ');
}

export function validateTitle(rawTitle: string): { valid: boolean; cleaned: string; error?: string } {
  const cleaned = rawTitle.replace(/\s+/g, ' ').trim();
  if (!cleaned) {
    return { valid: false, cleaned: '', error: 'Title cannot be empty.' };
  }
  if (cleaned.length > 120) {
    return { valid: false, cleaned, error: 'Title must be 120 characters or fewer.' };
  }
  return { valid: true, cleaned };
}

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const whole = Math.floor(seconds);
  const h = Math.floor(whole / 3600);
  const m = Math.floor((whole % 3600) / 60);
  const s = whole % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(kb >= 100 ? 0 : 1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(mb >= 100 ? 0 : 1)} MB`;
  const gb = mb / 1024;
  return `${gb.toFixed(2)} GB`;
}

export function computeWaveformPeaks(samples: Float32Array, barCount = 72): number[] {
  if (samples.length === 0 || barCount <= 0) {
    return Array.from({ length: Math.max(0, barCount) }, () => 0.25);
  }
  const blockSize = Math.max(1, Math.floor(samples.length / barCount));
  const rawPeaks: number[] = [];
  let maxPeak = 0;

  for (let i = 0; i < barCount; i++) {
    const start = i * blockSize;
    const end = i === barCount - 1 ? samples.length : Math.min(samples.length, start + blockSize);
    let peak = 0;
    for (let j = start; j < end; j++) {
      const v = Math.abs(samples[j]);
      if (v > peak) peak = v;
    }
    rawPeaks.push(peak);
    if (peak > maxPeak) maxPeak = peak;
  }

  if (maxPeak === 0) return rawPeaks.map(() => 0.14);
  return rawPeaks.map((p) => clampNumber(Number((p / maxPeak).toFixed(3)), 0.1, 1));
}

export function generateFallbackPeaks(seedString: string, barCount = 72): number[] {
  let hash = 2166136261;
  for (let i = 0; i < seedString.length; i++) {
    hash ^= seedString.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const peaks: number[] = [];
  for (let i = 0; i < barCount; i++) {
    hash ^= hash << 13;
    hash ^= hash >>> 17;
    hash ^= hash << 5;
    const noise = ((hash >>> 0) % 1000) / 1000;
    const envelope = 0.4 + 0.45 * Math.sin((i / barCount) * Math.PI);
    const cadence = 0.72 + 0.28 * Math.sin(i * 0.55);
    peaks.push(clampNumber(Number((envelope * cadence * (0.55 + noise * 0.55)).toFixed(3)), 0.14, 0.96));
  }
  return peaks;
}

export function filterAndSortSlokas(
  slokas: SlokaEntry[],
  options: {
    query: string;
    category: string; // 'All' | 'Favorites' | SlokaCategory
    sortBy: SortOption;
    durationsByAudioId: Record<string, number>;
    fileNamesByAudioId: Record<string, string>;
  }
): SlokaEntry[] {
  const q = options.query.trim().toLowerCase();

  const filtered = slokas.filter((item) => {
    if (options.category === 'Favorites') {
      if (!item.favorite) return false;
    } else if (options.category !== 'All' && item.category !== options.category) {
      return false;
    }
    if (!q) return true;
    const fileName = item.audioId ? (options.fileNamesByAudioId[item.audioId] ?? '') : '';
    return (
      item.title.toLowerCase().includes(q) ||
      item.category.toLowerCase().includes(q) ||
      item.telugu.toLowerCase().includes(q) ||
      item.sanskrit.toLowerCase().includes(q) ||
      item.transliteration.toLowerCase().includes(q) ||
      item.meaning.toLowerCase().includes(q) ||
      item.notes.toLowerCase().includes(q) ||
      item.tags.some((t) => t.toLowerCase().includes(q)) ||
      fileName.toLowerCase().includes(q)
    );
  });

  const isSpecificCategory = options.category !== 'All' && options.category !== 'Favorites';
  const sorted = [...filtered];
  sorted.sort((a, b) => {
    switch (options.sortBy) {
      case 'sequence': {
        if (isSpecificCategory) {
          const oa = typeof a.categoryOrder === 'number' && Number.isFinite(a.categoryOrder) ? a.categoryOrder : a.queueOrder;
          const ob = typeof b.categoryOrder === 'number' && Number.isFinite(b.categoryOrder) ? b.categoryOrder : b.queueOrder;
          return oa - ob || a.createdAt - b.createdAt;
        }
        return a.queueOrder - b.queueOrder || a.createdAt - b.createdAt;
      }
      case 'title-asc':
        return a.title.localeCompare(b.title);
      case 'recent':
        return b.createdAt - a.createdAt;
      case 'played-desc':
        return b.playCount - a.playCount || a.title.localeCompare(b.title);
      case 'duration-desc': {
        const da = a.audioId ? (options.durationsByAudioId[a.audioId] ?? 0) : 0;
        const db = b.audioId ? (options.durationsByAudioId[b.audioId] ?? 0) : 0;
        return db - da || a.title.localeCompare(b.title);
      }
      default:
        return a.queueOrder - b.queueOrder || b.createdAt - a.createdAt;
    }
  });

  return sorted;
}

export function moveItemInArray<T>(list: T[], fromIndex: number, toIndex: number): T[] {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= list.length ||
    toIndex >= list.length
  ) {
    return list;
  }
  const next = [...list];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

export function getNextSequenceIndex(
  currentIndex: number,
  length: number,
  direction: 1 | -1,
  loopMode: LoopMode,
  shuffle: boolean,
  stopAtEnd = false,
  randomValue = Math.random()
): number {
  if (length <= 0) return -1;
  if (length === 1) {
    if (stopAtEnd && loopMode !== 'all') return -1;
    return 0;
  }

  // Current track is outside the active category tab: enter the sequence at start or end
  if (currentIndex < 0 || currentIndex >= length) {
    return direction === 1 ? 0 : length - 1;
  }

  if (shuffle) {
    const offset = 1 + Math.floor(clampNumber(randomValue, 0, 0.9999) * (length - 1));
    return (currentIndex + offset) % length;
  }

  const next = currentIndex + direction;
  if (next >= length) {
    if (stopAtEnd && loopMode !== 'all') return -1;
    return 0;
  }
  if (next < 0) return length - 1;
  return next;
}

export function getNextQueueIndex(
  currentIndex: number,
  length: number,
  direction: 1 | -1,
  loopMode: LoopMode,
  shuffle: boolean,
  randomValue = Math.random()
): number {
  return getNextSequenceIndex(currentIndex, length, direction, loopMode, shuffle, false, randomValue);
}

export function detectMatchingEqPreset(
  gains: [number, number, number, number, number]
): EqPresetKey | 'custom' {
  for (const [key, preset] of Object.entries(EQ_PRESETS) as Array<
    [EqPresetKey, { gains: [number, number, number, number, number] }]
  >) {
    if (preset.gains.every((val, idx) => Math.abs(val - gains[idx]) < 0.05)) {
      return key;
    }
  }
  return 'custom';
}
