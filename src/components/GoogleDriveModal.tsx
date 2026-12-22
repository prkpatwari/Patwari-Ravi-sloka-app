import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  CloudDownload,
  CloudUpload,
  Download,
  ExternalLink,
  Folder,
  HardDrive,
  LogOut,
  RefreshCw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import type {
  AudioFileSummary,
  DriveFolderFile,
  DriveLibraryManifest,
  SlokaEntry,
} from '../types/sloka';
import {
  APP_DRIVE_FOLDER_NAME,
  deleteDriveFile,
  downloadDriveFileBlob,
  DriveAuthError,
  getOrCreateAppFolder,
  listAppFolderFiles,
  loadLibraryManifestFromDrive,
  MANIFEST_FILE_NAME,
  saveLibraryManifestToDrive,
  uploadFileToDriveFolder,
} from '../services/googleDrive';
import {
  getCachedDriveAccessToken,
  initGoogleAuth,
  signInWithGoogleForDrive,
  signOutGoogleDrive,
} from '../services/googleAuth';
import {
  exportLibraryToBackupBlob,
  getAudioBlob,
  importLibraryFromBackupJson,
} from '../services/storageDb';
import { formatFileSize } from '../utils/audioUtils';
import { buildBackupFileName } from '../utils/backupFileUtils';
import { getNextCategoryOrder } from '../utils/categoryUtils';
import {
  computeMissingDriveFiles,
  describeGoogleAuthError,
  findMatchingDriveFileId,
  findMatchingLocalSloka,
  mergeManifestForSave,
} from '../utils/driveSyncUtils';
import { ConfirmActionModal } from './ConfirmActionModal';

const AUTO_RESTORE_KEY = 'patwari-ravi-drive-auto-restore-v1';

function loadAutoRestorePref(): boolean {
  try {
    const raw = window.localStorage.getItem(AUTO_RESTORE_KEY);
    if (raw === 'false') return false;
    return true;
  } catch {
    return true;
  }
}

interface GoogleDriveModalProps {
  open: boolean;
  slokas: SlokaEntry[];
  audioById: Record<string, AudioFileSummary>;
  customCategories: string[];
  onClose: () => void;
  onMarkBackedUp: (
    slokaId: string,
    driveInfo: { driveFileId: string; driveFileName: string; driveSyncedAt: number }
  ) => Promise<void>;
  onOffloadLocalAudio: (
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
  ) => Promise<number>;
  onRestoreExistingSloka: (
    slokaId: string,
    blob: Blob,
    meta: {
      fileName: string;
      mimeType?: string;
      driveFileId: string;
      driveFileName: string;
      fallbackDurationSec?: number;
    }
  ) => Promise<void>;
  onImportNewFromDrive: (
    blob: Blob,
    meta: {
      id?: string;
      title: string;
      category: string;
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
      learningStatus?: SlokaEntry['learningStatus'];
      playCount?: number;
      bookmarks?: SlokaEntry['bookmarks'];
      queueOrder: number;
      categoryOrder: number;
      fallbackDurationSec?: number;
    }
  ) => Promise<void>;
  onMergeCustomCategories: (cats: string[]) => void;
  onReloadLibrary: () => Promise<void>;
  onToast: (message: string, tone?: 'info' | 'success' | 'error' | 'warning') => void;
  initialSubTab?: 'backup' | 'restore';
}

interface PendingConfirmState {
  title: string;
  description: string;
  items?: string[];
  confirmLabel: string;
  tone: 'danger' | 'warning' | 'primary';
  run: () => Promise<void>;
}

