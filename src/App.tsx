import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, FileAudio, Library, Mic, Power } from 'lucide-react';
import { AudioFileActionsMenu, type AudioActionsTarget } from './components/AudioFileActionsMenu';
import { BottomMiniPlayer } from './components/BottomMiniPlayer';
import { ConfirmActionModal } from './components/ConfirmActionModal';
import { ConfirmDeleteModal } from './components/ConfirmDeleteModal';
import { DeityCelebrationOverlay } from './components/DeityCelebrationOverlay';
import { DeityEasterEggPicker } from './components/DeityEasterEggPicker';
import { DeleteCategoryModal } from './components/DeleteCategoryModal';
import { EditSlokaModal } from './components/EditSlokaModal';
import { GoogleDriveModal } from './components/GoogleDriveModal';
import { LearnLyricsView } from './components/LearnLyricsView';
import { LibraryView } from './components/LibraryView';
import type { User } from 'firebase/auth';
import { NowPlayingSheet } from './components/NowPlayingSheet';
import { OfflineIndicator } from './components/OfflineIndicator';
import { TopBar, type CloudSyncState } from './components/TopBar';
import { UploadModal } from './components/UploadModal';
import { SlokaAttachmentsModal } from './components/SlokaAttachmentsModal';
import { TextToAudioView } from './components/TextToAudioView';
import { VedicGuruView } from './components/VedicGuruView';
import { WallpaperModal, type WallpaperViewItem } from './components/WallpaperModal';
import { audioEngine } from './services/audioEngine';
import {
  deleteSlokaFromCloud,
  ensureCloudUserProfile,
  loadPreferencesFromCloud,
  saveMultipleSlokasToCloud,
  savePreferencesToCloud,
  saveSlokaToCloud,
  subscribeCloudPreferences,
  subscribeCloudSlokas,
} from './services/cloudSyncService';
import { isQuotaExceededError } from './services/firebase';
import { signInWithGoogleCloud, subscribeFirebaseUser } from './services/googleAuth';
import {
  saveAllAudioFilesToSlokasFolder,
  saveAudioToMusicFolder,
} from './services/deviceFileSave';
import {
  addBookmarkToSloka,
  batchMoveSlokasToCategory,
  clearAllWallpapers,
  createSlokaWithAudio,
  deleteSlokaAndAudio,
  deleteWallpaperBlob,
  exportAudioFile,
  exportAudioFileToMusicFolder,
  getAudioBlob,
  getStorageUsageEstimate,
  importNewSlokaFromDrive,
  initializeAndLoadLibrary,
  loadAllAttachmentCounts,
  loadAllLibraryRecords,
  loadAllWallpapers,
  offloadLocalAudioKeepDriveRef,
  persistCategoryOrder,
  persistQueueOrder,
  removeBookmarkFromSloka,
  requestPersistentStorage,
  restoreAudioBlobForSloka,
  saveCustomCategories,
  saveHiddenDefaultCategories,
  saveWallpaperBlob,
  updateSlokaRecord,
  upsertSlokasFromCloud,
} from './services/storageDb';
import type {
  AppTab,
  AudioFileSummary,
  LearningStatus,
  LoopMode,
  SlokaAttachmentCounts,
  SlokaAttachmentKind,
  SlokaCategory,
  SlokaEntry,
  SleepTimerMode,
  SortOption,
  SoundSettings,
  StorageUsageInfo,
  ToastNotice,
} from './types/sloka';
import {
  cleanTitleFromFilename,
  DEFAULT_CATEGORIES,
  DEFAULT_SOUND_SETTINGS,
  filterAndSortSlokas,
  formatFileSize,
  formatTime,
  getNextSequenceIndex,
  isSupportedAudioFile,
} from './utils/audioUtils';
import {
  buildMoveCategoryPatch,
  computeCategoryDeletePlan,
  computeSectionReorder,
  getNextCategoryOrder,
  getVisibleCategories,
  mergeCustomCategories,
  validateCategoryName,
} from './utils/categoryUtils';
import {
  buildMediaPositionState,
  clampSeekPosition,
  getMediaArtworkDataUri,
} from './utils/playbackKeepAlive';
import {
  resolveDeityAnimationForCategory,
  type DeityAnimationKey,
} from './utils/deityAnimations';
import {
  clampOverlayOpacity,
  DEFAULT_OVERLAY_OPACITY,
  getWallpaperDisplayLabel,
  resolveActiveWallpaperKey,
} from './utils/wallpaperUtils';
import { mergeCloudSlokaWithLocal } from './utils/cloudSyncUtils';
import { describeGoogleAuthError } from './utils/driveSyncUtils';

const SOUND_SETTINGS_KEY = 'patwari-ravi-sound-settings-v2';
const THEME_STORAGE_KEY = 'patwari-ravi-theme-v2';
const WALLPAPER_OPACITY_KEY = 'patwari-ravi-wallpaper-opacity-v1';
const AUTO_DEITY_CELEBRATION_KEY = 'patwari-ravi-auto-celebration-v1';

function loadAutoDeityCelebration(): boolean {
  try {
    const raw = window.localStorage.getItem(AUTO_DEITY_CELEBRATION_KEY);
    if (raw === 'false') return false;
    return true;
  } catch {
    return true;
  }
}

function loadWallpaperOpacity(): number {
  try {
    const raw = window.localStorage.getItem(WALLPAPER_OPACITY_KEY);
    if (!raw) return DEFAULT_OVERLAY_OPACITY;
    return clampOverlayOpacity(Number(raw));
  } catch {
    return DEFAULT_OVERLAY_OPACITY;
  }
}

function loadSoundSettings(): SoundSettings {
  try {
    const raw = window.localStorage.getItem(SOUND_SETTINGS_KEY);
    if (!raw) return DEFAULT_SOUND_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<SoundSettings>;
    return {
      ...DEFAULT_SOUND_SETTINGS,
      ...parsed,
      eqGains:
        Array.isArray(parsed.eqGains) && parsed.eqGains.length === 5
          ? (parsed.eqGains as [number, number, number, number, number])
          : DEFAULT_SOUND_SETTINGS.eqGains,
    };
  } catch {
    return DEFAULT_SOUND_SETTINGS;
  }
}

function loadDarkMode(): boolean {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'dark') return true;
    if (saved === 'light') return false;
    return false;
  } catch {
    return false;
  }
}

