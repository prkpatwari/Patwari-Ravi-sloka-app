import type {
  AudioFileRecord,
  AudioFileSummary,
  LearningStatus,
  SlokaAttachmentCounts,
  SlokaAttachmentKind,
  SlokaAttachmentRecord,
  SlokaBookmark,
  SlokaCategory,
  SlokaEntry,
  StorageUsageInfo,
} from '../types/sloka';
import {
  cleanTitleFromFilename,
  computeWaveformPeaks,
  DEFAULT_CATEGORIES,
  generateFallbackPeaks,
  getAudioFormatLabel,
} from '../utils/audioUtils';
import { synthesizeMeditativeWavBlob } from '../utils/seedAudio';
import { SEED_SLOKAS } from '../utils/seedData';
import {
  base64ToBytes,
  bytesToBase64,
  LOCAL_BACKUP_APP_ID,
  LOCAL_BACKUP_VERSION,
  parseLocalBackupJson,
  type LocalLibraryBackup,
  type SerializedAudioEntry,
} from '../utils/backupFileUtils';
import { saveAudioToDownloads, saveAudioToMusicFolder } from './deviceFileSave';
import type { DeviceSaveResult } from '../utils/deviceSaveUtils';

const DB_NAME = 'patwari-ravi-sloka-db';
const DB_VERSION = 2;
const SLOKA_STORE = 'slokas';
const AUDIO_STORE = 'audioFiles';
const META_STORE = 'meta';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDatabase(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);

    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(SLOKA_STORE)) {
        db.createObjectStore(SLOKA_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(AUDIO_STORE)) {
        db.createObjectStore(AUDIO_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(META_STORE)) {
        db.createObjectStore(META_STORE, { keyPath: 'key' });
      }
    };

    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error ?? new Error('Unable to open IndexedDB storage.'));
    };
  });

  return dbPromise;
}

function idbRequest<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed.'));
  });
}

function runTx<T>(
  stores: string[],
  mode: IDBTransactionMode,
  executor: (tx: IDBTransaction) => Promise<T> | T
): Promise<T> {
  return openDatabase().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(stores, mode);
        let resultValue: T;
        let settled = false;

        tx.oncomplete = () => {
          if (!settled) {
            settled = true;
            resolve(resultValue);
          }
        };
        tx.onerror = () => {
          if (!settled) {
            settled = true;
            reject(tx.error ?? new Error('IndexedDB transaction failed.'));
          }
        };
        tx.onabort = () => {
          if (!settled) {
            settled = true;
            reject(tx.error ?? new Error('IndexedDB transaction aborted.'));
          }
        };

        Promise.resolve(executor(tx))
          .then((val) => {
            resultValue = val;
          })
          .catch((err) => {
            if (!settled) {
              settled = true;
              try {
                tx.abort();
              } catch {
                // ignore
              }
              reject(err);
            }
          });
      })
  );
}

function normalizeSloka(raw: Partial<SlokaEntry> & { practiceCount?: number; mastered?: boolean }, index: number): SlokaEntry {
  const legacyCategoryMap: Record<string, string> = {
    Vedic: 'Daily Chants',
    Gita: 'Bhagavad Gita',
    Mantra: 'Mantras',
    Upanishad: 'Daily Chants',
    Uploaded: 'Daily Chants',
  };
  const rawCategory = raw.category ?? 'Daily Chants';
  const mappedCategory = legacyCategoryMap[rawCategory] ?? rawCategory;

  const learningStatus: LearningStatus = raw.learningStatus
    ? raw.learningStatus
    : raw.mastered
    ? 'Memorized'
    : (raw.playCount ?? raw.practiceCount ?? 0) > 0
    ? 'Practicing'
    : 'New';

  return {
    id: raw.id ?? `sloka-recovered-${index}`,
    title: raw.title?.trim() || 'Untitled Sloka',
    category: mappedCategory,
    tags: Array.isArray(raw.tags) ? raw.tags : [],
    telugu: typeof raw.telugu === 'string' ? raw.telugu : '',
    sanskrit: typeof raw.sanskrit === 'string' ? raw.sanskrit : '',
    transliteration: typeof raw.transliteration === 'string' ? raw.transliteration : '',
    meaning: typeof raw.meaning === 'string' ? raw.meaning : '',
    source: typeof raw.source === 'string' ? raw.source : '',
    notes: typeof raw.notes === 'string' ? raw.notes : '',
    audioId: raw.audioId ?? null,
    favorite: Boolean(raw.favorite),
    learningStatus,
    playCount: Number.isFinite(raw.playCount)
      ? Number(raw.playCount)
      : Number.isFinite(raw.practiceCount)
      ? Number(raw.practiceCount)
      : 0,
    lastPositionSec: Number.isFinite(raw.lastPositionSec) ? Number(raw.lastPositionSec) : 0,
    bookmarks: Array.isArray(raw.bookmarks) ? raw.bookmarks : [],
    queueOrder: Number.isFinite(raw.queueOrder) ? Number(raw.queueOrder) : index,
    categoryOrder: Number.isFinite(raw.categoryOrder) ? Number(raw.categoryOrder) : undefined,
    driveFileId: typeof raw.driveFileId === 'string' ? raw.driveFileId : undefined,
    driveFileName: typeof raw.driveFileName === 'string' ? raw.driveFileName : undefined,
    driveSyncedAt: Number.isFinite(raw.driveSyncedAt) ? Number(raw.driveSyncedAt) : undefined,
    cloudOnly: Boolean(raw.cloudOnly),
    cachedDurationSec: Number.isFinite(raw.cachedDurationSec) ? Number(raw.cachedDurationSec) : undefined,
    cachedSizeBytes: Number.isFinite(raw.cachedSizeBytes) ? Number(raw.cachedSizeBytes) : undefined,
    cachedFormatLabel: typeof raw.cachedFormatLabel === 'string' ? raw.cachedFormatLabel : undefined,
    cachedOriginalName: typeof raw.cachedOriginalName === 'string' ? raw.cachedOriginalName : undefined,
    createdAt: Number.isFinite(raw.createdAt) ? Number(raw.createdAt) : Date.now(),
    updatedAt: Number.isFinite(raw.updatedAt) ? Number(raw.updatedAt) : Date.now(),
  };
}

