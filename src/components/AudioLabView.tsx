import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Download,
  Film,
  FolderPlus,
  Layers,
  Link2,
  Mic,
  Play,
  RotateCcw,
  Scissors,
  Square,
  Upload,
  Wand2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { SlokaCategory, SlokaEntry, ToastNotice } from '../types/sloka';
import {
  buildTrimmedFilename,
  clampSelection,
  computeOutputDuration,
  detectSilenceBounds,
  encodeChannelsToWavArrayBuffer,
  formatPreciseTime,
  parseTimeInput,
  processPcmChannels,
  type TrimMode,
} from '../utils/audioLabUtils';
import {
  cleanTitleFromFilename,
  computeWaveformPeaks,
  DEFAULT_CATEGORIES,
  formatFileSize,
  isSupportedAudioFile,
  MAX_AUDIO_FILE_BYTES,
} from '../utils/audioUtils';
import { getAudioBlob } from '../services/storageDb';
import {
  buildExtractedAudioFileName,
  isSupportedVideoFile,
  parseYouTubeUrl,
  sanitizeVideoTitle,
  type ParsedYouTubeUrl,
} from '../utils/youtubeUtils';

interface AudioLabViewProps {
  slokas: SlokaEntry[];
  customCategories: string[];
  availableCategories?: string[];
  preloadSlokaId?: string | null;
  onPreloadConsumed?: () => void;
  onSaveTrimmedToLibrary: (input: {
    file: File;
    title: string;
    category: SlokaCategory;
  }) => Promise<void>;
  onSaveTrimmedToAllCategories?: (input: {
    file: File;
    title: string;
    source?: string;
  }) => Promise<void>;
  onToast: (message: string, tone?: ToastNotice['tone']) => void;
}

const ZOOM_LEVELS = [1, 2, 4, 8] as const;

function makeTrimmedTitle(base: string): string {
  const cleaned = base.trim();
  if (!cleaned) return 'Trimmed Sloka';
  return /\(trimmed\)$/i.test(cleaned) ? cleaned : `${cleaned} (Trimmed)`;
}

