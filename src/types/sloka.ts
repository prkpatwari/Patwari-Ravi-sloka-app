export type DefaultSlokaCategory =
  | 'Devi'
  | 'Shiva'
  | 'Vishnu'
  | 'Daily Chants'
  | 'Stotram'
  | 'Ashtakam'
  | 'Suprabhatam'
  | 'Bhagavad Gita'
  | 'Mantras';

export type SlokaCategory = DefaultSlokaCategory | (string & {});

export type LearningStatus = 'New' | 'Practicing' | 'Memorized';

export type LoopMode = 'off' | 'all' | 'one';

export type AppTab = 'library' | 'learn' | 'vedic' | 'text-to-audio';

export type SortOption = 'sequence' | 'recent' | 'title-asc' | 'played-desc' | 'duration-desc';

export type SleepTimerMode = 'off' | '5' | '10' | '15' | '30' | '60' | 'end';

export type FadeDurationSec = 0 | 0.5 | 1 | 2;

export type EqPresetKey =
  | 'flat'
  | 'vocal-clarity'
  | 'warm-resonance'
  | 'bass-boost'
  | 'soft-night';

export type DroneKey =
  | 'off'
  | 'C'
  | 'C#'
  | 'D'
  | 'D#'
  | 'E'
  | 'F'
  | 'F#'
  | 'G'
  | 'G#'
  | 'A'
  | 'A#'
  | 'B';

export interface SlokaBookmark {
  id: string;
  label: string;
  timeSec: number;
  createdAt: number;
}

export interface AudioFileRecord {
  id: string;
  title: string;
  originalName: string;
  mimeType: string;
  formatLabel: string;
  sizeBytes: number;
  durationSec: number;
  peaks: number[];
  blob: Blob;
  isSeeded: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface AudioFileSummary {
  id: string;
  title: string;
  originalName: string;
  mimeType: string;
  formatLabel: string;
  sizeBytes: number;
  durationSec: number;
  peaks: number[];
  isSeeded: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface SlokaEntry {
  id: string;
  title: string;
  category: SlokaCategory;
  tags: string[];
  telugu: string;
  sanskrit: string;
  transliteration: string;
  meaning: string;
  source: string;
  notes: string;
  audioId: string | null;
  favorite: boolean;
  learningStatus: LearningStatus;
  playCount: number;
  lastPositionSec: number;
  bookmarks: SlokaBookmark[];
  queueOrder: number;
  categoryOrder?: number;
  driveFileId?: string;
  driveFileName?: string;
  driveSyncedAt?: number;
  cloudOnly?: boolean;
  cachedDurationSec?: number;
  cachedSizeBytes?: number;
  cachedFormatLabel?: string;
  cachedOriginalName?: string;
  createdAt: number;
  updatedAt: number;
}

export interface DriveFolderFile {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  modifiedTime?: string;
  appProperties?: Record<string, string>;
}

export interface DriveLibraryManifest {
  version: 1;
  appName: string;
  updatedAt: number;
  customCategories: string[];
  slokas: Array<{
    id: string;
    title: string;
    category: SlokaCategory;
    tags: string[];
    telugu: string;
    sanskrit: string;
    transliteration: string;
    meaning: string;
    source: string;
    notes: string;
    favorite: boolean;
    learningStatus: LearningStatus;
    playCount: number;
    lastPositionSec: number;
    bookmarks: SlokaBookmark[];
    queueOrder: number;
    categoryOrder?: number;
    driveFileId?: string;
    driveFileName?: string;
    cachedDurationSec?: number;
    cachedSizeBytes?: number;
    cachedFormatLabel?: string;
    cachedOriginalName?: string;
    createdAt: number;
    updatedAt: number;
  }>;
}

export interface SoundSettings {
  volume: number; // 0 to 1.5 (150% boost)
  muted: boolean;
  playbackRate: number; // 0.5 to 2.0
  balance: number; // -1 (L) to +1 (R)
  mono: boolean;
  eqGains: [number, number, number, number, number]; // dB -12 to +12
  eqPreset: EqPresetKey | 'custom';
  normalizer: boolean; // soft limiter / loudness normalizer
  fadeSec: FadeDurationSec;
  droneKey: DroneKey;
  droneVolume: number; // 0 to 0.6
  loopMode: LoopMode;
  shuffle: boolean;
  autoPlayNext: boolean;
  japaTarget: number; // 1, 3, 5, 11, 21, 108, or -1 (infinite)
  bellOnComplete: boolean;
  sleepMode: SleepTimerMode;
}

export interface StorageUsageInfo {
  blobBytes: number;
  estimateUsageBytes: number | null;
  estimateQuotaBytes: number | null;
}

export interface UploadDraft {
  id: string;
  file: File;
  title: string;
  category: SlokaCategory;
  error?: string;
}

export interface ToastNotice {
  id: string;
  message: string;
  tone: 'info' | 'success' | 'error' | 'warning';
}

export type SlokaAttachmentKind = 'meaning' | 'image' | 'audio';

export interface SlokaAttachmentRecord {
  id: string;
  slokaId: string;
  kind: SlokaAttachmentKind;
  label: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  blob?: Blob;
  textContent?: string;
  createdAt: number;
  updatedAt: number;
}

export interface SlokaAttachmentSummary {
  id: string;
  slokaId: string;
  kind: SlokaAttachmentKind;
  label: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  hasText: boolean;
  createdAt: number;
}

export interface SlokaAttachmentCounts {
  meaning: number;
  image: number;
  audio: number;
}

