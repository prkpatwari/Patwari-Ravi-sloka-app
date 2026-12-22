import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  FileText,
  GraduationCap,
  Mic,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Square,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { loadVedicLessons, saveVedicLessons } from '../services/storageDb';
import {
  checkVoiceServerHealth,
  extractChantFromPhoto,
  listDeviceVoices,
  vedicGuruEngine,
  type GuruAudioStatus,
} from '../services/vedicGuruEngine';
import { extractTextFromPdfFile } from '../utils/pdfTextExtractor';
import {
  BUILTIN_VEDIC_LESSONS,
  convertVedicScript,
  countVedicWords,
  detectScript,
  getVedicStepAt,
  getVedicStepCount,
  isSupportedImageFile,
  parseVedicLines,
  SVARA_META,
  VEDIC_GURU_VOICE_OPTIONS,
  VEDIC_LANGUAGE_OPTIONS,
  VEDIC_MODE_OPTIONS,
  VEDIC_REPEAT_OPTIONS,
  VEDIC_VOICE_MODEL_OPTIONS,
  type SvaraMark,
  type VedicGuruVoiceName,
  type VedicLesson,
  type VedicMode,
  type VedicScript,
  type VedicVoiceEngine,
  type VedicVoiceModel,
} from '../utils/vedicUtils';
import type { ToastNotice } from '../types/sloka';

interface VedicGuruViewProps {
  onToast: (message: string, tone?: ToastNotice['tone']) => void;
}

const VEDIC_FONT_CLASS: Record<VedicScript, string> = {
  telugu: 'font-telugu',
  devanagari: 'font-devanagari',
  tamil: 'font-sans',
  kannada: 'font-sans',
  english: 'font-sans',
};

const SVARA_ARROW: Record<SvaraMark, string> = {
  udatta: '—',
  anudatta: '↓',
  svarita: '↑',
  'dirgha-svarita': '⇑',
};

