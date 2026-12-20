import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AudioLabView } from './components/AudioLabView';
import { BottomMiniPlayer } from './components/BottomMiniPlayer';
import { ConfirmDeleteModal } from './components/ConfirmDeleteModal';
import { EditSlokaModal } from './components/EditSlokaModal';
import { LearnLyricsView } from './components/LearnLyricsView';
import { LibraryView } from './components/LibraryView';
import { NowPlayingSheet } from './components/NowPlayingSheet';
import { SoundStudioView } from './components/SoundStudioView';
import { TopBar } from './components/TopBar';
import { UploadModal } from './components/UploadModal';
import { WallpaperModal, type WallpaperViewItem } from './components/WallpaperModal';
import { audioEngine } from './services/audioEngine';
import {
  addBookmarkToSloka,
  clearAllWallpapers,
  createSlokaWithAudio,
  deleteSlokaAndAudio,
  deleteWallpaperBlob,
  exportAudioFile,
  getAudioBlob,
  getStorageUsageEstimate,
  initializeAndLoadLibrary,
  loadAllWallpapers,
  persistQueueOrder,
  removeBookmarkFromSloka,
  saveCustomCategories,
  saveWallpaperBlob,
  updateSlokaRecord,
} from './services/storageDb';
import type {
  AppTab,
  AudioFileSummary,
  EqPresetKey,
  LearningStatus,
  LoopMode,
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
  DEFAULT_SOUND_SETTINGS,
  detectMatchingEqPreset,
  EQ_PRESETS,
  filterAndSortSlokas,
  formatFileSize,
  formatTime,
  getNextSequenceIndex,
  isSupportedAudioFile,
  moveItemInArray,
} from './utils/audioUtils';
import {
  clampOverlayOpacity,
  DEFAULT_OVERLAY_OPACITY,
  getWallpaperDisplayLabel,
  resolveActiveWallpaperKey,
} from './utils/wallpaperUtils';

