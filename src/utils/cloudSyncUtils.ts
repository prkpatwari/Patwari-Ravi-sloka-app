import type { LearningStatus, SlokaBookmark, SlokaEntry, SoundSettings } from '../types/sloka';

export const CLOUD_LIMITS = {
  maxIdLen: 128,
  maxTitleLen: 160,
  maxCategoryLen: 80,
  maxTagItems: 25,
  maxTagLen: 60,
  maxLyricsLen: 40000,
  maxSourceLen: 300,
  maxNotesLen: 20000,
  maxBookmarks: 100,
  maxBookmarkLabelLen: 200,
  maxCustomCategories: 50,
  maxHiddenDefaultCategories: 25,
  maxCategoryNameLen: 60,
  maxDisplayNameLen: 120,
  maxDriveFileIdLen: 256,
  maxDriveFileNameLen: 300,
  maxFormatLabelLen: 24,
  maxAudioIdLen: 160,
} as const;

const VALID_ID_RE = /^[a-zA-Z0-9_-]+$/;
const VALID_LEARNING_STATUSES: LearningStatus[] = ['New', 'Practicing', 'Memorized'];
const VALID_LOOP_MODES = ['off', 'all', 'one'] as const;
const VALID_SLEEP_MODES = ['off', '5', '10', '15', '30', '60', 'end'] as const;

export function sanitizeCloudId(raw: string): string {
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, '_');
  if (cleaned.length > 0 && VALID_ID_RE.test(cleaned)) {
    return cleaned.slice(0, CLOUD_LIMITS.maxIdLen);
  }
  return `id-${Date.now()}`;
}

function clampString(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.slice(0, maxLen);
}

function clampNum(val: unknown, min: number, max: number, fallback = 0): number {
  const n = typeof val === 'number' && Number.isFinite(val) ? val : fallback;
  return Math.min(max, Math.max(min, n));
}

export interface SanitizedCloudBookmark {
  id: string;
  label: string;
  timeSec: number;
  createdAt: number;
}

export interface SanitizedCloudSlokaData {
  ownerId: string;
  title: string;
  category: string;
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
  bookmarks: SanitizedCloudBookmark[];
  queueOrder: number;
  categoryOrder?: number;
  driveFileId?: string;
  driveFileName?: string;
  driveSyncedAt?: number;
  cloudOnly: boolean;
  cachedDurationSec?: number;
  cachedSizeBytes?: number;
  cachedFormatLabel?: string;
  cachedOriginalName?: string;
  localAudioId?: string;
  clientUpdatedAt: number;
}