export function VedicGuruView({ onToast }: VedicGuruViewProps) {
  const [customLessons, setCustomLessons] = useState<VedicLesson[]>([]);
  const [activeLessonId, setActiveLessonId] = useState<string>(BUILTIN_VEDIC_LESSONS[0].id);
  const [script, setScript] = useState<VedicScript>('telugu');
  const [mode, setMode] = useState<VedicMode>('word2word');
  const [repeatCount, setRepeatCount] = useState<number>(10);
  const [speechRate, setSpeechRate] = useState<number>(0.9);
  const [useToneCue, setUseToneCue] = useState<boolean>(false);
  const [fontScale, setFontScale] = useState<number>(1.0);

  // Voice pronunciation model state (single clean voice, no dub tone by default)
  const [voiceModel, setVoiceModel] = useState<VedicVoiceModel>('telugu');
  const [voiceEngine, setVoiceEngine] = useState<VedicVoiceEngine>('device');
  const [guruVoiceName, setGuruVoiceName] = useState<VedicGuruVoiceName>('Charon');
  const [deviceVoiceURI, setDeviceVoiceURI] = useState<string>('');
  const [deviceVoices, setDeviceVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [studioKeyReady, setStudioKeyReady] = useState<boolean | null>(null);
  const [isTestingVoice, setIsTestingVoice] = useState<boolean>(false);
  const [audioStatus, setAudioStatus] = useState<GuruAudioStatus>('idle');
  const [audioStatusDetail, setAudioStatusDetail] = useState<string>('');

  // Playback anchor & step cursor
  const [anchor, setAnchor] = useState<{ lineIdx: number; wordIdx: number }>({
    lineIdx: 0,
    wordIdx: 0,
  });
  const [stepIdx, setStepIdx] = useState<number>(0);
  const [isTeaching, setIsTeaching] = useState<boolean>(false);
  const [completedBanner, setCompletedBanner] = useState<boolean>(false);

  // Upload / photo / paste state
  const [isUploading, setIsUploading] = useState<boolean>(false);
  const [uploadingLabel, setUploadingLabel] = useState<string>('Reading File…');
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const [photoPreviewName, setPhotoPreviewName] = useState<string>('');
  const [pasteOpen, setPasteOpen] = useState<boolean>(false);
  const [pasteTitle, setPasteTitle] = useState<string>('');
  const [pasteBody, setPasteBody] = useState<string>('');

  // Optional reference audio file
  const [refAudioUrl, setRefAudioUrl] = useState<string | null>(null);
  const [refAudioName, setRefAudioName] = useState<string>('');

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const activeLineRef = useRef<HTMLDivElement | null>(null);
  const teachingActiveRef = useRef<boolean>(false);

  useEffect(() => {
    let mounted = true;
    loadVedicLessons()
      .then((saved) => {
        if (!mounted) return;
        setCustomLessons(saved);
      })
      .catch(() => {
        // ignore IndexedDB read issue
      });

    void checkVoiceServerHealth().then(({ hasGeminiKey }) => {
      if (!mounted) return;
      setStudioKeyReady(hasGeminiKey);
      if (!hasGeminiKey) {
        setVoiceEngine('device');
      }
    });

    const refreshVoices = () => {
      if (!mounted) return;
      setDeviceVoices(listDeviceVoices());
    };
    refreshVoices();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.addEventListener?.('voiceschanged', refreshVoices);
    }

    return () => {
      mounted = false;
      vedicGuruEngine.stop();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.removeEventListener?.('voiceschanged', refreshVoices);
      }
    };
  }, []);

  useEffect(() => {
    return () => {
      if (refAudioUrl) URL.revokeObjectURL(refAudioUrl);
    };
  }, [refAudioUrl]);

  useEffect(() => {
    return () => {
      if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl);
    };
  }, [photoPreviewUrl]);

  const allLessons = useMemo(
    () => [...BUILTIN_VEDIC_LESSONS, ...customLessons],
    [customLessons]
  );

  const activeLesson = useMemo(
    () => allLessons.find((l) => l.id === activeLessonId) ?? BUILTIN_VEDIC_LESSONS[0],
    [allLessons, activeLessonId]
  );

  const displayRawText = useMemo(
    () => convertVedicScript(activeLesson.rawText, script),
    [activeLesson.rawText, script]
  );

  const lines = useMemo(() => parseVedicLines(displayRawText), [displayRawText]);
  const totalWordCount = useMemo(() => countVedicWords(lines), [lines]);

  // First speakable line so initial highlight lands on real chant words
  const defaultFirstLine = useMemo(() => {
    const found = lines.findIndex((l) => l.speakableWords.length > 0);
    return found >= 0 ? found : 0;
  }, [lines]);

  // O(lines) virtual step engine keeps 108× and 1008× loops instantaneous with zero array bloat
  const totalSteps = useMemo(
    () => getVedicStepCount(mode, lines, repeatCount, anchor.lineIdx, anchor.wordIdx),
    [mode, lines, repeatCount, anchor.lineIdx, anchor.wordIdx]
  );

  const currentStep = useMemo(
    () => getVedicStepAt(mode, lines, repeatCount, anchor.lineIdx, anchor.wordIdx, stepIdx),
    [mode, lines, repeatCount, anchor.lineIdx, anchor.wordIdx, stepIdx]
  );

  // Keep teachingActiveRef synced
  teachingActiveRef.current = isTeaching;

  // Stop speech cleanly
  const stopGuru = useCallback(() => {
    teachingActiveRef.current = false;
    setIsTeaching(false);
    setIsTestingVoice(false);
    setAudioStatus('idle');
    setAudioStatusDetail('');
    vedicGuruEngine.stop();
  }, []);

  // Reset anchor to start of lesson when switching lessons
  useEffect(() => {
    stopGuru();
    setAnchor({ lineIdx: defaultFirstLine, wordIdx: 0 });
    setStepIdx(0);
    setCompletedBanner(false);
  }, [activeLesson.id, defaultFirstLine, stopGuru]);

  const handleChangeMode = (nextMode: VedicMode) => {
    stopGuru();
    setMode(nextMode);
    setStepIdx(0);
    setCompletedBanner(false);
  };

  const handleChangeLanguage = (nextScript: VedicScript) => {
    stopGuru();
    setScript(nextScript);
    setCompletedBanner(false);
  };

  const handleChangeRepeats = (nextReps: number) => {
    stopGuru();
    setRepeatCount(nextReps);
    setStepIdx(0);
    setCompletedBanner(false);
  };

  const handleChangeVoiceModel = (nextModel: VedicVoiceModel) => {
    stopGuru();
    vedicGuruEngine.resetFallbackNotice();
    setVoiceModel(nextModel);
  };

  const handleChangeVoiceEngine = (nextEngine: VedicVoiceEngine) => {
    stopGuru();
    vedicGuruEngine.resetFallbackNotice();
    setVoiceEngine(nextEngine);
  };

  const handleFallbackNotice = useCallback(
    (reason: string) => {
      onToast(reason, 'warning');
    },
    [onToast]
  );

  const handleAudioStatusChange = useCallback((status: GuruAudioStatus, detail?: string) => {
    setAudioStatus(status);
    setAudioStatusDetail(detail ?? '');
  }, []);

  // Speak the current step and auto-advance through the entire sequence
  useEffect(() => {
    if (!isTeaching) return;
    if (!currentStep) {
      setIsTeaching(false);
      setCompletedBanner(true);
      vedicGuruEngine.stop();
      return;
    }

    let cancelled = false;
    void vedicGuruEngine
      .speakStep({
        text: currentStep.speakPhrase,
        script,
        voiceModel,
        voiceEngine,
        voiceName: guruVoiceName,
        svara: currentStep.dominantSvara,
        rate: speechRate,
        useToneCue,
        isCombined: currentStep.kind === 'combine' || currentStep.kind === 'line',
        deviceVoiceURI: deviceVoiceURI || undefined,
        onFallback: handleFallbackNotice,
        onStatusChange: handleAudioStatusChange,
      })
      .then(() => {
        if (cancelled || !teachingActiveRef.current) return;
        if (stepIdx + 1 < totalSteps) {
          setStepIdx((prev) => prev + 1);
        } else {
          teachingActiveRef.current = false;
          setIsTeaching(false);
          setAudioStatus('idle');
          setAudioStatusDetail('');
          setCompletedBanner(true);
          onToast(
            mode === 'word2word'
              ? `Word-by-word (${repeatCount}×) practice complete. Excellent chanting!`
              : mode === 'line2line'
              ? `Line-by-line (${repeatCount}×) practice complete!`
              : `Full stotram recitation (${repeatCount}×) complete!`,
            'success'
          );
        }
      });

    return () => {
      cancelled = true;
      vedicGuruEngine.stop();
    };
  }, [
    isTeaching,
    stepIdx,
    currentStep,
    totalSteps,
    script,
    voiceModel,
    voiceEngine,
    guruVoiceName,
    deviceVoiceURI,
    speechRate,
    useToneCue,
    mode,
    repeatCount,
    onToast,
    handleFallbackNotice,
    handleAudioStatusChange,
  ]);

  // Gently scroll active line into view during teaching
  useEffect(() => {
    if (isTeaching && activeLineRef.current) {
      activeLineRef.current.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [currentStep?.lineIndex, isTeaching]);

  const handleStartPause = () => {
    if (isTeaching) {
      stopGuru();
      return;
    }
    if (totalSteps === 0) {
      onToast('This lesson has no chant words to teach yet.', 'warning');
      return;
    }
    // Unlock audio synchronously within the user's tap/click gesture
    vedicGuruEngine.unlock();
    vedicGuruEngine.resetFallbackNotice();
    if (completedBanner || stepIdx >= totalSteps) {
      setStepIdx(0);
      setCompletedBanner(false);
    }
    setIsTeaching(true);
  };

  const handleTestVoice = () => {
    if (isTestingVoice) {
      stopGuru();
      return;
    }
    stopGuru();
    // Unlock audio synchronously within the user's tap/click gesture
    vedicGuruEngine.unlock();
    vedicGuruEngine.resetFallbackNotice();
    setIsTestingVoice(true);

    const samplePhrase =
      currentStep?.speakPhrase ||
      (voiceModel === 'sanskrit' ? 'ॐ नमः शिवाय' : 'ఓం నమః శివాయ');
    const sampleSvara: SvaraMark = currentStep?.dominantSvara || 'svarita';

    void vedicGuruEngine
      .speakStep({
        text: samplePhrase,
        script,
        voiceModel,
        voiceEngine,
        voiceName: guruVoiceName,
        svara: sampleSvara,
        rate: speechRate,
        useToneCue,
        deviceVoiceURI: deviceVoiceURI || undefined,
        onFallback: handleFallbackNotice,
        onStatusChange: handleAudioStatusChange,
      })
      .finally(() => {
        setIsTestingVoice(false);
        setAudioStatus('idle');
        setAudioStatusDetail('');
      });
  };

  const handleReset = () => {
    stopGuru();
    setAnchor({ lineIdx: defaultFirstLine, wordIdx: 0 });
    setStepIdx(0);
    setCompletedBanner(false);
  };

  const handlePrevStep = () => {
    stopGuru();
    setCompletedBanner(false);
    setStepIdx((prev) => Math.max(0, prev - 1));
  };

  const handleNextStep = () => {
    stopGuru();
    setCompletedBanner(false);
    setStepIdx((prev) => Math.min(Math.max(0, totalSteps - 1), prev + 1));
  };

  const handleJumpToWord = (lineIdx: number, speakableWordIdx: number, autoStart = true) => {
    stopGuru();
    setCompletedBanner(false);
    setAnchor({
      lineIdx,
      wordIdx: mode === 'word2word' ? speakableWordIdx : 0,
    });
    setStepIdx(0);
    if (autoStart) {
      // Unlock synchronously and start immediately without breaking the gesture chain
      vedicGuruEngine.unlock();
      vedicGuruEngine.resetFallbackNotice();
      setIsTeaching(true);
    }
  };

  const processChantUpload = async (file: File) => {
    setIsUploading(true);
    try {
      let extractedText = '';
      let sourceType: 'pdf' | 'txt' | 'photo' = 'txt';
      let subtitle = '';
      let suggestedTitle = '';
      let suggestedScript: VedicScript | null = null;

      if (isSupportedImageFile(file)) {
        sourceType = 'photo';
        setUploadingLabel('Reading Photo…');
        if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl);
        setPhotoPreviewUrl(URL.createObjectURL(file));
        setPhotoPreviewName(file.name);

        const res = await extractChantFromPhoto(file);
        extractedText = res.text;
        suggestedTitle = res.title;
        suggestedScript = res.script;
        subtitle = `Mobile photo / screenshot · ${file.name}`;
      } else if (file.name.toLowerCase().endsWith('.pdf') || file.type === 'application/pdf') {
        sourceType = 'pdf';
        setUploadingLabel('Reading PDF…');
        const res = await extractTextFromPdfFile(file);
        extractedText = res.text;
        subtitle = `Uploaded PDF · ${res.pageCount} ${res.pageCount === 1 ? 'page' : 'pages'}`;
      } else {
        setUploadingLabel('Reading File…');
        extractedText = (await file.text()).trim();
        subtitle = `Uploaded text file · ${file.name}`;
      }

      if (!extractedText.trim()) {
        throw new Error('The uploaded file appears empty. Try a clear photo, PDF, or .txt file.');
      }

      const detected = suggestedScript ?? detectScript(extractedText);
      const cleanFileTitle =
        file.name
          .replace(/\.(pdf|txt|md|jpg|jpeg|png|webp|gif|heic|heif)$/i, '')
          .replace(/[_-]+/g, ' ')
          .trim() || 'Uploaded Vedic Chant';

      const lesson: VedicLesson = {
        id: `vedic-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        title: suggestedTitle || cleanFileTitle,
        subtitle,
        sourceType,
        sourceScript: detected,
        rawText: extractedText,
        fileName: file.name,
        createdAt: Date.now(),
      };

      const nextCustom = [lesson, ...customLessons];
      setCustomLessons(nextCustom);
      await saveVedicLessons(nextCustom);
      setActiveLessonId(lesson.id);
      setScript(detected);
      if (detected === 'devanagari') {
        setVoiceModel('sanskrit');
      } else if (detected === 'telugu') {
        setVoiceModel('telugu');
      }
      onToast(`Loaded "${lesson.title}" into Vedic Guru`, 'success');
    } catch (err) {
      onToast(
        err instanceof Error ? err.message : 'Could not read that Vedic chant file or photo.',
        'error'
      );
    } finally {
      setIsUploading(false);
      setUploadingLabel('Reading File…');
    }
  };

  const handleUploadChantFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await processChantUpload(file);
  };

  const handleSavePastedLesson = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = pasteBody.trim();
    if (!cleaned) {
      onToast('Paste Vedic chant text before saving.', 'warning');
      return;
    }

    const detected = detectScript(cleaned);
    const lesson: VedicLesson = {
      id: `vedic-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      title: pasteTitle.trim() || 'Custom Vedic Chant',
      subtitle: 'Saved locally with svara annotations',
      sourceType: 'pasted',
      sourceScript: detected,
      rawText: cleaned,
      createdAt: Date.now(),
    };

    const nextCustom = [lesson, ...customLessons];
    setCustomLessons(nextCustom);
    await saveVedicLessons(nextCustom);
    setActiveLessonId(lesson.id);
    setScript(detected);
    setPasteTitle('');
    setPasteBody('');
    setPasteOpen(false);
    onToast(`Saved "${lesson.title}" to Vedic Guru`, 'success');
  };

  const handleDeleteCustomLesson = async (lessonId: string) => {
    const target = customLessons.find((l) => l.id === lessonId);
    if (!target) return;
    const nextCustom = customLessons.filter((l) => l.id !== lessonId);
    setCustomLessons(nextCustom);
    await saveVedicLessons(nextCustom);
    if (activeLessonId === lessonId) {
      setActiveLessonId(BUILTIN_VEDIC_LESSONS[0].id);
    }
    onToast(`Removed "${target.title}"`, 'info');
  };

  const handleDismissPhotoPreview = () => {
    if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl);
    setPhotoPreviewUrl(null);
    setPhotoPreviewName('');
  };

  const handleUploadRefAudio = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (refAudioUrl) URL.revokeObjectURL(refAudioUrl);
    setRefAudioUrl(URL.createObjectURL(file));
    setRefAudioName(file.name);
    onToast(`Loaded reference audio: ${file.name}`, 'success');
  };

  const scriptTextSizeClass =
    fontScale <= 0.9
      ? 'text-lg leading-[2.15]'
      : fontScale <= 1.05
      ? 'text-xl leading-[2.25] sm:text-2xl'
      : fontScale <= 1.2
      ? 'text-2xl leading-[2.25] sm:text-[28px]'
      : 'text-[28px] leading-[2.2] sm:text-[32px]';

  const progressPct =
    totalSteps > 0 ? Math.min(100, Math.round(((stepIdx + 1) / totalSteps) * 100)) : 0;
  const activeSvaraMeta = currentStep ? SVARA_META[currentStep.dominantSvara] : SVARA_META.udatta;
  const activeModeInfo = VEDIC_MODE_OPTIONS.find((m) => m.id === mode) ?? VEDIC_MODE_OPTIONS[0];
  const dynamicModeDesc =
    mode === 'word2word'
      ? `Each word repeated ${repeatCount}×, then combined cumulatively through the line`
      : mode === 'line2line'
      ? `Full line repeated ${repeatCount}× with svara pitch before moving on`
      : `Full verse, sloka, or stotram chanted continuously for ${repeatCount} rounds`;

  const isCustomLesson = activeLesson.sourceType !== 'builtin';
  const activeVoiceModelMeta =
    VEDIC_VOICE_MODEL_OPTIONS.find((v) => v.id === voiceModel) ?? VEDIC_VOICE_MODEL_OPTIONS[0];

  const sortedDeviceVoices = useMemo(() => {
    const seen = new Set<string>();
    const unique: SpeechSynthesisVoice[] = [];
    for (const voice of deviceVoices) {
      const dedupeKey = `${voice.voiceURI}::${voice.lang}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      unique.push(voice);
    }
    return unique.sort((a, b) => {
      const aIndic = /^(te|sa|hi|ta|kn|en-in)/i.test(a.lang) ? 0 : 1;
      const bIndic = /^(te|sa|hi|ta|kn|en-in)/i.test(b.lang) ? 0 : 1;
      if (aIndic !== bIndic) return aIndic - bIndic;
      return a.name.localeCompare(b.name);
    });
  }, [deviceVoices]);

  return (
    <div className="space-y-4">
      {/* Header & Source Picker */}
      <section className="rounded-2xl border border-line bg-surface p-4 sm:p-5">
        <div className="flex flex-col gap-3 border-b border-line pb-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs font-medium text-saffron">
              <GraduationCap className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Vedic Guru · Interactive Chant Teacher</span>
            </div>
            <h1 className="font-display mt-0.5 text-xl font-semibold tracking-tight text-ink sm:text-2xl">
              {activeLesson.title}
            </h1>
            <p className="mt-0.5 text-xs text-muted">
              <span>{activeLesson.subtitle}</span>
              <span aria-hidden="true"> · </span>
              <span className="tabular-nums">{lines.length} lines</span>
              <span aria-hidden="true"> · </span>
              <span className="tabular-nums">{totalWordCount} words</span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.txt,.md,.jpg,.jpeg,.png,.webp,.gif,.heic,.heif,application/pdf,text/plain,image/*"
              onChange={(e) => void handleUploadChantFile(e)}
              className="hidden"
            />
            <input
              ref={photoInputRef}
              type="file"
              accept="image/*"
              onChange={(e) => void handleUploadChantFile(e)}
              className="hidden"
            />
            <input
              ref={audioInputRef}
              type="file"
              accept="audio/*"
              onChange={handleUploadRefAudio}
              className="hidden"
            />

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isUploading}
              className="inline-flex items-center gap-1.5 rounded-lg bg-saffron px-3.5 py-2 text-xs font-semibold whitespace-nowrap text-white transition-colors hover:bg-saffron-hover disabled:opacity-50"
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              {isUploading ? uploadingLabel : 'Upload PDF / TXT / Photo'}
            </button>
            <button
              type="button"
              data-testid="vedic-photo-upload-btn"
              onClick={() => photoInputRef.current?.click()}
              disabled={isUploading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-2 text-xs font-semibold whitespace-nowrap text-ink transition-colors hover:bg-subtle disabled:opacity-50"
            >
              <Camera className="h-3.5 w-3.5 text-saffron" aria-hidden="true" />
              Photo / Screenshot
            </button>
            <button
              type="button"
              onClick={() => setPasteOpen((o) => !o)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-2 text-xs font-semibold whitespace-nowrap text-ink hover:bg-subtle"
            >
              <FileText className="h-3.5 w-3.5" aria-hidden="true" />
              {pasteOpen ? 'Close Paste Box' : 'Paste Text'}
            </button>
            <button
              type="button"
              onClick={() => audioInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-2 text-xs font-semibold whitespace-nowrap text-ink hover:bg-subtle"
            >
              <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
              Reference Audio
            </button>
            {isCustomLesson && (
              <button
                type="button"
                onClick={() => void handleDeleteCustomLesson(activeLesson.id)}
                aria-label="Delete uploaded chant lesson"
                className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-2 text-xs font-medium text-red-700 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                Delete
              </button>
            )}
          </div>
        </div>

        {/* Mobile Photo / Screenshot Preview Strip */}
        {photoPreviewUrl && (
          <div className="mt-3 flex items-center gap-3 rounded-xl border border-line bg-subtle p-2.5">
            <img
              src={photoPreviewUrl}
              alt={photoPreviewName || 'Uploaded chant photo preview'}
              className="h-14 w-14 shrink-0 rounded-lg border border-line object-cover"
            />
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-semibold text-ink">
                {photoPreviewName || 'Uploaded photo'}
              </p>
              <p className="text-[11px] text-muted">
                {isUploading
                  ? 'Reading chant lines and svara pitch marks from photo…'
                  : 'Photo chant extracted and saved offline for practice.'}
              </p>
            </div>
            <button
              type="button"
              onClick={handleDismissPhotoPreview}
              aria-label="Dismiss photo preview"
              className="rounded-lg p-1.5 text-muted hover:bg-surface hover:text-ink"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* Optional Reference Audio Bar */}
        {refAudioUrl && (
          <div className="mt-3 flex flex-wrap items-center gap-3 rounded-xl border border-line bg-subtle px-4 py-2">
            <span className="max-w-[200px] truncate text-xs font-medium text-ink">
              Audio: {refAudioName}
            </span>
            <audio controls src={refAudioUrl} className="h-9 min-w-[200px] flex-1" />
          </div>
        )}

        {/* Collapsible Paste Annotated Chant Panel */}
        {pasteOpen && (
          <form
            onSubmit={(e) => void handleSavePastedLesson(e)}
            className="mt-3 space-y-3 rounded-xl border border-line bg-subtle p-4"
          >
            <div className="flex flex-col gap-3 sm:flex-row">
              <label htmlFor="vedic-paste-title" className="sr-only">
                Lesson title
              </label>
              <input
                id="vedic-paste-title"
                type="text"
                value={pasteTitle}
                onChange={(e) => setPasteTitle(e.target.value)}
                placeholder="Chant title (e.g. Purusha Suktam)"
                className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink placeholder:text-muted sm:max-w-xs"
              />
              <p className="self-center text-xs text-muted">
                Preserves Unicode svara marks ( ॑ svarita, ॒ anudātta, ᳚ dīrgha svarita).
              </p>
            </div>
            <label htmlFor="vedic-paste-body" className="sr-only">
              Paste Vedic chant text with annotations
            </label>
            <textarea
              id="vedic-paste-body"
              rows={5}
              value={pasteBody}
              onChange={(e) => setPasteBody(e.target.value)}
              placeholder="Paste Telugu, Devanagari, Tamil, Kannada, or English Vedic chant lines here..."
              className="w-full resize-y rounded-lg border border-line bg-surface px-3 py-2 text-sm leading-relaxed text-ink placeholder:text-muted"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPasteOpen(false)}
                className="rounded-lg border border-line bg-surface px-3.5 py-1.5 text-xs font-semibold text-ink hover:bg-canvas"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-saffron px-4 py-1.5 text-xs font-semibold text-white hover:bg-saffron-hover"
              >
                Save Chant Lesson
              </button>
            </div>
          </form>
        )}

        {/* Controls Bar: Lesson, Language, Mode, Repetitions (all 3 modes!), Speed */}
        <div className="mt-3.5 grid grid-cols-2 gap-2.5 lg:grid-cols-6">
          {/* Saved Lesson Picker */}
          <div className="col-span-2">
            <label htmlFor="vedic-lesson-select" className="block text-[11px] font-medium text-muted">
              Chant Lesson
            </label>
            <select
              id="vedic-lesson-select"
              value={activeLesson.id}
              onChange={(e) => setActiveLessonId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-xs font-semibold text-ink"
            >
              {allLessons.map((lesson) => (
                <option key={lesson.id} value={lesson.id}>
                  {lesson.title}
                </option>
              ))}
            </select>
          </div>

          {/* Display Script / Language Dropdown */}
          <div>
            <label htmlFor="vedic-language-select" className="block text-[11px] font-medium text-muted">
              Display Script
            </label>
            <select
              id="vedic-language-select"
              data-testid="vedic-language-select"
              value={script}
              onChange={(e) => handleChangeLanguage(e.target.value as VedicScript)}
              className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-xs font-semibold text-ink"
            >
              {VEDIC_LANGUAGE_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label} ({opt.nativeLabel})
                </option>
              ))}
            </select>
          </div>

          {/* Teaching Mode Dropdown */}
          <div>
            <label htmlFor="vedic-mode-select" className="block text-[11px] font-medium text-muted">
              Mode
            </label>
            <select
              id="vedic-mode-select"
              data-testid="vedic-mode-select"
              value={mode}
              onChange={(e) => handleChangeMode(e.target.value as VedicMode)}
              className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-xs font-semibold text-ink"
            >
              {VEDIC_MODE_OPTIONS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>

          {/* Repetition Count (5, 10, 20, 30, 40, 50, 108, 1008) — Active in ALL 3 Modes */}
          <div>
            <label htmlFor="vedic-repeat-select" className="block text-[11px] font-medium text-muted">
              Repeat Loops
            </label>
            <select
              id="vedic-repeat-select"
              data-testid="vedic-repeat-select"
              value={repeatCount}
              onChange={(e) => handleChangeRepeats(Number(e.target.value))}
              className="font-mono-tabular mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-xs font-semibold text-ink"
            >
              {VEDIC_REPEAT_OPTIONS.map((n) => (
                <option key={n} value={n}>
                  {n}× loop
                </option>
              ))}
            </select>
          </div>

          {/* Speed */}
          <div>
            <label htmlFor="vedic-speed-select" className="block text-[11px] font-medium text-muted">
              Chant Speed
            </label>
            <select
              id="vedic-speed-select"
              value={speechRate}
              onChange={(e) => setSpeechRate(Number(e.target.value))}
              className="font-mono-tabular mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-xs font-semibold text-ink"
            >
              {[0.7, 0.85, 0.9, 1.0, 1.15, 1.3].map((rate) => (
                <option key={rate} value={rate}>
                  {rate.toFixed(2)}×
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Voice Pronunciation Model Row (Telugu or Sanskrit + Studio/Device + Voice Picker + Test) */}
        <div className="mt-2.5 grid grid-cols-1 gap-2.5 rounded-xl border border-line bg-subtle/70 p-3 sm:grid-cols-2 lg:grid-cols-12 lg:items-end">
          <div className="lg:col-span-3">
            <label
              htmlFor="vedic-voice-model-select"
              className="block text-[11px] font-medium text-muted"
            >
              Voice Pronunciation Model
            </label>
            <select
              id="vedic-voice-model-select"
              data-testid="vedic-voice-model-select"
              value={voiceModel}
              onChange={(e) => handleChangeVoiceModel(e.target.value as VedicVoiceModel)}
              className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-xs font-semibold text-ink"
            >
              {VEDIC_VOICE_MODEL_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-3">
            <span className="block text-[11px] font-medium text-muted">Voice Source</span>
            <div
              role="group"
              aria-label="Voice source"
              className="mt-1 grid grid-cols-2 gap-1 rounded-lg border border-line bg-surface p-0.5"
            >
              <button
                type="button"
                data-testid="vedic-engine-studio"
                onClick={() => handleChangeVoiceEngine('studio')}
                className={`rounded-md px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                  voiceEngine === 'studio'
                    ? 'bg-saffron text-white'
                    : 'text-muted hover:text-ink'
                }`}
              >
                Studio Voice
              </button>
              <button
                type="button"
                data-testid="vedic-engine-device"
                onClick={() => handleChangeVoiceEngine('device')}
                className={`rounded-md px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                  voiceEngine === 'device'
                    ? 'bg-saffron text-white'
                    : 'text-muted hover:text-ink'
                }`}
              >
                Device Voice
              </button>
            </div>
          </div>

          <div className="lg:col-span-4">
            {voiceEngine === 'studio' ? (
              <>
                <label
                  htmlFor="vedic-guru-voice-select"
                  className="block text-[11px] font-medium text-muted"
                >
                  Guru Voice Character
                </label>
                <select
                  id="vedic-guru-voice-select"
                  data-testid="vedic-guru-voice-select"
                  value={guruVoiceName}
                  onChange={(e) => setGuruVoiceName(e.target.value as VedicGuruVoiceName)}
                  className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-xs font-semibold text-ink"
                >
                  {VEDIC_GURU_VOICE_OPTIONS.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.label} · {v.tone}
                    </option>
                  ))}
                </select>
              </>
            ) : (
              <>
                <label
                  htmlFor="vedic-device-voice-select"
                  className="block text-[11px] font-medium text-muted"
                >
                  Installed Device Voice
                </label>
                <select
                  id="vedic-device-voice-select"
                  value={deviceVoiceURI}
                  onChange={(e) => setDeviceVoiceURI(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-xs font-semibold text-ink"
                >
                  <option value="">Auto-match ({activeVoiceModelMeta.shortLabel})</option>
                  {sortedDeviceVoices.map((v, idx) => (
                    <option key={`${v.voiceURI}::${v.lang}::${idx}`} value={v.voiceURI}>
                      {v.name} ({v.lang})
                    </option>
                  ))}
                </select>
              </>
            )}
          </div>

          <div className="lg:col-span-2">
            <button
              type="button"
              data-testid="vedic-test-voice-btn"
              onClick={handleTestVoice}
              className={`inline-flex w-full items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold whitespace-nowrap transition-colors ${
                isTestingVoice
                  ? 'border-saffron bg-saffron-soft text-saffron'
                  : 'border-line bg-surface text-ink hover:bg-canvas'
              }`}
            >
              <Mic className="h-3.5 w-3.5" aria-hidden="true" />
              {isTestingVoice ? 'Stop Test' : 'Test Voice'}
            </button>
          </div>

          <p className="text-[11px] text-muted sm:col-span-2 lg:col-span-12">
            <span>{activeVoiceModelMeta.hint}</span>
            {voiceEngine === 'studio' && studioKeyReady === false && (
              <span>
                {' '}
                · Cloud voice needs a server key in Settings &gt; Secrets; Device Voice works offline anytime.
              </span>
            )}
          </p>
        </div>

        {/* Mode Quick Selector & Guru Status Bar */}
        <div className="mt-3.5 flex flex-col gap-3 rounded-xl bg-subtle p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div
                role="tablist"
                aria-label="Vedic teaching mode"
                className="flex items-center gap-1 rounded-lg border border-line bg-surface p-1"
              >
                {VEDIC_MODE_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    role="tab"
                    type="button"
                    aria-selected={mode === opt.id}
                    onClick={() => handleChangeMode(opt.id)}
                    className={`rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                      mode === opt.id
                        ? 'bg-saffron text-white'
                        : 'text-muted hover:text-ink'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <span className="text-xs text-muted">{dynamicModeDesc}</span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setUseToneCue((t) => !t)}
                aria-pressed={useToneCue}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  useToneCue
                    ? 'border-line bg-surface text-ink'
                    : 'border-line bg-transparent text-muted'
                }`}
              >
                {useToneCue ? (
                  <Volume2 className="h-3.5 w-3.5 text-saffron" aria-hidden="true" />
                ) : (
                  <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                Pitch Chime {useToneCue ? 'On' : 'Off'}
              </button>

              <div className="inline-flex items-center rounded-lg border border-line bg-surface">
                <button
                  type="button"
                  onClick={() => setFontScale((s) => Math.max(0.88, Number((s - 0.14).toFixed(2))))}
                  aria-label="Decrease Vedic text size"
                  className="px-2 py-1.5 text-muted hover:text-ink"
                >
                  <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <span className="text-[11px] font-medium text-muted">Size</span>
                <button
                  type="button"
                  onClick={() => setFontScale((s) => Math.min(1.36, Number((s + 0.14).toFixed(2))))}
                  aria-label="Increase Vedic text size"
                  className="px-2 py-1.5 text-muted hover:text-ink"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>

          {/* Live Guru Prompt & Transport */}
          <div className="flex flex-col gap-3 border-t border-line pt-3.5 lg:flex-row lg:items-center lg:justify-between">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-semibold text-ink" data-testid="vedic-step-label">
                  {currentStep ? currentStep.label : 'Ready to chant'}
                </span>
                {currentStep && (
                  <span
                    className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-semibold ${activeSvaraMeta.badgeClass}`}
                  >
                    <span aria-hidden="true">{SVARA_ARROW[currentStep.dominantSvara]}</span>
                    {activeSvaraMeta.label}
                  </span>
                )}
                {audioStatus !== 'idle' && audioStatusDetail && (
                  <span
                    data-testid="vedic-audio-status"
                    className={`font-medium ${
                      audioStatus === 'fallback'
                        ? 'text-amber-700 dark:text-amber-300'
                        : 'text-saffron'
                    }`}
                  >
                    {audioStatusDetail}
                  </span>
                )}
                {completedBanner && (
                  <span className="font-semibold text-saffron">Lesson Complete</span>
                )}
              </div>

              <p
                data-testid="vedic-active-phrase"
                className={`mt-1.5 truncate text-lg font-semibold text-saffron sm:text-xl ${VEDIC_FONT_CLASS[script]}`}
              >
                {currentStep ? currentStep.displayPhrase : 'Select any word or press Start Guru'}
              </p>

              {/* Step progress track */}
              <div className="mt-2 flex items-center gap-3">
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--track-line)]">
                  <div
                    className="h-full rounded-full bg-saffron transition-[width] duration-200"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
                <span
                  data-testid="vedic-step-counter"
                  className="font-mono-tabular shrink-0 text-[11px] font-medium text-muted"
                >
                  {totalSteps > 0
                    ? `${Math.min(stepIdx + 1, totalSteps)} / ${totalSteps}`
                    : '0 / 0'}
                </span>
              </div>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handlePrevStep}
                disabled={stepIdx <= 0}
                aria-label="Previous guru step"
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-line bg-surface text-ink hover:bg-canvas disabled:opacity-40"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </button>

              <button
                type="button"
                data-testid="vedic-play-btn"
                onClick={handleStartPause}
                className="inline-flex h-10 items-center gap-2 rounded-full bg-saffron px-5 text-sm font-semibold whitespace-nowrap text-white transition-colors hover:bg-saffron-hover"
              >
                {isTeaching ? (
                  <>
                    <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
                    Pause Guru
                  </>
                ) : (
                  <>
                    <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                    {stepIdx > 0 && !completedBanner ? 'Resume Guru' : 'Start Guru'}
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleNextStep}
                disabled={stepIdx >= totalSteps - 1}
                aria-label="Next guru step"
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-line bg-surface text-ink hover:bg-canvas disabled:opacity-40"
              >
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={stopGuru}
                disabled={!isTeaching}
                aria-label="Stop teaching"
                className="inline-flex h-10 items-center gap-1 rounded-lg border border-line bg-surface px-3 text-xs font-semibold text-ink hover:bg-canvas disabled:opacity-40"
              >
                <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                Stop
              </button>

              <button
                type="button"
                onClick={handleReset}
                aria-label="Restart lesson from beginning"
                className="inline-flex h-10 items-center gap-1 rounded-lg border border-line bg-surface px-3 text-xs font-semibold text-ink hover:bg-canvas"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                Reset
              </button>
            </div>
          </div>
        </div>

        {/* Quiet Svara Annotation Legend */}
        <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-muted">
          <span className="font-semibold text-ink">Svara Guide:</span>
          {(['svarita', 'anudatta', 'dirgha-svarita', 'udatta'] as SvaraMark[]).map((sKey) => {
            const meta = SVARA_META[sKey];
            return (
              <span key={sKey} className="inline-flex items-center gap-1.5">
                <span className={`font-semibold ${meta.textClass}`}>
                  {SVARA_ARROW[sKey]} {meta.label}
                </span>
                <span>({meta.pitchDesc})</span>
              </span>
            );
          })}
        </div>
      </section>

      {/* Interactive Vedic Chant Sheet (tap any word or line to start Guru right there) */}
      <section className="rounded-2xl border border-line bg-surface px-5 py-6 sm:px-8 sm:py-7">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
          <p className="text-xs font-medium text-muted">
            {mode === 'word2word'
              ? `Tap any word in any line to start ${repeatCount}× cumulative word-by-word practice from there.`
              : mode === 'line2line'
              ? `Tap any line to repeat that line ${repeatCount}× with svara pitch modulation.`
              : `Tap any line to start ${repeatCount}× full continuous recitation from that verse.`}
          </p>
          <span className="text-xs text-muted">
            {activeModeInfo.label} · Script:{' '}
            <strong className="text-ink">
              {VEDIC_LANGUAGE_OPTIONS.find((l) => l.id === script)?.label}
            </strong>
            {' · '}Voice: <strong className="text-ink">{activeVoiceModelMeta.shortLabel}</strong>
          </span>
        </div>

        <div
          data-testid="vedic-chant-sheet"
          className={`space-y-4 ${VEDIC_FONT_CLASS[script]} ${scriptTextSizeClass}`}
        >
          {lines.map((line) => {
            const isActiveLine = currentStep?.lineIndex === line.index;
            let speakableCursor = -1;

            return (
              <div
                key={line.index}
                ref={isActiveLine ? activeLineRef : undefined}
                data-line-index={line.index}
                className={`rounded-xl px-4 py-2.5 transition-colors duration-200 ${
                  isActiveLine
                    ? 'bg-sky-50/90 ring-1 ring-sky-200 dark:bg-sky-950/35 dark:ring-sky-800/70'
                    : 'hover:bg-subtle/60'
                }`}
              >
                <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-2">
                  <span className="font-mono-tabular mr-1 select-none text-[11px] font-medium text-muted">
                    {String(line.index + 1).padStart(2, '0')}
                  </span>

                  {line.words.map((word) => {
                    if (word.isPunctuation || !word.speakText) {
                      return (
                        <span key={word.index} className="select-none text-muted">
                          {word.displayText}
                        </span>
                      );
                    }

                    speakableCursor += 1;
                    const mySpeakableIdx = speakableCursor;
                    const isHighlightedWord =
                      isActiveLine &&
                      currentStep !== null &&
                      mySpeakableIdx >= currentStep.wordStart &&
                      mySpeakableIdx <= currentStep.wordEnd;
                    const isTargetSolo =
                      isHighlightedWord &&
                      currentStep !== null &&
                      currentStep.kind === 'word' &&
                      currentStep.wordStart === currentStep.wordEnd;

                    return (
                      <button
                        key={word.index}
                        type="button"
                        data-testid={`vedic-word-${line.index}-${mySpeakableIdx}`}
                        onClick={() => handleJumpToWord(line.index, mySpeakableIdx, true)}
                        title={`${SVARA_META[word.dominantSvara].label} · Tap to start here`}
                        className={`cursor-pointer rounded-md px-1.5 py-0.5 text-left transition-colors duration-150 ${
                          isHighlightedWord
                            ? isTargetSolo
                              ? 'bg-saffron font-semibold text-white shadow-sm'
                              : 'bg-sky-600 font-semibold text-white shadow-sm dark:bg-sky-500 dark:text-slate-950'
                            : isActiveLine
                            ? 'font-semibold text-sky-900 hover:bg-sky-100 dark:text-sky-200 dark:hover:bg-sky-900/50'
                            : 'font-medium text-ink hover:bg-saffron-soft hover:text-saffron'
                        }`}
                      >
                        {word.displayText}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
