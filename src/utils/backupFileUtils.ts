import type { LearningStatus, SlokaBookmark, SlokaEntry } from '../types/sloka';

export const LOCAL_BACKUP_VERSION = 1;
export const LOCAL_BACKUP_APP_ID = 'patwari-ravi-sloka-player';

export interface SerializedAudioEntry {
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
  base64Data: string;
}

export interface LocalLibraryBackup {
  app: typeof LOCAL_BACKUP_APP_ID;
  version: typeof LOCAL_BACKUP_VERSION;
  exportedAt: number;
  customCategories: string[];
  hiddenDefaultCategories: string[];
  slokas: SlokaEntry[];
  audioFiles: SerializedAudioEntry[];
}

export function buildBackupFileName(timestampMs = Date.now()): string {
  const d = new Date(timestampMs);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `patwari-ravi-sloka-backup-${yyyy}-${mm}-${dd}.json`;
}

export function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function base64ToBytes(base64: string): Uint8Array {
  const cleaned = base64.replace(/\s+/g, '');
  const binary = atob(cleaned);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function sanitizeStringArray(val: unknown): string[] {
  if (!Array.isArray(val)) return [];
  return val.filter((v): v is string => typeof v === 'string' && v.trim().length > 0).map((v) => v.trim());
}

function sanitizeBookmarks(val: unknown): SlokaBookmark[] {
  if (!Array.isArray(val)) return [];
  const out: SlokaBookmark[] = [];
  for (const item of val) {
    if (!item || typeof item !== 'object') continue;
    const raw = item as Partial<SlokaBookmark>;
    if (typeof raw.id !== 'string' || typeof raw.label !== 'string') continue;
    const timeSec = Number.isFinite(raw.timeSec) ? Math.max(0, Number(raw.timeSec)) : 0;
    out.push({
      id: raw.id,
      label: raw.label.slice(0, 120),
      timeSec,
      createdAt: Number.isFinite(raw.createdAt) ? Number(raw.createdAt) : Date.now(),
    });
  }
  return out;
}

const VALID_STATUSES: ReadonlySet<string> = new Set(['New', 'Practicing', 'Memorized']);

export function parseLocalBackupJson(rawText: string): {
  ok: true;
  backup: LocalLibraryBackup;
} | {
  ok: false;
  error: string;
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, error: 'That file is not a valid backup JSON file.' };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: 'Invalid backup file format.' };
  }

  const obj = parsed as Record<string, unknown>;
  if (obj.app !== LOCAL_BACKUP_APP_ID || !Array.isArray(obj.slokas) || !Array.isArray(obj.audioFiles)) {
    return {
      ok: false,
      error: 'This file does not look like a Patwari Ravi Sloka Player backup.',
    };
  }

  const now = Date.now();
  const slokas: SlokaEntry[] = [];
  for (let i = 0; i < obj.slokas.length; i++) {
    const item = obj.slokas[i];
    if (!item || typeof item !== 'object') continue;
    const raw = item as Partial<SlokaEntry>;
    if (typeof raw.id !== 'string' || !raw.id.trim()) continue;
    const statusRaw = typeof raw.learningStatus === 'string' ? raw.learningStatus : 'New';
    const learningStatus: LearningStatus = VALID_STATUSES.has(statusRaw)
      ? (statusRaw as LearningStatus)
      : 'New';

    slokas.push({
      id: raw.id.trim(),
      title: typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim().slice(0, 160) : 'Untitled Sloka',
      category: typeof raw.category === 'string' && raw.category.trim() ? raw.category.trim().slice(0, 60) : 'Daily Chants',
      tags: sanitizeStringArray(raw.tags),
      telugu: typeof raw.telugu === 'string' ? raw.telugu : '',
      sanskrit: typeof raw.sanskrit === 'string' ? raw.sanskrit : '',
      transliteration: typeof raw.transliteration === 'string' ? raw.transliteration : '',
      meaning: typeof raw.meaning === 'string' ? raw.meaning : '',
      source: typeof raw.source === 'string' ? raw.source : '',
      notes: typeof raw.notes === 'string' ? raw.notes : '',
      audioId: typeof raw.audioId === 'string' ? raw.audioId : null,
      favorite: Boolean(raw.favorite),
      learningStatus,
      playCount: Number.isFinite(raw.playCount) ? Math.max(0, Number(raw.playCount)) : 0,
      lastPositionSec: Number.isFinite(raw.lastPositionSec) ? Math.max(0, Number(raw.lastPositionSec)) : 0,
      bookmarks: sanitizeBookmarks(raw.bookmarks),
      queueOrder: Number.isFinite(raw.queueOrder) ? Number(raw.queueOrder) : i,
      categoryOrder: Number.isFinite(raw.categoryOrder) ? Number(raw.categoryOrder) : undefined,
      driveFileId: typeof raw.driveFileId === 'string' ? raw.driveFileId : undefined,
      driveFileName: typeof raw.driveFileName === 'string' ? raw.driveFileName : undefined,
      driveSyncedAt: Number.isFinite(raw.driveSyncedAt) ? Number(raw.driveSyncedAt) : undefined,
      cloudOnly: Boolean(raw.cloudOnly),
      cachedDurationSec: Number.isFinite(raw.cachedDurationSec) ? Number(raw.cachedDurationSec) : undefined,
      cachedSizeBytes: Number.isFinite(raw.cachedSizeBytes) ? Number(raw.cachedSizeBytes) : undefined,
      cachedFormatLabel: typeof raw.cachedFormatLabel === 'string' ? raw.cachedFormatLabel : undefined,
      cachedOriginalName: typeof raw.cachedOriginalName === 'string' ? raw.cachedOriginalName : undefined,
      createdAt: Number.isFinite(raw.createdAt) ? Number(raw.createdAt) : now,
      updatedAt: Number.isFinite(raw.updatedAt) ? Number(raw.updatedAt) : now,
    });
  }

  const audioFiles: SerializedAudioEntry[] = [];
  for (const item of obj.audioFiles) {
    if (!item || typeof item !== 'object') continue;
    const raw = item as Partial<SerializedAudioEntry>;
    if (typeof raw.id !== 'string' || !raw.id.trim()) continue;
    if (typeof raw.base64Data !== 'string' || raw.base64Data.length === 0) continue;

    audioFiles.push({
      id: raw.id.trim(),
      title: typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim().slice(0, 160) : 'Untitled Audio',
      originalName: typeof raw.originalName === 'string' && raw.originalName.trim() ? raw.originalName.trim() : 'sloka-audio.wav',
      mimeType: typeof raw.mimeType === 'string' && raw.mimeType.trim() ? raw.mimeType.trim() : 'audio/mpeg',
      formatLabel: typeof raw.formatLabel === 'string' && raw.formatLabel.trim() ? raw.formatLabel.trim() : 'MP3',
      sizeBytes: Number.isFinite(raw.sizeBytes) ? Math.max(0, Number(raw.sizeBytes)) : 0,
      durationSec: Number.isFinite(raw.durationSec) ? Math.max(0, Number(raw.durationSec)) : 0,
      peaks: Array.isArray(raw.peaks)
        ? raw.peaks.filter((n): n is number => typeof n === 'number' && Number.isFinite(n))
        : [],
      isSeeded: Boolean(raw.isSeeded),
      createdAt: Number.isFinite(raw.createdAt) ? Number(raw.createdAt) : now,
      updatedAt: Number.isFinite(raw.updatedAt) ? Number(raw.updatedAt) : now,
      base64Data: raw.base64Data,
    });
  }

  return {
    ok: true,
    backup: {
      app: LOCAL_BACKUP_APP_ID,
      version: LOCAL_BACKUP_VERSION,
      exportedAt: Number.isFinite(obj.exportedAt) ? Number(obj.exportedAt) : now,
      customCategories: sanitizeStringArray(obj.customCategories),
      hiddenDefaultCategories: sanitizeStringArray(obj.hiddenDefaultCategories),
      slokas,
      audioFiles,
    },
  };
}