export function sanitizeSlokaForCloud(
  sloka: SlokaEntry,
  ownerId: string,
  meta?: {
    cachedDurationSec?: number;
    cachedSizeBytes?: number;
    cachedFormatLabel?: string;
    cachedOriginalName?: string;
  }
): SanitizedCloudSlokaData {
  const tags = Array.isArray(sloka.tags)
    ? sloka.tags
        .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
        .map((t) => t.trim().slice(0, CLOUD_LIMITS.maxTagLen))
        .slice(0, CLOUD_LIMITS.maxTagItems)
    : [];

  const bookmarks: SanitizedCloudBookmark[] = Array.isArray(sloka.bookmarks)
    ? sloka.bookmarks
        .filter((b): b is SlokaBookmark => Boolean(b && typeof b === 'object'))
        .slice(0, CLOUD_LIMITS.maxBookmarks)
        .map((b, idx) => ({
          id: sanitizeCloudId(typeof b.id === 'string' ? b.id : `bm-${idx}`),
          label: clampString(b.label, CLOUD_LIMITS.maxBookmarkLabelLen) || `Bookmark ${idx + 1}`,
          timeSec: clampNum(b.timeSec, 0, 86400, 0),
          createdAt: clampNum(b.createdAt, 0, 9999999999999, Date.now()),
        }))
    : [];

  const learningStatus: LearningStatus = VALID_LEARNING_STATUSES.includes(sloka.learningStatus)
    ? sloka.learningStatus
    : 'New';

  const title = clampString(sloka.title?.trim() || 'Untitled Sloka', CLOUD_LIMITS.maxTitleLen);
  const category = clampString(sloka.category?.trim() || 'Daily Chants', CLOUD_LIMITS.maxCategoryLen);

  const payload: SanitizedCloudSlokaData = {
    ownerId: sanitizeCloudId(ownerId),
    title,
    category,
    tags,
    telugu: clampString(sloka.telugu, CLOUD_LIMITS.maxLyricsLen),
    sanskrit: clampString(sloka.sanskrit, CLOUD_LIMITS.maxLyricsLen),
    transliteration: clampString(sloka.transliteration, CLOUD_LIMITS.maxLyricsLen),
    meaning: clampString(sloka.meaning, CLOUD_LIMITS.maxLyricsLen),
    source: clampString(sloka.source, CLOUD_LIMITS.maxSourceLen),
    notes: clampString(sloka.notes, CLOUD_LIMITS.maxNotesLen),
    favorite: Boolean(sloka.favorite),
    learningStatus,
    playCount: clampNum(Math.round(sloka.playCount || 0), 0, 1_000_000, 0),
    lastPositionSec: clampNum(sloka.lastPositionSec, 0, 86400, 0),
    bookmarks,
    queueOrder: clampNum(sloka.queueOrder, 0, 1_000_000, 0),
    cloudOnly: Boolean(sloka.cloudOnly),
    clientUpdatedAt: clampNum(sloka.updatedAt, 0, 9999999999999, Date.now()),
  };

  if (typeof sloka.categoryOrder === 'number' && Number.isFinite(sloka.categoryOrder)) {
    payload.categoryOrder = clampNum(sloka.categoryOrder, 0, 1_000_000, 0);
  }
  if (typeof sloka.driveFileId === 'string' && sloka.driveFileId.trim()) {
    payload.driveFileId = clampString(sloka.driveFileId.trim(), CLOUD_LIMITS.maxDriveFileIdLen);
  }
  if (typeof sloka.driveFileName === 'string' && sloka.driveFileName.trim()) {
    payload.driveFileName = clampString(sloka.driveFileName.trim(), CLOUD_LIMITS.maxDriveFileNameLen);
  }
  if (typeof sloka.driveSyncedAt === 'number' && Number.isFinite(sloka.driveSyncedAt)) {
    payload.driveSyncedAt = clampNum(sloka.driveSyncedAt, 0, 9999999999999, 0);
  }

  const cachedDurationSec = meta?.cachedDurationSec ?? sloka.cachedDurationSec;
  if (typeof cachedDurationSec === 'number' && Number.isFinite(cachedDurationSec)) {
    payload.cachedDurationSec = clampNum(cachedDurationSec, 0, 86400, 0);
  }

  const cachedSizeBytes = meta?.cachedSizeBytes ?? sloka.cachedSizeBytes;
  if (typeof cachedSizeBytes === 'number' && Number.isFinite(cachedSizeBytes)) {
    payload.cachedSizeBytes = clampNum(cachedSizeBytes, 0, 5_000_000_000, 0);
  }

  const cachedFormatLabel = meta?.cachedFormatLabel ?? sloka.cachedFormatLabel;
  if (typeof cachedFormatLabel === 'string' && cachedFormatLabel.trim()) {
    payload.cachedFormatLabel = clampString(cachedFormatLabel.trim(), CLOUD_LIMITS.maxFormatLabelLen);
  }

  const cachedOriginalName = meta?.cachedOriginalName ?? sloka.cachedOriginalName;
  if (typeof cachedOriginalName === 'string' && cachedOriginalName.trim()) {
    payload.cachedOriginalName = clampString(cachedOriginalName.trim(), CLOUD_LIMITS.maxDriveFileNameLen);
  }

  if (typeof sloka.audioId === 'string' && sloka.audioId.trim()) {
    payload.localAudioId = clampString(sloka.audioId.trim(), CLOUD_LIMITS.maxAudioIdLen);
  }

  return payload;
}

export function sanitizeSoundSettingsForCloud(settings: SoundSettings): SoundSettings {
  const eqGains: [number, number, number, number, number] = [0, 0, 0, 0, 0];
  for (let i = 0; i < 5; i++) {
    eqGains[i] = clampNum(settings.eqGains?.[i], -12, 12, 0);
  }

  const loopMode = VALID_LOOP_MODES.includes(settings.loopMode) ? settings.loopMode : 'off';
  const sleepMode = VALID_SLEEP_MODES.includes(settings.sleepMode) ? settings.sleepMode : 'off';

  return {
    volume: clampNum(settings.volume, 0, 1.5, 1),
    muted: Boolean(settings.muted),
    playbackRate: clampNum(settings.playbackRate, 0.5, 2.0, 1),
    balance: clampNum(settings.balance, -1, 1, 0),
    mono: Boolean(settings.mono),
    eqGains,
    eqPreset: clampString(settings.eqPreset || 'flat', 40) as SoundSettings['eqPreset'],
    normalizer: Boolean(settings.normalizer),
    fadeSec: clampNum(settings.fadeSec, 0, 5, 0) as SoundSettings['fadeSec'],
    droneKey: clampString(settings.droneKey || 'off', 8) as SoundSettings['droneKey'],
    droneVolume: clampNum(settings.droneVolume, 0, 1, 0.15),
    loopMode,
    shuffle: Boolean(settings.shuffle),
    autoPlayNext: Boolean(settings.autoPlayNext),
    japaTarget: clampNum(settings.japaTarget, -1, 10000, 1),
    bellOnComplete: Boolean(settings.bellOnComplete),
    sleepMode,
  };
}