const SOUND_SETTINGS_KEY = 'patwari-ravi-sound-settings-v2';
const THEME_STORAGE_KEY = 'patwari-ravi-theme-v2';
const WALLPAPER_OPACITY_KEY = 'patwari-ravi-wallpaper-opacity-v1';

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

  // Settings persisted separately in localStorage
  const [soundSettings, setSoundSettings] = useState<SoundSettings>(loadSoundSettings);

  // Overlays & Toasts
  const [nowPlayingOpen, setNowPlayingOpen] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [wallpaperOpen, setWallpaperOpen] = useState(false);
  const [editingSloka, setEditingSloka] = useState<SlokaEntry | null>(null);
  const [deletingSloka, setDeletingSloka] = useState<SlokaEntry | null>(null);
  const [toast, setToast] = useState<ToastNotice | null>(null);

  // Tab-wise & Category-wise Wallpapers (stored in IndexedDB)
  const [wallpapers, setWallpapers] = useState<Record<string, WallpaperViewItem>>({});
  const [wallpaperOpacity, setWallpaperOpacity] = useState<number>(loadWallpaperOpacity);
  const wallpaperUrlsRef = useRef<Record<string, string>>({});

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

  selectedCategoryRef.current = selectedCategory;
  settingsRef.current = soundSettings;
  loopARef.current = loopA;
  loopBRef.current = loopB;
  japaDoneRef.current = japaDone;

  const showToast = useCallback((message: string, tone: ToastNotice['tone'] = 'info') => {
    setToast({ id: String(Date.now()), message, tone });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3600);
  }, []);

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
    initializeAndLoadLibrary()
      .then(({ slokas: loadedSlokas, audioFiles: loadedAudio, customCategories: cats }) => {
        if (!mounted) return;
        setSlokas(loadedSlokas);
        setAudioFiles(loadedAudio);
        setCustomCategories(cats);
        if (loadedSlokas.length > 0) {
          setActiveSlokaId(loadedSlokas[0].id);
        }
        void refreshStorage(loadedAudio);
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
      await audioEngine.play();
    } catch {
      showToast('Playback could not start. Tap Play again.', 'error');
    }
  }, [isPlaying, showToast]);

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
            await audioEngine.play();
          } catch {
            showToast('Tap Play to start audio.', 'info');
          }
        }
      }
    },
    [slokas, activeSlokaId, handleTogglePlay, showToast]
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
  }, [showToast]);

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
            await audioEngine.play();
          } catch {
            // ignore autoplay block
          }
        }
      }
    },
    [showToast]
  );

  // HTMLAudioElement event listeners
  useEffect(() => {
    const el = audioEngine.element;

    const onPlay = () => setIsPlaying(true);
    const onPause = () => setIsPlaying(false);
    const onLoadedMetadata = () => {
      if (Number.isFinite(el.duration) && el.duration > 0) setDuration(el.duration);
    };
    const onTimeUpdate = () => {
      const t = el.currentTime;
      setCurrentTime(t);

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
        void updateSlokaRecord(current.id, { playCount: nextPlays, lastPositionSec: 0 });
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
  }, [handleStepTrack, showToast]);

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

  // Media Session API
  useEffect(() => {
    if (!('mediaSession' in navigator) || !activeSloka) return;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: activeSloka.title,
      artist: 'Patwari Ravi Sloka Player',
      album: activeSloka.category,
    });
    navigator.mediaSession.setActionHandler('play', () => void handleTogglePlay());
    navigator.mediaSession.setActionHandler('pause', () => audioEngine.pause());
    navigator.mediaSession.setActionHandler('previoustrack', () => void handleStepTrack(-1));
    navigator.mediaSession.setActionHandler('nexttrack', () => void handleStepTrack(1));
  }, [activeSloka, handleTogglePlay, handleStepTrack]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) return;
      if (uploadOpen || editingSloka || deletingSloka) return;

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
  }, [handleTogglePlay, uploadOpen, editingSloka, deletingSloka]);

  const handleUploadFiles = async (
    items: Array<{ file: File; title: string; category: SlokaCategory }>
  ): Promise<Array<{ fileName: string; error: string }>> => {
    const failures: Array<{ fileName: string; error: string }> = [];
    const addedSlokas: SlokaEntry[] = [];
    const addedAudios: AudioFileSummary[] = [];
    const nextBaseOrder =
      slokas.reduce((max, s) => Math.max(max, s.queueOrder), -1) + 1;

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      try {
        const res = await createSlokaWithAudio({
          file: item.file,
          title: item.title,
          category: item.category,
          queueOrder: nextBaseOrder + i,
        });
        addedSlokas.push(res.sloka);
        addedAudios.push(res.audio);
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
      showToast(
        addedSlokas.length === 1
          ? `Uploaded "${addedSlokas[0].title}"`
          : `Uploaded ${addedSlokas.length} audio files`,
        'success'
      );
    }

    return failures;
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
        : 'Daily Chants';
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
    if (activeSlokaId === target.id) {
      setActiveSlokaId(remainingSlokas[0]?.id ?? null);
      setNowPlayingOpen(false);
    }
    void refreshStorage(remainingAudios);
    showToast(`Deleted "${target.title}" (freed ${formatFileSize(freedBytes)})`, 'success');
  };

  const handleReorderQueue = async (fromIdx: number, toIdx: number) => {
    const reordered = moveItemInArray(filteredSlokas, fromIdx, toIdx);
    const reorderedIds = new Set(reordered.map((r) => r.id));
    const untouched = slokas.filter((s) => !reorderedIds.has(s.id));
    const merged = [...reordered, ...untouched].map((s, idx) => ({ ...s, queueOrder: idx }));
    setSlokas(merged);
    setSortBy('sequence');
    await persistQueueOrder(merged.map((s) => s.id));
  };

  const handleToggleFavorite = async (slokaId: string) => {
    const target = slokas.find((s) => s.id === slokaId);
    if (!target) return;
    const { sloka } = await updateSlokaRecord(slokaId, { favorite: !target.favorite });
    setSlokas((prev) => prev.map((s) => (s.id === slokaId ? sloka : s)));
  };

  const handleAddCustomCategory = (cat: string) => {
    const next = [...customCategories, cat];
    setCustomCategories(next);
    void saveCustomCategories(next);
  };

  const handleApplyPreset = (preset: EqPresetKey) => {
    setSoundSettings((prev) => ({
      ...prev,
      eqGains: [...EQ_PRESETS[preset].gains] as [number, number, number, number, number],
      eqPreset: preset,
    }));
  };

  const handleUpdateEqBand = (index: number, gainDb: number) => {
    setSoundSettings((prev) => {
      const nextGains = [...prev.eqGains] as [number, number, number, number, number];
      nextGains[index] = gainDb;
      return { ...prev, eqGains: nextGains, eqPreset: detectMatchingEqPreset(nextGains) };
    });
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
        onToggleDarkMode={() => setDarkMode((p) => !p)}
        onOpenWallpapers={() => setWallpaperOpen(true)}
        onOpenUpload={() => setUploadOpen(true)}
        onGoHome={() => setActiveTab('library')}
      />

      {/* Primary 3-Tab Workspace Navigation */}
      <nav
        aria-label="Workspace sections"
        className="border-b border-line bg-surface"
      >
        <div className="mx-auto flex max-w-[1360px] items-center gap-6 px-4 sm:px-6">
          {(
            [
              { id: 'library', label: 'Library' },
              { id: 'learn', label: 'Learn & Lyrics' },
              { id: 'sound', label: 'Sound Studio' },
              { id: 'lab', label: 'Audio Lab' },
            ] as Array<{ id: AppTab; label: string }>
          ).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => setActiveTab(tab.id)}
                className={`relative whitespace-nowrap py-3 text-sm font-medium transition-colors ${
                  active ? 'text-saffron font-semibold' : 'text-muted hover:text-ink'
                }`}
              >
                {tab.label}
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute right-0 bottom-0 left-0 h-[2px] bg-saffron"
                  />
                )}
              </button>
            );
          })}
        </div>
      </nav>

      <main className="mx-auto max-w-[1360px] px-4 pt-5 pb-24 sm:px-6 sm:pt-6">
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
            audioById={audioById}
            activeSlokaId={activeSlokaId}
            isPlaying={isPlaying}
            searchQuery={searchQuery}
            selectedCategory={selectedCategory}
            sortBy={sortBy}
            onSearchChange={setSearchQuery}
            onCategoryChange={setSelectedCategory}
            onSortChange={setSortBy}
            onSelectSloka={(id, autoPlay) => void handleSelectSloka(id, autoPlay)}
            onToggleFavorite={(id) => void handleToggleFavorite(id)}
            onReorderQueue={(from, to) => void handleReorderQueue(from, to)}
            onOpenEdit={(sloka) => setEditingSloka(sloka)}
            onDownloadAudio={(audioId) => {
              void exportAudioFile(audioId).catch((err) =>
                showToast(err instanceof Error ? err.message : 'Download failed.', 'error')
              );
            }}
            onRequestDelete={(sloka) => setDeletingSloka(sloka)}
            onOpenUpload={() => setUploadOpen(true)}
            onQuickDropFiles={handleQuickDropFiles}
            onPlayCategorySequence={() => void handlePlayCategorySequence()}
            onClearFilters={() => {
              setSearchQuery('');
              setSelectedCategory('All');
            }}
          />
        ) : activeTab === 'learn' ? (
          <LearnLyricsView
            sloka={activeSloka}
            audio={activeAudio}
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
            }}
            onAddBookmark={async (id, label, timeSec) => {
              const updated = await addBookmarkToSloka(id, label, timeSec);
              setSlokas((prev) => prev.map((s) => (s.id === id ? updated : s)));
              showToast(`Bookmarked at ${formatTime(timeSec)}`, 'success');
            }}
            onRemoveBookmark={async (id, bmId) => {
              const updated = await removeBookmarkFromSloka(id, bmId);
              setSlokas((prev) => prev.map((s) => (s.id === id ? updated : s)));
            }}
            onSaveNotes={async (id, notes) => {
              const { sloka } = await updateSlokaRecord(id, { notes });
              setSlokas((prev) => prev.map((s) => (s.id === id ? sloka : s)));
              showToast('Notes saved', 'success');
            }}
            onOpenEdit={(sloka) => setEditingSloka(sloka)}
            onOpenUpload={() => setUploadOpen(true)}
          />
        ) : activeTab === 'sound' ? (
          <SoundStudioView
            soundSettings={soundSettings}
            isPlaying={isPlaying}
            activeTitle={activeSloka?.title ?? null}
            darkMode={darkMode}
            onUpdateSettings={(patch) => setSoundSettings((p) => ({ ...p, ...patch }))}
            onApplyPreset={handleApplyPreset}
            onUpdateEqBand={handleUpdateEqBand}
            onResetEq={() => {
              setSoundSettings((p) => ({ ...p, eqGains: [0, 0, 0, 0, 0], eqPreset: 'flat' }));
              showToast('EQ reset to Flat', 'info');
            }}
          />
        ) : (
          <AudioLabView
            slokas={slokas}
            customCategories={customCategories}
            onSaveTrimmedToLibrary={async (item) => {
              const failures = await handleUploadFiles([item]);
              if (failures.length === 0) {
                showToast(`Saved trimmed "${item.title}" to Library`, 'success');
              }
            }}
            onToast={showToast}
          />
        )}
      </main>

      <BottomMiniPlayer
        activeSloka={activeSloka}
        isPlaying={isPlaying}
        currentTime={currentTime}
        duration={duration > 0 ? duration : activeAudio?.durationSec ?? 0}
        japaDone={japaDone}
        soundSettings={soundSettings}
        sleepRemainingSec={sleepRemainingSec}
        onTogglePlay={() => void handleTogglePlay()}
        onPrev={() => void handleStepTrack(-1)}
        onNext={() => void handleStepTrack(1)}
        onExpand={() => setNowPlayingOpen(true)}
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
          showToast(`Bookmarked at ${formatTime(timeSec)}`, 'success');
        }}
        onOpenEdit={(sloka) => setEditingSloka(sloka)}
      />

      <UploadModal
        open={uploadOpen}
        customCategories={customCategories}
        defaultCategory={
          selectedCategory !== 'All' && selectedCategory !== 'Favorites'
            ? selectedCategory
            : 'Daily Chants'
        }
        onClose={() => setUploadOpen(false)}
        onUploadFiles={handleUploadFiles}
      />

      <EditSlokaModal
        open={Boolean(editingSloka)}
        sloka={editingSloka}
        customCategories={customCategories}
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

      <WallpaperModal
        open={wallpaperOpen}
        activeTab={activeTab}
        selectedCategory={selectedCategory}
        customCategories={customCategories}
        wallpapers={wallpapers}
        overlayOpacity={wallpaperOpacity}
        onChangeOverlayOpacity={(op) => setWallpaperOpacity(clampOverlayOpacity(op))}
        onUploadWallpaper={handleUploadWallpaper}
        onRemoveWallpaper={handleRemoveWallpaper}
        onClearAllWallpapers={handleClearAllWallpapers}
        onClose={() => setWallpaperOpen(false)}
      />

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-20 left-1/2 z-50 -translate-x-1/2 rounded-lg px-4 py-2 text-xs font-medium text-white shadow-lg ${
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