function toAudioSummary(record: AudioFileRecord): AudioFileSummary {
  return {
    id: record.id,
    title: record.title,
    originalName: record.originalName,
    mimeType: record.mimeType,
    formatLabel: record.formatLabel,
    sizeBytes: record.sizeBytes,
    durationSec: record.durationSec,
    peaks: Array.isArray(record.peaks) && record.peaks.length > 0 ? record.peaks : generateFallbackPeaks(record.id, 72),
    isSeeded: Boolean(record.isSeeded),
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

export async function initializeAndLoadLibrary(): Promise<{
  slokas: SlokaEntry[];
  audioFiles: AudioFileSummary[];
  customCategories: string[];
  hiddenDefaultCategories: string[];
}> {
  const db = await openDatabase();
  const metaTx = db.transaction(META_STORE, 'readonly');
  const seededFlag = await idbRequest<{ key: string; value: boolean } | undefined>(
    metaTx.objectStore(META_STORE).get('seeded-v2')
  );

  // Also check if v1 already seeded or if store is empty
  const existingTx = db.transaction(SLOKA_STORE, 'readonly');
  const existingCount = await idbRequest<number>(existingTx.objectStore(SLOKA_STORE).count());

  if (!seededFlag && existingCount === 0) {
    const now = Date.now();
    const seedAudioRecords: AudioFileRecord[] = [];
    const seedSlokaRecords: SlokaEntry[] = [];

    SEED_SLOKAS.forEach((spec, idx) => {
      const synth = synthesizeMeditativeWavBlob(spec.rootFreq, spec.durationSec, spec.pattern);
      const createdAt = now - (SEED_SLOKAS.length - idx) * 60_000;

      seedAudioRecords.push({
        id: spec.audioId,
        title: spec.title,
        originalName: spec.fileName,
        mimeType: 'audio/wav',
        formatLabel: 'WAV',
        sizeBytes: synth.blob.size,
        durationSec: synth.durationSec,
        peaks: synth.peaks,
        blob: synth.blob,
        isSeeded: true,
        createdAt,
        updatedAt: createdAt,
      });

      seedSlokaRecords.push({
        id: spec.id,
        title: spec.title,
        category: spec.category,
        tags: spec.tags,
        telugu: spec.telugu,
        sanskrit: spec.sanskrit,
        transliteration: spec.transliteration,
        meaning: spec.meaning,
        source: spec.source,
        notes: spec.notes,
        audioId: spec.audioId,
        favorite: spec.favorite,
        learningStatus: spec.learningStatus,
        playCount: spec.playCount,
        lastPositionSec: 0,
        bookmarks: spec.bookmarks.map((b) => ({ ...b, createdAt })),
        queueOrder: idx,
        createdAt,
        updatedAt: createdAt,
      });
    });

    await runTx([SLOKA_STORE, AUDIO_STORE, META_STORE], 'readwrite', async (tx) => {
      const audioStore = tx.objectStore(AUDIO_STORE);
      const slokaStore = tx.objectStore(SLOKA_STORE);
      const metaStore = tx.objectStore(META_STORE);

      for (const a of seedAudioRecords) audioStore.put(a);
      for (const s of seedSlokaRecords) slokaStore.put(s);
      metaStore.put({ key: 'seeded-v2', value: true });
    });
  } else if (!seededFlag) {
    await runTx([META_STORE], 'readwrite', async (tx) => {
      tx.objectStore(META_STORE).put({ key: 'seeded-v2', value: true });
    });
  }

  return loadAllLibraryRecords();
}

export async function loadAllLibraryRecords(): Promise<{
  slokas: SlokaEntry[];
  audioFiles: AudioFileSummary[];
  customCategories: string[];
  hiddenDefaultCategories: string[];
}> {
  const db = await openDatabase();
  const tx = db.transaction([SLOKA_STORE, AUDIO_STORE, META_STORE], 'readonly');
  const [rawSlokas, rawAudio, savedCats, hiddenDefaults] = await Promise.all([
    idbRequest<Array<Partial<SlokaEntry>>>(tx.objectStore(SLOKA_STORE).getAll()),
    idbRequest<AudioFileRecord[]>(tx.objectStore(AUDIO_STORE).getAll()),
    idbRequest<{ key: string; value: string[] } | undefined>(
      tx.objectStore(META_STORE).get('custom-categories')
    ),
    idbRequest<{ key: string; value: string[] } | undefined>(
      tx.objectStore(META_STORE).get('hidden-default-categories')
    ),
  ]);

  const slokas = rawSlokas
    .filter((entry) => entry && typeof entry === 'object')
    .map((entry, idx) => normalizeSloka(entry, idx))
    .sort((a, b) => b.createdAt - a.createdAt);

  const audioFiles = rawAudio
    .filter((rec) => rec && typeof rec === 'object' && rec.blob instanceof Blob)
    .map(toAudioSummary)
    .sort((a, b) => b.createdAt - a.createdAt);

  const customCategories = Array.isArray(savedCats?.value)
    ? savedCats.value.filter((c) => typeof c === 'string' && !DEFAULT_CATEGORIES.includes(c as never))
    : [];

  const hiddenDefaultCategories = Array.isArray(hiddenDefaults?.value)
    ? hiddenDefaults.value.filter((c) => typeof c === 'string')
    : [];

  return { slokas, audioFiles, customCategories, hiddenDefaultCategories };
}

export async function saveCustomCategories(categories: string[]): Promise<void> {
  await runTx([META_STORE], 'readwrite', async (tx) => {
    tx.objectStore(META_STORE).put({ key: 'custom-categories', value: categories });
  });
}

export async function saveHiddenDefaultCategories(categories: string[]): Promise<void> {
  await runTx([META_STORE], 'readwrite', async (tx) => {
    tx.objectStore(META_STORE).put({ key: 'hidden-default-categories', value: categories });
  });
}

export async function upsertSlokasFromCloud(slokas: SlokaEntry[]): Promise<void> {
  if (slokas.length === 0) return;
  await runTx([SLOKA_STORE], 'readwrite', async (tx) => {
    const store = tx.objectStore(SLOKA_STORE);
    for (const s of slokas) {
      store.put(s);
    }
  });
}

export async function batchMoveSlokasToCategory(
  updates: Array<{ id: string; category: string; categoryOrder: number }>
): Promise<void> {
  if (updates.length === 0) return;
  const now = Date.now();
  await runTx([SLOKA_STORE], 'readwrite', async (tx) => {
    const store = tx.objectStore(SLOKA_STORE);
    for (const u of updates) {
      const raw = await idbRequest<Partial<SlokaEntry> | undefined>(store.get(u.id));
      if (raw) {
        store.put({
          ...raw,
          category: u.category,
          categoryOrder: u.categoryOrder,
          updatedAt: now,
        });
      }
    }
  });
}

export async function getStorageUsageEstimate(blobBytesFallback: number): Promise<StorageUsageInfo> {
  if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
    try {
      const est = await navigator.storage.estimate();
      return {
        blobBytes: blobBytesFallback,
        estimateUsageBytes: Number.isFinite(est.usage) ? (est.usage as number) : null,
        estimateQuotaBytes: Number.isFinite(est.quota) ? (est.quota as number) : null,
      };
    } catch {
      // fall through
    }
  }
  return {
    blobBytes: blobBytesFallback,
    estimateUsageBytes: null,
    estimateQuotaBytes: null,
  };
}

export async function getAudioBlob(audioId: string): Promise<AudioFileRecord | undefined> {
  const db = await openDatabase();
  const tx = db.transaction(AUDIO_STORE, 'readonly');
  return idbRequest<AudioFileRecord | undefined>(tx.objectStore(AUDIO_STORE).get(audioId));
}

export interface DecodedAudioProbe {
  supported: boolean;
  durationSec: number;
  peaks: number[];
  errorMessage?: string;
}

export async function probeAndDecodeAudio(file: File): Promise<DecodedAudioProbe> {
  // Primary check: Web Audio API decodeAudioData
  try {
    const arrayBuffer = await file.arrayBuffer();
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (AudioCtx) {
      const ctx = new AudioCtx();
      try {
        const audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
        const channel = audioBuffer.getChannelData(0);
        const peaks = computeWaveformPeaks(channel, 72);
        const durationSec = Number.isFinite(audioBuffer.duration) ? audioBuffer.duration : 0;
        await ctx.close();
        if (durationSec > 0) {
          return { supported: true, durationSec, peaks };
        }
      } catch {
        try {
          await ctx.close();
        } catch {
          // ignore
        }
      }
    }
  } catch {
    // Fall through to HTMLAudioElement probe
  }

  // Fallback check: HTMLAudioElement metadata load
  const fallback = await new Promise<{ ok: boolean; durationSec: number }>((resolve) => {
    const url = URL.createObjectURL(file);
    const audio = new Audio();
    audio.preload = 'metadata';
    const cleanup = () => {
      audio.src = '';
      URL.revokeObjectURL(url);
    };
    const timer = window.setTimeout(() => {
      cleanup();
      resolve({ ok: false, durationSec: 0 });
    }, 4500);

    audio.onloadedmetadata = () => {
      window.clearTimeout(timer);
      const dur = Number.isFinite(audio.duration) ? audio.duration : 0;
      cleanup();
      resolve({ ok: dur > 0, durationSec: dur });
    };
    audio.onerror = () => {
      window.clearTimeout(timer);
      cleanup();
      resolve({ ok: false, durationSec: 0 });
    };
    audio.src = url;
  });

  if (!fallback.ok) {
    return {
      supported: false,
      durationSec: 0,
      peaks: [],
      errorMessage: `"${file.name}" could not be decoded in this browser. Try converting it to MP3, M4A, or WAV.`,
    };
  }

  return {
    supported: true,
    durationSec: fallback.durationSec,
    peaks: generateFallbackPeaks(`${file.name}-${file.size}`, 72),
  };
}

export async function createSlokaWithAudio(input: {
  file: File;
  title?: string;
  category?: SlokaCategory;
  tags?: string[];
  telugu?: string;
  sanskrit?: string;
  transliteration?: string;
  meaning?: string;
  notes?: string;
  queueOrder?: number;
  categoryOrder?: number;
}): Promise<{ sloka: SlokaEntry; audio: AudioFileSummary }> {
  const probe = await probeAndDecodeAudio(input.file);
  if (!probe.supported) {
    throw new Error(
      probe.errorMessage ??
        `"${input.file.name}" uses an unsupported codec. Please convert to MP3, M4A, or WAV.`
    );
  }

  const now = Date.now();
  const uid = `${now}-${Math.random().toString(36).slice(2, 8)}`;
  const audioId = `audio-${uid}`;
  const slokaId = `sloka-${uid}`;
  const resolvedTitle = (input.title?.trim() || cleanTitleFromFilename(input.file.name)).slice(0, 120);
  const mimeType = input.file.type || guessMimeFromFilename(input.file.name);
  const formatLabel = getAudioFormatLabel(input.file.name, mimeType);

  const audioRecord: AudioFileRecord = {
    id: audioId,
    title: resolvedTitle,
    originalName: input.file.name,
    mimeType,
    formatLabel,
    sizeBytes: input.file.size,
    durationSec: probe.durationSec,
    peaks: probe.peaks,
    blob: input.file,
    isSeeded: false,
    createdAt: now,
    updatedAt: now,
  };

  const slokaRecord: SlokaEntry = {
    id: slokaId,
    title: resolvedTitle,
    category: input.category ?? 'Daily Chants',
    tags: input.tags ?? [],
    telugu: input.telugu?.trim() ?? '',
    sanskrit: input.sanskrit?.trim() ?? '',
    transliteration: input.transliteration?.trim() ?? '',
    meaning: input.meaning?.trim() ?? '',
    source: `Uploaded ${formatLabel} audio`,
    notes: input.notes?.trim() ?? '',
    audioId,
    favorite: false,
    learningStatus: 'New',
    playCount: 0,
    lastPositionSec: 0,
    bookmarks: [],
    queueOrder: input.queueOrder ?? 0,
    categoryOrder: input.categoryOrder,
    createdAt: now,
    updatedAt: now,
  };

  await runTx([AUDIO_STORE, SLOKA_STORE], 'readwrite', async (tx) => {
    tx.objectStore(AUDIO_STORE).put(audioRecord);
    tx.objectStore(SLOKA_STORE).put(slokaRecord);
  });

  return { sloka: slokaRecord, audio: toAudioSummary(audioRecord) };
}

/**
 * Stores one audio blob in IndexedDB and creates a sloka entry in every requested
 * category referencing that shared audioId, avoiding duplicate storage usage.
 */
export async function createSlokaEntriesSharingAudio(input: {
  file: File;
  title: string;
  categories: SlokaCategory[];
  source?: string;
  notes?: string;
  baseQueueOrder: number;
  categoryOrderByCategory: Record<string, number>;
}): Promise<{ slokas: SlokaEntry[]; audio: AudioFileSummary }> {
  const uniqueCategories = Array.from(
    new Set(input.categories.map((c) => c.trim()).filter(Boolean))
  );
  if (uniqueCategories.length === 0) {
    throw new Error('Select at least one category.');
  }

  const probe = await probeAndDecodeAudio(input.file);
  if (!probe.supported) {
    throw new Error(
      probe.errorMessage ??
        `"${input.file.name}" uses an unsupported codec. Please convert to MP3, M4A, or WAV.`
    );
  }

  const now = Date.now();
  const uid = `${now}-${Math.random().toString(36).slice(2, 8)}`;
  const audioId = `audio-${uid}`;
  const resolvedTitle = (input.title.trim() || cleanTitleFromFilename(input.file.name)).slice(0, 120);
  const mimeType = input.file.type || guessMimeFromFilename(input.file.name);
  const formatLabel = getAudioFormatLabel(input.file.name, mimeType);

  const audioRecord: AudioFileRecord = {
    id: audioId,
    title: resolvedTitle,
    originalName: input.file.name,
    mimeType,
    formatLabel,
    sizeBytes: input.file.size,
    durationSec: probe.durationSec,
    peaks: probe.peaks,
    blob: input.file,
    isSeeded: false,
    createdAt: now,
    updatedAt: now,
  };

  const slokaRecords: SlokaEntry[] = uniqueCategories.map((cat, idx) => ({
    id: `sloka-${uid}-${idx}`,
    title: resolvedTitle,
    category: cat,
    tags: [],
    telugu: '',
    sanskrit: '',
    transliteration: '',
    meaning: '',
    source: input.source?.trim() || `Extracted ${formatLabel} audio`,
    notes: input.notes?.trim() ?? '',
    audioId,
    favorite: false,
    learningStatus: 'New',
    playCount: 0,
    lastPositionSec: 0,
    bookmarks: [],
    queueOrder: input.baseQueueOrder + idx,
    categoryOrder: input.categoryOrderByCategory[cat] ?? 0,
    createdAt: now + idx,
    updatedAt: now + idx,
  }));

  await runTx([AUDIO_STORE, SLOKA_STORE], 'readwrite', async (tx) => {
    tx.objectStore(AUDIO_STORE).put(audioRecord);
    const slokaStore = tx.objectStore(SLOKA_STORE);
    for (const rec of slokaRecords) {
      slokaStore.put(rec);
    }
  });

  return { slokas: slokaRecords, audio: toAudioSummary(audioRecord) };
}

export async function updateSlokaRecord(
  slokaId: string,
  patch: Partial<
    Pick<
      SlokaEntry,
      | 'title'
      | 'category'
      | 'tags'
      | 'telugu'
      | 'sanskrit'
      | 'transliteration'
      | 'meaning'
      | 'source'
      | 'notes'
      | 'favorite'
      | 'learningStatus'
      | 'playCount'
      | 'lastPositionSec'
      | 'bookmarks'
      | 'queueOrder'
      | 'categoryOrder'
      | 'audioId'
      | 'driveFileId'
      | 'driveFileName'
      | 'driveSyncedAt'
      | 'cloudOnly'
      | 'cachedDurationSec'
      | 'cachedSizeBytes'
      | 'cachedFormatLabel'
      | 'cachedOriginalName'
    >
  >
): Promise<{ sloka: SlokaEntry; audio: AudioFileSummary | null }> {
  const now = Date.now();
  let updatedSloka!: SlokaEntry;
  let updatedAudio: AudioFileSummary | null = null;

  await runTx([SLOKA_STORE, AUDIO_STORE], 'readwrite', async (tx) => {
    const slokaStore = tx.objectStore(SLOKA_STORE);
    const audioStore = tx.objectStore(AUDIO_STORE);
    const raw = await idbRequest<Partial<SlokaEntry> | undefined>(slokaStore.get(slokaId));
    if (!raw) throw new Error('Sloka not found.');

    const existing = normalizeSloka(raw, 0);
    updatedSloka = { ...existing, ...patch, updatedAt: now };
    slokaStore.put(updatedSloka);

    if (patch.title !== undefined && existing.audioId) {
      const audioRec = await idbRequest<AudioFileRecord | undefined>(
        audioStore.get(existing.audioId)
      );
      if (audioRec) {
        const nextAudio = { ...audioRec, title: patch.title, updatedAt: now };
        audioStore.put(nextAudio);
        updatedAudio = toAudioSummary(nextAudio);
      }
    }
  });

  return { sloka: updatedSloka, audio: updatedAudio };
}

export async function persistQueueOrder(orderedIds: string[]): Promise<void> {
  await runTx([SLOKA_STORE], 'readwrite', async (tx) => {
    const store = tx.objectStore(SLOKA_STORE);
    for (let i = 0; i < orderedIds.length; i++) {
      const raw = await idbRequest<Partial<SlokaEntry> | undefined>(store.get(orderedIds[i]));
      if (raw) {
        store.put({ ...raw, queueOrder: i });
      }
    }
  });
}

export async function persistCategoryOrder(
  updates: Array<{ id: string; categoryOrder: number }>
): Promise<void> {
  if (updates.length === 0) return;
  await runTx([SLOKA_STORE], 'readwrite', async (tx) => {
    const store = tx.objectStore(SLOKA_STORE);
    for (const u of updates) {
      const raw = await idbRequest<Partial<SlokaEntry> | undefined>(store.get(u.id));
      if (raw) {
        store.put({ ...raw, categoryOrder: u.categoryOrder });
      }
    }
  });
}

export async function offloadLocalAudioKeepDriveRef(
  slokaId: string,
  driveInfo: {
    driveFileId: string;
    driveFileName: string;
    driveSyncedAt: number;
    cachedDurationSec?: number;
    cachedSizeBytes?: number;
    cachedFormatLabel?: string;
    cachedOriginalName?: string;
  }
): Promise<{ sloka: SlokaEntry; deletedAudioId: string | null; freedBytes: number }> {
  let updatedSloka!: SlokaEntry;
  let deletedAudioId: string | null = null;
  let freedBytes = 0;

  await runTx([SLOKA_STORE, AUDIO_STORE], 'readwrite', async (tx) => {
    const slokaStore = tx.objectStore(SLOKA_STORE);
    const audioStore = tx.objectStore(AUDIO_STORE);
    const raw = await idbRequest<Partial<SlokaEntry> | undefined>(slokaStore.get(slokaId));
    if (!raw) throw new Error('Sloka not found.');

    const existing = normalizeSloka(raw, 0);
    deletedAudioId = existing.audioId ?? null;

    let cachedDurationSec = driveInfo.cachedDurationSec ?? existing.cachedDurationSec;
    let cachedSizeBytes = driveInfo.cachedSizeBytes ?? existing.cachedSizeBytes;
    let cachedFormatLabel = driveInfo.cachedFormatLabel ?? existing.cachedFormatLabel;
    let cachedOriginalName = driveInfo.cachedOriginalName ?? existing.cachedOriginalName;

    if (deletedAudioId) {
      const audioRec = await idbRequest<AudioFileRecord | undefined>(audioStore.get(deletedAudioId));
      if (audioRec) {
        cachedDurationSec = audioRec.durationSec || cachedDurationSec;
        cachedSizeBytes = audioRec.sizeBytes || audioRec.blob.size || cachedSizeBytes;
        cachedFormatLabel = audioRec.formatLabel || cachedFormatLabel;
        cachedOriginalName = audioRec.originalName || cachedOriginalName;
      }
      const allSlokas = await idbRequest<Array<Partial<SlokaEntry>>>(slokaStore.getAll());
      const stillReferenced = allSlokas.some(
        (s) => s.id !== slokaId && s.audioId === deletedAudioId
      );
      if (stillReferenced) {
        deletedAudioId = null;
      } else {
        freedBytes = audioRec ? audioRec.sizeBytes || audioRec.blob.size || 0 : 0;
        audioStore.delete(deletedAudioId);
      }
    }

    updatedSloka = {
      ...existing,
      audioId: null,
      cloudOnly: true,
      driveFileId: driveInfo.driveFileId,
      driveFileName: driveInfo.driveFileName,
      driveSyncedAt: driveInfo.driveSyncedAt,
      cachedDurationSec,
      cachedSizeBytes,
      cachedFormatLabel,
      cachedOriginalName,
      updatedAt: Date.now(),
    };
    slokaStore.put(updatedSloka);
  });

  return { sloka: updatedSloka, deletedAudioId, freedBytes };
}

export async function restoreAudioBlobForSloka(
  slokaId: string,
  blob: Blob,
  meta: {
    fileName: string;
    mimeType?: string;
    driveFileId: string;
    driveFileName: string;
    fallbackDurationSec?: number;
  }
): Promise<{ sloka: SlokaEntry; audio: AudioFileSummary }> {
  const mimeType = meta.mimeType || blob.type || guessMimeFromFilename(meta.fileName);
  const file = new File([blob], meta.fileName, { type: mimeType });
  const probe = await probeAndDecodeAudio(file);
  const durationSec =
    probe.supported && probe.durationSec > 0
      ? probe.durationSec
      : meta.fallbackDurationSec ?? 0;
  const peaks =
    probe.supported && probe.peaks.length > 0
      ? probe.peaks
      : generateFallbackPeaks(`${meta.fileName}-${file.size}`, 72);

  const now = Date.now();
  const audioId = `audio-${now}-${Math.random().toString(36).slice(2, 8)}`;
  const formatLabel = getAudioFormatLabel(meta.fileName, mimeType);

  let updatedSloka!: SlokaEntry;
  let audioRecord!: AudioFileRecord;

  await runTx([AUDIO_STORE, SLOKA_STORE], 'readwrite', async (tx) => {
    const slokaStore = tx.objectStore(SLOKA_STORE);
    const audioStore = tx.objectStore(AUDIO_STORE);
    const raw = await idbRequest<Partial<SlokaEntry> | undefined>(slokaStore.get(slokaId));
    if (!raw) throw new Error('Sloka not found.');
    const existing = normalizeSloka(raw, 0);

    audioRecord = {
      id: audioId,
      title: existing.title,
      originalName: meta.fileName,
      mimeType,
      formatLabel,
      sizeBytes: file.size,
      durationSec,
      peaks,
      blob: file,
      isSeeded: false,
      createdAt: existing.createdAt,
      updatedAt: now,
    };

    updatedSloka = {
      ...existing,
      audioId,
      cloudOnly: false,
      driveFileId: meta.driveFileId,
      driveFileName: meta.driveFileName,
      driveSyncedAt: now,
      cachedDurationSec: durationSec || existing.cachedDurationSec,
      cachedSizeBytes: file.size || existing.cachedSizeBytes,
      cachedFormatLabel: formatLabel,
      cachedOriginalName: meta.fileName,
      updatedAt: now,
    };

    audioStore.put(audioRecord);
    slokaStore.put(updatedSloka);
  });

  return { sloka: updatedSloka, audio: toAudioSummary(audioRecord) };
}

export async function importNewSlokaFromDrive(
  blob: Blob,
  meta: {
    id?: string;
    title: string;
    category: SlokaCategory;
    fileName: string;
    mimeType?: string;
    driveFileId: string;
    driveFileName: string;
    tags?: string[];
    telugu?: string;
    sanskrit?: string;
    transliteration?: string;
    meaning?: string;
    notes?: string;
    favorite?: boolean;
    learningStatus?: LearningStatus;
    playCount?: number;
    bookmarks?: SlokaBookmark[];
    queueOrder: number;
    categoryOrder: number;
    fallbackDurationSec?: number;
  }
): Promise<{ sloka: SlokaEntry; audio: AudioFileSummary }> {
  const mimeType = meta.mimeType || blob.type || guessMimeFromFilename(meta.fileName);
  const file = new File([blob], meta.fileName, { type: mimeType });
  const probe = await probeAndDecodeAudio(file);
  const durationSec =
    probe.supported && probe.durationSec > 0
      ? probe.durationSec
      : meta.fallbackDurationSec ?? 0;
  const peaks =
    probe.supported && probe.peaks.length > 0
      ? probe.peaks
      : generateFallbackPeaks(`${meta.fileName}-${file.size}`, 72);

  const now = Date.now();
  const uid = `${now}-${Math.random().toString(36).slice(2, 8)}`;
  const audioId = `audio-${uid}`;
  const slokaId = meta.id || `sloka-${uid}`;
  const formatLabel = getAudioFormatLabel(meta.fileName, mimeType);
  const title = (meta.title.trim() || cleanTitleFromFilename(meta.fileName)).slice(0, 120);

  const audioRecord: AudioFileRecord = {
    id: audioId,
    title,
    originalName: meta.fileName,
    mimeType,
    formatLabel,
    sizeBytes: file.size,
    durationSec,
    peaks,
    blob: file,
    isSeeded: false,
    createdAt: now,
    updatedAt: now,
  };

  const slokaRecord: SlokaEntry = {
    id: slokaId,
    title,
    category: meta.category || 'Daily Chants',
    tags: meta.tags ?? [],
    telugu: meta.telugu ?? '',
    sanskrit: meta.sanskrit ?? '',
    transliteration: meta.transliteration ?? '',
    meaning: meta.meaning ?? '',
    source: 'Restored from Google Drive',
    notes: meta.notes ?? '',
    audioId,
    favorite: Boolean(meta.favorite),
    learningStatus: meta.learningStatus ?? 'New',
    playCount: meta.playCount ?? 0,
    lastPositionSec: 0,
    bookmarks: meta.bookmarks ?? [],
    queueOrder: meta.queueOrder,
    categoryOrder: meta.categoryOrder,
    driveFileId: meta.driveFileId,
    driveFileName: meta.driveFileName,
    driveSyncedAt: now,
    cloudOnly: false,
    cachedDurationSec: durationSec,
    cachedSizeBytes: file.size,
    cachedFormatLabel: formatLabel,
    cachedOriginalName: meta.fileName,
    createdAt: now,
    updatedAt: now,
  };

  await runTx([AUDIO_STORE, SLOKA_STORE], 'readwrite', async (tx) => {
    tx.objectStore(AUDIO_STORE).put(audioRecord);
    tx.objectStore(SLOKA_STORE).put(slokaRecord);
  });

  return { sloka: slokaRecord, audio: toAudioSummary(audioRecord) };
}

export async function deleteSlokaAndAudio(
  slokaId: string
): Promise<{ deletedAudioId: string | null; freedBytes: number }> {
  let deletedAudioId: string | null = null;
  let freedBytes = 0;

  await runTx([SLOKA_STORE, AUDIO_STORE, META_STORE], 'readwrite', async (tx) => {
    const slokaStore = tx.objectStore(SLOKA_STORE);
    const audioStore = tx.objectStore(AUDIO_STORE);
    const metaStore = tx.objectStore(META_STORE);
    const raw = await idbRequest<Partial<SlokaEntry> | undefined>(slokaStore.get(slokaId));
    if (!raw) return;

    deletedAudioId = raw.audioId ?? null;
    slokaStore.delete(slokaId);
    if (deletedAudioId) {
      const remainingSlokas = await idbRequest<Array<Partial<SlokaEntry>>>(slokaStore.getAll());
      const stillReferenced = remainingSlokas.some(
        (s) => s.id !== slokaId && s.audioId === deletedAudioId
      );
      if (stillReferenced) {
        deletedAudioId = null;
      } else {
        const audioRec = await idbRequest<AudioFileRecord | undefined>(audioStore.get(deletedAudioId));
        if (audioRec) freedBytes = audioRec.sizeBytes || audioRec.blob.size || 0;
        audioStore.delete(deletedAudioId);
      }
    }

    // Clean up any companion Meaning/Image/Audio attachments linked to this sloka
    const prefix = `${ATTACHMENT_KEY_PREFIX}${slokaId}:`;
    const metaKeys = await idbRequest<IDBValidKey[]>(metaStore.getAllKeys());
    for (const k of metaKeys) {
      if (typeof k === 'string' && k.startsWith(prefix)) {
        metaStore.delete(k);
      }
    }
  });

  return { deletedAudioId, freedBytes };
}

export async function addBookmarkToSloka(
  slokaId: string,
  label: string,
  timeSec: number
): Promise<SlokaEntry> {
  const bookmark: SlokaBookmark = {
    id: `bm-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    label: label.trim() || `Verse at ${Math.floor(timeSec)}s`,
    timeSec: Math.max(0, timeSec),
    createdAt: Date.now(),
  };

  let next!: SlokaEntry;
  await runTx([SLOKA_STORE], 'readwrite', async (tx) => {
    const store = tx.objectStore(SLOKA_STORE);
    const raw = await idbRequest<Partial<SlokaEntry> | undefined>(store.get(slokaId));
    if (!raw) throw new Error('Sloka not found.');
    const existing = normalizeSloka(raw, 0);
    const bookmarks = [...existing.bookmarks, bookmark].sort((a, b) => a.timeSec - b.timeSec);
    next = { ...existing, bookmarks, updatedAt: Date.now() };
    store.put(next);
  });
  return next;
}

export async function removeBookmarkFromSloka(
  slokaId: string,
  bookmarkId: string
): Promise<SlokaEntry> {
  let next!: SlokaEntry;
  await runTx([SLOKA_STORE], 'readwrite', async (tx) => {
    const store = tx.objectStore(SLOKA_STORE);
    const raw = await idbRequest<Partial<SlokaEntry> | undefined>(store.get(slokaId));
    if (!raw) throw new Error('Sloka not found.');
    const existing = normalizeSloka(raw, 0);
    const bookmarks = existing.bookmarks.filter((b) => b.id !== bookmarkId);
    next = { ...existing, bookmarks, updatedAt: Date.now() };
    store.put(next);
  });
  return next;
}

export async function exportAudioFile(audioId: string): Promise<DeviceSaveResult> {
  const record = await getAudioBlob(audioId);
  if (!record) throw new Error('Stored audio file could not be found.');
  const fileName =
    record.originalName || `${record.title}.${record.formatLabel.toLowerCase()}`;
  return saveAudioToDownloads(record.blob, fileName);
}

export async function exportAudioFileToMusicFolder(
  audioId: string
): Promise<DeviceSaveResult> {
  const record = await getAudioBlob(audioId);
  if (!record) throw new Error('Stored audio file could not be found.');
  const fileName =
    record.originalName || `${record.title}.${record.formatLabel.toLowerCase()}`;
  return saveAudioToMusicFolder(record.blob, fileName, { interactivePicker: true });
}

function guessMimeFromFilename(filename: string): string {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (lower.endsWith('.m4a')) return 'audio/mp4';
  if (lower.endsWith('.aac')) return 'audio/aac';
  if (lower.endsWith('.ogg')) return 'audio/ogg';
  if (lower.endsWith('.opus')) return 'audio/opus';
  if (lower.endsWith('.flac')) return 'audio/flac';
  if (lower.endsWith('.webm')) return 'audio/webm';
  return 'audio/mpeg';
}

const ATTACHMENT_KEY_PREFIX = 'sloka-att:';
const WALLPAPER_KEY_PREFIX = 'wallpaper:';

interface MetaAttachmentEntry extends SlokaAttachmentRecord {
  key: string;
}

export async function loadAllAttachmentCounts(): Promise<Record<string, SlokaAttachmentCounts>> {
  const db = await openDatabase();
  const tx = db.transaction(META_STORE, 'readonly');
  const all = await idbRequest<Array<{ key: string } & Partial<MetaAttachmentEntry>>>(
    tx.objectStore(META_STORE).getAll()
  );
  const counts: Record<string, SlokaAttachmentCounts> = {};
  for (const item of all) {
    if (typeof item?.key !== 'string' || !item.key.startsWith(ATTACHMENT_KEY_PREFIX)) continue;
    if (!item.slokaId || !item.kind) continue;
    if (!counts[item.slokaId]) {
      counts[item.slokaId] = { meaning: 0, image: 0, audio: 0 };
    }
    if (item.kind === 'meaning') counts[item.slokaId].meaning += 1;
    else if (item.kind === 'image') counts[item.slokaId].image += 1;
    else if (item.kind === 'audio') counts[item.slokaId].audio += 1;
  }
  return counts;
}

export async function listSlokaAttachments(slokaId: string): Promise<SlokaAttachmentRecord[]> {
  const db = await openDatabase();
  const tx = db.transaction(META_STORE, 'readonly');
  const prefix = `${ATTACHMENT_KEY_PREFIX}${slokaId}:`;
  const all = await idbRequest<Array<{ key: string } & Partial<MetaAttachmentEntry>>>(
    tx.objectStore(META_STORE).getAll()
  );
  return all
    .filter(
      (item): item is MetaAttachmentEntry =>
        typeof item?.key === 'string' &&
        item.key.startsWith(prefix) &&
        typeof item.id === 'string' &&
        typeof item.kind === 'string'
    )
    .map((item) => ({
      id: item.id,
      slokaId: item.slokaId,
      kind: item.kind,
      label: item.label || item.fileName || 'Attachment',
      fileName: item.fileName || 'attachment',
      mimeType: item.mimeType || 'application/octet-stream',
      sizeBytes: item.sizeBytes || (item.blob instanceof Blob ? item.blob.size : 0),
      blob: item.blob instanceof Blob ? item.blob : undefined,
      textContent: typeof item.textContent === 'string' ? item.textContent : undefined,
      createdAt: item.createdAt || Date.now(),
      updatedAt: item.updatedAt || Date.now(),
    }))
    .sort((a, b) => b.createdAt - a.createdAt);
}

export async function saveSlokaAttachment(input: {
  slokaId: string;
  kind: SlokaAttachmentKind;
  label?: string;
  file?: File;
  textContent?: string;
}): Promise<SlokaAttachmentRecord> {
  const now = Date.now();
  const id = `att-${now}-${Math.random().toString(36).slice(2, 8)}`;
  const fileName = input.file?.name || `${input.kind}-${now}.txt`;
  const mimeType =
    input.file?.type ||
    (input.kind === 'audio'
      ? guessMimeFromFilename(fileName)
      : input.kind === 'image'
      ? 'image/jpeg'
      : 'text/plain');
  const sizeBytes =
    input.file?.size ??
    (input.textContent ? new Blob([input.textContent], { type: 'text/plain' }).size : 0);

  const record: MetaAttachmentEntry = {
    key: `${ATTACHMENT_KEY_PREFIX}${input.slokaId}:${id}`,
    id,
    slokaId: input.slokaId,
    kind: input.kind,
    label: (input.label?.trim() || fileName.replace(/\.[^.]+$/, '')).slice(0, 120),
    fileName,
    mimeType,
    sizeBytes,
    blob: input.file,
    textContent: input.textContent,
    createdAt: now,
    updatedAt: now,
  };

  await runTx([META_STORE], 'readwrite', async (tx) => {
    tx.objectStore(META_STORE).put(record);
  });

  return {
    id: record.id,
    slokaId: record.slokaId,
    kind: record.kind,
    label: record.label,
    fileName: record.fileName,
    mimeType: record.mimeType,
    sizeBytes: record.sizeBytes,
    blob: record.blob,
    textContent: record.textContent,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

export async function deleteSlokaAttachment(slokaId: string, attachmentId: string): Promise<void> {
  await runTx([META_STORE], 'readwrite', async (tx) => {
    tx.objectStore(META_STORE).delete(`${ATTACHMENT_KEY_PREFIX}${slokaId}:${attachmentId}`);
  });
}

export interface StoredWallpaperRecord {
  targetKey: string; // e.g. 'tab:library' | 'category:Devi'
  blob: Blob;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  updatedAt: number;
}

interface MetaWallpaperEntry extends StoredWallpaperRecord {
  key: string;
}

export async function loadAllWallpapers(): Promise<StoredWallpaperRecord[]> {
  const db = await openDatabase();
  const tx = db.transaction(META_STORE, 'readonly');
  const all = await idbRequest<Array<{ key: string } & Partial<MetaWallpaperEntry>>>(
    tx.objectStore(META_STORE).getAll()
  );
  return all
    .filter(
      (item): item is MetaWallpaperEntry =>
        typeof item?.key === 'string' &&
        item.key.startsWith(WALLPAPER_KEY_PREFIX) &&
        item.blob instanceof Blob
    )
    .map((item) => ({
      targetKey: item.targetKey || item.key.slice(WALLPAPER_KEY_PREFIX.length),
      blob: item.blob,
      fileName: item.fileName || 'wallpaper.jpg',
      mimeType: item.mimeType || item.blob.type || 'image/jpeg',
      sizeBytes: item.sizeBytes || item.blob.size || 0,
      updatedAt: item.updatedAt || Date.now(),
    }));
}

export async function saveWallpaperBlob(
  targetKey: string,
  file: File
): Promise<StoredWallpaperRecord> {
  const record: MetaWallpaperEntry = {
    key: `${WALLPAPER_KEY_PREFIX}${targetKey}`,
    targetKey,
    blob: file,
    fileName: file.name,
    mimeType: file.type || 'image/jpeg',
    sizeBytes: file.size,
    updatedAt: Date.now(),
  };
  await runTx([META_STORE], 'readwrite', async (tx) => {
    tx.objectStore(META_STORE).put(record);
  });
  return {
    targetKey: record.targetKey,
    blob: record.blob,
    fileName: record.fileName,
    mimeType: record.mimeType,
    sizeBytes: record.sizeBytes,
    updatedAt: record.updatedAt,
  };
}

export async function deleteWallpaperBlob(targetKey: string): Promise<void> {
  await runTx([META_STORE], 'readwrite', async (tx) => {
    tx.objectStore(META_STORE).delete(`${WALLPAPER_KEY_PREFIX}${targetKey}`);
  });
}

export async function clearAllWallpapers(): Promise<void> {
  const db = await openDatabase();
  await runTx([META_STORE], 'readwrite', async (tx) => {
    const store = tx.objectStore(META_STORE);
    const keys = await idbRequest<IDBValidKey[]>(store.getAllKeys());
    for (const k of keys) {
      if (typeof k === 'string' && k.startsWith(WALLPAPER_KEY_PREFIX)) {
        store.delete(k);
      }
    }
  });
  void db;
}

/**
 * Asks the browser / Android WebView to keep IndexedDB audio storage persistent
 * so it is not evicted automatically during updates or low-storage cleanup.
 */
export async function requestPersistentStorage(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.storage?.persist) return false;
  try {
    const already = await navigator.storage.persisted?.();
    if (already) return true;
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

export async function exportLibraryToBackupBlob(): Promise<{
  blob: Blob;
  trackCount: number;
  audioCount: number;
}> {
  const db = await openDatabase();
  const tx = db.transaction([SLOKA_STORE, AUDIO_STORE, META_STORE], 'readonly');
  const [rawSlokas, rawAudio, savedCats, hiddenDefaults] = await Promise.all([
    idbRequest<Array<Partial<SlokaEntry>>>(tx.objectStore(SLOKA_STORE).getAll()),
    idbRequest<AudioFileRecord[]>(tx.objectStore(AUDIO_STORE).getAll()),
    idbRequest<{ key: string; value: string[] } | undefined>(
      tx.objectStore(META_STORE).get('custom-categories')
    ),
    idbRequest<{ key: string; value: string[] } | undefined>(
      tx.objectStore(META_STORE).get('hidden-default-categories')
    ),
  ]);

  const slokas = rawSlokas
    .filter((entry) => entry && typeof entry === 'object')
    .map((entry, idx) => normalizeSloka(entry, idx));

  const serializedAudio: SerializedAudioEntry[] = [];
  for (const rec of rawAudio) {
    if (!rec || !(rec.blob instanceof Blob)) continue;
    const bytes = new Uint8Array(await rec.blob.arrayBuffer());
    serializedAudio.push({
      id: rec.id,
      title: rec.title,
      originalName: rec.originalName,
      mimeType: rec.mimeType,
      formatLabel: rec.formatLabel,
      sizeBytes: rec.sizeBytes || bytes.byteLength,
      durationSec: rec.durationSec,
      peaks: Array.isArray(rec.peaks) ? rec.peaks : [],
      isSeeded: Boolean(rec.isSeeded),
      createdAt: rec.createdAt,
      updatedAt: rec.updatedAt,
      base64Data: bytesToBase64(bytes),
    });
  }

  const payload: LocalLibraryBackup = {
    app: LOCAL_BACKUP_APP_ID,
    version: LOCAL_BACKUP_VERSION,
    exportedAt: Date.now(),
    customCategories: Array.isArray(savedCats?.value) ? savedCats.value : [],
    hiddenDefaultCategories: Array.isArray(hiddenDefaults?.value) ? hiddenDefaults.value : [],
    slokas,
    audioFiles: serializedAudio,
  };

  return {
    blob: new Blob([JSON.stringify(payload)], { type: 'application/json' }),
    trackCount: slokas.length,
    audioCount: serializedAudio.length,
  };
}

export async function importLibraryFromBackupJson(rawText: string): Promise<{
  restoredTracks: number;
  restoredAudioFiles: number;
  skippedExisting: number;
}> {
  const parsed = parseLocalBackupJson(rawText);
  if (!parsed.ok) {
    throw new Error(parsed.error);
  }
  const backup = parsed.backup;

  let restoredTracks = 0;
  let restoredAudioFiles = 0;
  let skippedExisting = 0;

  await runTx([SLOKA_STORE, AUDIO_STORE, META_STORE], 'readwrite', async (tx) => {
    const slokaStore = tx.objectStore(SLOKA_STORE);
    const audioStore = tx.objectStore(AUDIO_STORE);
    const metaStore = tx.objectStore(META_STORE);

    // Restore any missing audio blobs without overwriting existing local copies
    for (const entry of backup.audioFiles) {
      const existingAudio = await idbRequest<AudioFileRecord | undefined>(audioStore.get(entry.id));
      if (existingAudio) continue;
      const bytes = base64ToBytes(entry.base64Data);
      const copyBuffer = new Uint8Array(bytes.byteLength);
      copyBuffer.set(bytes);
      const blob = new Blob([copyBuffer.buffer], { type: entry.mimeType || 'audio/mpeg' });
      const record: AudioFileRecord = {
        id: entry.id,
        title: entry.title,
        originalName: entry.originalName,
        mimeType: entry.mimeType,
        formatLabel: entry.formatLabel,
        sizeBytes: entry.sizeBytes || blob.size,
        durationSec: entry.durationSec,
        peaks: entry.peaks,
        blob,
        isSeeded: entry.isSeeded,
        createdAt: entry.createdAt,
        updatedAt: entry.updatedAt,
      };
      audioStore.put(record);
      restoredAudioFiles += 1;
    }

    // Restore tracks non-destructively (keep existing local tracks untouched unless missing audio)
    for (const s of backup.slokas) {
      const existingSloka = await idbRequest<Partial<SlokaEntry> | undefined>(slokaStore.get(s.id));
      if (existingSloka) {
        if (!existingSloka.audioId && s.audioId) {
          slokaStore.put({ ...existingSloka, audioId: s.audioId, cloudOnly: false });
          restoredTracks += 1;
        } else {
          skippedExisting += 1;
        }
        continue;
      }
      slokaStore.put(s);
      restoredTracks += 1;
    }

    // Merge custom categories non-destructively
    const existingCatsRec = await idbRequest<{ key: string; value: string[] } | undefined>(
      metaStore.get('custom-categories')
    );
    const catSet = new Set<string>();
    const mergedCats: string[] = [];
    for (const c of [...(existingCatsRec?.value ?? []), ...backup.customCategories]) {
      const trimmed = typeof c === 'string' ? c.trim() : '';
      if (!trimmed || DEFAULT_CATEGORIES.includes(trimmed as never)) continue;
      const lower = trimmed.toLowerCase();
      if (catSet.has(lower)) continue;
      catSet.add(lower);
      mergedCats.push(trimmed);
    }
    metaStore.put({ key: 'custom-categories', value: mergedCats });
    metaStore.put({ key: 'seeded-v2', value: true });
  });

  return { restoredTracks, restoredAudioFiles, skippedExisting };
}