export function sanitizeStringListForCloud(
  list: string[],
  maxItems: number,
  maxItemLen: number
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of list) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim().slice(0, maxItemLen);
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
    if (out.length >= maxItems) break;
  }
  return out;
}

export function mergeCloudSlokaWithLocal(
  cloudId: string,
  cloud: Partial<SanitizedCloudSlokaData>,
  local: SlokaEntry | undefined
): { merged: SlokaEntry; changed: boolean } {
  const cloudUpdatedAt =
    typeof cloud.clientUpdatedAt === 'number' && Number.isFinite(cloud.clientUpdatedAt)
      ? cloud.clientUpdatedAt
      : 0;

  if (local && local.updatedAt >= cloudUpdatedAt) {
    return { merged: local, changed: false };
  }

  const hasLocalAudio = Boolean(local?.audioId);
  const merged: SlokaEntry = {
    id: local?.id ?? cloudId,
    title: typeof cloud.title === 'string' && cloud.title.trim() ? cloud.title : local?.title ?? 'Untitled Sloka',
    category: typeof cloud.category === 'string' && cloud.category.trim() ? cloud.category : local?.category ?? 'Daily Chants',
    tags: Array.isArray(cloud.tags) ? cloud.tags : local?.tags ?? [],
    telugu: typeof cloud.telugu === 'string' ? cloud.telugu : local?.telugu ?? '',
    sanskrit: typeof cloud.sanskrit === 'string' ? cloud.sanskrit : local?.sanskrit ?? '',
    transliteration: typeof cloud.transliteration === 'string' ? cloud.transliteration : local?.transliteration ?? '',
    meaning: typeof cloud.meaning === 'string' ? cloud.meaning : local?.meaning ?? '',
    source: typeof cloud.source === 'string' ? cloud.source : local?.source ?? '',
    notes: typeof cloud.notes === 'string' ? cloud.notes : local?.notes ?? '',
    // Never overwrite a working local IndexedDB audioId with a foreign device's ID
    audioId: hasLocalAudio ? local!.audioId : null,
    favorite: typeof cloud.favorite === 'boolean' ? cloud.favorite : local?.favorite ?? false,
    learningStatus: VALID_LEARNING_STATUSES.includes(cloud.learningStatus as LearningStatus)
      ? (cloud.learningStatus as LearningStatus)
      : local?.learningStatus ?? 'New',
    playCount: Math.max(
      local?.playCount ?? 0,
      typeof cloud.playCount === 'number' ? cloud.playCount : 0
    ),
    lastPositionSec:
      typeof cloud.lastPositionSec === 'number' ? cloud.lastPositionSec : local?.lastPositionSec ?? 0,
    bookmarks: Array.isArray(cloud.bookmarks) ? cloud.bookmarks : local?.bookmarks ?? [],
    queueOrder: typeof cloud.queueOrder === 'number' ? cloud.queueOrder : local?.queueOrder ?? 0,
    categoryOrder:
      typeof cloud.categoryOrder === 'number' ? cloud.categoryOrder : local?.categoryOrder,
    driveFileId: typeof cloud.driveFileId === 'string' ? cloud.driveFileId : local?.driveFileId,
    driveFileName: typeof cloud.driveFileName === 'string' ? cloud.driveFileName : local?.driveFileName,
    driveSyncedAt: typeof cloud.driveSyncedAt === 'number' ? cloud.driveSyncedAt : local?.driveSyncedAt,
    cloudOnly: hasLocalAudio ? false : Boolean(cloud.driveFileId || cloud.cloudOnly),
    cachedDurationSec:
      typeof cloud.cachedDurationSec === 'number' ? cloud.cachedDurationSec : local?.cachedDurationSec,
    cachedSizeBytes:
      typeof cloud.cachedSizeBytes === 'number' ? cloud.cachedSizeBytes : local?.cachedSizeBytes,
    cachedFormatLabel:
      typeof cloud.cachedFormatLabel === 'string' ? cloud.cachedFormatLabel : local?.cachedFormatLabel,
    cachedOriginalName:
      typeof cloud.cachedOriginalName === 'string' ? cloud.cachedOriginalName : local?.cachedOriginalName,
    createdAt: local?.createdAt ?? (cloudUpdatedAt || Date.now()),
    updatedAt: cloudUpdatedAt || Date.now(),
  };

  return { merged, changed: true };
}
