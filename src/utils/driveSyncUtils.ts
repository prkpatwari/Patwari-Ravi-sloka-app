import type {
  AudioFileSummary,
  DriveFolderFile,
  DriveLibraryManifest,
  SlokaEntry,
} from '../types/sloka';

type DriveManifestSloka = DriveLibraryManifest['slokas'][number];

/**
 * Matches a local sloka to an existing file in the app's Google Drive folder
 * so backups update the existing Drive file instead of creating duplicates.
 * Priority: exact driveFileId -> appProperties.slokaId -> case-insensitive fileName.
 */
export function findMatchingDriveFileId(
  sloka: Pick<SlokaEntry, 'id' | 'driveFileId'>,
  targetFileName: string,
  driveAudioFiles: DriveFolderFile[]
): string | undefined {
  if (sloka.driveFileId) {
    const byId = driveAudioFiles.find((f) => f.id === sloka.driveFileId);
    if (byId) return byId.id;
  }

  const bySlokaId = driveAudioFiles.find(
    (f) => f.appProperties?.slokaId && f.appProperties.slokaId === sloka.id
  );
  if (bySlokaId) return bySlokaId.id;

  const lowerName = targetFileName.trim().toLowerCase();
  if (lowerName) {
    const byName = driveAudioFiles.find(
      (f) => f.name.trim().toLowerCase() === lowerName
    );
    if (byName) return byName.id;
  }

  return undefined;
}

/**
 * Finds the matching local sloka for a given Drive audio file.
 * Priority: driveFileId -> appProperties.slokaId -> matching manifest entry id/fileName.
 */
export function findMatchingLocalSloka(
  file: DriveFolderFile,
  localSlokas: SlokaEntry[],
  manifest?: DriveLibraryManifest | null
): SlokaEntry | undefined {
  const byDriveId = localSlokas.find((s) => s.driveFileId === file.id);
  if (byDriveId) return byDriveId;

  const propSlokaId = file.appProperties?.slokaId;
  if (propSlokaId) {
    const byProp = localSlokas.find((s) => s.id === propSlokaId);
    if (byProp) return byProp;
  }

  const manifestEntry = manifest?.slokas.find(
    (m) => m.driveFileId === file.id || (propSlokaId && m.id === propSlokaId)
  );
  if (manifestEntry) {
    const byManifestId = localSlokas.find((s) => s.id === manifestEntry.id);
    if (byManifestId) return byManifestId;
  }

  const lowerDriveName = file.name.trim().toLowerCase();
  if (lowerDriveName) {
    const byFileName = localSlokas.find(
      (s) =>
        s.driveFileName?.trim().toLowerCase() === lowerDriveName ||
        s.cachedOriginalName?.trim().toLowerCase() === lowerDriveName
    );
    if (byFileName) return byFileName;
  }

  return undefined;
}

/**
 * Returns Drive audio files that are missing a playable local audio blob
 * (new remote files, cloud-only offloaded files, or broken local audioId references).
 */
export function computeMissingDriveFiles(
  driveAudioFiles: DriveFolderFile[],
  localSlokas: SlokaEntry[],
  audioById: Record<string, AudioFileSummary>,
  manifest?: DriveLibraryManifest | null
): DriveFolderFile[] {
  return driveAudioFiles.filter((file) => {
    const match = findMatchingLocalSloka(file, localSlokas, manifest);
    if (!match || !match.audioId) return true;
    return !audioById[match.audioId];
  });
}

/**
 * Non-destructively merges local library state with an existing Drive manifest
 * so updating a backup never deletes previously backed-up tracks or categories.
 */
export function mergeManifestForSave(input: {
  appName: string;
  localSlokas: SlokaEntry[];
  localCustomCategories: string[];
  audioById: Record<string, AudioFileSummary>;
  overrideDriveRefs: Map<string, { driveFileId: string; driveFileName: string }>;
  existingManifest?: DriveLibraryManifest | null;
  now?: number;
}): DriveLibraryManifest {
  const {
    appName,
    localSlokas,
    localCustomCategories,
    audioById,
    overrideDriveRefs,
    existingManifest,
    now = Date.now(),
  } = input;

  const localEntries: DriveManifestSloka[] = localSlokas.map((s) => {
    const audio = s.audioId ? audioById[s.audioId] : undefined;
    const override = overrideDriveRefs.get(s.id);
    return {
      id: s.id,
      title: s.title,
      category: s.category,
      tags: s.tags,
      telugu: s.telugu,
      sanskrit: s.sanskrit,
      transliteration: s.transliteration,
      meaning: s.meaning,
      source: s.source,
      notes: s.notes,
      favorite: s.favorite,
      learningStatus: s.learningStatus,
      playCount: s.playCount,
      lastPositionSec: s.lastPositionSec,
      bookmarks: s.bookmarks,
      queueOrder: s.queueOrder,
      categoryOrder: s.categoryOrder,
      driveFileId: override?.driveFileId ?? s.driveFileId,
      driveFileName: override?.driveFileName ?? s.driveFileName,
      cachedDurationSec: audio?.durationSec ?? s.cachedDurationSec,
      cachedSizeBytes: audio?.sizeBytes ?? s.cachedSizeBytes,
      cachedFormatLabel: audio?.formatLabel ?? s.cachedFormatLabel,
      cachedOriginalName: audio?.originalName ?? s.cachedOriginalName,
      createdAt: s.createdAt,
      updatedAt: s.updatedAt,
    };
  });

  const mergedById = new Map<string, DriveManifestSloka>();
  const localDriveIds = new Set<string>();

  for (const entry of localEntries) {
    mergedById.set(entry.id, entry);
    if (entry.driveFileId) localDriveIds.add(entry.driveFileId);
  }

  // Preserve remote entries that aren't present on this device yet
  if (existingManifest?.slokas) {
    for (const remote of existingManifest.slokas) {
      if (mergedById.has(remote.id)) continue;
      if (remote.driveFileId && localDriveIds.has(remote.driveFileId)) continue;
      mergedById.set(remote.id, remote);
    }
  }

  const categorySet = new Set<string>();
  const mergedCategories: string[] = [];
  for (const cat of [
    ...(existingManifest?.customCategories ?? []),
    ...localCustomCategories,
  ]) {
    const trimmed = cat.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (categorySet.has(key)) continue;
    categorySet.add(key);
    mergedCategories.push(trimmed);
  }

  return {
    version: 1,
    appName,
    updatedAt: now,
    customCategories: mergedCategories,
    slokas: Array.from(mergedById.values()),
  };
}