export function AudioLabView({
  slokas,
  customCategories,
  availableCategories,
  preloadSlokaId = null,
  onPreloadConsumed,
  onSaveTrimmedToLibrary,
  onSaveTrimmedToAllCategories,
  onToast,
}: AudioLabViewProps) {
  const [sourceName, setSourceName] = useState<string>('');
  const [audioBuffer, setAudioBuffer] = useState<AudioBuffer | null>(null);
  const [peaks, setPeaks] = useState<number[]>([]);
  const [loadingSource, setLoadingSource] = useState(false);
  const [dragFileOver, setDragFileOver] = useState(false);
  const [selectedLibraryId, setSelectedLibraryId] = useState('');

  // Trim range & inputs
  const [startSec, setStartSec] = useState(0);
  const [endSec, setEndSec] = useState(0);
  const [startInput, setStartInput] = useState('0:00.00');
  const [endInput, setEndInput] = useState('0:00.00');
  const [inputError, setInputError] = useState<string | null>(null);

  // Advanced modification settings
  const [mode, setMode] = useState<TrimMode>('keep');
  const [gainDb, setGainDb] = useState(0);
  const [normalize, setNormalize] = useState(false);
  const [fadeInSec, setFadeInSec] = useState(0);
  const [fadeOutSec, setFadeOutSec] = useState(0);
  const [mono, setMono] = useState(false);
  const [reverse, setReverse] = useState(false);
  const [zoom, setZoom] = useState<number>(1);

  // Output naming for library save
  const [outputTitle, setOutputTitle] = useState('');
  const [outputCategory, setOutputCategory] = useState<SlokaCategory>('Daily Chants');
  const [saveToAllCategories, setSaveToAllCategories] = useState(false);
  const [sourceTag, setSourceTag] = useState<string>('');
  const [processing, setProcessing] = useState(false);

  // YouTube / Video Audio Extractor state
  const [youtubeUrlInput, setYoutubeUrlInput] = useState('');
  const [youtubeError, setYoutubeError] = useState<string | null>(null);
  const [loadedVideo, setLoadedVideo] = useState<
    (Required<Pick<ParsedYouTubeUrl, 'videoId' | 'canonicalUrl' | 'embedUrl'>> & { title: string }) | null
  >(null);
  const [fetchingVideoMeta, setFetchingVideoMeta] = useState(false);
  const [isRecordingTab, setIsRecordingTab] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const captureStreamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const recordingTimerRef = useRef<number | null>(null);

  // Preview playback
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [playheadSec, setPlayheadSec] = useState<number | null>(null);
  const previewCtxRef = useRef<AudioContext | null>(null);
  const previewSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const previewRafRef = useRef<number | null>(null);

  // Dragging handles
  const waveformTrackRef = useRef<HTMLDivElement | null>(null);
  const activeHandleRef = useRef<'start' | 'end' | null>(null);

  const allCategories = useMemo(
    () =>
      availableCategories && availableCategories.length > 0
        ? availableCategories
        : [...DEFAULT_CATEGORIES, ...customCategories],
    [availableCategories, customCategories]
  );

  const totalDuration = audioBuffer?.duration ?? 0;

  const stopPreview = useCallback(() => {
    if (previewRafRef.current) {
      window.cancelAnimationFrame(previewRafRef.current);
      previewRafRef.current = null;
    }
    if (previewSourceRef.current) {
      try {
        previewSourceRef.current.stop();
        previewSourceRef.current.disconnect();
      } catch {
        // ignore
      }
      previewSourceRef.current = null;
    }
    setIsPreviewing(false);
    setPlayheadSec(null);
  }, []);

  const cleanupCaptureResources = useCallback(() => {
    if (recordingTimerRef.current) {
      window.clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
    if (captureStreamRef.current) {
      captureStreamRef.current.getTracks().forEach((t) => t.stop());
      captureStreamRef.current = null;
    }
    mediaRecorderRef.current = null;
    setIsRecordingTab(false);
  }, []);

  useEffect(() => {
    return () => {
      stopPreview();
      cleanupCaptureResources();
      if (previewCtxRef.current) {
        void previewCtxRef.current.close().catch(() => {});
      }
    };
  }, [cleanupCaptureResources, stopPreview]);

  const canCaptureTabAudio =
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.getDisplayMedia === 'function') &&
    typeof MediaRecorder !== 'undefined';

  const applyRange = useCallback((nextStart: number, nextEnd: number) => {
    setStartSec(nextStart);
    setEndSec(nextEnd);
    setStartInput(formatPreciseTime(nextStart));
    setEndInput(formatPreciseTime(nextEnd));
    setInputError(null);
  }, []);

  const decodeAndLoadBlob = useCallback(
    async (blob: Blob, name: string) => {
      stopPreview();
      setLoadingSource(true);
      setInputError(null);
      try {
        const arrayBuf = await blob.arrayBuffer();
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) throw new Error('Web Audio API is not supported in this browser.');

        const ctx = new AudioCtx();
        let decoded: AudioBuffer;
        try {
          decoded = await ctx.decodeAudioData(arrayBuf.slice(0));
        } finally {
          await ctx.close().catch(() => {});
        }

        const ch0 = decoded.getChannelData(0);
        const barCount = Math.min(240, Math.max(96, Math.round(decoded.duration * 6)));
        const computedPeaks = computeWaveformPeaks(ch0, barCount);

        setAudioBuffer(decoded);
        setPeaks(computedPeaks);
        setSourceName(name);
        setOutputTitle(makeTrimmedTitle(cleanTitleFromFilename(name)));
        setZoom(1);
        setMode('keep');
        setGainDb(0);
        setNormalize(false);
        setFadeInSec(0);
        setFadeOutSec(0);
        setMono(false);
        setReverse(false);
        applyRange(0, Number(decoded.duration.toFixed(3)));
      } catch {
        onToast(`Could not decode "${name}". Try MP3, WAV, or M4A.`, 'error');
      } finally {
        setLoadingSource(false);
      }
    },
    [applyRange, onToast, stopPreview]
  );

  const handleFileUpload = (file: File | undefined) => {
    if (!file) return;
    if (!isSupportedAudioFile(file) && !isSupportedVideoFile(file)) {
      onToast(
        `Unsupported format "${file.name}". Try MP3, WAV, M4A, OGG, FLAC, MP4, WebM, or MOV.`,
        'error'
      );
      return;
    }
    if (file.size > MAX_AUDIO_FILE_BYTES) {
      onToast(`"${file.name}" exceeds the 200 MB limit.`, 'error');
      return;
    }
    setSelectedLibraryId('');
    setSourceTag(isSupportedVideoFile(file) ? 'Extracted from video file' : '');
    void decodeAndLoadBlob(file, file.name);
  };

  const handleLoadYouTubeVideo = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseYouTubeUrl(youtubeUrlInput);
    if (!parsed.valid || !parsed.videoId || !parsed.canonicalUrl || !parsed.embedUrl) {
      setYoutubeError(parsed.error ?? 'Enter a valid YouTube URL.');
      setLoadedVideo(null);
      return;
    }

    setYoutubeError(null);
    const defaultTitle = 'YouTube Sloka Audio';
    setLoadedVideo({
      videoId: parsed.videoId,
      canonicalUrl: parsed.canonicalUrl,
      embedUrl: parsed.embedUrl,
      title: defaultTitle,
    });
    setOutputTitle(defaultTitle);
    setSourceTag('Extracted from YouTube video');
    setFetchingVideoMeta(true);

    try {
      const resp = await fetch(
        `https://noembed.com/embed?url=${encodeURIComponent(parsed.canonicalUrl)}`
      );
      if (resp.ok) {
        const data = (await resp.json()) as { title?: unknown };
        if (typeof data.title === 'string' && data.title.trim()) {
          const clean = sanitizeVideoTitle(data.title);
          setLoadedVideo((prev) =>
            prev && prev.videoId === parsed.videoId ? { ...prev, title: clean } : prev
          );
          setOutputTitle(clean);
        }
      }
    } catch {
      // Gracefully keep editable default title when offline or blocked
    } finally {
      setFetchingVideoMeta(false);
    }
  };

  const handleStopTabRecording = useCallback(() => {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
    } else {
      cleanupCaptureResources();
    }
  }, [cleanupCaptureResources]);

  const handleStartTabAudioCapture = async () => {
    if (!canCaptureTabAudio) {
      onToast(
        'Tab audio recording is not supported on this device. Use Extract from Video File instead.',
        'warning'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: true,
      });

      const audioTracks = stream.getAudioTracks();
      if (audioTracks.length === 0) {
        stream.getTracks().forEach((t) => t.stop());
        onToast(
          'No audio track was shared. Re-try and check "Share tab audio" in the picker.',
          'warning'
        );
        return;
      }

      // Keep only the audio track for lightweight recording while retaining video track cleanup
      captureStreamRef.current = stream;
      const audioOnlyStream = new MediaStream(audioTracks);
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : '';

      const recorder = mimeType
        ? new MediaRecorder(audioOnlyStream, { mimeType })
        : new MediaRecorder(audioOnlyStream);

      recordedChunksRef.current = [];
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) recordedChunksRef.current.push(ev.data);
      };

      recorder.onstop = () => {
        const chunks = recordedChunksRef.current;
        recordedChunksRef.current = [];
        const finalMime = recorder.mimeType || 'audio/webm';
        cleanupCaptureResources();

        if (chunks.length === 0) {
          onToast('No audio was captured. Make sure the tab is playing sound.', 'warning');
          return;
        }

        const blob = new Blob(chunks, { type: finalMime });
        const title = sanitizeVideoTitle(
          loadedVideo?.title || outputTitle || 'YouTube Sloka Audio'
        );
        const fileName = buildExtractedAudioFileName(title).replace(/\.wav$/i, '.webm');
        setSourceTag('Captured from YouTube tab');
        setSaveToAllCategories(true);
        void decodeAndLoadBlob(blob, fileName).then(() => {
          setOutputTitle(title);
          onToast(`Captured audio for "${title}" — trim or save to all categories`, 'success');
        });
      };

      // Automatically stop recording when the user stops sharing the tab
      stream.getTracks().forEach((track) => {
        track.addEventListener('ended', () => {
          if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
            mediaRecorderRef.current.stop();
          }
        });
      });

      recorder.start(500);
      setRecordingSec(0);
      setIsRecordingTab(true);
      recordingTimerRef.current = window.setInterval(() => {
        setRecordingSec((s) => s + 1);
      }, 1000);
      onToast('Recording tab audio — play the YouTube video, then click Stop & Extract.', 'info');
    } catch {
      cleanupCaptureResources();
      onToast('Audio capture was cancelled or blocked by the browser.', 'info');
    }
  };

  const handleLoadFromLibrary = useCallback(
    async (slokaId: string) => {
      setSelectedLibraryId(slokaId);
      if (!slokaId) return;
      const entry = slokas.find((s) => s.id === slokaId);
      if (!entry?.audioId) {
        onToast('Restore this track from Google Drive before opening it in Audio Lab.', 'warning');
        return;
      }
      const rec = await getAudioBlob(entry.audioId);
      if (!rec) {
        onToast('Audio file could not be loaded from storage.', 'error');
        return;
      }
      await decodeAndLoadBlob(rec.blob, rec.originalName || `${entry.title}.wav`);
      setOutputTitle(makeTrimmedTitle(entry.title));
      setOutputCategory(entry.category);
    },
    [decodeAndLoadBlob, onToast, slokas]
  );

  useEffect(() => {
    if (!preloadSlokaId) return;
    void handleLoadFromLibrary(preloadSlokaId);
    onPreloadConsumed?.();
  }, [preloadSlokaId, handleLoadFromLibrary, onPreloadConsumed]);

  const updateHandleFromClientX = useCallback(
    (clientX: number, handle: 'start' | 'end') => {
      const el = waveformTrackRef.current;
      if (!el || totalDuration <= 0) return;
      const rect = el.getBoundingClientRect();
      const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / Math.max(1, rect.width)));
      const sec = ratio * totalDuration;
      if (handle === 'start') {
        const clamped = clampSelection(sec, endSec, totalDuration, 'start');
        applyRange(clamped.startSec, clamped.endSec);
      } else {
        const clamped = clampSelection(startSec, sec, totalDuration, 'end');
        applyRange(clamped.startSec, clamped.endSec);
      }
    },
    [applyRange, endSec, startSec, totalDuration]
  );

  const handleTrackPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!audioBuffer || totalDuration <= 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const clickedSec = ratio * totalDuration;
    const nearest = Math.abs(clickedSec - startSec) <= Math.abs(clickedSec - endSec) ? 'start' : 'end';
    activeHandleRef.current = nearest;
    e.currentTarget.setPointerCapture(e.pointerId);
    updateHandleFromClientX(e.clientX, nearest);
  };

  const handleStartInputCommit = () => {
    const parsed = parseTimeInput(startInput);
    if (parsed === null) {
      setInputError('Enter start time as seconds (e.g. 2.5) or mm:ss.ms (e.g. 0:02.50).');
      setStartInput(formatPreciseTime(startSec));
      return;
    }
    const clamped = clampSelection(parsed, endSec, totalDuration, 'start');
    applyRange(clamped.startSec, clamped.endSec);
  };

  const handleEndInputCommit = () => {
    const parsed = parseTimeInput(endInput);
    if (parsed === null) {
      setInputError('Enter end time as seconds (e.g. 12.5) or mm:ss.ms (e.g. 0:12.50).');
      setEndInput(formatPreciseTime(endSec));
      return;
    }
    const clamped = clampSelection(startSec, parsed, totalDuration, 'end');
    applyRange(clamped.startSec, clamped.endSec);
  };

  const handleNudge = (which: 'start' | 'end', delta: number) => {
    if (!audioBuffer) return;
    if (which === 'start') {
      const c = clampSelection(startSec + delta, endSec, totalDuration, 'start');
      applyRange(c.startSec, c.endSec);
    } else {
      const c = clampSelection(startSec, endSec + delta, totalDuration, 'end');
      applyRange(c.startSec, c.endSec);
    }
  };

  const handleAutoTrimSilence = () => {
    if (!audioBuffer) return;
    const bounds = detectSilenceBounds(audioBuffer.getChannelData(0), audioBuffer.sampleRate, 0.018, 0.08);
    applyRange(bounds.startSec, bounds.endSec);
    onToast(`Snapped handles to audio content (${formatPreciseTime(bounds.startSec)} – ${formatPreciseTime(bounds.endSec)})`, 'info');
  };

  const buildProcessedChannels = useCallback((): Float32Array[] => {
    if (!audioBuffer) return [];
    const input: Float32Array[] = [];
    for (let c = 0; c < audioBuffer.numberOfChannels; c++) {
      input.push(audioBuffer.getChannelData(c));
    }
    return processPcmChannels(input, audioBuffer.sampleRate, {
      startSec,
      endSec,
      mode,
      gainDb,
      normalize,
      fadeInSec,
      fadeOutSec,
      mono,
      reverse,
    });
  }, [audioBuffer, endSec, fadeInSec, fadeOutSec, gainDb, mode, mono, normalize, reverse, startSec]);

  const handlePreview = async () => {
    if (isPreviewing) {
      stopPreview();
      return;
    }
    if (!audioBuffer) return;

    const channels = buildProcessedChannels();
    if (!channels[0] || channels[0].length === 0) {
      onToast('Selected length is empty.', 'warning');
      return;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!previewCtxRef.current || previewCtxRef.current.state === 'closed') {
      previewCtxRef.current = new AudioCtx();
    }
    const ctx = previewCtxRef.current;
    if (ctx.state === 'suspended') {
      await ctx.resume().catch(() => {});
    }

    const playBuf = ctx.createBuffer(channels.length, channels[0].length, audioBuffer.sampleRate);
    channels.forEach((ch, idx) => playBuf.getChannelData(idx).set(ch));

    const src = ctx.createBufferSource();
    src.buffer = playBuf;
    src.connect(ctx.destination);

    const startedAt = ctx.currentTime;
    const previewDur = playBuf.duration;
    previewSourceRef.current = src;
    setIsPreviewing(true);

    src.onended = () => {
      stopPreview();
    };
    src.start(0);

    const tick = () => {
      if (!previewCtxRef.current) return;
      const elapsed = previewCtxRef.current.currentTime - startedAt;
      if (elapsed >= previewDur) {
        setPlayheadSec(null);
        return;
      }
      if (mode === 'keep') {
        setPlayheadSec(reverse ? endSec - elapsed : startSec + elapsed);
      } else {
        const mapped = elapsed < startSec ? elapsed : elapsed + (endSec - startSec);
        setPlayheadSec(Math.min(totalDuration, mapped));
      }
      previewRafRef.current = window.requestAnimationFrame(tick);
    };
    previewRafRef.current = window.requestAnimationFrame(tick);
  };

  const renderWavBlob = (): { blob: Blob; fileName: string } | null => {
    if (!audioBuffer) return null;
    const channels = buildProcessedChannels();
    if (!channels[0] || channels[0].length === 0) return null;
    const wavBuf = encodeChannelsToWavArrayBuffer(channels, audioBuffer.sampleRate);
    return {
      blob: new Blob([wavBuf], { type: 'audio/wav' }),
      fileName: buildTrimmedFilename(sourceName || 'sloka.wav', mode),
    };
  };

  const handleDownloadTrimmed = () => {
    setProcessing(true);
    try {
      const rendered = renderWavBlob();
      if (!rendered) {
        onToast('Load an audio file first.', 'warning');
        return;
      }
      const url = URL.createObjectURL(rendered.blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = rendered.fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1200);
      onToast(`Downloaded "${rendered.fileName}" (${formatFileSize(rendered.blob.size)})`, 'success');
    } finally {
      setProcessing(false);
    }
  };

  const handleSaveToLibrary = async () => {
    const title = outputTitle.trim();
    if (!title) {
      onToast('Enter a title before saving to Library.', 'warning');
      return;
    }
    setProcessing(true);
    try {
      const rendered = renderWavBlob();
      if (!rendered) return;
      const file = new File([rendered.blob], rendered.fileName, { type: 'audio/wav' });
      if (saveToAllCategories && onSaveTrimmedToAllCategories) {
        await onSaveTrimmedToAllCategories({
          file,
          title,
          source: sourceTag || 'Extracted in Audio Lab',
        });
      } else {
        await onSaveTrimmedToLibrary({ file, title, category: outputCategory });
      }
    } finally {
      setProcessing(false);
    }
  };

  const outputDurationSec = computeOutputDuration(totalDuration, startSec, endSec, mode);
  const startPct = totalDuration > 0 ? (startSec / totalDuration) * 100 : 0;
  const endPct = totalDuration > 0 ? (endSec / totalDuration) * 100 : 100;
  const estimatedChannels = mono ? 1 : Math.min(2, audioBuffer?.numberOfChannels ?? 1);
  const estimatedWavBytes = audioBuffer
    ? Math.round(outputDurationSec * audioBuffer.sampleRate * estimatedChannels * 2) + 44
    : 0;

  return (
    <div className="space-y-5">
      {/* Header & Source Loader */}
      <section className="rounded-2xl border border-line bg-surface p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h1 className="font-display text-2xl font-semibold tracking-tight text-ink">
              Audio Lab
            </h1>
            <p className="mt-0.5 text-sm text-muted">
              Trim, cut middle sections, normalize loudness, add fades, and download modified audio right inside the app.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <label htmlFor="lab-library-source" className="sr-only">
              Load existing sloka from Library
            </label>
            <select
              id="lab-library-source"
              value={selectedLibraryId}
              onChange={(e) => void handleLoadFromLibrary(e.target.value)}
              className="rounded-lg border border-line bg-subtle px-3 py-2 text-xs font-medium text-ink"
            >
              <option value="">Load from Library...</option>
              {slokas.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            </select>

            <input
              id="lab-file-upload-input"
              type="file"
              accept="audio/*,video/*,.mp3,.wav,.m4a,.aac,.ogg,.flac,.webm,.opus,.mp4,.mov,.mkv,.m4v,.3gp"
              onChange={(e) => {
                handleFileUpload(e.target.files?.[0]);
                e.target.value = '';
              }}
              className="sr-only"
            />
            <label
              htmlFor="lab-file-upload-input"
              className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-saffron px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-saffron-hover"
            >
              <Upload className="h-4 w-4" aria-hidden="true" />
              Upload Audio / Video
            </label>
          </div>
        </div>
      </section>

      {/* YouTube & Video Audio Extractor Card */}
      <section
        aria-labelledby="youtube-extractor-heading"
        className="rounded-2xl border border-line bg-surface p-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2
              id="youtube-extractor-heading"
              className="font-display flex items-center gap-2 text-lg font-semibold text-ink"
            >
              <Link2 className="h-4 w-4 text-saffron" aria-hidden="true" />
              Extract Audio from YouTube / Video
            </h2>
            <p className="mt-0.5 text-xs text-muted">
              Paste a YouTube link to preview and capture its audio, or pick a saved video file to extract its audio track directly on your device.
            </p>
          </div>
        </div>

        <form onSubmit={(e) => void handleLoadYouTubeVideo(e)} className="mt-4 flex flex-col gap-2 sm:flex-row">
          <label htmlFor="lab-youtube-url-input" className="sr-only">
            YouTube Video URL
          </label>
          <input
            id="lab-youtube-url-input"
            type="url"
            value={youtubeUrlInput}
            onChange={(e) => {
              setYoutubeUrlInput(e.target.value);
              setYoutubeError(null);
            }}
            placeholder="Paste YouTube URL (e.g., https://youtu.be/... or https://www.youtube.com/watch?v=...)"
            className="min-w-0 flex-1 rounded-lg border border-line bg-subtle px-3 py-2 text-sm text-ink placeholder:text-muted focus:bg-surface"
          />
          <button
            type="submit"
            className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-saffron px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-saffron-hover"
          >
            <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
            Load Video
          </button>
          {loadedVideo && (
            <button
              type="button"
              onClick={() => {
                setLoadedVideo(null);
                setYoutubeUrlInput('');
                setYoutubeError(null);
              }}
              aria-label="Clear loaded YouTube video"
              className="inline-flex shrink-0 items-center justify-center rounded-lg border border-line bg-surface px-3 py-2 text-xs font-medium text-muted hover:text-ink"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </form>

        {youtubeError && (
          <p role="alert" className="mt-2 text-xs font-medium text-red-700 dark:text-red-400">
            {youtubeError}
          </p>
        )}

        {loadedVideo && (
          <div className="mt-4 grid grid-cols-1 gap-4 rounded-xl border border-line bg-subtle p-3.5 lg:grid-cols-12">
            <div className="aspect-video w-full overflow-hidden rounded-lg bg-black lg:col-span-5">
              <iframe
                src={loadedVideo.embedUrl}
                title={loadedVideo.title}
                sandbox="allow-scripts allow-same-origin allow-presentation"
                allow="autoplay; encrypted-media; picture-in-picture"
                allowFullScreen
                className="h-full w-full border-0"
              />
            </div>

            <div className="flex flex-col justify-between gap-3 lg:col-span-7">
              <div>
                <label htmlFor="lab-yt-title-input" className="block text-xs font-medium text-muted">
                  {fetchingVideoMeta ? 'Fetching video title...' : 'Title for extracted audio'}
                </label>
                <input
                  id="lab-yt-title-input"
                  type="text"
                  value={loadedVideo.title}
                  onChange={(e) => {
                    const nextTitle = e.target.value;
                    setLoadedVideo((prev) => (prev ? { ...prev, title: nextTitle } : prev));
                    setOutputTitle(nextTitle);
                  }}
                  className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm font-medium text-ink"
                />
                <p className="mt-2 text-xs leading-relaxed text-muted">
                  Because this player runs privately on your device and inside the Android APK, browsers cannot download YouTube streams directly. Record the playing tab audio below (desktop), or choose a saved video file to extract its audio track.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {isRecordingTab ? (
                  <button
                    type="button"
                    onClick={handleStopTabRecording}
                    className="inline-flex items-center gap-2 rounded-lg bg-red-700 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-red-800"
                  >
                    <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                    Stop & Extract ({formatPreciseTime(recordingSec).slice(0, -3)})
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!canCaptureTabAudio}
                    onClick={() => void handleStartTabAudioCapture()}
                    title={
                      canCaptureTabAudio
                        ? 'Choose the YouTube browser tab and enable "Share tab audio"'
                        : 'Tab audio capture is supported on desktop browsers'
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg bg-saffron px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-saffron-hover disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <Mic className="h-3.5 w-3.5" aria-hidden="true" />
                    Record Tab Audio
                  </button>
                )}

                <label
                  htmlFor="lab-video-extract-input"
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-surface px-3.5 py-2 text-xs font-semibold text-ink transition-colors hover:bg-canvas"
                >
                  <Film className="h-3.5 w-3.5 text-saffron" aria-hidden="true" />
                  Extract from Video File
                </label>
              </div>
            </div>
          </div>
        )}

        <input
          id="lab-video-extract-input"
          type="file"
          accept="video/*,.mp4,.mov,.webm,.mkv,.m4v,.3gp,.ogv"
          onChange={(e) => {
            handleFileUpload(e.target.files?.[0]);
            e.target.value = '';
          }}
          className="sr-only"
        />

        {!loadedVideo && (
          <div className="mt-3 flex flex-wrap items-center gap-2.5">
            {isRecordingTab ? (
              <button
                type="button"
                onClick={handleStopTabRecording}
                className="inline-flex items-center gap-2 rounded-lg bg-red-700 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-red-800"
              >
                <Square className="h-3 w-3 fill-current" aria-hidden="true" />
                Stop & Extract ({formatPreciseTime(recordingSec).slice(0, -3)})
              </button>
            ) : (
              canCaptureTabAudio && (
                <button
                  type="button"
                  onClick={() => void handleStartTabAudioCapture()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-subtle px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:bg-saffron-soft hover:text-saffron"
                >
                  <Mic className="h-3.5 w-3.5 text-saffron" aria-hidden="true" />
                  Record Playing Tab Audio
                </button>
              )
            )}
            <label
              htmlFor="lab-video-extract-input"
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-subtle px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:bg-saffron-soft hover:text-saffron"
            >
              <Film className="h-3.5 w-3.5 text-saffron" aria-hidden="true" />
              Extract Audio from Video File
            </label>
          </div>
        )}
      </section>

      {/* Empty Dropzone vs Active Trimmer Workspace */}
      {!audioBuffer ? (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragFileOver(true);
          }}
          onDragLeave={() => setDragFileOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragFileOver(false);
            handleFileUpload(e.dataTransfer.files?.[0]);
          }}
          className={`rounded-2xl border-2 border-dashed p-12 text-center transition-colors ${
            dragFileOver
              ? 'border-[var(--accent-saffron)] bg-saffron-soft'
              : 'border-line bg-surface'
          }`}
        >
          <Scissors className="mx-auto h-9 w-9 text-saffron" aria-hidden="true" />
          <h2 className="font-display mt-3 text-xl font-semibold text-ink">
            {loadingSource ? 'Decoding audio waveform...' : 'Load a track to begin editing'}
          </h2>
          <p className="mx-auto mt-1.5 max-w-md text-sm text-muted">
            Drop an audio or video file (MP3, WAV, M4A, MP4, WebM, MOV, FLAC) here, click{' '}
            <label htmlFor="lab-file-upload-input" className="cursor-pointer font-semibold text-saffron underline underline-offset-2">
              Upload Audio / Video
            </label>
            , or pick a saved sloka from your Library above.
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Interactive Waveform Trimmer Card */}
          <section className="rounded-2xl border border-line bg-surface p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-ink">{sourceName}</p>
                <p className="font-mono-tabular text-xs text-muted">
                  Original: {formatPreciseTime(totalDuration)} · {audioBuffer.sampleRate / 1000} kHz · {audioBuffer.numberOfChannels === 1 ? 'Mono' : 'Stereo'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center rounded-lg border border-line bg-subtle p-0.5">
                  <button
                    type="button"
                    aria-label="Zoom out waveform"
                    disabled={zoom <= 1}
                    onClick={() => setZoom((z) => Math.max(1, ZOOM_LEVELS[ZOOM_LEVELS.indexOf(z as never) - 1] ?? 1))}
                    className="rounded-md p-1.5 text-muted hover:text-ink disabled:opacity-35"
                  >
                    <ZoomOut className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <span className="font-mono-tabular px-2 text-xs font-medium text-ink">{zoom}×</span>
                  <button
                    type="button"
                    aria-label="Zoom in waveform"
                    disabled={zoom >= 8}
                    onClick={() => setZoom((z) => Math.min(8, ZOOM_LEVELS[ZOOM_LEVELS.indexOf(z as never) + 1] ?? 8))}
                    className="rounded-md p-1.5 text-muted hover:text-ink disabled:opacity-35"
                  >
                    <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleAutoTrimSilence}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-subtle"
                >
                  <Wand2 className="h-3.5 w-3.5 text-saffron" aria-hidden="true" />
                  Auto-Trim Silence
                </button>
                <button
                  type="button"
                  onClick={() => applyRange(0, Number(totalDuration.toFixed(3)))}
                  className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-subtle"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  Select All
                </button>
              </div>
            </div>

            {/* Scrollable Zoomed Waveform Canvas + Draggable Handles */}
            <div className="mt-4 overflow-x-auto rounded-xl border border-line bg-subtle pb-1">
              <div
                ref={waveformTrackRef}
                onPointerDown={handleTrackPointerDown}
                onPointerMove={(e) => {
                  if (!activeHandleRef.current) return;
                  updateHandleFromClientX(e.clientX, activeHandleRef.current);
                }}
                onPointerUp={() => {
                  activeHandleRef.current = null;
                }}
                onPointerCancel={() => {
                  activeHandleRef.current = null;
                }}
                style={{ width: `${zoom * 100}%`, minWidth: '100%' }}
                className="relative flex h-36 select-none items-center px-1 touch-none cursor-crosshair"
              >
                {/* Dimmed Left Excluded Region (or Highlighted if Cut mode) */}
                {mode === 'keep' ? (
                  <>
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute top-0 bottom-0 left-0 bg-black/20 dark:bg-black/50"
                      style={{ width: `${startPct}%` }}
                    />
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute top-0 right-0 bottom-0 bg-black/20 dark:bg-black/50"
                      style={{ width: `${100 - endPct}%` }}
                    />
                  </>
                ) : (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute top-0 bottom-0 bg-red-600/20"
                    style={{ left: `${startPct}%`, width: `${endPct - startPct}%` }}
                  />
                )}

                {/* Active Highlight Overlay */}
                {mode === 'keep' && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute top-0 bottom-0 border-y-2 border-[var(--accent-saffron)] bg-[var(--accent-saffron)]/12"
                    style={{ left: `${startPct}%`, width: `${Math.max(0.2, endPct - startPct)}%` }}
                  />
                )}

                {/* Waveform Bars */}
                <div className="relative z-10 flex h-full w-full items-center gap-[1.5px] px-2">
                  {peaks.map((peak, i) => {
                    const barPct = (i / Math.max(1, peaks.length - 1)) * 100;
                    const inside = barPct >= startPct && barPct <= endPct;
                    const activeBar = mode === 'keep' ? inside : !inside;
                    return (
                      <span
                        key={i}
                        aria-hidden="true"
                        className={`block flex-1 rounded-full ${
                          activeBar
                            ? 'bg-saffron'
                            : 'bg-[#C4B7A4] dark:bg-[#493F36]'
                        }`}
                        style={{ height: `${Math.max(10, Math.round(peak * 86))}%` }}
                      />
                    );
                  })}
                </div>

                {/* Live Playhead */}
                {playheadSec !== null && totalDuration > 0 && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute top-0 bottom-0 z-30 w-[2px] bg-ink"
                    style={{ left: `${(playheadSec / totalDuration) * 100}%` }}
                  />
                )}

                {/* Draggable Left Handle (Start) */}
                <div
                  role="slider"
                  tabIndex={0}
                  aria-label="Selection start time"
                  aria-valuemin={0}
                  aria-valuemax={Number(totalDuration.toFixed(2))}
                  aria-valuenow={Number(startSec.toFixed(2))}
                  aria-valuetext={formatPreciseTime(startSec)}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    activeHandleRef.current = 'start';
                    waveformTrackRef.current?.setPointerCapture(e.pointerId);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowRight') handleNudge('start', e.shiftKey ? 0.5 : 0.1);
                    if (e.key === 'ArrowLeft') handleNudge('start', e.shiftKey ? -0.5 : -0.1);
                  }}
                  style={{ left: `${startPct}%` }}
                  className="group absolute top-0 bottom-0 z-20 flex w-6 -translate-x-1/2 cursor-ew-resize items-center justify-center focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-saffron)]"
                >
                  <span className="h-full w-[3px] bg-saffron" />
                  <span className="absolute top-1.5 left-1/2 flex h-6 w-5 items-center justify-center rounded-r-md bg-saffron text-[10px] font-bold text-white shadow">
                    A
                  </span>
                </div>

                {/* Draggable Right Handle (End) */}
                <div
                  role="slider"
                  tabIndex={0}
                  aria-label="Selection end time"
                  aria-valuemin={0}
                  aria-valuemax={Number(totalDuration.toFixed(2))}
                  aria-valuenow={Number(endSec.toFixed(2))}
                  aria-valuetext={formatPreciseTime(endSec)}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    activeHandleRef.current = 'end';
                    waveformTrackRef.current?.setPointerCapture(e.pointerId);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowRight') handleNudge('end', e.shiftKey ? 0.5 : 0.1);
                    if (e.key === 'ArrowLeft') handleNudge('end', e.shiftKey ? -0.5 : -0.1);
                  }}
                  style={{ left: `${endPct}%` }}
                  className="group absolute top-0 bottom-0 z-20 flex w-6 -translate-x-1/2 cursor-ew-resize items-center justify-center focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-saffron)]"
                >
                  <span className="h-full w-[3px] bg-saffron" />
                  <span className="absolute top-1.5 right-1/2 flex h-6 w-5 items-center justify-center rounded-l-md bg-saffron text-[10px] font-bold text-white shadow">
                    B
                  </span>
                </div>
              </div>
            </div>

            {/* Start Length, End Length Input Boxes & Selected Length Readout */}
            <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label htmlFor="lab-start-input" className="block text-xs font-medium text-muted">
                  Start Length (mm:ss.ms or sec)
                </label>
                <div className="mt-1.5 flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleNudge('start', -0.5)}
                    aria-label="Nudge start back 0.5 seconds"
                    className="font-mono-tabular rounded-lg border border-line bg-subtle px-2 py-2 text-xs text-ink hover:bg-canvas"
                  >
                    −0.5
                  </button>
                  <input
                    id="lab-start-input"
                    type="text"
                    value={startInput}
                    onChange={(e) => {
                      setStartInput(e.target.value);
                      setInputError(null);
                    }}
                    onBlur={handleStartInputCommit}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleStartInputCommit();
                    }}
                    className="font-mono-tabular min-w-0 flex-1 rounded-lg border border-line bg-surface px-3 py-2 text-sm font-medium text-ink"
                  />
                  <button
                    type="button"
                    onClick={() => handleNudge('start', 0.5)}
                    aria-label="Nudge start forward 0.5 seconds"
                    className="font-mono-tabular rounded-lg border border-line bg-subtle px-2 py-2 text-xs text-ink hover:bg-canvas"
                  >
                    +0.5
                  </button>
                </div>
              </div>

              <div>
                <label htmlFor="lab-end-input" className="block text-xs font-medium text-muted">
                  End Length (mm:ss.ms or sec)
                </label>
                <div className="mt-1.5 flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleNudge('end', -0.5)}
                    aria-label="Nudge end back 0.5 seconds"
                    className="font-mono-tabular rounded-lg border border-line bg-subtle px-2 py-2 text-xs text-ink hover:bg-canvas"
                  >
                    −0.5
                  </button>
                  <input
                    id="lab-end-input"
                    type="text"
                    value={endInput}
                    onChange={(e) => {
                      setEndInput(e.target.value);
                      setInputError(null);
                    }}
                    onBlur={handleEndInputCommit}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleEndInputCommit();
                    }}
                    className="font-mono-tabular min-w-0 flex-1 rounded-lg border border-line bg-surface px-3 py-2 text-sm font-medium text-ink"
                  />
                  <button
                    type="button"
                    onClick={() => handleNudge('end', 0.5)}
                    aria-label="Nudge end forward 0.5 seconds"
                    className="font-mono-tabular rounded-lg border border-line bg-subtle px-2 py-2 text-xs text-ink hover:bg-canvas"
                  >
                    +0.5
                  </button>
                </div>
              </div>

              <div className="flex flex-col justify-between rounded-xl bg-subtle px-4 py-2.5">
                <span className="text-xs font-medium text-muted">
                  {mode === 'keep' ? 'Selected Output Length' : 'Result After Cut'}
                </span>
                <div className="flex items-baseline justify-between gap-2">
                  <span
                    data-testid="lab-output-duration"
                    className="font-mono-tabular text-xl font-semibold text-saffron"
                  >
                    {formatPreciseTime(outputDurationSec)}
                  </span>
                  <span className="font-mono-tabular text-xs text-muted">
                    ~{formatFileSize(estimatedWavBytes)} WAV
                  </span>
                </div>
              </div>
            </div>

            {inputError && (
              <p role="alert" className="mt-3 text-xs font-medium text-red-700 dark:text-red-400">
                {inputError}
              </p>
            )}

            {/* Mode + Preview */}
            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
              <div className="inline-flex rounded-lg bg-subtle p-1" role="group" aria-label="Trim mode">
                <button
                  type="button"
                  aria-pressed={mode === 'keep'}
                  onClick={() => setMode('keep')}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                    mode === 'keep' ? 'bg-saffron text-white' : 'text-muted hover:text-ink'
                  }`}
                >
                  Keep Selection
                </button>
                <button
                  type="button"
                  aria-pressed={mode === 'cut'}
                  onClick={() => setMode('cut')}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                    mode === 'cut' ? 'bg-saffron text-white' : 'text-muted hover:text-ink'
                  }`}
                >
                  Cut Middle Section
                </button>
              </div>

              <button
                type="button"
                onClick={() => void handlePreview()}
                className="inline-flex items-center gap-2 rounded-full bg-saffron px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-saffron-hover"
              >
                {isPreviewing ? (
                  <>
                    <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                    Stop Preview
                  </>
                ) : (
                  <>
                    <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                    Preview Result
                  </>
                )}
              </button>
            </div>
          </section>

          {/* Advanced Audio Modifications & Export */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Modifications */}
            <section className="rounded-2xl border border-line bg-surface p-5 lg:col-span-7">
              <h2 className="font-display text-lg font-semibold text-ink">
                Audio Modifications
              </h2>
              <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <label htmlFor="lab-gain-slider" className="text-muted">Gain Adjustment</label>
                    <span className="font-mono-tabular font-semibold text-ink">
                      {normalize ? 'Auto (−1 dB)' : `${gainDb > 0 ? '+' : ''}${gainDb} dB`}
                    </span>
                  </div>
                  <input
                    id="lab-gain-slider"
                    type="range"
                    min={-12}
                    max={12}
                    step={0.5}
                    disabled={normalize}
                    value={gainDb}
                    onChange={(e) => setGainDb(Number(e.target.value))}
                    className="studio-slider w-full disabled:opacity-40"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <label htmlFor="lab-fade-in" className="text-muted">Fade In</label>
                    <span className="font-mono-tabular font-semibold text-ink">{fadeInSec.toFixed(1)}s</span>
                  </div>
                  <input
                    id="lab-fade-in"
                    type="range"
                    min={0}
                    max={5}
                    step={0.1}
                    value={fadeInSec}
                    onChange={(e) => setFadeInSec(Number(e.target.value))}
                    className="studio-slider w-full"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <label htmlFor="lab-fade-out" className="text-muted">Fade Out</label>
                    <span className="font-mono-tabular font-semibold text-ink">{fadeOutSec.toFixed(1)}s</span>
                  </div>
                  <input
                    id="lab-fade-out"
                    type="range"
                    min={0}
                    max={5}
                    step={0.1}
                    value={fadeOutSec}
                    onChange={(e) => setFadeOutSec(Number(e.target.value))}
                    className="studio-slider w-full"
                  />
                </div>
              </div>

              <div className="mt-5 flex flex-wrap gap-3 border-t border-line pt-4">
                {[
                  {
                    id: 'lab-opt-normalize',
                    checked: normalize,
                    onChange: setNormalize,
                    label: 'Auto-Normalize Loudness (−1 dB)',
                  },
                  {
                    id: 'lab-opt-mono',
                    checked: mono,
                    onChange: setMono,
                    label: 'Convert to Mono Channel',
                  },
                  {
                    id: 'lab-opt-reverse',
                    checked: reverse,
                    onChange: setReverse,
                    label: 'Reverse Audio Selection',
                  },
                ].map((opt) => (
                  <label
                    key={opt.id}
                    htmlFor={opt.id}
                    className={`inline-flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                      opt.checked
                        ? 'border-[var(--accent-saffron)] bg-saffron-soft text-ink'
                        : 'border-line bg-subtle text-muted hover:text-ink'
                    }`}
                  >
                    <span className="relative flex h-4 w-4 shrink-0 items-center justify-center">
                      <input
                        id={opt.id}
                        type="checkbox"
                        checked={opt.checked}
                        onChange={(e) => opt.onChange(e.target.checked)}
                        className={`h-4 w-4 cursor-pointer appearance-none rounded border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-saffron)] focus-visible:ring-offset-1 ${
                          opt.checked
                            ? 'border-[var(--accent-saffron)] bg-saffron'
                            : 'border-line bg-surface'
                        }`}
                      />
                      {opt.checked && (
                        <Check
                          aria-hidden="true"
                          className="pointer-events-none absolute h-3 w-3 stroke-[3] text-white"
                        />
                      )}
                    </span>
                    {opt.label}
                  </label>
                ))}
              </div>
            </section>

            {/* Export / Download / Save to Library */}
            <section className="rounded-2xl border border-line bg-surface p-5 lg:col-span-5">
              <h2 className="font-display text-lg font-semibold text-ink">
                Export & Download
              </h2>
              <div className="mt-3 space-y-3">
                <div>
                  <label htmlFor="lab-output-title" className="block text-xs font-medium text-muted">
                    Title (for saving to Library)
                  </label>
                  <input
                    id="lab-output-title"
                    type="text"
                    value={outputTitle}
                    onChange={(e) => setOutputTitle(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-line bg-subtle px-3 py-2 text-sm text-ink focus:bg-surface"
                  />
                </div>
                <div>
                  <label htmlFor="lab-output-cat" className="block text-xs font-medium text-muted">
                    Category
                  </label>
                  <select
                    id="lab-output-cat"
                    disabled={saveToAllCategories}
                    value={outputCategory}
                    onChange={(e) => setOutputCategory(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-line bg-subtle px-3 py-2 text-sm text-ink disabled:opacity-55"
                  >
                    {saveToAllCategories ? (
                      <option value={outputCategory}>
                        All {allCategories.length} categories (shared file)
                      </option>
                    ) : (
                      allCategories.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))
                    )}
                  </select>
                </div>

                {onSaveTrimmedToAllCategories && (
                  <label
                    htmlFor="lab-save-all-categories"
                    className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                      saveToAllCategories
                        ? 'border-[var(--accent-saffron)] bg-saffron-soft text-ink'
                        : 'border-line bg-subtle text-muted hover:text-ink'
                    }`}
                  >
                    <input
                      id="lab-save-all-categories"
                      type="checkbox"
                      checked={saveToAllCategories}
                      onChange={(e) => setSaveToAllCategories(e.target.checked)}
                      className="h-3.5 w-3.5 accent-[var(--accent-saffron)]"
                    />
                    <Layers className="h-3.5 w-3.5 shrink-0 text-saffron" aria-hidden="true" />
                    <span>Save to all categories (shares 1 audio file)</span>
                  </label>
                )}

                <div className="flex flex-col gap-2 pt-1 sm:flex-row">
                  <button
                    type="button"
                    disabled={processing}
                    onClick={handleDownloadTrimmed}
                    className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-saffron px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-saffron-hover disabled:opacity-50"
                  >
                    <Download className="h-4 w-4" aria-hidden="true" />
                    Download Trimmed WAV
                  </button>
                  <button
                    type="button"
                    disabled={processing}
                    onClick={() => void handleSaveToLibrary()}
                    className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg border border-line bg-surface px-4 py-2.5 text-sm font-semibold text-ink transition-colors hover:bg-subtle disabled:opacity-50"
                  >
                    <FolderPlus className="h-4 w-4" aria-hidden="true" />
                    {saveToAllCategories ? 'Save to All Categories' : 'Save to Library'}
                  </button>
                </div>
              </div>
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