export default function App() {
  const [darkMode, setDarkMode] = useState<boolean>(loadDarkMode);
  const [activeTab, setActiveTab] = useState<AppTab>('library');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [slokas, setSlokas] = useState<SlokaEntry[]>([]);
  const [audioFiles, setAudioFiles] = useState<AudioFileSummary[]>([]);
  const [customCategories, setCustomCategories] = useState<string[]>([]);
  const [hiddenDefaultCategories, setHiddenDefaultCategories] = useState<string[]>([]);
  const [activeSlokaId, setActiveSlokaId] = useState<string | null>(null);
  const [storageInfo, setStorageInfo] = useState<StorageUsageInfo>({
    blobBytes: 0,
    estimateUsageBytes: null,
    estimateQuotaBytes: null,
  });

  // Search, Filter, Sort
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [sortBy, setSortBy] = useState<SortOption>('sequence');

  // Playback State
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [loopA, setLoopA] = useState<number | null>(null);
  const [loopB, setLoopB] = useState<number | null>(null);
  const [japaDone, setJapaDone] = useState(0);
  const [sleepRemainingSec, setSleepRemainingSec] = useState<number | null>(null);
  const [vedicStopSignal, setVedicStopSignal] = useState(0);
  const stopVedicGuru = useCallback(() => setVedicStopSignal((n) => n + 1), []);
  const [learnStopSignal, setLearnStopSignal] = useState(0);
  const stopLearnWords = useCallback(() => setLearnStopSignal((n) => n + 1), []);
  const [textToAudioStopSignal, setTextToAudioStopSignal] = useState(0);
  const stopTextToAudio = useCallback(() => setTextToAudioStopSignal((n) => n + 1), []);
  const [attachmentStopSignal, setAttachmentStopSignal] = useState(0);
  const stopAttachments = useCallback(() => setAttachmentStopSignal((n) => n + 1), []);
  const [attachmentCountsBySloka, setAttachmentCountsBySloka] = useState<
    Record<string, SlokaAttachmentCounts>
  >({});
  const [attachmentTarget, setAttachmentTarget] = useState<{
    slokaId: string;
    tab: SlokaAttachmentKind;
  } | null>(null);

  // Settings persisted separately in localStorage
  const [soundSettings, setSoundSettings] = useState<SoundSettings>(loadSoundSettings);

  // Overlays & Toasts
  const [nowPlayingOpen, setNowPlayingOpen] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadTargetCategory, setUploadTargetCategory] = useState<SlokaCategory | null>(null);
  const [driveOpen, setDriveOpen] = useState(false);
  const [driveInitialSubTab, setDriveInitialSubTab] = useState<'backup' | 'restore'>('backup');
  const [wallpaperOpen, setWallpaperOpen] = useState(false);
  const [editingSloka, setEditingSloka] = useState<SlokaEntry | null>(null);
  const [deletingSloka, setDeletingSloka] = useState<SlokaEntry | null>(null);
  const [deletingCategory, setDeletingCategory] = useState<string | null>(null);
  const [audioActionsTarget, setAudioActionsTarget] = useState<AudioActionsTarget | null>(null);
  const [savingSlokasFolder, setSavingSlokasFolder] = useState(false);
  const [exitConfirmOpen, setExitConfirmOpen] = useState(false);
  const [appExited, setAppExited] = useState(false);
  const [celebrationsOpen, setCelebrationsOpen] = useState(false);
  const [autoDeityCelebrations, setAutoDeityCelebrations] = useState<boolean>(loadAutoDeityCelebration);
  const [activeCelebration, setActiveCelebration] = useState<{
    key: DeityAnimationKey;
    nonce: number;
  } | null>(null);
  const [toast, setToast] = useState<ToastNotice | null>(null);

  // Tab-wise & Category-wise Wallpapers (stored in IndexedDB)
  const [wallpapers, setWallpapers] = useState<Record<string, WallpaperViewItem>>({});
  const [wallpaperOpacity, setWallpaperOpacity] = useState<number>(loadWallpaperOpacity);
  const wallpaperUrlsRef = useRef<Record<string, string>>({});

  // Online Cloud Sync State (Firebase Firestore)
  const [cloudUser, setCloudUser] = useState<User | null>(null);
  const [cloudAuthReady, setCloudAuthReady] = useState(false);
  const [cloudSyncState, setCloudSyncState] = useState<CloudSyncState>('signed-out');
  const cloudSyncedUidRef = useRef<string | null>(null);
  const applyingRemoteRef = useRef(false);
  const prefsSaveTimerRef = useRef<number | null>(null);
  const slokasRef = useRef<SlokaEntry[]>(slokas);
  const audioByIdRef = useRef<Record<string, AudioFileSummary>>({});
  const customCategoriesRef = useRef<string[]>(customCategories);
  const hiddenDefaultCategoriesRef = useRef<string[]>(hiddenDefaultCategories);
  const darkModeRef = useRef<boolean>(darkMode);
  const wallpaperOpacityRef = useRef<number>(wallpaperOpacity);
  const autoDeityCelebrationsRef = useRef<boolean>(autoDeityCelebrations);

  slokasRef.current = slokas;
  audioByIdRef.current = audioFiles.reduce<Record<string, AudioFileSummary>>((acc, a) => {
    acc[a.id] = a;
    return acc;
  }, {});
  customCategoriesRef.current = customCategories;
  hiddenDefaultCategoriesRef.current = hiddenDefaultCategories;
  darkModeRef.current = darkMode;
  wallpaperOpacityRef.current = wallpaperOpacity;
  autoDeityCelebrationsRef.current = autoDeityCelebrations;

  const toastTimerRef = useRef<number | null>(null);
  const lastSavedPosRef = useRef<number>(0);
  const activeSlokaRef = useRef<SlokaEntry | null>(null);
  const filteredRef = useRef<SlokaEntry[]>([]);
  const playableQueueRef = useRef<SlokaEntry[]>([]);
  const selectedCategoryRef = useRef<string>(selectedCategory);
  const settingsRef = useRef<SoundSettings>(soundSettings);
  const loopARef = useRef<number | null>(loopA);
  const loopBRef = useRef<number | null>(loopB);
  const japaDoneRef = useRef<number>(japaDone);
  const isPlayingRef = useRef<boolean>(isPlaying);
  const appExitedRef = useRef<boolean>(appExited);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);

  selectedCategoryRef.current = selectedCategory;
  settingsRef.current = soundSettings;
  loopARef.current = loopA;
  loopBRef.current = loopB;
  japaDoneRef.current = japaDone;
  isPlayingRef.current = isPlaying;
  appExitedRef.current = appExited;

  const showToast = useCallback((message: string, tone: ToastNotice['tone'] = 'info') => {
    setToast({ id: String(Date.now()), message, tone });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3600);
  }, []);

  const handleCloudWriteError = useCallback(
    (err: unknown) => {
      setCloudSyncState('error');
      if (isQuotaExceededError(err)) {
        showToast('Online storage quota exceeded for today. Changes remain saved locally and reset tomorrow.', 'warning');
      } else {
        console.error('Cloud sync error:', err);
      }
    },
    [showToast]
  );

  const pushSlokaOnline = useCallback(
    (sloka: SlokaEntry) => {
      const uid = cloudUser?.uid;
      if (!uid || applyingRemoteRef.current) return;
      const a = sloka.audioId ? audioByIdRef.current[sloka.audioId] : undefined;
      setCloudSyncState('syncing');
      void saveSlokaToCloud(
        uid,
        sloka,
        a
          ? {
              cachedDurationSec: a.durationSec,
              cachedSizeBytes: a.sizeBytes,
              cachedFormatLabel: a.formatLabel,
              cachedOriginalName: a.originalName,
            }
          : undefined
      )
        .then(() => setCloudSyncState('saved'))
        .catch(handleCloudWriteError);
    },
    [cloudUser?.uid, handleCloudWriteError]
  );

  const pushBatchSlokasOnline = useCallback(
    (items: SlokaEntry[]) => {
      const uid = cloudUser?.uid;
      if (!uid || applyingRemoteRef.current || items.length === 0) return;
      setCloudSyncState('syncing');
      void saveMultipleSlokasToCloud(uid, items, audioByIdRef.current)
        .then(() => setCloudSyncState('saved'))
        .catch(handleCloudWriteError);
    },
    [cloudUser?.uid, handleCloudWriteError]
  );

  const removeSlokaOnline = useCallback(
    (slokaId: string) => {
      const uid = cloudUser?.uid;
      if (!uid || applyingRemoteRef.current) return;
      setCloudSyncState('syncing');
      void deleteSlokaFromCloud(uid, slokaId)
        .then(() => setCloudSyncState('saved'))
        .catch(handleCloudWriteError);
    },
    [cloudUser?.uid, handleCloudWriteError]
  );

  // Subscribe to persistent Firebase Auth state
  useEffect(() => {
    const unsub = subscribeFirebaseUser((user, ready) => {
      setCloudUser(user);
      setCloudAuthReady(ready);
      if (!user) {
        cloudSyncedUidRef.current = null;
        setCloudSyncState('signed-out');
      }
    });
    return unsub;
  }, []);

  // Initial sync & live cross-device listeners once authenticated and local DB loaded
  useEffect(() => {
    const uid = cloudUser?.uid;
    if (!cloudAuthReady || !uid || loading) return;

    let cancelled = false;
    let unsubSlokas: (() => void) | null = null;
    let unsubPrefs: (() => void) | null = null;

    void (async () => {
      try {
        setCloudSyncState('syncing');
        await ensureCloudUserProfile(uid, cloudUser.displayName);
        if (cancelled) return;

        if (cloudSyncedUidRef.current !== uid) {
          await saveMultipleSlokasToCloud(uid, slokasRef.current, audioByIdRef.current);
          const remotePrefs = await loadPreferencesFromCloud(uid);
          if (!remotePrefs) {
            await savePreferencesToCloud(uid, {
              customCategories: customCategoriesRef.current,
              hiddenDefaultCategories: hiddenDefaultCategoriesRef.current,
              darkMode: darkModeRef.current,
              wallpaperOpacity: wallpaperOpacityRef.current,
              autoDeityCelebrations: autoDeityCelebrationsRef.current,
              soundSettings: settingsRef.current,
            });
          }
          cloudSyncedUidRef.current = uid;
        }

        if (cancelled) return;

        unsubSlokas = subscribeCloudSlokas(
          uid,
          (items) => {
            if (cancelled || items.length === 0) {
              if (!cancelled) setCloudSyncState('saved');
              return;
            }
            const localMap = new Map(slokasRef.current.map((s) => [s.id, s]));
            const changed: SlokaEntry[] = [];
            const nextMap = new Map(localMap);
            for (const item of items) {
              const local = localMap.get(item.id);
              const { merged, changed: didChange } = mergeCloudSlokaWithLocal(
                item.id,
                item.data,
                local
              );
              if (didChange) {
                changed.push(merged);
                nextMap.set(merged.id, merged);
              }
            }
            if (changed.length > 0) {
              applyingRemoteRef.current = true;
              const nextList = Array.from(nextMap.values()).sort(
                (a, b) => b.createdAt - a.createdAt
              );
              setSlokas(nextList);
              void upsertSlokasFromCloud(changed);
              window.setTimeout(() => {
                applyingRemoteRef.current = false;
              }, 200);
            }
            setCloudSyncState('saved');
          },
          handleCloudWriteError
        );

        unsubPrefs = subscribeCloudPreferences(
          uid,
          (remotePrefs) => {
            if (cancelled || !remotePrefs) return;
            applyingRemoteRef.current = true;
            setCustomCategories((prev) =>
              JSON.stringify(prev) === JSON.stringify(remotePrefs.customCategories)
                ? prev
                : remotePrefs.customCategories
            );
            setHiddenDefaultCategories((prev) =>
              JSON.stringify(prev) === JSON.stringify(remotePrefs.hiddenDefaultCategories)
                ? prev
                : remotePrefs.hiddenDefaultCategories
            );
            setDarkMode(remotePrefs.darkMode);
            setWallpaperOpacity(clampOverlayOpacity(remotePrefs.wallpaperOpacity));
            setAutoDeityCelebrations(remotePrefs.autoDeityCelebrations);
            if (remotePrefs.soundSettings) {
              setSoundSettings((prev) =>
                JSON.stringify(prev) === JSON.stringify(remotePrefs.soundSettings)
                  ? prev
                  : { ...DEFAULT_SOUND_SETTINGS, ...remotePrefs.soundSettings }
              );
            }
            window.setTimeout(() => {
              applyingRemoteRef.current = false;
            }, 250);
          },
          handleCloudWriteError
        );

        setCloudSyncState('saved');
      } catch (err) {
        if (!cancelled) handleCloudWriteError(err);
      }
    })();

    return () => {
      cancelled = true;
      unsubSlokas?.();
      unsubPrefs?.();
    };
  }, [cloudAuthReady, cloudUser?.uid, cloudUser?.displayName, loading, handleCloudWriteError]);

  // Debounced automatic online saving for preferences (never writes on slider drags or remote hydration)
  useEffect(() => {
    const uid = cloudUser?.uid;
    if (!uid || loading || cloudSyncedUidRef.current !== uid || applyingRemoteRef.current) return;
    if (prefsSaveTimerRef.current) window.clearTimeout(prefsSaveTimerRef.current);
    prefsSaveTimerRef.current = window.setTimeout(() => {
      if (applyingRemoteRef.current) return;
      setCloudSyncState('syncing');
      void savePreferencesToCloud(uid, {
        customCategories,
        hiddenDefaultCategories,
        darkMode,
        wallpaperOpacity,
        autoDeityCelebrations,
        soundSettings,
      })
        .then(() => setCloudSyncState('saved'))
        .catch(handleCloudWriteError);
    }, 1500);

    return () => {
      if (prefsSaveTimerRef.current) window.clearTimeout(prefsSaveTimerRef.current);
    };
  }, [
    cloudUser?.uid,
    loading,
    customCategories,
    hiddenDefaultCategories,
    darkMode,
    wallpaperOpacity,
    autoDeityCelebrations,
    soundSettings,
    handleCloudWriteError,
  ]);

  const handleCloudAction = useCallback(async () => {
    if (cloudUser) {
      setDriveInitialSubTab('backup');
      setDriveOpen(true);
      return;
    }
    try {
      setCloudSyncState('syncing');
      await signInWithGoogleCloud();
      showToast('Signed in — your work now saves online automatically', 'success');
    } catch (err) {
      setCloudSyncState('signed-out');
      showToast(describeGoogleAuthError(err), 'warning');
    }
  }, [cloudUser, showToast]);

  // Apply Dark / Night Chanting class on <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, darkMode ? 'dark' : 'light');
    } catch {
      // ignore
    }
  }, [darkMode]);

  // Persist wallpaper readability scrim opacity
  useEffect(() => {
    try {
      window.localStorage.setItem(WALLPAPER_OPACITY_KEY, String(wallpaperOpacity));
    } catch {
      // ignore
    }
  }, [wallpaperOpacity]);

  useEffect(() => {
    try {
      window.localStorage.setItem(AUTO_DEITY_CELEBRATION_KEY, String(autoDeityCelebrations));
    } catch {
      // ignore
    }
  }, [autoDeityCelebrations]);

  const triggerCelebration = useCallback((key: DeityAnimationKey) => {
    setActiveCelebration((prev) => ({ key, nonce: (prev?.nonce ?? 0) + 1 }));
  }, []);

  // Load saved tab wallpapers from IndexedDB on boot & revoke URLs on unmount
  useEffect(() => {
    let mounted = true;
    loadAllWallpapers()
      .then((records) => {
        if (!mounted) return;
        const map: Record<string, WallpaperViewItem> = {};
        const urlMap: Record<string, string> = {};
        for (const rec of records) {
          const url = URL.createObjectURL(rec.blob);
          urlMap[rec.targetKey] = url;
          map[rec.targetKey] = {
            targetKey: rec.targetKey,
            url,
            fileName: rec.fileName,
            sizeBytes: rec.sizeBytes,
          };
        }
        wallpaperUrlsRef.current = urlMap;
        setWallpapers(map);
      })
      .catch(() => {
        // ignore wallpaper load errors
      });

    return () => {
      mounted = false;
      Object.values(wallpaperUrlsRef.current).forEach((u) => URL.revokeObjectURL(u));
      wallpaperUrlsRef.current = {};
    };
  }, []);

  // Apply & persist sound settings
  useEffect(() => {
    audioEngine.applySettings(soundSettings);
    try {
      window.localStorage.setItem(SOUND_SETTINGS_KEY, JSON.stringify(soundSettings));
    } catch {
      // ignore
    }
  }, [soundSettings]);

  // Refresh storage usage indicator whenever audioFiles changes
  const refreshStorage = useCallback(async (files: AudioFileSummary[]) => {
    const total = files.reduce((sum, a) => sum + a.sizeBytes, 0);
    const est = await getStorageUsageEstimate(total);
    setStorageInfo(est);
    if (
      est.estimateUsageBytes !== null &&
      est.estimateQuotaBytes !== null &&
      est.estimateQuotaBytes > 0 &&
      est.estimateUsageBytes / est.estimateQuotaBytes > 0.9
    ) {
      showToast('Browser storage is nearly full. Consider backing up and deleting older tracks.', 'warning');
    }
  }, [showToast]);

  // Initial IndexedDB load
  useEffect(() => {
    let mounted = true;
    void requestPersistentStorage();
    initializeAndLoadLibrary()
      .then(({ slokas: loadedSlokas, audioFiles: loadedAudio, customCategories: cats, hiddenDefaultCategories: hiddenDefaults }) => {
        if (!mounted) return;
        setSlokas(loadedSlokas);
        setAudioFiles(loadedAudio);
        setCustomCategories(mergeCustomCategories(DEFAULT_CATEGORIES, cats, loadedSlokas));
        setHiddenDefaultCategories(hiddenDefaults);
        if (loadedSlokas.length > 0) {
          setActiveSlokaId(loadedSlokas[0].id);
        }
        void refreshStorage(loadedAudio);
        void loadAllAttachmentCounts()
          .then((counts) => {
            if (mounted) setAttachmentCountsBySloka(counts);
          })
          .catch(() => {
            // non-fatal
          });
        setLoading(false);
      })
      .catch((err) => {
        if (!mounted) return;
        setLoadError(
          err instanceof Error
            ? err.message
            : 'Unable to open IndexedDB audio storage in this browser.'
        );
        setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [refreshStorage]);

  const audioById = useMemo(() => {
    const map: Record<string, AudioFileSummary> = {};
    for (const a of audioFiles) map[a.id] = a;
    return map;
  }, [audioFiles]);

  const durationsByAudioId = useMemo(() => {
    const map: Record<string, number> = {};
    for (const a of audioFiles) map[a.id] = a.durationSec;
    return map;
  }, [audioFiles]);

  const fileNamesByAudioId = useMemo(() => {
    const map: Record<string, string> = {};
    for (const a of audioFiles) map[a.id] = a.originalName;
    return map;
  }, [audioFiles]);

  const availableCategories = useMemo(
    () =>
      getVisibleCategories(
        DEFAULT_CATEGORIES,
        customCategories,
        hiddenDefaultCategories,
        slokas
      ),
    [customCategories, hiddenDefaultCategories, slokas]
  );

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = {
      All: slokas.length,
      Favorites: 0,
    };
    for (const cat of availableCategories) {
      counts[cat] = 0;
    }
    for (const s of slokas) {
      if (s.favorite) counts.Favorites += 1;
      counts[s.category] = (counts[s.category] ?? 0) + 1;
    }
    return counts;
  }, [slokas, availableCategories]);

  const filteredSlokas = useMemo(
    () =>
      filterAndSortSlokas(slokas, {
        query: searchQuery,
        category: selectedCategory,
        sortBy,
        durationsByAudioId,
        fileNamesByAudioId,
      }),
    [slokas, searchQuery, selectedCategory, sortBy, durationsByAudioId, fileNamesByAudioId]
  );

  const playableQueue = useMemo(
    () => filteredSlokas.filter((s) => Boolean(s.audioId)),
    [filteredSlokas]
  );

  filteredRef.current = filteredSlokas;
  playableQueueRef.current = playableQueue;

  const activeSloka = useMemo(
    () => slokas.find((s) => s.id === activeSlokaId) ?? null,
    [slokas, activeSlokaId]
  );
  activeSlokaRef.current = activeSloka;

  const activeQueueIndex = useMemo(
    () => playableQueue.findIndex((s) => s.id === activeSlokaId),
    [playableQueue, activeSlokaId]
  );

  const queueContext =
    activeQueueIndex >= 0 && playableQueue.length > 0
      ? { label: selectedCategory, index: activeQueueIndex, total: playableQueue.length }
      : null;

  const activeAudio = activeSloka?.audioId ? audioById[activeSloka.audioId] ?? null : null;

  // Load audio blob on active track change (with resume last position)
  useEffect(() => {
    let cancelled = false;
    const audioId = activeSloka?.audioId ?? null;

    setLoopA(null);
    setLoopB(null);
    setJapaDone(0);
    setCurrentTime(activeSloka?.lastPositionSec ?? 0);
    lastSavedPosRef.current = activeSloka?.lastPositionSec ?? 0;

    if (!audioId) {
      audioEngine.unload();
      setDuration(0);
      setIsPlaying(false);
      return;
    }

    const summary = audioById[audioId];
    if (summary?.durationSec) setDuration(summary.durationSec);
    if (audioEngine.loadedAudioId === audioId) return;

    getAudioBlob(audioId)
      .then((rec) => {
        if (cancelled || !rec) return;
        const resumePos = activeSloka?.lastPositionSec ?? 0;
        audioEngine.loadBlob(
          rec.id,
          rec.blob,
          rec.durationSec > 45 && resumePos > 3 && resumePos < rec.durationSec - 3
            ? resumePos
            : 0
        );
        if (rec.durationSec > 0) setDuration(rec.durationSec);
      })
      .catch(() => {
        if (!cancelled) showToast('Could not read audio file from IndexedDB.', 'error');
      });

    return () => {
      cancelled = true;
    };
  }, [activeSloka?.id, activeSloka?.audioId, audioById, showToast]);

  const handleTogglePlay = useCallback(async () => {
    const current = activeSlokaRef.current;
    if (!current?.audioId) return;

    if (isPlaying) {
      audioEngine.pause();
      return;
    }

    if (audioEngine.loadedAudioId !== current.audioId) {
      const rec = await getAudioBlob(current.audioId);
      if (!rec) {
        showToast('Audio file not found in app storage.', 'error');
        return;
      }
      audioEngine.loadBlob(rec.id, rec.blob);
    }

    try {
      stopVedicGuru();
      stopLearnWords();
      stopTextToAudio();
      stopAttachments();
      await audioEngine.play();
    } catch {
      showToast('Playback could not start. Tap Play again.', 'error');
    }
  }, [isPlaying, showToast, stopVedicGuru, stopLearnWords, stopTextToAudio]);

  const handleSelectSloka = useCallback(
    async (slokaId: string, autoPlay: boolean) => {
      const target = slokas.find((s) => s.id === slokaId);
      if (!target) return;

      if (slokaId === activeSlokaId && autoPlay) {
        await handleTogglePlay();
        return;
      }

      setActiveSlokaId(slokaId);
      if (!autoPlay) {
        setActiveTab('learn');
        return;
      }

      if (target.audioId) {
        const rec = await getAudioBlob(target.audioId);
        if (rec) {
          audioEngine.loadBlob(rec.id, rec.blob);
          try {
            stopVedicGuru();
            stopLearnWords();
            stopTextToAudio();
            stopAttachments();
            await audioEngine.play();
          } catch {
            showToast('Tap Play to start audio.', 'info');
          }
        }
      }
    },
    [slokas, activeSlokaId, handleTogglePlay, showToast, stopVedicGuru, stopLearnWords, stopTextToAudio]
  );

  const handlePlayCategorySequence = useCallback(async () => {
    const queue = playableQueueRef.current;
    if (queue.length === 0) {
      showToast(`No audio files stored under "${selectedCategoryRef.current}".`, 'info');
      return;
    }
    const first = queue[0];
    setActiveSlokaId(first.id);
    if (first.audioId) {
      const rec = await getAudioBlob(first.audioId);
      if (rec) {
        audioEngine.loadBlob(rec.id, rec.blob);
        try {
          stopVedicGuru();
          stopLearnWords();
          stopTextToAudio();
          stopAttachments();
          await audioEngine.play();
          const label = selectedCategoryRef.current;
          showToast(
            `Playing ${label} (${queue.length} ${queue.length === 1 ? 'audio' : 'audios'} in sequence)`,
            'info'
          );
        } catch {
          showToast('Tap Play to start sequence.', 'info');
        }
      }
    }
  }, [showToast, stopVedicGuru, stopLearnWords, stopTextToAudio]);

  const handleStepTrack = useCallback(
    async (direction: 1 | -1, stopAtEnd = false) => {
      // Strictly stay inside the active category tab's stored sequence (never bleed into other tabs)
      const queue = playableQueueRef.current;
      const catLabel = selectedCategoryRef.current;
      if (queue.length === 0) {
        if (stopAtEnd) {
          audioEngine.pause();
          setIsPlaying(false);
        } else {
          showToast(`No audio files stored under "${catLabel}".`, 'info');
        }
        return;
      }
      const idx = queue.findIndex((s) => s.id === activeSlokaRef.current?.id);
      const nextIdx = getNextSequenceIndex(
        idx,
        queue.length,
        direction,
        settingsRef.current.loopMode,
        settingsRef.current.shuffle,
        stopAtEnd
      );
      if (nextIdx === -1) {
        audioEngine.pause();
        setIsPlaying(false);
        showToast(`Finished playing ${catLabel} sequence.`, 'info');
        return;
      }
      const next = queue[nextIdx];
      if (!next) return;
      setActiveSlokaId(next.id);
      if (next.audioId) {
        const rec = await getAudioBlob(next.audioId);
        if (rec) {
          audioEngine.loadBlob(rec.id, rec.blob);
          try {
            stopVedicGuru();
            stopLearnWords();
            stopTextToAudio();
            stopAttachments();
            await audioEngine.play();
          } catch {
            // ignore autoplay block
          }
        }
      }
    },
    [showToast, stopVedicGuru, stopLearnWords, stopTextToAudio]
  );

  // HTMLAudioElement event listeners
  useEffect(() => {
    const el = audioEngine.element;

    const syncMediaPosition = () => {
      if (!('mediaSession' in navigator) || typeof navigator.mediaSession.setPositionState !== 'function') {
        return;
      }
      const state = buildMediaPositionState(el.duration, el.playbackRate, el.currentTime);
      if (!state) return;
      try {
        navigator.mediaSession.setPositionState(state);
      } catch {
        // ignore unsupported browser edge cases
      }
    };

    const onPlay = () => {
      setIsPlaying(true);
      syncMediaPosition();
    };
    const onPause = () => {
      setIsPlaying(false);
      syncMediaPosition();
    };
    const onLoadedMetadata = () => {
      if (Number.isFinite(el.duration) && el.duration > 0) setDuration(el.duration);
      syncMediaPosition();
    };
    const onTimeUpdate = () => {
      const t = el.currentTime;
      setCurrentTime(t);
      syncMediaPosition();

      // A–B Segment loop check
      const a = loopARef.current;
      const b = loopBRef.current;
      if (a !== null && b !== null && b > a && t >= b) {
        el.currentTime = a;
        return;
      }

      // Periodically persist resume position for longer recordings
      const current = activeSlokaRef.current;
      if (current && el.duration > 45 && Math.abs(t - lastSavedPosRef.current) > 4) {
        lastSavedPosRef.current = t;
        void updateSlokaRecord(current.id, { lastPositionSec: t });
      }
    };
    const onEnded = () => {
      const current = activeSlokaRef.current;
      if (current) {
        const nextPlays = current.playCount + 1;
        setSlokas((prev) =>
          prev.map((s) =>
            s.id === current.id ? { ...s, playCount: nextPlays, lastPositionSec: 0 } : s
          )
        );
        void updateSlokaRecord(current.id, { playCount: nextPlays, lastPositionSec: 0 }).then(
          ({ sloka }) => pushSlokaOnline(sloka)
        );
      }

      const st = settingsRef.current;
      // Check Japa counter
      if (st.japaTarget === -1) {
        setJapaDone((c) => c + 1);
        el.currentTime = loopARef.current ?? 0;
        void audioEngine.play().catch(() => {});
        return;
      }

      if (st.japaTarget > 1) {
        const nextCount = japaDoneRef.current + 1;
        setJapaDone(nextCount);
        if (nextCount < st.japaTarget) {
          el.currentTime = loopARef.current ?? 0;
          void audioEngine.play().catch(() => {});
          return;
        }
        setJapaDone(0);
        if (st.bellOnComplete) audioEngine.playCompletionBell();
        showToast(`Completed ${st.japaTarget} chants.`, 'success');

        if (st.sleepMode === 'end') {
          setSoundSettings((prev) => ({ ...prev, sleepMode: 'off', droneKey: 'off' }));
          setIsPlaying(false);
          return;
        }
      }

      if (st.sleepMode === 'end') {
        setSoundSettings((prev) => ({ ...prev, sleepMode: 'off', droneKey: 'off' }));
        setIsPlaying(false);
        showToast('Sleep timer ended after track.', 'info');
        return;
      }

      if (st.loopMode === 'one') {
        el.currentTime = loopARef.current ?? 0;
        void audioEngine.play().catch(() => {});
        return;
      }

      // Active A–B section loop repeats continuously even if B is at the very end of the track
      if (
        loopARef.current !== null &&
        loopBRef.current !== null &&
        loopBRef.current > loopARef.current
      ) {
        el.currentTime = loopARef.current;
        void audioEngine.play().catch(() => {});
        return;
      }

      if (st.loopMode === 'all' || st.autoPlayNext) {
        if (playableQueueRef.current.length > 0) {
          void handleStepTrack(1, true);
          return;
        }
      }

      setIsPlaying(false);
    };

    el.addEventListener('play', onPlay);
    el.addEventListener('pause', onPause);
    el.addEventListener('loadedmetadata', onLoadedMetadata);
    el.addEventListener('timeupdate', onTimeUpdate);
    el.addEventListener('ended', onEnded);

    return () => {
      el.removeEventListener('play', onPlay);
      el.removeEventListener('pause', onPause);
      el.removeEventListener('loadedmetadata', onLoadedMetadata);
      el.removeEventListener('timeupdate', onTimeUpdate);
      el.removeEventListener('ended', onEnded);
    };
  }, [handleStepTrack, showToast, pushSlokaOnline]);

  // Sleep timer countdown
  useEffect(() => {
    const mode = soundSettings.sleepMode;
    if (mode === 'off' || mode === 'end') {
      setSleepRemainingSec(null);
      return;
    }
    const mins = Number(mode);
    if (!Number.isFinite(mins) || mins <= 0) {
      setSleepRemainingSec(null);
      return;
    }
    setSleepRemainingSec(mins * 60);
    const id = window.setInterval(() => {
      setSleepRemainingSec((prev) => {
        if (prev === null) return null;
        if (prev <= 1) {
          audioEngine.pause();
          setSoundSettings((s) => ({ ...s, sleepMode: 'off', droneKey: 'off' }));
          showToast('Sleep timer finished — playback paused.', 'info');
          return null;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [soundSettings.sleepMode, showToast]);

  const releaseWakeLock = useCallback(() => {
    const sentinel = wakeLockRef.current;
    wakeLockRef.current = null;
    if (sentinel) {
      void sentinel.release().catch(() => {});
    }
  }, []);

  const requestWakeLock = useCallback(async () => {
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void>; addEventListener?: (event: string, cb: () => void) => void }> };
    };
    if (!nav.wakeLock || wakeLockRef.current || !isPlayingRef.current || appExitedRef.current) return;
    try {
      const sentinel = await nav.wakeLock.request('screen');
      if (!isPlayingRef.current || appExitedRef.current) {
        void sentinel.release().catch(() => {});
        return;
      }
      wakeLockRef.current = sentinel;
      sentinel.addEventListener?.('release', () => {
        if (wakeLockRef.current === sentinel) wakeLockRef.current = null;
      });
    } catch {
      // Gracefully ignore when browser/battery saver rejects Wake Lock
    }
  }, []);

  // Keep AudioContext awake and manage Screen Wake Lock during active playback
  useEffect(() => {
    if (isPlaying && !appExited) {
      audioEngine.ensureResumed();
      void requestWakeLock();
    } else {
      releaseWakeLock();
    }
  }, [isPlaying, appExited, requestWakeLock, releaseWakeLock]);

  useEffect(() => {
    const onVisibilityChange = () => {
      if (isPlayingRef.current && !appExitedRef.current) {
        audioEngine.ensureResumed();
        if (document.visibilityState === 'visible') {
          void requestWakeLock();
        }
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      releaseWakeLock();
    };
  }, [requestWakeLock, releaseWakeLock]);

  // Upgraded Media Session API for lock-screen & notification controls
  useEffect(() => {
    if (!('mediaSession' in navigator) || !activeSloka) return;
    const artworkUrl = getMediaArtworkDataUri();
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: activeSloka.title,
        artist: 'Patwari Ravi Sloka Player',
        album: activeSloka.category,
        artwork: [
          { src: artworkUrl, sizes: '256x256', type: 'image/svg+xml' },
        ],
      });
    } catch {
      // ignore
    }

    const safeSetHandler = (
      action: MediaSessionAction,
      handler: MediaSessionActionHandler | null
    ) => {
      try {
        navigator.mediaSession.setActionHandler(action, handler);
      } catch {
        // ignore unsupported action on this browser
      }
    };

    safeSetHandler('play', () => void handleTogglePlay());
    safeSetHandler('pause', () => audioEngine.pause());
    safeSetHandler('previoustrack', () => void handleStepTrack(-1));
    safeSetHandler('nexttrack', () => void handleStepTrack(1));
    safeSetHandler('seekbackward', (details) => {
      const offset = details.seekOffset ?? 10;
      const el = audioEngine.element;
      const next = clampSeekPosition(el.currentTime - offset, el.duration);
      audioEngine.seek(next);
      setCurrentTime(next);
    });
    safeSetHandler('seekforward', (details) => {
      const offset = details.seekOffset ?? 10;
      const el = audioEngine.element;
      const next = clampSeekPosition(el.currentTime + offset, el.duration);
      audioEngine.seek(next);
      setCurrentTime(next);
    });
    safeSetHandler('seekto', (details) => {
      if (typeof details.seekTime !== 'number') return;
      const el = audioEngine.element;
      const next = clampSeekPosition(details.seekTime, el.duration);
      audioEngine.seek(next);
      setCurrentTime(next);
    });
    safeSetHandler('stop', () => {
      audioEngine.stopImmediately();
      setIsPlaying(false);
    });
  }, [activeSloka, handleTogglePlay, handleStepTrack]);

  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';
  }, [isPlaying]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) return;
      if (uploadOpen || editingSloka || deletingSloka || deletingCategory || driveOpen || wallpaperOpen || exitConfirmOpen || appExited) return;

      if (e.code === 'Space') {
        e.preventDefault();
        void handleTogglePlay();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        audioEngine.seek(audioEngine.element.currentTime + 5);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        audioEngine.seek(audioEngine.element.currentTime - 5);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSoundSettings((p) => ({ ...p, volume: Math.min(1.5, Number((p.volume + 0.05).toFixed(2))), muted: false }));
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSoundSettings((p) => ({ ...p, volume: Math.max(0, Number((p.volume - 0.05).toFixed(2))) }));
      } else if (e.key.toLowerCase() === 'm') {
        setSoundSettings((p) => ({ ...p, muted: !p.muted }));
      } else if (e.key.toLowerCase() === 'l') {
        const order: LoopMode[] = ['off', 'all', 'one'];
        setSoundSettings((p) => ({
          ...p,
          loopMode: order[(order.indexOf(p.loopMode) + 1) % order.length],
        }));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleTogglePlay, uploadOpen, editingSloka, deletingSloka, deletingCategory, driveOpen, wallpaperOpen, exitConfirmOpen, appExited]);

  const handleUploadFiles = async (
    items: Array<{ file: File; title: string; category: SlokaCategory }>,
    options?: { saveToMusicFolder?: boolean }
  ): Promise<Array<{ fileName: string; error: string }>> => {
    const failures: Array<{ fileName: string; error: string }> = [];
    const addedSlokas: SlokaEntry[] = [];
    const addedAudios: AudioFileSummary[] = [];
    let savedDirectToMusic = 0;
    let downloadedFallback = 0;
    const nextBaseOrder =
      slokas.reduce((max, s) => Math.max(max, s.queueOrder), -1) + 1;
    const categoryOrderCursor = new Map<string, number>();

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const currentCatCursor = categoryOrderCursor.has(item.category)
        ? categoryOrderCursor.get(item.category)!
        : getNextCategoryOrder(slokas, item.category);
      categoryOrderCursor.set(item.category, currentCatCursor + 1);

      try {
        const res = await createSlokaWithAudio({
          file: item.file,
          title: item.title,
          category: item.category,
          queueOrder: nextBaseOrder + i,
          categoryOrder: currentCatCursor,
        });
        addedSlokas.push(res.sloka);
        addedAudios.push(res.audio);

        if (options?.saveToMusicFolder) {
          const copyRes = await saveAudioToMusicFolder(item.file, item.file.name);
          if (copyRes.status === 'saved') savedDirectToMusic += 1;
          else if (copyRes.status === 'downloaded') downloadedFallback += 1;
        }
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : `"${item.file.name}" could not be decoded. Try MP3, M4A, or WAV.`;
        failures.push({ fileName: item.file.name, error: msg });
        showToast(msg, 'error');
      }
    }

    if (addedSlokas.length > 0) {
      const nextAudio = [...audioFiles, ...addedAudios];
      setSlokas((prev) => [...prev, ...addedSlokas]);
      setAudioFiles(nextAudio);
      setActiveSlokaId(addedSlokas[0].id);
      void refreshStorage(nextAudio);
      pushBatchSlokasOnline(addedSlokas);

      const baseMsg =
        addedSlokas.length === 1
          ? `Uploaded "${addedSlokas[0].title}"`
          : `Uploaded ${addedSlokas.length} audio files`;
      const copyNote =
        savedDirectToMusic > 0
          ? ` · saved to "Slokas" folder`
          : downloadedFallback > 0
          ? ` · copy saved to Downloads (use "Save to Slokas Folder" to bundle all)`
          : '';
      showToast(`${baseMsg}${copyNote}`, 'success');
    }

    return failures;
  };

  const handleSaveTrimmedLoopCopy = async (input: {
    file: File;
    title: string;
    category: SlokaCategory;
    sourceSloka: SlokaEntry;
    startSec: number;
    endSec: number;
    copyLyrics: boolean;
  }): Promise<{ slokaId: string; title: string } | null> => {
    try {
      const nextBaseOrder = slokas.reduce((max, s) => Math.max(max, s.queueOrder), -1) + 1;
      const categoryOrder = getNextCategoryOrder(slokas, input.category);

      const created = await createSlokaWithAudio({
        file: input.file,
        title: input.title,
        category: input.category,
        queueOrder: nextBaseOrder,
        categoryOrder,
      });

      const rangeNote = `Trimmed from "${input.sourceSloka.title}" (${formatTime(input.startSec)}–${formatTime(input.endSec)})`;
      const patch = input.copyLyrics
        ? {
            source: rangeNote,
            telugu: input.sourceSloka.telugu,
            sanskrit: input.sourceSloka.sanskrit,
            transliteration: input.sourceSloka.transliteration,
            meaning: input.sourceSloka.meaning,
          }
        : {
            source: rangeNote,
          };

      const { sloka: enrichedSloka } = await updateSlokaRecord(created.sloka.id, patch);
      const nextAudio = [...audioFiles, created.audio];
      // Append the new clip while keeping the original sloka active and untouched
      setSlokas((prev) => [...prev, enrichedSloka]);
      setAudioFiles(nextAudio);
      void refreshStorage(nextAudio);
      pushSlokaOnline(enrichedSloka);
      showToast(`Saved "${enrichedSloka.title}" — original audio untouched`, 'success');
      return { slokaId: enrichedSloka.id, title: enrichedSloka.title };
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Could not save trimmed loop copy to Library.';
      showToast(msg, 'error');
      return null;
    }
  };

  const handleSaveAllToSlokasFolder = async () => {
    setSavingSlokasFolder(true);
    try {
      const uploadedSummaries = audioFiles.filter((a) => !a.isSeeded);
      const targets = uploadedSummaries.length > 0 ? uploadedSummaries : audioFiles;
      if (targets.length === 0) {
        showToast('No audio files stored yet. Upload audio first.', 'info');
        return;
      }

      const fileItems: Array<{ blob: Blob; fileName: string }> = [];
      for (const summary of targets) {
        const rec = await getAudioBlob(summary.id);
        if (!rec?.blob) continue;
        fileItems.push({
          blob: rec.blob,
          fileName: rec.originalName || `${rec.title}.${rec.formatLabel.toLowerCase()}`,
        });
      }

      const result = await saveAllAudioFilesToSlokasFolder(fileItems);
      showToast(
        result.message,
        result.status === 'cancelled' || result.status === 'empty' ? 'info' : 'success'
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Could not create Slokas folder.',
        'error'
      );
    } finally {
      setSavingSlokasFolder(false);
    }
  };

  const handleQuickDropFiles = (files: FileList) => {
    const valid = Array.from(files).filter((f) => isSupportedAudioFile(f));
    if (valid.length === 0) {
      showToast('No supported audio files detected. Try MP3, M4A, or WAV.', 'error');
      return;
    }
    const targetCat: SlokaCategory =
      selectedCategory !== 'All' && selectedCategory !== 'Favorites'
        ? selectedCategory
        : availableCategories[0] ?? 'Daily Chants';
    void handleUploadFiles(
      valid.map((file) => ({
        file,
        title: cleanTitleFromFilename(file.name),
        category: targetCat,
      }))
    );
  };

  const handleSaveEdit = async (
    slokaId: string,
    updates: {
      title: string;
      category: SlokaCategory;
      tags: string[];
      telugu: string;
      sanskrit: string;
      transliteration: string;
      meaning: string;
      notes: string;
      learningStatus: LearningStatus;
    }
  ) => {
    const { sloka, audio } = await updateSlokaRecord(slokaId, updates);
    setSlokas((prev) => prev.map((s) => (s.id === slokaId ? sloka : s)));
    if (audio) {
      setAudioFiles((prev) => prev.map((a) => (a.id === audio.id ? audio : a)));
    }
    pushSlokaOnline(sloka);
    showToast(`Title updated to "${sloka.title}"`, 'success');
  };

  const handleConfirmDelete = async () => {
    if (!deletingSloka) return;
    const target = deletingSloka;
    setDeletingSloka(null);

    if (activeSlokaId === target.id) {
      audioEngine.unload();
      setIsPlaying(false);
      setCurrentTime(0);
      setDuration(0);
    }

    const { deletedAudioId, freedBytes } = await deleteSlokaAndAudio(target.id);
    const remainingSlokas = slokas.filter((s) => s.id !== target.id);
    const remainingAudios = deletedAudioId
      ? audioFiles.filter((a) => a.id !== deletedAudioId)
      : audioFiles;

    setSlokas(remainingSlokas);
    setAudioFiles(remainingAudios);
    setAttachmentCountsBySloka((prev) => {
      if (!(target.id in prev)) return prev;
      const next = { ...prev };
      delete next[target.id];
      return next;
    });
    if (attachmentTarget?.slokaId === target.id) {
      setAttachmentTarget(null);
    }
    if (activeSlokaId === target.id) {
      setActiveSlokaId(remainingSlokas[0]?.id ?? null);
      setNowPlayingOpen(false);
    }
    void refreshStorage(remainingAudios);
    removeSlokaOnline(target.id);
    showToast(
      deletedAudioId
        ? `Deleted "${target.title}" (freed ${formatFileSize(freedBytes)})`
        : `Removed "${target.title}" from ${target.category} (shared audio kept for other categories)`,
      'success'
    );
  };

  const handleReorderQueue = async (fromIdx: number, toIdx: number) => {
    const result = computeSectionReorder(
      slokas,
      filteredSlokas,
      fromIdx,
      toIdx,
      selectedCategory
    );
    if (result.nextSlokas === slokas) return;

    setSlokas(result.nextSlokas);
    setSortBy('sequence');
    if (result.mode === 'category') {
      await persistCategoryOrder(result.categoryUpdates);
    } else {
      await persistQueueOrder(result.queueOrderedIds);
    }
    const prevById = new Map(slokas.map((s) => [s.id, s]));
    const now = Date.now();
    const changedSlokas = result.nextSlokas
      .filter((s) => {
        const prev = prevById.get(s.id);
        return !prev || prev.queueOrder !== s.queueOrder || prev.categoryOrder !== s.categoryOrder;
      })
      .map((s) => ({ ...s, updatedAt: now }));
    if (changedSlokas.length > 0) {
      const changedMap = new Map(changedSlokas.map((s) => [s.id, s]));
      setSlokas((prev) => prev.map((s) => changedMap.get(s.id) ?? s));
      pushBatchSlokasOnline(changedSlokas);
    }
  };

  const handleMoveSlokaToCategory = async (
    slokaId: string,
    targetCategory: SlokaCategory
  ) => {
    const patch = buildMoveCategoryPatch(slokas, slokaId, targetCategory);
    if (!patch) return;
    const { sloka } = await updateSlokaRecord(slokaId, patch);
    setSlokas((prev) => prev.map((s) => (s.id === slokaId ? sloka : s)));
    pushSlokaOnline(sloka);
    showToast(`Moved "${sloka.title}" to ${targetCategory}`, 'success');
  };

  const handleConfirmExitApp = () => {
    const current = activeSlokaRef.current;
    const el = audioEngine.element;
    if (current && Number.isFinite(el.duration) && el.duration > 45 && el.currentTime > 3) {
      lastSavedPosRef.current = el.currentTime;
      void updateSlokaRecord(current.id, { lastPositionSec: el.currentTime }).then(
        ({ sloka }) => pushSlokaOnline(sloka)
      );
    }
    stopVedicGuru();
    stopLearnWords();
    stopTextToAudio();
    stopAttachments();
    audioEngine.stopImmediately();
    releaseWakeLock();
    setIsPlaying(false);
    setExitConfirmOpen(false);
    setNowPlayingOpen(false);
    setUploadOpen(false);
    setDriveOpen(false);
    setWallpaperOpen(false);
    setEditingSloka(null);
    setDeletingSloka(null);
    setAppExited(true);

    try {
      const cap = (
        window as unknown as {
          Capacitor?: { Plugins?: { App?: { exitApp?: () => void } } };
        }
      ).Capacitor;
      cap?.Plugins?.App?.exitApp?.();
    } catch {
      // ignore outside Capacitor Android runtime
    }
    try {
      window.close();
    } catch {
      // ignore browser restrictions on closing non-script-opened tabs
    }
  };

  const handleToggleFavorite = async (slokaId: string) => {
    const target = slokas.find((s) => s.id === slokaId);
    if (!target) return;
    const { sloka } = await updateSlokaRecord(slokaId, { favorite: !target.favorite });
    setSlokas((prev) => prev.map((s) => (s.id === slokaId ? sloka : s)));
    pushSlokaOnline(sloka);
  };

  const handleAddCustomCategory = (cat: string): boolean => {
    const cleanedCandidate = cat.replace(/\s+/g, ' ').trim();
    const hiddenMatch = hiddenDefaultCategories.find(
      (h) => h.trim().toLowerCase() === cleanedCandidate.toLowerCase()
    );
    if (hiddenMatch) {
      const nextHidden = hiddenDefaultCategories.filter(
        (h) => h.trim().toLowerCase() !== hiddenMatch.trim().toLowerCase()
      );
      setHiddenDefaultCategories(nextHidden);
      void saveHiddenDefaultCategories(nextHidden);
      showToast(`Restored category "${hiddenMatch}"`, 'success');
      return true;
    }

    const check = validateCategoryName(cat, availableCategories);
    if (!check.valid) {
      if (check.error) showToast(check.error, 'warning');
      return false;
    }
    const next = [...customCategories, check.cleaned];
    setCustomCategories(next);
    void saveCustomCategories(next);
    showToast(`Added category "${check.cleaned}"`, 'success');
    return true;
  };

  const handleConfirmDeleteCategory = async (destinationCategory?: string) => {
    if (!deletingCategory) return;
    const target = deletingCategory;
    const plan = computeCategoryDeletePlan({
      targetCategory: target,
      destinationCategory,
      defaultCategories: DEFAULT_CATEGORIES,
      customCategories,
      hiddenDefaultCategories,
      allSlokas: slokas,
    });

    if (!plan.ok) {
      showToast(plan.error ?? 'Could not delete section.', 'warning');
      setDeletingCategory(null);
      return;
    }

    setDeletingCategory(null);

    if (plan.slokaUpdates.length > 0) {
      const patchMap = new Map(plan.slokaUpdates.map((u) => [u.id, u]));
      setSlokas((prev) =>
        prev.map((s) => {
          const patch = patchMap.get(s.id);
          return patch ? { ...s, category: patch.category, categoryOrder: patch.categoryOrder } : s;
        })
      );
      await batchMoveSlokasToCategory(plan.slokaUpdates);
      const movedSlokas = slokas
        .filter((s) => patchMap.has(s.id))
        .map((s) => {
          const patch = patchMap.get(s.id)!;
          return { ...s, category: patch.category, categoryOrder: patch.categoryOrder, updatedAt: Date.now() };
        });
      pushBatchSlokasOnline(movedSlokas);
    }

    setCustomCategories(plan.nextCustomCategories);
    setHiddenDefaultCategories(plan.nextHiddenDefaultCategories);
    await saveCustomCategories(plan.nextCustomCategories);
    await saveHiddenDefaultCategories(plan.nextHiddenDefaultCategories);

    if (selectedCategory.trim().toLowerCase() === target.trim().toLowerCase()) {
      setSelectedCategory(plan.nextSelectedCategory);
    }

    if (plan.slokaUpdates.length > 0) {
      const destName = plan.slokaUpdates[0].category;
      showToast(
        `Removed "${target}" · moved ${plan.slokaUpdates.length} ${plan.slokaUpdates.length === 1 ? 'track' : 'tracks'} to "${destName}"`,
        'success'
      );
    } else {
      showToast(`Removed "${target}" section`, 'info');
    }
  };

  const handleMergeCustomCategories = (incoming: string[]) => {
    const merged = mergeCustomCategories(DEFAULT_CATEGORIES, [...customCategories, ...incoming], slokas);
    if (merged.length !== customCategories.length) {
      setCustomCategories(merged);
      void saveCustomCategories(merged);
    }
  };

  const handleOpenUploadForCategory = (targetCat?: SlokaCategory) => {
    if (targetCat && targetCat !== 'All' && targetCat !== 'Favorites') {
      setUploadTargetCategory(targetCat);
    } else if (selectedCategory !== 'All' && selectedCategory !== 'Favorites') {
      setUploadTargetCategory(selectedCategory);
    } else {
      setUploadTargetCategory(availableCategories[0] ?? 'Daily Chants');
    }
    setUploadOpen(true);
  };

  const handleOpenDrive = (tab: 'backup' | 'restore' = 'backup') => {
    setDriveInitialSubTab(tab);
    setDriveOpen(true);
  };

  const handleMarkBackedUp = async (
    slokaId: string,
    driveInfo: { driveFileId: string; driveFileName: string; driveSyncedAt: number }
  ) => {
    const { sloka } = await updateSlokaRecord(slokaId, {
      driveFileId: driveInfo.driveFileId,
      driveFileName: driveInfo.driveFileName,
      driveSyncedAt: driveInfo.driveSyncedAt,
    });
    setSlokas((prev) => prev.map((s) => (s.id === slokaId ? sloka : s)));
    pushSlokaOnline(sloka);
  };

  const handleOffloadLocalAudio = async (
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
  ): Promise<number> => {
    if (activeSlokaId === slokaId) {
      audioEngine.unload();
      setIsPlaying(false);
      setCurrentTime(0);
      setDuration(0);
    }
    const { sloka, deletedAudioId, freedBytes } = await offloadLocalAudioKeepDriveRef(
      slokaId,
      driveInfo
    );
    setSlokas((prev) => prev.map((s) => (s.id === slokaId ? sloka : s)));
    pushSlokaOnline(sloka);
    if (deletedAudioId) {
      const remaining = audioFiles.filter((a) => a.id !== deletedAudioId);
      setAudioFiles(remaining);
      void refreshStorage(remaining);
    }
    return freedBytes;
  };

  const handleRestoreExistingSloka = async (
    slokaId: string,
    blob: Blob,
    meta: {
      fileName: string;
      mimeType?: string;
      driveFileId: string;
      driveFileName: string;
      fallbackDurationSec?: number;
    }
  ) => {
    const { sloka, audio } = await restoreAudioBlobForSloka(slokaId, blob, meta);
    setSlokas((prev) => prev.map((s) => (s.id === slokaId ? sloka : s)));
    pushSlokaOnline(sloka);
    setAudioFiles((prev) => {
      const next = [...prev.filter((a) => a.id !== audio.id), audio];
      void refreshStorage(next);
      return next;
    });
  };

  const handleImportNewFromDrive = async (
    blob: Blob,
    meta: Parameters<typeof importNewSlokaFromDrive>[1]
  ) => {
    const { sloka, audio } = await importNewSlokaFromDrive(blob, meta);
    setSlokas((prev) => [...prev, sloka]);
    pushSlokaOnline(sloka);
    setAudioFiles((prev) => {
      const next = [...prev, audio];
      void refreshStorage(next);
      return next;
    });
    if (!activeSlokaId) setActiveSlokaId(sloka.id);
    handleMergeCustomCategories([sloka.category]);
  };

  const handleApplyLoopRange = useCallback(
    async (startSec: number, endSec: number, playNow: boolean) => {
      if (!Number.isFinite(startSec) || !Number.isFinite(endSec) || endSec <= startSec) {
        showToast('End time must be after Start time.', 'warning');
        return;
      }
      setLoopA(startSec);
      setLoopB(endSec);
      loopARef.current = startSec;
      loopBRef.current = endSec;

      if (!playNow) return;

      const current = activeSlokaRef.current;
      if (!current?.audioId) return;
      if (audioEngine.loadedAudioId !== current.audioId) {
        const rec = await getAudioBlob(current.audioId);
        if (!rec) {
          showToast('Audio file not found in app storage.', 'error');
          return;
        }
        audioEngine.loadBlob(rec.id, rec.blob, startSec);
      } else {
        audioEngine.seek(startSec);
      }
      setCurrentTime(startSec);
      try {
        await audioEngine.play();
        showToast(
          `Looping ${formatTime(startSec)} – ${formatTime(endSec)}`,
          'info'
        );
      } catch {
        showToast('Tap Play to repeat the selected section.', 'info');
      }
    },
    [showToast]
  );

  const handleCycleLoopMode = () => {
    const order: LoopMode[] = ['off', 'all', 'one'];
    setSoundSettings((p) => ({
      ...p,
      loopMode: order[(order.indexOf(p.loopMode) + 1) % order.length],
    }));
  };

  const handleUploadWallpaper = async (targetKey: string, file: File) => {
    const saved = await saveWallpaperBlob(targetKey, file);
    const nextUrl = URL.createObjectURL(saved.blob);
    const prevUrl = wallpaperUrlsRef.current[targetKey];
    if (prevUrl) URL.revokeObjectURL(prevUrl);
    wallpaperUrlsRef.current[targetKey] = nextUrl;

    setWallpapers((prev) => ({
      ...prev,
      [targetKey]: {
        targetKey,
        url: nextUrl,
        fileName: saved.fileName,
        sizeBytes: saved.sizeBytes,
      },
    }));
    showToast(`Wallpaper updated for ${getWallpaperDisplayLabel(targetKey)}`, 'success');
  };

  const handleRemoveWallpaper = async (targetKey: string) => {
    await deleteWallpaperBlob(targetKey);
    const prevUrl = wallpaperUrlsRef.current[targetKey];
    if (prevUrl) {
      URL.revokeObjectURL(prevUrl);
      delete wallpaperUrlsRef.current[targetKey];
    }
    setWallpapers((prev) => {
      const next = { ...prev };
      delete next[targetKey];
      return next;
    });
    showToast(`Removed wallpaper for ${getWallpaperDisplayLabel(targetKey)}`, 'info');
  };

  const handleClearAllWallpapers = async () => {
    await clearAllWallpapers();
    Object.values(wallpaperUrlsRef.current).forEach((u) => URL.revokeObjectURL(u));
    wallpaperUrlsRef.current = {};
    setWallpapers({});
    showToast('All tab wallpapers cleared', 'info');
  };

  const activeWallpaperKey = resolveActiveWallpaperKey(activeTab, selectedCategory, wallpapers);
  const activeWallpaper = activeWallpaperKey ? wallpapers[activeWallpaperKey] ?? null : null;

  if (appExited) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas px-5 py-12 text-ink">
        <div className="w-full max-w-md rounded-2xl border border-line bg-surface p-8 text-center shadow-sm">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-saffron-soft text-saffron">
            <Power className="h-6 w-6" aria-hidden="true" />
          </span>
          <h1 className="font-display mt-4 text-2xl font-semibold tracking-tight text-ink">
            Session Ended
          </h1>
          <p className="mt-2 text-sm text-muted">
            Patwari Ravi Sloka Player has stopped playback cleanly. All your stored audio files, categories, and wallpapers remain safe inside the app.
          </p>
          <button
            type="button"
            onClick={() => setAppExited(false)}
            className="mt-6 inline-flex items-center justify-center rounded-lg bg-saffron px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-saffron-hover"
          >
            Reopen Player
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className={`relative min-h-screen text-ink ${activeWallpaper ? 'bg-transparent' : 'bg-canvas'}`}>
      {/* Tab-wise Custom Wallpaper Layer */}
      {activeWallpaper && (
        <div
          aria-hidden="true"
          data-testid="active-wallpaper-layer"
          data-wallpaper-key={activeWallpaper.targetKey}
          className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
        >
          <img
            src={activeWallpaper.url}
            alt=""
            className="h-full w-full object-cover"
          />
          <div
            className="absolute inset-0 bg-[#FAF6EF] transition-opacity duration-200 dark:bg-[#14110F]"
            style={{ opacity: wallpaperOpacity }}
          />
        </div>
      )}

      <div className="relative z-10 min-h-screen">
      <TopBar
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        storageInfo={storageInfo}
        darkMode={darkMode}
        hasActiveWallpaper={Boolean(activeWallpaper)}
        cloudSyncState={cloudSyncState}
        onCloudAction={() => void handleCloudAction()}
        onToggleDarkMode={() => setDarkMode((p) => !p)}
        onOpenWallpapers={() => setWallpaperOpen(true)}
        onOpenUpload={() => handleOpenUploadForCategory()}
        onGoHome={() => {
          setActiveTab('library');
          if (activeTab === 'library') triggerCelebration('diwali');
        }}
      />

      {/* Primary Workspace Navigation */}
      <nav
        aria-label="Workspace sections"
        className="border-b border-line bg-surface"
      >
        <div className="mx-auto flex max-w-[1360px] items-center gap-4 overflow-x-auto px-3 sm:gap-7 sm:px-6">
          {(
            [
              { id: 'library', label: 'Library', Icon: Library },
              { id: 'learn', label: 'Learn & Lyrics', Icon: BookOpen },
              { id: 'vedic', label: 'Vedic Guru', Icon: Mic },
              { id: 'text-to-audio', label: 'Text to Audio', Icon: FileAudio },
            ] as Array<{ id: AppTab; label: string; Icon: typeof Library }>
          ).map(({ id, label, Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => setActiveTab(id)}
                className={`relative inline-flex shrink-0 items-center gap-1 whitespace-nowrap py-3 text-[12.5px] transition-colors sm:gap-1.5 sm:text-sm ${
                  active ? 'font-semibold text-saffron' : 'font-medium text-muted hover:text-ink'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" aria-hidden="true" />
                {label}
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute right-0 bottom-0 left-0 h-[2.5px] rounded-t-full bg-saffron"
                  />
                )}
              </button>
            );
          })}
        </div>
      </nav>

      <main className="mx-auto max-w-[1360px] px-4 pt-5 pb-36 sm:px-6 sm:pt-6">
        {loading ? (
          <div className="rounded-2xl border border-line bg-surface p-10 text-center text-sm text-muted">
            Loading your sloka library...
          </div>
        ) : loadError ? (
          <div className="rounded-2xl border border-red-300 bg-red-50 p-6 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/60 dark:text-red-300">
            {loadError}
          </div>
        ) : activeTab === 'library' ? (
          <LibraryView
            slokas={filteredSlokas}
            totalCount={slokas.length}
            customCategories={customCategories}
            availableCategories={availableCategories}
            categoryCounts={categoryCounts}
            darkMode={darkMode}
            audioById={audioById}
            activeSlokaId={activeSlokaId}
            isPlaying={isPlaying}
            searchQuery={searchQuery}
            selectedCategory={selectedCategory}
            sortBy={sortBy}
            onSearchChange={setSearchQuery}
            onCategoryChange={(cat) => {
              setSelectedCategory(cat);
              if (autoDeityCelebrations && cat !== selectedCategory) {
                const animKey = resolveDeityAnimationForCategory(cat);
                if (animKey) triggerCelebration(animKey);
              }
            }}
            onSortChange={setSortBy}
            onSelectSloka={(id, autoPlay) => void handleSelectSloka(id, autoPlay)}
            onToggleFavorite={(id) => void handleToggleFavorite(id)}
            onReorderQueue={(from, to) => void handleReorderQueue(from, to)}
            onMoveSlokaToCategory={(id, targetCat) => void handleMoveSlokaToCategory(id, targetCat)}
            onAddCustomCategory={handleAddCustomCategory}
            onRequestDeleteCategory={(cat) => setDeletingCategory(cat)}
            onOpenEdit={(sloka) => setEditingSloka(sloka)}
            onDownloadAudio={(audioId) => {
              void exportAudioFile(audioId)
                .then((res) =>
                  showToast(res.message, res.status === 'cancelled' ? 'info' : 'success')
                )
                .catch((err) =>
                  showToast(err instanceof Error ? err.message : 'Download failed.', 'error')
                );
            }}
            onSaveToMusicFolder={(audioId) => {
              void exportAudioFileToMusicFolder(audioId)
                .then((res) =>
                  showToast(res.message, res.status === 'cancelled' ? 'info' : 'success')
                )
                .catch((err) =>
                  showToast(
                    err instanceof Error ? err.message : 'Could not save to Slokas folder.',
                    'error'
                  )
                );
            }}
            onOpenAudioActions={(sloka, audio) =>
              setAudioActionsTarget({
                audioId: audio.id,
                title: sloka.title,
                fileName:
                  audio.originalName || `${sloka.title}.${audio.formatLabel.toLowerCase()}`,
                formatLabel: audio.formatLabel,
                sizeBytes: audio.sizeBytes,
              })
            }
            onSaveAllToSlokasFolder={() => void handleSaveAllToSlokasFolder()}
            savingSlokasFolder={savingSlokasFolder}
            onRequestDelete={(sloka) => setDeletingSloka(sloka)}
            onOpenUpload={(targetCat) => handleOpenUploadForCategory(targetCat)}
            onOpenDriveRestore={() => handleOpenDrive('restore')}
            onQuickDropFiles={handleQuickDropFiles}
            onPlayCategorySequence={() => void handlePlayCategorySequence()}
            onClearFilters={() => {
              setSearchQuery('');
              setSelectedCategory('All');
            }}
            attachmentCountsBySloka={attachmentCountsBySloka}
            onOpenAttachments={(sloka, tab) =>
              setAttachmentTarget({ slokaId: sloka.id, tab })
            }
          />
        ) : activeTab === 'learn' ? (
          <LearnLyricsView
            sloka={activeSloka}
            audio={activeAudio}
            availableCategories={availableCategories}
            isPlaying={isPlaying}
            currentTime={currentTime}
            duration={duration}
            loopA={loopA}
            loopB={loopB}
            japaDone={japaDone}
            soundSettings={soundSettings}
            onTogglePlay={() => void handleTogglePlay()}
            onSeek={(t) => {
              audioEngine.seek(t);
              setCurrentTime(t);
            }}
            onSkipBy={(delta) => {
              const next = Math.max(0, audioEngine.element.currentTime + delta);
              audioEngine.seek(next);
              setCurrentTime(next);
            }}
            onSetLoopA={() => {
              setLoopA(currentTime);
              if (loopB !== null && currentTime >= loopB) setLoopB(null);
              showToast(`Point A set at ${formatTime(currentTime)}`, 'info');
            }}
            onSetLoopB={() => {
              if (loopA !== null && currentTime <= loopA) {
                showToast('Point B must be after Point A.', 'warning');
                return;
              }
              setLoopB(currentTime);
              showToast(`Point B set at ${formatTime(currentTime)}`, 'info');
            }}
            onApplyLoopRange={(a, b, playNow) => void handleApplyLoopRange(a, b, playNow)}
            onClearLoop={() => {
              setLoopA(null);
              setLoopB(null);
            }}
            onCycleLoopMode={handleCycleLoopMode}
            onChangeSpeed={(rate) => setSoundSettings((p) => ({ ...p, playbackRate: rate }))}
            onChangeJapaTarget={(target) => {
              setJapaDone(0);
              setSoundSettings((p) => ({ ...p, japaTarget: target }));
            }}
            onChangeLearningStatus={async (id, learningStatus) => {
              const { sloka } = await updateSlokaRecord(id, { learningStatus });
              setSlokas((prev) => prev.map((s) => (s.id === id ? sloka : s)));
              pushSlokaOnline(sloka);
            }}
            onAddBookmark={async (id, label, timeSec) => {
              const updated = await addBookmarkToSloka(id, label, timeSec);
              setSlokas((prev) => prev.map((s) => (s.id === id ? updated : s)));
              pushSlokaOnline(updated);
              showToast(`Bookmarked at ${formatTime(timeSec)}`, 'success');
            }}
            onRemoveBookmark={async (id, bmId) => {
              const updated = await removeBookmarkFromSloka(id, bmId);
              setSlokas((prev) => prev.map((s) => (s.id === id ? updated : s)));
              pushSlokaOnline(updated);
            }}
            onSaveNotes={async (id, notes) => {
              const { sloka } = await updateSlokaRecord(id, { notes });
              setSlokas((prev) => prev.map((s) => (s.id === id ? sloka : s)));
              pushSlokaOnline(sloka);
              showToast('Notes saved', 'success');
            }}
            onSaveTrimmedLoopCopy={handleSaveTrimmedLoopCopy}
            onOpenSloka={(slokaId) => {
              setLoopA(null);
              setLoopB(null);
              setActiveSlokaId(slokaId);
              showToast('Opened saved trimmed clip', 'info');
            }}
            onOpenEdit={(sloka) => setEditingSloka(sloka)}
            onOpenAudioActions={(target) => setAudioActionsTarget(target)}
            onOpenUpload={() => setUploadOpen(true)}
            onToast={showToast}
            stopSignal={learnStopSignal}
            onBeforePlayWord={() => {
              audioEngine.pause();
              setIsPlaying(false);
              stopVedicGuru();
              stopTextToAudio();
              stopAttachments();
            }}
            onSaveUploadedLyrics={async (id, script, text) => {
              const patch =
                script === 'telugu'
                  ? { telugu: text }
                  : script === 'sanskrit'
                  ? { sanskrit: text }
                  : { transliteration: text };
              const { sloka } = await updateSlokaRecord(id, patch);
              setSlokas((prev) => prev.map((s) => (s.id === id ? sloka : s)));
              pushSlokaOnline(sloka);
              showToast('Saved uploaded sloka text to this track', 'success');
            }}
            attachmentCounts={activeSloka ? attachmentCountsBySloka[activeSloka.id] : undefined}
            onOpenAttachments={(sloka, tab) =>
              setAttachmentTarget({ slokaId: sloka.id, tab })
            }
          />
        ) : activeTab === 'vedic' ? (
          <VedicGuruView
            activeSloka={activeSloka}
            stopSignal={vedicStopSignal}
            onBeforePlay={() => {
              audioEngine.pause();
              setIsPlaying(false);
              stopLearnWords();
              stopTextToAudio();
              stopAttachments();
            }}
            onToast={showToast}
          />
        ) : activeTab === 'text-to-audio' ? (
          <TextToAudioView
            availableCategories={availableCategories}
            stopSignal={textToAudioStopSignal}
            onBeforePlay={() => {
              audioEngine.pause();
              setIsPlaying(false);
              stopVedicGuru();
              stopLearnWords();
              stopAttachments();
            }}
            onSaveToLibrary={async ({ file, title, category, text, language }) => {
              try {
                const nextBaseOrder =
                  slokas.reduce((max, s) => Math.max(max, s.queueOrder), -1) + 1;
                const categoryOrder = getNextCategoryOrder(slokas, category);
                const created = await createSlokaWithAudio({
                  file,
                  title,
                  category,
                  queueOrder: nextBaseOrder,
                  categoryOrder,
                });
                const lyricPatch =
                  language === 'te-IN'
                    ? { telugu: text, source: 'Converted from Text to Audio' }
                    : language === 'hi-IN'
                    ? { sanskrit: text, source: 'Converted from Text to Audio' }
                    : { transliteration: text, source: 'Converted from Text to Audio' };
                const { sloka: enriched } = await updateSlokaRecord(created.sloka.id, lyricPatch);
                const nextAudio = [...audioFiles, created.audio];
                setSlokas((prev) => [...prev, enriched]);
                setAudioFiles(nextAudio);
                void refreshStorage(nextAudio);
                pushSlokaOnline(enriched);
                showToast(`Saved "${enriched.title}" to ${category}`, 'success');
                return true;
              } catch (err) {
                showToast(
                  err instanceof Error ? err.message : 'Could not save audio to Library.',
                  'error'
                );
                return false;
              }
            }}
            onToast={showToast}
          />
        ) : null}
      </main>

      <BottomMiniPlayer
        activeSloka={activeSloka}
        isPlaying={isPlaying}
        currentTime={currentTime}
        duration={duration > 0 ? duration : activeAudio?.durationSec ?? 0}
        japaDone={japaDone}
        soundSettings={soundSettings}
        sleepRemainingSec={sleepRemainingSec}
        storageBytes={storageInfo.blobBytes}
        hasDriveBackups={slokas.some((s) => Boolean(s.driveFileId))}
        cloudOnlyCount={slokas.filter((s) => s.cloudOnly && s.driveFileId && !s.audioId).length}
        hasActiveCelebration={Boolean(activeCelebration)}
        onTogglePlay={() => void handleTogglePlay()}
        onPrev={() => void handleStepTrack(-1)}
        onNext={() => void handleStepTrack(1)}
        onExpand={() => setNowPlayingOpen(true)}
        onOpenDrive={() => handleOpenDrive('backup')}
        onOpenCelebrations={() => setCelebrationsOpen(true)}
        onExitApp={() => setExitConfirmOpen(true)}
        queueContext={queueContext}
      />

      <NowPlayingSheet
        open={nowPlayingOpen}
        sloka={activeSloka}
        audio={activeAudio}
        isPlaying={isPlaying}
        currentTime={currentTime}
        duration={duration}
        loopA={loopA}
        loopB={loopB}
        japaDone={japaDone}
        soundSettings={soundSettings}
        sleepRemainingSec={sleepRemainingSec}
        onClose={() => setNowPlayingOpen(false)}
        onTogglePlay={() => void handleTogglePlay()}
        onPrev={() => void handleStepTrack(-1)}
        onNext={() => void handleStepTrack(1)}
        onSeek={(t) => {
          audioEngine.seek(t);
          setCurrentTime(t);
        }}
        onSkipBy={(d) => {
          const next = Math.max(0, audioEngine.element.currentTime + d);
          audioEngine.seek(next);
          setCurrentTime(next);
        }}
        onSetLoopA={() => setLoopA(currentTime)}
        onSetLoopB={() => {
          if (loopA !== null && currentTime <= loopA) {
            showToast('Point B must be after Point A.', 'warning');
            return;
          }
          setLoopB(currentTime);
        }}
        onClearLoop={() => {
          setLoopA(null);
          setLoopB(null);
        }}
        onCycleLoopMode={handleCycleLoopMode}
        onToggleShuffle={() => setSoundSettings((p) => ({ ...p, shuffle: !p.shuffle }))}
        onToggleAutoPlayNext={() => setSoundSettings((p) => ({ ...p, autoPlayNext: !p.autoPlayNext }))}
        onChangeSpeed={(rate) => setSoundSettings((p) => ({ ...p, playbackRate: rate }))}
        onChangeJapaTarget={(japaTarget) => {
          setJapaDone(0);
          setSoundSettings((p) => ({ ...p, japaTarget }));
        }}
        onChangeSleepMode={(sleepMode: SleepTimerMode) => setSoundSettings((p) => ({ ...p, sleepMode }))}
        onAddBookmark={async (id, label, timeSec) => {
          const updated = await addBookmarkToSloka(id, label, timeSec);
          setSlokas((prev) => prev.map((s) => (s.id === id ? updated : s)));
          pushSlokaOnline(updated);
          showToast(`Bookmarked at ${formatTime(timeSec)}`, 'success');
        }}
        onOpenEdit={(sloka) => setEditingSloka(sloka)}
        onOpenAudioActions={(sloka, audio) =>
          setAudioActionsTarget({
            audioId: audio.id,
            title: sloka.title,
            fileName:
              audio.originalName || `${sloka.title}.${audio.formatLabel.toLowerCase()}`,
            formatLabel: audio.formatLabel,
            sizeBytes: audio.sizeBytes,
          })
        }
      />

      <UploadModal
        open={uploadOpen}
        customCategories={customCategories}
        availableCategories={availableCategories}
        defaultCategory={
          uploadTargetCategory ||
          (selectedCategory !== 'All' && selectedCategory !== 'Favorites'
            ? selectedCategory
            : availableCategories[0] ?? 'Daily Chants')
        }
        onClose={() => {
          setUploadOpen(false);
          setUploadTargetCategory(null);
        }}
        onUploadFiles={handleUploadFiles}
      />

      <GoogleDriveModal
        open={driveOpen}
        initialSubTab={driveInitialSubTab}
        slokas={slokas}
        audioById={audioById}
        customCategories={customCategories}
        onClose={() => setDriveOpen(false)}
        onMarkBackedUp={handleMarkBackedUp}
        onOffloadLocalAudio={handleOffloadLocalAudio}
        onRestoreExistingSloka={handleRestoreExistingSloka}
        onImportNewFromDrive={handleImportNewFromDrive}
        onMergeCustomCategories={handleMergeCustomCategories}
        onReloadLibrary={async () => {
          const {
            slokas: nextSlokas,
            audioFiles: nextAudio,
            customCategories: nextCats,
            hiddenDefaultCategories: nextHidden,
          } = await loadAllLibraryRecords();
          setSlokas(nextSlokas);
          setAudioFiles(nextAudio);
          setCustomCategories(mergeCustomCategories(DEFAULT_CATEGORIES, nextCats, nextSlokas));
          setHiddenDefaultCategories(nextHidden);
          if (!activeSlokaId && nextSlokas.length > 0) {
            setActiveSlokaId(nextSlokas[0].id);
          }
          void refreshStorage(nextAudio);
        }}
        onToast={showToast}
      />

      <EditSlokaModal
        open={Boolean(editingSloka)}
        sloka={editingSloka}
        customCategories={customCategories}
        availableCategories={availableCategories}
        onClose={() => setEditingSloka(null)}
        onAddCustomCategory={handleAddCustomCategory}
        onSave={handleSaveEdit}
      />

      <ConfirmDeleteModal
        open={Boolean(deletingSloka)}
        title={deletingSloka?.title ?? ''}
        fileName={
          deletingSloka?.audioId ? audioById[deletingSloka.audioId]?.originalName : undefined
        }
        sizeBytes={
          deletingSloka?.audioId ? audioById[deletingSloka.audioId]?.sizeBytes ?? 0 : 0
        }
        onCancel={() => setDeletingSloka(null)}
        onConfirm={() => void handleConfirmDelete()}
      />

      <DeleteCategoryModal
        open={Boolean(deletingCategory)}
        categoryName={deletingCategory ?? ''}
        trackCount={
          deletingCategory
            ? slokas.filter(
                (s) => s.category.trim().toLowerCase() === deletingCategory.trim().toLowerCase()
              ).length
            : 0
        }
        destinationOptions={
          deletingCategory
            ? availableCategories.filter(
                (c) => c.trim().toLowerCase() !== deletingCategory.trim().toLowerCase()
              )
            : []
        }
        onCancel={() => setDeletingCategory(null)}
        onConfirm={(dest) => void handleConfirmDeleteCategory(dest)}
      />

      <ConfirmActionModal
        open={exitConfirmOpen}
        title="Exit Patwari Ravi Sloka Player?"
        description="Playback will stop, your current position will be saved, and all stored audio files remain safe inside the app."
        confirmLabel="Stop & Exit"
        cancelLabel="Stay in App"
        tone="primary"
        onCancel={() => setExitConfirmOpen(false)}
        onConfirm={handleConfirmExitApp}
      />

      <WallpaperModal
        open={wallpaperOpen}
        activeTab={activeTab}
        selectedCategory={selectedCategory}
        customCategories={customCategories}
        availableCategories={availableCategories}
        wallpapers={wallpapers}
        overlayOpacity={wallpaperOpacity}
        onChangeOverlayOpacity={(op) => setWallpaperOpacity(clampOverlayOpacity(op))}
        onUploadWallpaper={handleUploadWallpaper}
        onRemoveWallpaper={handleRemoveWallpaper}
        onClearAllWallpapers={handleClearAllWallpapers}
        onClose={() => setWallpaperOpen(false)}
      />

      <DeityEasterEggPicker
        open={celebrationsOpen}
        autoPlayOnDeityTab={autoDeityCelebrations}
        onToggleAutoPlay={setAutoDeityCelebrations}
        onTrigger={triggerCelebration}
        onClose={() => setCelebrationsOpen(false)}
      />

      <DeityCelebrationOverlay
        animationKey={activeCelebration?.key ?? null}
        nonce={activeCelebration?.nonce ?? 0}
        darkMode={darkMode}
        onComplete={() => setActiveCelebration(null)}
      />

      <AudioFileActionsMenu
        target={audioActionsTarget}
        onClose={() => setAudioActionsTarget(null)}
        onToast={showToast}
      />

      <SlokaAttachmentsModal
        sloka={
          attachmentTarget
            ? slokas.find((s) => s.id === attachmentTarget.slokaId) ?? null
            : null
        }
        initialTab={attachmentTarget?.tab ?? 'meaning'}
        stopSignal={attachmentStopSignal}
        onBeforePlayAudio={() => {
          audioEngine.pause();
          setIsPlaying(false);
          stopVedicGuru();
          stopLearnWords();
          stopTextToAudio();
        }}
        onClose={() => setAttachmentTarget(null)}
        onSaveMeaning={async (slokaId, meaning) => {
          const { sloka } = await updateSlokaRecord(slokaId, { meaning });
          setSlokas((prev) => prev.map((s) => (s.id === slokaId ? sloka : s)));
          pushSlokaOnline(sloka);
        }}
        onCountsChange={(slokaId, counts) => {
          setAttachmentCountsBySloka((prev) => ({ ...prev, [slokaId]: counts }));
        }}
        onToast={showToast}
      />

      <OfflineIndicator />

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-28 left-1/2 z-50 -translate-x-1/2 rounded-lg px-4 py-2 text-xs font-medium text-white shadow-lg ${
            toast.tone === 'error'
              ? 'bg-red-700'
              : toast.tone === 'warning'
              ? 'bg-amber-700'
              : 'bg-[#1F1A17] dark:bg-[#383029]'
          }`}
        >
          {toast.message}
        </div>
      )}
      </div>
    </div>
  );
}