function sanitizeFileName(name: string): string {
  return name.replace(/[\\/:*?"<>|]+/g, '_').trim() || 'sloka-audio.wav';
}

export function GoogleDriveModal({
  open,
  slokas,
  audioById,
  customCategories,
  onClose,
  onMarkBackedUp,
  onOffloadLocalAudio,
  onRestoreExistingSloka,
  onImportNewFromDrive,
  onMergeCustomCategories,
  onReloadLibrary,
  onToast,
  initialSubTab = 'backup',
}: GoogleDriveModalProps) {
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [offlineBusy, setOfflineBusy] = useState(false);
  const [offlineStatus, setOfflineStatus] = useState<string | null>(null);
  const backupFileInputRef = useRef<HTMLInputElement | null>(null);

  const [subTab, setSubTab] = useState<'backup' | 'restore'>(initialSubTab);
  const [folderId, setFolderId] = useState<string | null>(null);
  const [driveFiles, setDriveFiles] = useState<DriveFolderFile[]>([]);
  const [manifest, setManifest] = useState<DriveLibraryManifest | null>(null);
  const [loadingDrive, setLoadingDrive] = useState(false);
  const [driveError, setDriveError] = useState<string | null>(null);
  const [busyMessage, setBusyMessage] = useState<string | null>(null);
  const [confirmState, setConfirmState] = useState<PendingConfirmState | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [autoRestoreEnabled, setAutoRestoreEnabled] = useState<boolean>(loadAutoRestorePref);
  const autoRestoredTokenRef = useRef<string | null>(null);
  const slokasRef = useRef<SlokaEntry[]>(slokas);
  const audioByIdRef = useRef<Record<string, AudioFileSummary>>(audioById);

  slokasRef.current = slokas;
  audioByIdRef.current = audioById;

  useEffect(() => {
    try {
      window.localStorage.setItem(AUTO_RESTORE_KEY, String(autoRestoreEnabled));
    } catch {
      // ignore storage errors
    }
  }, [autoRestoreEnabled]);

  useEffect(() => {
    if (open) setSubTab(initialSubTab);
  }, [open, initialSubTab]);

  useEffect(() => {
    const unsub = initGoogleAuth(
      (signedInUser, accessToken) => {
        setUser(signedInUser);
        setToken(accessToken);
        setNeedsAuth(false);
        setIsCheckingAuth(false);
      },
      () => {
        setUser(null);
        setToken(null);
        setNeedsAuth(true);
        setIsCheckingAuth(false);
        setFolderId(null);
        setDriveFiles([]);
        setManifest(null);
        autoRestoredTokenRef.current = null;
      }
    );
    return unsub;
  }, []);

  const handleDriveError = useCallback((err: unknown) => {
    if (err instanceof DriveAuthError) {
      setToken(null);
      setNeedsAuth(true);
      setAuthNotice(err.message);
      setDriveError(null);
      return;
    }
    const msg = err instanceof Error ? err.message : 'Google Drive operation failed.';
    setDriveError(msg);
  }, []);

  const refreshDriveFolder = useCallback(
    async (
      activeToken: string
    ): Promise<{
      folderId: string;
      files: DriveFolderFile[];
      manifest: DriveLibraryManifest | null;
    } | null> => {
      setLoadingDrive(true);
      setDriveError(null);
      try {
        const folder = await getOrCreateAppFolder(activeToken);
        setFolderId(folder.id);
        const files = await listAppFolderFiles(activeToken, folder.id);
        setDriveFiles(files);

        const manifestFile = files.find((f) => f.name === MANIFEST_FILE_NAME);
        let loaded: DriveLibraryManifest | null = null;
        if (manifestFile) {
          loaded = await loadLibraryManifestFromDrive(activeToken, manifestFile.id);
          setManifest(loaded);
        } else {
          setManifest(null);
        }
        return { folderId: folder.id, files, manifest: loaded };
      } catch (err) {
        handleDriveError(err);
        return null;
      } finally {
        setLoadingDrive(false);
      }
    },
    [handleDriveError]
  );

  useEffect(() => {
    if (!open || needsAuth || !token) return;
    let cancelled = false;

    void (async () => {
      const snapshot = await refreshDriveFolder(token);
      if (cancelled || !snapshot) return;
      if (!autoRestoreEnabled) return;
      if (autoRestoredTokenRef.current === token) return;

      const remoteAudioFiles = snapshot.files.filter(
        (f) =>
          f.name !== MANIFEST_FILE_NAME &&
          f.mimeType !== 'application/vnd.google-apps.folder'
      );
      const missing = computeMissingDriveFiles(
        remoteAudioFiles,
        slokasRef.current,
        audioByIdRef.current,
        snapshot.manifest
      );

      autoRestoredTokenRef.current = token;
      if (missing.length === 0) return;

      try {
        if (snapshot.manifest?.customCategories && snapshot.manifest.customCategories.length > 0) {
          onMergeCustomCategories(snapshot.manifest.customCategories);
        }
        const workingSlokas = [...slokasRef.current];
        let restored = 0;

        for (let i = 0; i < missing.length; i++) {
          if (cancelled) break;
          const file = missing[i];
          setBusyMessage(`Auto-restoring ${i + 1} of ${missing.length}: ${file.name}...`);
          const blob = await downloadDriveFileBlob(token, file.id);

          const manifestEntry = snapshot.manifest?.slokas.find(
            (m) =>
              m.driveFileId === file.id ||
              (file.appProperties?.slokaId && m.id === file.appProperties.slokaId)
          );
          const existingLocal = findMatchingLocalSloka(file, workingSlokas, snapshot.manifest);

          if (existingLocal) {
            await onRestoreExistingSloka(existingLocal.id, blob, {
              fileName: manifestEntry?.cachedOriginalName || file.name,
              mimeType: file.mimeType,
              driveFileId: file.id,
              driveFileName: file.name,
              fallbackDurationSec:
                manifestEntry?.cachedDurationSec ?? existingLocal.cachedDurationSec,
            });
          } else {
            const category =
              manifestEntry?.category ||
              file.appProperties?.category ||
              'Daily Chants';
            const nextQueueOrder =
              workingSlokas.reduce((max, s) => Math.max(max, s.queueOrder), -1) + 1;
            const nextCatOrder = getNextCategoryOrder(workingSlokas, category);

            await onImportNewFromDrive(blob, {
              id: manifestEntry?.id,
              title: manifestEntry?.title || file.appProperties?.title || file.name,
              category,
              fileName: manifestEntry?.cachedOriginalName || file.name,
              mimeType: file.mimeType,
              driveFileId: file.id,
              driveFileName: file.name,
              tags: manifestEntry?.tags,
              telugu: manifestEntry?.telugu,
              sanskrit: manifestEntry?.sanskrit,
              transliteration: manifestEntry?.transliteration,
              meaning: manifestEntry?.meaning,
              notes: manifestEntry?.notes,
              favorite: manifestEntry?.favorite,
              learningStatus: manifestEntry?.learningStatus,
              playCount: manifestEntry?.playCount,
              bookmarks: manifestEntry?.bookmarks,
              queueOrder: manifestEntry?.queueOrder ?? nextQueueOrder,
              categoryOrder: manifestEntry?.categoryOrder ?? nextCatOrder,
              fallbackDurationSec: manifestEntry?.cachedDurationSec,
            });
            workingSlokas.push({
              id: manifestEntry?.id || `auto-imported-${i}`,
              title: file.name,
              category,
              tags: [],
              telugu: '',
              sanskrit: '',
              transliteration: '',
              meaning: '',
              source: '',
              notes: '',
              audioId: 'pending-local',
              favorite: false,
              learningStatus: 'New',
              playCount: 0,
              lastPositionSec: 0,
              bookmarks: [],
              queueOrder: manifestEntry?.queueOrder ?? nextQueueOrder,
              categoryOrder: manifestEntry?.categoryOrder ?? nextCatOrder,
              driveFileId: file.id,
              driveFileName: file.name,
              createdAt: Date.now(),
              updatedAt: Date.now(),
            });
          }
          restored += 1;
        }

        if (restored > 0) {
          onToast(
            `Auto-restored ${restored} missing audio file(s) from Google Drive`,
            'success'
          );
        }
      } catch (err) {
        handleDriveError(err);
      } finally {
        if (!cancelled) setBusyMessage(null);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    open,
    needsAuth,
    token,
    autoRestoreEnabled,
    refreshDriveFolder,
    onMergeCustomCategories,
    onRestoreExistingSloka,
    onImportNewFromDrive,
    onToast,
    handleDriveError,
  ]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busyMessage && !confirmState) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose, busyMessage, confirmState]);

  const localAudioSlokas = useMemo(
    () => slokas.filter((s) => Boolean(s.audioId && audioById[s.audioId])),
    [slokas, audioById]
  );

  const cloudOnlySlokas = useMemo(
    () => slokas.filter((s) => s.cloudOnly && s.driveFileId && !s.audioId),
    [slokas]
  );

  const driveAudioFiles = useMemo(
    () =>
      driveFiles.filter(
        (f) =>
          f.name !== MANIFEST_FILE_NAME &&
          f.mimeType !== 'application/vnd.google-apps.folder'
      ),
    [driveFiles]
  );

  const manifestFile = useMemo(
    () => driveFiles.find((f) => f.name === MANIFEST_FILE_NAME) ?? null,
    [driveFiles]
  );

  const totalLocalBytes = useMemo(
    () => Object.values(audioById).reduce((sum, a) => sum + a.sizeBytes, 0),
    [audioById]
  );

  const totalDriveBytes = useMemo(
    () => driveAudioFiles.reduce((sum, f) => sum + f.size, 0),
    [driveAudioFiles]
  );

  if (!open) return null;

  const ensureTokenAndFolder = async (): Promise<{ activeToken: string; activeFolderId: string }> => {
    const activeToken = token || getCachedDriveAccessToken();
    if (!activeToken) throw new DriveAuthError();
    if (folderId) return { activeToken, activeFolderId: folderId };
    const folder = await getOrCreateAppFolder(activeToken);
    setFolderId(folder.id);
    return { activeToken, activeFolderId: folder.id };
  };

  const buildMergedManifest = (
    overrideDriveRefs: Map<string, { driveFileId: string; driveFileName: string }>,
    existingManifest: DriveLibraryManifest | null
  ): DriveLibraryManifest =>
    mergeManifestForSave({
      appName: APP_DRIVE_FOLDER_NAME,
      localSlokas: slokas,
      localCustomCategories: customCategories,
      audioById,
      overrideDriveRefs,
      existingManifest,
    });

  const handleSignIn = async () => {
    setIsSigningIn(true);
    setAuthNotice(null);
    try {
      const res = await signInWithGoogleForDrive();
      setUser(res.user);
      setToken(res.accessToken);
      setNeedsAuth(false);
    } catch (err) {
      setAuthNotice(describeGoogleAuthError(err));
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    await signOutGoogleDrive();
    setUser(null);
    setToken(null);
    setNeedsAuth(true);
    setFolderId(null);
    setDriveFiles([]);
    setManifest(null);
    autoRestoredTokenRef.current = null;
    onToast('Signed out of Google Drive', 'info');
  };

  const handleSaveOfflineBackup = async () => {
    setOfflineBusy(true);
    setOfflineStatus(null);
    try {
      const { blob, trackCount, audioCount } = await exportLibraryToBackupBlob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = buildBackupFileName();
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      const msg = `Saved backup file with ${trackCount} tracks & ${audioCount} audio files (${formatFileSize(blob.size)}).`;
      setOfflineStatus(msg);
      onToast(msg, 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not create backup file.';
      setOfflineStatus(msg);
      onToast(msg, 'error');
    } finally {
      setOfflineBusy(false);
    }
  };

  const handleImportOfflineBackup = async (file: File) => {
    setOfflineBusy(true);
    setOfflineStatus(null);
    try {
      const text = await file.text();
      const res = await importLibraryFromBackupJson(text);
      await onReloadLibrary();
      const msg =
        res.restoredTracks === 0 && res.restoredAudioFiles === 0
          ? `All ${res.skippedExisting} tracks from that backup are already in your app.`
          : `Restored ${res.restoredTracks} track(s) and ${res.restoredAudioFiles} audio file(s) safely.`;
      setOfflineStatus(msg);
      onToast(msg, 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not restore backup file.';
      setOfflineStatus(msg);
      onToast(msg, 'error');
    } finally {
      setOfflineBusy(false);
      if (backupFileInputRef.current) backupFileInputRef.current.value = '';
    }
  };

  const performBackupTracks = async (targets: SlokaEntry[], freeLocalAfter: boolean) => {
    if (targets.length === 0) return;
    setDriveError(null);
    const refs = new Map<string, { driveFileId: string; driveFileName: string }>();
    let updatedCount = 0;
    let createdCount = 0;
    let totalFreed = 0;

    try {
      const { activeToken, activeFolderId } = await ensureTokenAndFolder();
      // Refresh remote file list & manifest right before writing so existing files are updated in place
      const latestFiles = await listAppFolderFiles(activeToken, activeFolderId);
      const latestManifestFile = latestFiles.find((f) => f.name === MANIFEST_FILE_NAME) ?? null;
      const latestManifest = latestManifestFile
        ? await loadLibraryManifestFromDrive(activeToken, latestManifestFile.id)
        : manifest;
      const remoteAudioFiles = latestFiles.filter(
        (f) =>
          f.name !== MANIFEST_FILE_NAME &&
          f.mimeType !== 'application/vnd.google-apps.folder'
      );

      for (let i = 0; i < targets.length; i++) {
        const s = targets[i];
        if (!s.audioId) continue;
        const rec = await getAudioBlob(s.audioId);
        if (!rec) continue;

        const fileName = sanitizeFileName(
          rec.originalName || `${s.title}.${rec.formatLabel.toLowerCase()}`
        );
        const existingId = findMatchingDriveFileId(s, fileName, remoteAudioFiles);

        setBusyMessage(
          existingId
            ? `Updating ${i + 1} of ${targets.length}: ${s.title}...`
            : `Uploading ${i + 1} of ${targets.length}: ${s.title}...`
        );

        const uploaded = await uploadFileToDriveFolder(activeToken, {
          folderId: activeFolderId,
          blob: rec.blob,
          fileName,
          mimeType: rec.mimeType || 'audio/mpeg',
          existingFileId: existingId,
          appProperties: {
            app: 'patwari-ravi-sloka-player',
            slokaId: s.id,
            category: s.category,
            title: s.title.slice(0, 100),
          },
        });

        const driveInfo = {
          driveFileId: uploaded.id,
          driveFileName: uploaded.name,
          driveSyncedAt: Date.now(),
        };
        refs.set(s.id, { driveFileId: uploaded.id, driveFileName: uploaded.name });

        if (freeLocalAfter) {
          const freed = await onOffloadLocalAudio(s.id, {
            ...driveInfo,
            cachedDurationSec: rec.durationSec,
            cachedSizeBytes: rec.sizeBytes,
            cachedFormatLabel: rec.formatLabel,
            cachedOriginalName: rec.originalName,
          });
          totalFreed += freed;
        } else {
          await onMarkBackedUp(s.id, driveInfo);
        }

        if (existingId) {
          updatedCount += 1;
        } else {
          createdCount += 1;
          remoteAudioFiles.push(uploaded);
        }
      }

      setBusyMessage('Merging & updating library catalog in Drive...');
      const nextManifest = buildMergedManifest(refs, latestManifest);
      await saveLibraryManifestToDrive(
        activeToken,
        activeFolderId,
        nextManifest,
        latestManifestFile?.id ?? manifestFile?.id
      );

      await refreshDriveFolder(activeToken);
      const summaryParts: string[] = [];
      if (updatedCount > 0) summaryParts.push(`updated ${updatedCount} existing`);
      if (createdCount > 0) summaryParts.push(`uploaded ${createdCount} new`);
      const actionText = summaryParts.length > 0 ? summaryParts.join(', ') : 'synced';
      onToast(
        freeLocalAfter
          ? `Drive backup (${actionText}) & freed ${formatFileSize(totalFreed)} locally`
          : `Drive backup complete (${actionText})`,
        'success'
      );
    } catch (err) {
      handleDriveError(err);
    } finally {
      setBusyMessage(null);
    }
  };

  const handleRequestOffloadSingle = (sloka: SlokaEntry) => {
    const audio = sloka.audioId ? audioById[sloka.audioId] : undefined;
    if (!audio) return;
    setConfirmState({
      title: 'Back Up & Free Local Space?',
      description: `This will upload "${sloka.title}" to your "${APP_DRIVE_FOLDER_NAME}" folder on Google Drive, then remove the local audio file from this device (${formatFileSize(audio.sizeBytes)} freed). Your title, category, lyrics, notes, and bookmarks stay safely in the app so you can restore the audio anytime.`,
      confirmLabel: 'Upload & Free Space',
      tone: 'warning',
      run: async () => {
        await performBackupTracks([sloka], true);
      },
    });
  };

  const handleRequestOffloadAll = () => {
    if (localAudioSlokas.length === 0) return;
    setConfirmState({
      title: 'Back Up All & Free Local Storage?',
      description: `Upload ${localAudioSlokas.length} local audio file(s) (${formatFileSize(totalLocalBytes)}) to "${APP_DRIVE_FOLDER_NAME}" in Google Drive and remove the local audio copies from this browser to minimize app storage. You can restore any or all tracks back anytime.`,
      items: localAudioSlokas.map((s) => {
        const a = s.audioId ? audioById[s.audioId] : undefined;
        return `${s.title} (${formatFileSize(a?.sizeBytes ?? 0)})`;
      }),
      confirmLabel: 'Back Up & Free All',
      tone: 'warning',
      run: async () => {
        await performBackupTracks(localAudioSlokas, true);
      },
    });
  };

  const handleSyncManifestOnly = async () => {
    setDriveError(null);
    try {
      setBusyMessage('Merging & syncing categories, order & lyrics to Drive...');
      const { activeToken, activeFolderId } = await ensureTokenAndFolder();
      const latestFiles = await listAppFolderFiles(activeToken, activeFolderId);
      const latestManifestFile = latestFiles.find((f) => f.name === MANIFEST_FILE_NAME) ?? null;
      const latestManifest = latestManifestFile
        ? await loadLibraryManifestFromDrive(activeToken, latestManifestFile.id)
        : manifest;
      await saveLibraryManifestToDrive(
        activeToken,
        activeFolderId,
        buildMergedManifest(new Map(), latestManifest),
        latestManifestFile?.id ?? manifestFile?.id
      );
      await refreshDriveFolder(activeToken);
      onToast('Merged & updated categories, order & lyrics in Drive', 'success');
    } catch (err) {
      handleDriveError(err);
    } finally {
      setBusyMessage(null);
    }
  };

  const performRestoreFiles = async (files: DriveFolderFile[]) => {
    if (files.length === 0) return;
    setDriveError(null);
    let restoredCount = 0;

    try {
      const { activeToken } = await ensureTokenAndFolder();
      if (manifest?.customCategories && manifest.customCategories.length > 0) {
        onMergeCustomCategories(manifest.customCategories);
      }

      const workingSlokas = [...slokas];

      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        setBusyMessage(`Restoring ${i + 1} of ${files.length}: ${file.name}...`);
        const blob = await downloadDriveFileBlob(activeToken, file.id);

        const manifestEntry = manifest?.slokas.find(
          (m) => m.driveFileId === file.id || (file.appProperties?.slokaId && m.id === file.appProperties.slokaId)
        );

        const existingLocal = findMatchingLocalSloka(file, workingSlokas, manifest);

        if (existingLocal) {
          await onRestoreExistingSloka(existingLocal.id, blob, {
            fileName: manifestEntry?.cachedOriginalName || file.name,
            mimeType: file.mimeType,
            driveFileId: file.id,
            driveFileName: file.name,
            fallbackDurationSec: manifestEntry?.cachedDurationSec ?? existingLocal.cachedDurationSec,
          });
        } else {
          const category =
            manifestEntry?.category ||
            file.appProperties?.category ||
            'Daily Chants';
          const nextQueueOrder =
            workingSlokas.reduce((max, s) => Math.max(max, s.queueOrder), -1) + 1;
          const nextCatOrder = getNextCategoryOrder(workingSlokas, category);

          await onImportNewFromDrive(blob, {
            id: manifestEntry?.id,
            title: manifestEntry?.title || file.appProperties?.title || file.name,
            category,
            fileName: manifestEntry?.cachedOriginalName || file.name,
            mimeType: file.mimeType,
            driveFileId: file.id,
            driveFileName: file.name,
            tags: manifestEntry?.tags,
            telugu: manifestEntry?.telugu,
            sanskrit: manifestEntry?.sanskrit,
            transliteration: manifestEntry?.transliteration,
            meaning: manifestEntry?.meaning,
            notes: manifestEntry?.notes,
            favorite: manifestEntry?.favorite,
            learningStatus: manifestEntry?.learningStatus,
            playCount: manifestEntry?.playCount,
            bookmarks: manifestEntry?.bookmarks,
            queueOrder: manifestEntry?.queueOrder ?? nextQueueOrder,
            categoryOrder: manifestEntry?.categoryOrder ?? nextCatOrder,
            fallbackDurationSec: manifestEntry?.cachedDurationSec,
          });
          // Track placeholder so subsequent imports in this batch compute sequential orders
          workingSlokas.push({
            id: manifestEntry?.id || `imported-${i}`,
            title: file.name,
            category,
            tags: [],
            telugu: '',
            sanskrit: '',
            transliteration: '',
            meaning: '',
            source: '',
            notes: '',
            audioId: null,
            favorite: false,
            learningStatus: 'New',
            playCount: 0,
            lastPositionSec: 0,
            bookmarks: [],
            queueOrder: manifestEntry?.queueOrder ?? nextQueueOrder,
            categoryOrder: manifestEntry?.categoryOrder ?? nextCatOrder,
            createdAt: Date.now(),
            updatedAt: Date.now(),
          });
        }
        restoredCount += 1;
      }

      onToast(
        `Restored ${restoredCount} audio file(s) from Google Drive into the app`,
        'success'
      );
    } catch (err) {
      handleDriveError(err);
    } finally {
      setBusyMessage(null);
    }
  };

  const handleRequestDeleteDriveFile = (file: DriveFolderFile) => {
    setConfirmState({
      title: 'Delete File from Google Drive?',
      description: `Permanently delete "${file.name}" (${formatFileSize(file.size)}) from your "${APP_DRIVE_FOLDER_NAME}" folder in Google Drive? Any local copy already stored in this app will NOT be affected.`,
      confirmLabel: 'Delete from Drive',
      tone: 'danger',
      run: async () => {
        setDriveError(null);
        try {
          const { activeToken } = await ensureTokenAndFolder();
          setBusyMessage(`Deleting ${file.name} from Drive...`);
          await deleteDriveFile(activeToken, file.id);
          await refreshDriveFolder(activeToken);
          onToast(`Deleted "${file.name}" from Google Drive`, 'info');
        } catch (err) {
          handleDriveError(err);
        } finally {
          setBusyMessage(null);
        }
      },
    });
  };

  const missingLocallyFiles = computeMissingDriveFiles(
    driveAudioFiles,
    slokas,
    audioById,
    manifest
  );

  return (
    <>
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
        role="dialog"
        aria-modal="true"
        aria-labelledby="google-drive-modal-title"
        onClick={(e) => {
          if (e.target === e.currentTarget && !busyMessage && !confirmState) onClose();
        }}
      >
        <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-xl">
          {/* Header */}
          <div className="flex items-start justify-between border-b border-line px-6 py-4">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-saffron-soft text-saffron">
                <Cloud className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <h2
                  id="google-drive-modal-title"
                  className="font-display text-xl font-semibold text-ink"
                >
                  Backup, Restore &amp; Drive Sync
                </h2>
                <p className="text-xs text-muted">
                  Folder: <span className="font-medium text-ink">{APP_DRIVE_FOLDER_NAME}</span>
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              disabled={Boolean(busyMessage) || offlineBusy}
              aria-label="Close backup and Google Drive dialog"
              className="rounded-lg p-1.5 text-muted hover:bg-subtle hover:text-ink"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="flex-1 space-y-5 overflow-y-auto p-5 sm:p-6">
            {/* Offline Device Backup File (Always works inside Android APK) */}
            <section
              aria-labelledby="offline-backup-heading"
              className="rounded-2xl border border-[var(--accent-saffron)]/35 bg-saffron-soft/65 p-4"
            >
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <h3 id="offline-backup-heading" className="text-sm font-semibold text-ink">
                    Offline Backup File (Recommended for Android APK)
                  </h3>
                  <p className="mt-0.5 text-xs text-muted">
                    Save all audio files, categories, lyrics, and order into one file before installing a new APK. Restoring merges safely without deleting existing tracks.
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={offlineBusy || Boolean(busyMessage)}
                    onClick={() => void handleSaveOfflineBackup()}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-saffron px-3.5 text-xs font-semibold text-white transition-colors hover:bg-saffron-hover disabled:opacity-50"
                  >
                    <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Save Backup File</span>
                  </button>
                  <button
                    type="button"
                    disabled={offlineBusy || Boolean(busyMessage)}
                    onClick={() => backupFileInputRef.current?.click()}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-surface px-3.5 text-xs font-semibold text-ink transition-colors hover:bg-subtle disabled:opacity-50"
                  >
                    <Upload className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Restore Backup File</span>
                  </button>
                  <input
                    ref={backupFileInputRef}
                    type="file"
                    accept=".json,application/json"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleImportOfflineBackup(f);
                    }}
                  />
                </div>
              </div>
              {offlineStatus && (
                <p role="status" className="mt-2.5 text-xs font-medium text-ink">
                  {offlineStatus}
                </p>
              )}
            </section>

            {isCheckingAuth ? (
              <div className="py-12 text-center text-sm text-muted">
                Checking Google Drive connection...
              </div>
            ) : needsAuth ? (
              <div className="mx-auto max-w-md space-y-5 py-6 text-center">
                <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-saffron-soft text-saffron">
                  <Folder className="h-7 w-7" aria-hidden="true" />
                </div>
                <div>
                  <h3 className="font-display text-xl font-semibold text-ink">
                    Connect Your Google Drive
                  </h3>
                  <p className="mt-2 text-sm text-muted">
                    Store your sloka audio files in a dedicated{' '}
                    <span className="font-medium text-ink">{APP_DRIVE_FOLDER_NAME}</span> folder
                    to minimize device storage, and restore any track back into the app anytime.
                  </p>
                </div>

                <ul className="space-y-1.5 rounded-xl border border-line bg-subtle p-4 text-left text-xs text-ink">
                  <li>• Only accesses files and the folder created by this app</li>
                  <li>• Existing uploaded audio files inside the app remain untouched</li>
                  <li>• Free up local browser space after backing up to Drive</li>
                  <li>• Restore audio files, categories, order & lyrics back anytime</li>
                </ul>

                {authNotice && (
                  <p
                    role="alert"
                    className="rounded-lg bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                  >
                    {authNotice}
                  </p>
                )}

                <div className="flex justify-center">
                  <button
                    type="button"
                    onClick={() => void handleSignIn()}
                    disabled={isSigningIn}
                    className="inline-flex items-center gap-3 rounded-lg border border-line bg-white px-5 py-2.5 text-sm font-semibold text-[#1F1F1F] shadow-sm transition-colors hover:bg-[#F7F7F7] disabled:opacity-60"
                  >
                    <svg
                      version="1.1"
                      xmlns="http://www.w3.org/2000/svg"
                      viewBox="0 0 48 48"
                      className="h-5 w-5 shrink-0"
                      aria-hidden="true"
                    >
                      <path
                        fill="#EA4335"
                        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                      />
                      <path
                        fill="#4285F4"
                        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                      />
                      <path
                        fill="#34A853"
                        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                      />
                    </svg>
                    <span>{isSigningIn ? 'Connecting...' : 'Sign in with Google'}</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-5">
                {/* Connected Account & Storage Summary */}
                <div className="flex flex-col gap-3 rounded-xl border border-line bg-subtle p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-ink">
                      {user?.email || user?.displayName || 'Connected to Google Drive'}
                    </p>
                    <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted">
                      <span className="inline-flex items-center gap-1">
                        <HardDrive className="h-3.5 w-3.5" aria-hidden="true" />
                        App: {formatFileSize(totalLocalBytes)} ({localAudioSlokas.length})
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1">
                        <Cloud className="h-3.5 w-3.5" aria-hidden="true" />
                        Drive: {formatFileSize(totalDriveBytes)} ({driveAudioFiles.length})
                      </span>
                      {cloudOnlySlokas.length > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-saffron font-medium">
                            {cloudOnlySlokas.length} offloaded
                          </span>
                        </>
                      )}
                    </p>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    {folderId && (
                      <a
                        href={`https://drive.google.com/drive/folders/${folderId}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs font-medium text-ink hover:bg-canvas"
                      >
                        Open Folder
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => token && void refreshDriveFolder(token)}
                      disabled={loadingDrive || Boolean(busyMessage)}
                      className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs font-medium text-ink hover:bg-canvas disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`h-3 w-3 ${loadingDrive ? 'animate-spin' : ''}`}
                        aria-hidden="true"
                      />
                      Refresh
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleSignOut()}
                      disabled={Boolean(busyMessage)}
                      className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs font-medium text-muted hover:text-ink"
                    >
                      <LogOut className="h-3 w-3" aria-hidden="true" />
                      Sign Out
                    </button>
                  </div>
                </div>

                {/* Auto-Restore Preference Toggle */}
                <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-line bg-surface px-4 py-2.5 text-xs">
                  <div>
                    <span className="font-semibold text-ink">
                      Auto-restore missing files on connect
                    </span>
                    <p className="text-[11px] text-muted">
                      Automatically restores backed-up tracks missing on this device without deleting existing local files.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={autoRestoreEnabled}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setAutoRestoreEnabled(next);
                      if (next) autoRestoredTokenRef.current = null;
                    }}
                    className="h-4 w-4 shrink-0 accent-[#C45A1A]"
                  />
                </label>

                {/* Progress / Error Notices */}
                {busyMessage && (
                  <div className="flex items-center gap-2.5 rounded-xl bg-saffron-soft px-4 py-3 text-xs font-semibold text-saffron">
                    <RefreshCw className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
                    <span>{busyMessage}</span>
                  </div>
                )}

                {driveError && (
                  <div
                    role="alert"
                    className="flex items-center justify-between gap-3 rounded-xl bg-red-50 px-4 py-3 text-xs font-medium text-red-800 dark:bg-red-950/60 dark:text-red-300"
                  >
                    <span>{driveError}</span>
                    <button
                      type="button"
                      onClick={() => token && void refreshDriveFolder(token)}
                      className="shrink-0 underline"
                    >
                      Retry
                    </button>
                  </div>
                )}

                {/* Backup / Restore Switcher */}
                <div className="flex gap-1.5 border-b border-line pb-3">
                  <button
                    type="button"
                    onClick={() => setSubTab('backup')}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                      subTab === 'backup'
                        ? 'bg-saffron text-white'
                        : 'bg-subtle text-muted hover:text-ink'
                    }`}
                  >
                    <CloudUpload className="h-3.5 w-3.5" aria-hidden="true" />
                    Back Up (App → Drive)
                  </button>
                  <button
                    type="button"
                    onClick={() => setSubTab('restore')}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                      subTab === 'restore'
                        ? 'bg-saffron text-white'
                        : 'bg-subtle text-muted hover:text-ink'
                    }`}
                  >
                    <CloudDownload className="h-3.5 w-3.5" aria-hidden="true" />
                    Restore (Drive → App)
                    {missingLocallyFiles.length > 0 && (
                      <span className="rounded bg-black/15 px-1.5 py-0.5 text-[10px]">
                        {missingLocallyFiles.length}
                      </span>
                    )}
                  </button>
                </div>

                {subTab === 'backup' ? (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={localAudioSlokas.length === 0 || Boolean(busyMessage)}
                        onClick={() => void performBackupTracks(localAudioSlokas, false)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-saffron px-3.5 py-2 text-xs font-semibold text-white hover:bg-saffron-hover disabled:opacity-45"
                      >
                        <CloudUpload className="h-3.5 w-3.5" aria-hidden="true" />
                        Back Up All (Keep Local)
                      </button>
                      <button
                        type="button"
                        disabled={localAudioSlokas.length === 0 || Boolean(busyMessage)}
                        onClick={handleRequestOffloadAll}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--accent-saffron)] bg-saffron-soft px-3.5 py-2 text-xs font-semibold text-saffron hover:bg-saffron hover:text-white disabled:opacity-45"
                      >
                        <HardDrive className="h-3.5 w-3.5" aria-hidden="true" />
                        Back Up All & Free Space
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(busyMessage)}
                        onClick={() => void handleSyncManifestOnly()}
                        className="rounded-lg border border-line bg-surface px-3 py-2 text-xs font-medium text-ink hover:bg-subtle disabled:opacity-45"
                      >
                        Sync Categories & Order
                      </button>
                    </div>

                    {localAudioSlokas.length === 0 ? (
                      <div className="rounded-xl border border-line bg-subtle p-6 text-center text-xs text-muted">
                        No local audio files are currently stored inside this browser.
                        {cloudOnlySlokas.length > 0 && (
                          <span> Switch to the Restore tab to download your backed-up audio files anytime.</span>
                        )}
                      </div>
                    ) : (
                      <ul className="divide-y divide-[var(--border-line)] rounded-xl border border-line bg-surface">
                        {localAudioSlokas.map((s) => {
                          const audio = s.audioId ? audioById[s.audioId] : undefined;
                          const matchedDriveId = audio
                            ? findMatchingDriveFileId(
                                s,
                                sanitizeFileName(
                                  audio.originalName || `${s.title}.${audio.formatLabel.toLowerCase()}`
                                ),
                                driveAudioFiles
                              )
                            : undefined;
                          const isBackedUp = Boolean(matchedDriveId);
                          return (
                            <li
                              key={s.id}
                              className="flex flex-col gap-2.5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                            >
                              <div className="min-w-0">
                                <p className="flex items-center gap-1.5 truncate text-sm font-semibold text-ink">
                                  <span className="truncate">{s.title}</span>
                                  {isBackedUp && (
                                    <CheckCircle2
                                      className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400"
                                      aria-label="Backed up in Drive"
                                    />
                                  )}
                                </p>
                                <p className="text-xs text-muted">
                                  {s.category} · {audio ? formatFileSize(audio.sizeBytes) : ''}
                                  {isBackedUp ? ' · Will update existing Drive file' : ' · Local only'}
                                </p>
                              </div>
                              <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={Boolean(busyMessage)}
                                  onClick={() => void performBackupTracks([s], false)}
                                  className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs font-medium text-ink hover:bg-subtle disabled:opacity-45"
                                >
                                  {isBackedUp ? 'Update Existing' : 'Back Up'}
                                </button>
                                <button
                                  type="button"
                                  disabled={Boolean(busyMessage)}
                                  onClick={() => handleRequestOffloadSingle(s)}
                                  className="rounded-lg bg-saffron-soft px-2.5 py-1.5 text-xs font-semibold text-saffron hover:bg-saffron hover:text-white disabled:opacity-45"
                                >
                                  Free Space
                                </button>
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs text-muted">
                        Files stored inside <span className="font-medium text-ink">{APP_DRIVE_FOLDER_NAME}</span>
                      </p>
                      {missingLocallyFiles.length > 0 && (
                        <button
                          type="button"
                          disabled={Boolean(busyMessage)}
                          onClick={() => void performRestoreFiles(missingLocallyFiles)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-saffron px-3.5 py-2 text-xs font-semibold text-white hover:bg-saffron-hover disabled:opacity-45"
                        >
                          <CloudDownload className="h-3.5 w-3.5" aria-hidden="true" />
                          Restore All Missing ({missingLocallyFiles.length})
                        </button>
                      )}
                    </div>

                    {loadingDrive ? (
                      <div className="space-y-2">
                        {[1, 2, 3].map((n) => (
                          <div key={n} className="h-14 animate-pulse rounded-xl bg-subtle" />
                        ))}
                      </div>
                    ) : driveAudioFiles.length === 0 ? (
                      <div className="rounded-xl border border-line bg-subtle p-6 text-center text-xs text-muted">
                        No audio backups found in your Google Drive folder yet. Use the Back Up tab
                        to upload your sloka recordings.
                      </div>
                    ) : (
                      <ul className="divide-y divide-[var(--border-line)] rounded-xl border border-line bg-surface">
                        {driveAudioFiles.map((file) => {
                          const linked = findMatchingLocalSloka(file, slokas, manifest);
                          const hasLocalAudio = Boolean(linked?.audioId && audioById[linked.audioId]);

                          return (
                            <li
                              key={file.id}
                              className="flex flex-col gap-2.5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                            >
                              <div className="min-w-0">
                                <p className="truncate text-sm font-semibold text-ink">
                                  {linked?.title || file.appProperties?.title || file.name}
                                </p>
                                <p className="truncate text-xs text-muted">
                                  {(linked?.category || file.appProperties?.category || 'Drive backup')} ·{' '}
                                  {formatFileSize(file.size)} ·{' '}
                                  {hasLocalAudio ? 'Available locally' : 'Cloud only'}
                                </p>
                              </div>
                              <div className="flex shrink-0 items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={Boolean(busyMessage)}
                                  onClick={() => void performRestoreFiles([file])}
                                  className="inline-flex items-center gap-1 rounded-lg bg-saffron px-3 py-1.5 text-xs font-semibold text-white hover:bg-saffron-hover disabled:opacity-45"
                                >
                                  <CloudDownload className="h-3.5 w-3.5" aria-hidden="true" />
                                  {hasLocalAudio ? 'Re-restore' : 'Restore'}
                                </button>
                                <button
                                  type="button"
                                  disabled={Boolean(busyMessage)}
                                  onClick={() => handleRequestDeleteDriveFile(file)}
                                  aria-label={`Delete ${file.name} from Google Drive`}
                                  title="Delete from Google Drive"
                                  className="rounded-lg p-1.5 text-muted hover:bg-red-100 hover:text-red-700 dark:hover:bg-red-950/60 dark:hover:text-red-400"
                                >
                                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                                </button>
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      <ConfirmActionModal
        open={Boolean(confirmState)}
        title={confirmState?.title ?? ''}
        description={confirmState?.description ?? ''}
        items={confirmState?.items}
        confirmLabel={confirmState?.confirmLabel ?? 'Confirm'}
        tone={confirmState?.tone ?? 'warning'}
        busy={confirmBusy}
        onCancel={() => setConfirmState(null)}
        onConfirm={() => {
          if (!confirmState) return;
          const run = confirmState.run;
          setConfirmBusy(true);
          void run().finally(() => {
            setConfirmBusy(false);
            setConfirmState(null);
          });
        }}
      />
    </>
  );
}
