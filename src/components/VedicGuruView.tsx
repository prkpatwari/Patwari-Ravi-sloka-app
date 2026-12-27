import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookText,
  Camera,
  ChevronLeft,
  ChevronRight,
  Edit3,
  FileUp,
  Loader2,
  Minus,
  Pause,
  Play,
  Plus,
  Repeat,
  RotateCcw,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { vedicGuruEngine } from '../services/vedicGuruEngine';
import {
  deleteVedicPhoto,
  listSavedVedicPhotos,
  saveVedicPhoto,
  updateVedicPhotoText,
  type SavedVedicPhoto,
} from '../services/vedicPhotoDb';
import type { SlokaEntry } from '../types/sloka';
import {
  buildPhotoTitle,
  detectPronunciationFromText,
  hasVedicSvaraMarks,
  preparePhotoForOcr,
} from '../utils/vedicPhotoUtils';
import {
  buildUniqueBrowserVoiceOptions,
  buildVedicSingleRound,
  detectScriptLanguage,
  findStepIndexForLine,
  getVedicStepAt,
  getVedicTotalSteps,
  GURU_VOICES,
  normalizeRepeatRounds,
  parseVedicText,
  PRONUNCIATION_MODELS,
  REPEAT_LOOP_OPTIONS,
  SVARA_META,
  VEDIC_PRESETS,
  WORD_LOOP_COUNTS,
  type GuruVoiceId,
  type PronunciationModel,
  type VedicChantWord,
  type VedicMode,
} from '../utils/vedicUtils';
import { VedicSavedPhotosPanel } from './VedicSavedPhotosPanel';

const VEDIC_PREFS_KEY = 'patwari-ravi-vedic-guru-v2';
const LEGACY_VEDIC_PREFS_KEY = 'patwari-ravi-vedic-guru-v1';

interface VedicPrefs {
  text: string;
  title: string;
  subtitle: string;
  mode: VedicMode;
  rounds: number;
  svaraToneOn: boolean;
  fontSize: number;
  rate: number;
  voice: GuruVoiceId;
  engineMode: 'gemini' | 'browser';
  pronunciationModel: PronunciationModel;
  browserVoiceURI: string;
}

function loadVedicPrefs(): VedicPrefs {
  const defaultPreset = VEDIC_PRESETS[0];
  try {
    const raw =
      window.localStorage.getItem(VEDIC_PREFS_KEY) ||
      window.localStorage.getItem(LEGACY_VEDIC_PREFS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<VedicPrefs>;
      if (typeof parsed.text === 'string' && parsed.text.trim().length > 0) {
        const parsedModel: PronunciationModel =
          parsed.pronunciationModel === 'sanskrit' || parsed.pronunciationModel === 'telugu'
            ? parsed.pronunciationModel
            : detectPronunciationFromText(parsed.text);
        const parsedRounds =
          typeof parsed.rounds === 'number' &&
          (REPEAT_LOOP_OPTIONS as readonly number[]).includes(parsed.rounds)
            ? parsed.rounds
            : normalizeRepeatRounds(typeof parsed.rounds === 'number' ? parsed.rounds : 5);
        return {
          text: parsed.text,
          title: typeof parsed.title === 'string' ? parsed.title : defaultPreset.title,
          subtitle: typeof parsed.subtitle === 'string' ? parsed.subtitle : defaultPreset.subtitle,
          mode:
            parsed.mode === 'word' || parsed.mode === 'line' || parsed.mode === 'recitation'
              ? parsed.mode
              : 'recitation',
          rounds: parsedRounds,
          svaraToneOn: typeof parsed.svaraToneOn === 'boolean' ? parsed.svaraToneOn : true,
          fontSize:
            typeof parsed.fontSize === 'number'
              ? Math.min(44, Math.max(18, parsed.fontSize))
              : 26,
          rate:
            typeof parsed.rate === 'number'
              ? Math.min(1.5, Math.max(0.65, parsed.rate))
              : 0.95,
          voice: GURU_VOICES.some((v) => v.id === parsed.voice)
            ? (parsed.voice as GuruVoiceId)
            : 'Charon',
          engineMode: parsed.engineMode === 'browser' ? 'browser' : 'gemini',
          pronunciationModel: parsedModel,
          browserVoiceURI: typeof parsed.browserVoiceURI === 'string' ? parsed.browserVoiceURI : '',
        };
      }
    }
  } catch {
    // ignore storage errors
  }
  return {
    text: defaultPreset.text,
    title: defaultPreset.title,
    subtitle: defaultPreset.subtitle,
    mode: 'recitation',
    rounds: 5,
    svaraToneOn: true,
    fontSize: 26,
    rate: 0.95,
    voice: 'Charon',
    engineMode: 'gemini',
    pronunciationModel: 'telugu',
    browserVoiceURI: '',
  };
}

interface VedicGuruViewProps {
  activeSloka: SlokaEntry | null;
  onBeforePlay: () => void;
  onToast: (message: string, tone?: 'info' | 'success' | 'error' | 'warning') => void;
  stopSignal: number;
}

export function VedicGuruView({
  activeSloka,
  onBeforePlay,
  onToast,
  stopSignal,
}: VedicGuruViewProps) {
  const initial = useMemo(() => loadVedicPrefs(), []);
  const [text, setText] = useState(initial.text);
  const [title, setTitle] = useState(initial.title);
  const [subtitle, setSubtitle] = useState(initial.subtitle);
  const [mode, setMode] = useState<VedicMode>(initial.mode);
  const [rounds, setRounds] = useState(initial.rounds);
  const [svaraToneOn, setSvaraToneOn] = useState(initial.svaraToneOn);
  const [fontSize, setFontSize] = useState(initial.fontSize);
  const [rate, setRate] = useState(initial.rate);
  const [voice, setVoice] = useState<GuruVoiceId>(initial.voice);
  const [engineMode, setEngineMode] = useState<'gemini' | 'browser'>(initial.engineMode);
  const [pronunciationModel, setPronunciationModel] = useState<PronunciationModel>(
    initial.pronunciationModel
  );
  const [browserVoiceURI, setBrowserVoiceURI] = useState(initial.browserVoiceURI);
  const [rawBrowserVoices, setRawBrowserVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [showEditor, setShowEditor] = useState(false);
  const [draftText, setDraftText] = useState(initial.text);
  const [loadingFile, setLoadingFile] = useState(false);
  const [readingPhoto, setReadingPhoto] = useState(false);
  const [testingVoice, setTestingVoice] = useState(false);

  const [savedPhotos, setSavedPhotos] = useState<SavedVedicPhoto[]>([]);
  const [activePhotoId, setActivePhotoId] = useState<string | null>(null);

  const [stepIndex, setStepIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState<'idle' | 'loading' | 'speaking'>('idle');
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [wordLoopTarget, setWordLoopTarget] = useState<number>(10);
  const [activeWordLoop, setActiveWordLoop] = useState<{
    lineIndex: number;
    wordIndex: number;
    text: string;
    svara: VedicChantWord['svara'];
    repeat: number;
    target: number;
    running: boolean;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const isPlayingRef = useRef(false);
  const runIdRef = useRef(0);
  const stepIndexRef = useRef(0);
  const waitTimerRef = useRef<number | null>(null);

  const roundsRef = useRef(rounds);
  const rateRef = useRef(rate);
  const svaraToneOnRef = useRef(svaraToneOn);
  const pronunciationModelRef = useRef(pronunciationModel);
  const voiceRef = useRef(voice);
  const engineModeRef = useRef(engineMode);
  const browserVoiceURIRef = useRef(browserVoiceURI);
  const wordLoopTargetRef = useRef(wordLoopTarget);

  isPlayingRef.current = isPlaying;
  stepIndexRef.current = stepIndex;
  roundsRef.current = rounds;
  rateRef.current = rate;
  svaraToneOnRef.current = svaraToneOn;
  pronunciationModelRef.current = pronunciationModel;
  voiceRef.current = voice;
  engineModeRef.current = engineMode;
  browserVoiceURIRef.current = browserVoiceURI;
  wordLoopTargetRef.current = wordLoopTarget;

  const lines = useMemo(() => parseVedicText(text), [text]);
  const scriptLanguage = useMemo(() => detectScriptLanguage(text), [text]);

  const singleRound = useMemo(() => buildVedicSingleRound(lines, mode), [lines, mode]);
  const singleRoundRef = useRef(singleRound);
  singleRoundRef.current = singleRound;

  const totalSteps = useMemo(
    () => getVedicTotalSteps(singleRound.length, rounds),
    [singleRound.length, rounds]
  );
  const activeStep = useMemo(
    () => getVedicStepAt(singleRound, rounds, stepIndex, mode),
    [singleRound, rounds, stepIndex, mode]
  );

  const uniqueBrowserVoices = useMemo(
    () => buildUniqueBrowserVoiceOptions(rawBrowserVoices),
    [rawBrowserVoices]
  );

  const activePronunciationConfig = PRONUNCIATION_MODELS[pronunciationModel];
  const activeVoiceInfo =
    GURU_VOICES.find((v) => v.id === voice) ?? GURU_VOICES[0];

  useEffect(() => {
    let mounted = true;
    void listSavedVedicPhotos()
      .then((rows) => {
        if (mounted) setSavedPhotos(rows);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    try {
      const payload: VedicPrefs = {
        text,
        title,
        subtitle,
        mode,
        rounds,
        svaraToneOn,
        fontSize,
        rate,
        voice,
        engineMode,
        pronunciationModel,
        browserVoiceURI,
      };
      window.localStorage.setItem(VEDIC_PREFS_KEY, JSON.stringify(payload));
    } catch {}
  }, [
    text,
    title,
    subtitle,
    mode,
    rounds,
    svaraToneOn,
    fontSize,
    rate,
    voice,
    engineMode,
    pronunciationModel,
    browserVoiceURI,
  ]);

  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const syncVoices = () => {
      try {
        setRawBrowserVoices(window.speechSynthesis.getVoices());
      } catch {}
    };
    syncVoices();
    window.speechSynthesis.addEventListener?.('voiceschanged', syncVoices);
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', syncVoices);
    };
  }, []);

  const stopPlayback = useCallback(() => {
    runIdRef.current += 1;
    if (waitTimerRef.current !== null) {
      window.clearTimeout(waitTimerRef.current);
      waitTimerRef.current = null;
    }
    vedicGuruEngine.stopAll();
    setIsPlaying(false);
    setTestingVoice(false);
    setVoiceStatus('idle');
    setStatusMessage('');
    setActiveWordLoop((prev) => (prev ? { ...prev, running: false } : null));
  }, []);

  useEffect(() => {
    if (stopSignal > 0) stopPlayback();
  }, [stopSignal, stopPlayback]);

  useEffect(() => {
    return () => {
      stopPlayback();
    };
  }, [stopPlayback]);

  useEffect(() => {
    if (totalSteps === 0) {
      if (stepIndex !== 0) setStepIndex(0);
    } else if (stepIndex >= totalSteps) {
      setStepIndex(totalSteps - 1);
    }
  }, [totalSteps, stepIndex]);

  const pauseBetween = (ms: number, runId: number): Promise<boolean> =>
    new Promise((resolve) => {
      if (runId !== runIdRef.current || !isPlayingRef.current) {
        resolve(false);
        return;
      }
      waitTimerRef.current = window.setTimeout(() => {
        waitTimerRef.current = null;
        resolve(runId === runIdRef.current && isPlayingRef.current);
      }, ms);
    });

  const runSequenceFrom = useCallback(
    async (startIdx: number) => {
      const currentRoundUnits = singleRoundRef.current;
      if (currentRoundUnits.length === 0) return;

      onBeforePlay();
      vedicGuruEngine.stopAll();
      if (waitTimerRef.current !== null) {
        window.clearTimeout(waitTimerRef.current);
        waitTimerRef.current = null;
      }

      const runId = ++runIdRef.current;
      setTestingVoice(false);
      setActiveWordLoop(null);
      isPlayingRef.current = true;
      setIsPlaying(true);

      const initialTotal = getVedicTotalSteps(currentRoundUnits.length, roundsRef.current);
      let idx = Math.max(0, Math.min(startIdx, Math.max(0, initialTotal - 1)));
      setStepIndex(idx);

      while (runId === runIdRef.current && isPlayingRef.current) {
        const liveUnits = singleRoundRef.current;
        const liveRounds = roundsRef.current;
        const liveTotal = getVedicTotalSteps(liveUnits.length, liveRounds);
        if (liveTotal === 0 || idx >= liveTotal) break;

        const current = getVedicStepAt(liveUnits, liveRounds, idx, mode);
        if (!current) break;
        setStepIndex(idx);

        const repeats = mode === 'line' ? 2 : 1;
        for (let rep = 0; rep < repeats; rep++) {
          if (runId !== runIdRef.current || !isPlayingRef.current) return;

          const modelCfg = PRONUNCIATION_MODELS[pronunciationModelRef.current];
          const liveVoice = voiceRef.current;
          const liveEngine = engineModeRef.current;
          const liveLang =
            liveEngine === 'browser' && pronunciationModelRef.current === 'sanskrit'
              ? 'sa-IN'
              : modelCfg.language;

          try {
            const outcome = await vedicGuruEngine.speakSingleStep({
              text: current.speechText,
              language: liveLang,
              voice: liveVoice,
              rate: rateRef.current,
              svara: current.svara,
              playSvaraCue: svaraToneOnRef.current && rep === 0,
              engineMode: liveEngine,
              browserVoiceURI: browserVoiceURIRef.current || undefined,
              style: modelCfg.style,
              pronunciationTag: modelCfg.id,
              onStatus: (st, detail) => {
                if (runId !== runIdRef.current) return;
                setVoiceStatus(st);
                setStatusMessage(
                  st === 'loading'
                    ? `Loading ${modelCfg.shortLabel} voice...`
                    : detail
                    ? `${detail} · ${modelCfg.shortLabel}`
                    : ''
                );
              },
            });
            if (outcome === 'cancelled' || runId !== runIdRef.current || !isPlayingRef.current) {
              return;
            }
          } catch (err) {
            if (runId !== runIdRef.current) return;
            const msg = err instanceof Error ? err.message : 'Unable to play Guru voice.';
            setStatusMessage(msg);
            onToast(msg, 'error');
            setIsPlaying(false);
            setVoiceStatus('idle');
            return;
          }

          if (mode === 'line' && rep === 0) {
            const keepGoing = await pauseBetween(650, runId);
            if (!keepGoing) return;
          }
        }

        idx += 1;
        const nextTotal = getVedicTotalSteps(singleRoundRef.current.length, roundsRef.current);
        if (idx < nextTotal) {
          const gapMs = mode === 'word' ? 750 : mode === 'line' ? 950 : 420;
          const keepGoing = await pauseBetween(gapMs, runId);
          if (!keepGoing) return;
        }
      }

      if (runId === runIdRef.current) {
        setIsPlaying(false);
        setVoiceStatus('idle');
        setStatusMessage(`Completed ${roundsRef.current} repeat loop(s)`);
        onToast(`Completed ${roundsRef.current} round(s)`, 'success');
      }
    },
    [onBeforePlay, mode, onToast]
  );

  const playSingleWordLoop = useCallback(
    async (lineIndex: number, wordIndex: number, word: VedicChantWord, overrideTarget?: number) => {
      onBeforePlay();
      vedicGuruEngine.stopAll();
      if (waitTimerRef.current !== null) {
        window.clearTimeout(waitTimerRef.current);
        waitTimerRef.current = null;
      }

      const runId = ++runIdRef.current;
      const target = overrideTarget ?? wordLoopTargetRef.current;
      setTestingVoice(false);
      isPlayingRef.current = true;
      setIsPlaying(false);
      setActiveWordLoop({
        lineIndex,
        wordIndex,
        text: word.text,
        svara: word.svara,
        repeat: 1,
        target,
        running: true,
      });

      const modelCfg = PRONUNCIATION_MODELS[pronunciationModelRef.current];
      const liveVoice = voiceRef.current;
      const liveEngine = engineModeRef.current;
      const liveLang =
        liveEngine === 'browser' && pronunciationModelRef.current === 'sanskrit'
          ? 'sa-IN'
          : modelCfg.language;

      for (let rep = 1; rep <= target; rep++) {
        if (runId !== runIdRef.current || !isPlayingRef.current) return;
        setActiveWordLoop((prev) =>
          prev ? { ...prev, repeat: rep, running: true } : prev
        );

        try {
          const outcome = await vedicGuruEngine.speakSingleStep({
            text: word.cleanText,
            language: liveLang,
            voice: liveVoice,
            rate: rateRef.current,
            svara: word.svara,
            playSvaraCue: svaraToneOnRef.current && rep === 1,
            engineMode: liveEngine,
            browserVoiceURI: browserVoiceURIRef.current || undefined,
            style: modelCfg.style,
            pronunciationTag: modelCfg.id,
            onStatus: (st, detail) => {
              if (runId !== runIdRef.current) return;
              setVoiceStatus(st);
              setStatusMessage(
                st === 'loading'
                  ? `Loading "${word.text}" (${rep}/${target})...`
                  : detail
                  ? `Repeating "${word.text}" ${rep}/${target} · ${detail}`
                  : `Repeating "${word.text}" ${rep}/${target}`
              );
            },
          });

          if (outcome === 'cancelled' || runId !== runIdRef.current || !isPlayingRef.current) {
            return;
          }
        } catch (err) {
          if (runId !== runIdRef.current) return;
          const msg = err instanceof Error ? err.message : 'Unable to play word.';
          setStatusMessage(msg);
          onToast(msg, 'error');
          setVoiceStatus('idle');
          setActiveWordLoop((prev) => (prev ? { ...prev, running: false } : null));
          isPlayingRef.current = false;
          return;
        }

        if (rep < target) {
          const keepGoing = await pauseBetween(500, runId);
          if (!keepGoing) return;
        }
      }

      if (runId === runIdRef.current) {
        isPlayingRef.current = false;
        setVoiceStatus('idle');
        setActiveWordLoop((prev) => (prev ? { ...prev, repeat: target, running: false } : null));
        setStatusMessage(`Completed ${target}× repeat of "${word.text}"`);
        onToast(`Completed ${target}× repeat of "${word.text}"`, 'success');
      }
    },
    [onBeforePlay, onToast]
  );

  const handleTogglePlay = () => {
    if (isPlaying) {
      stopPlayback();
    } else {
      void runSequenceFrom(stepIndexRef.current);
    }
  };

  const handleStep = (delta: -1 | 1) => {
    if (totalSteps === 0) return;
    const next = Math.max(0, Math.min(totalSteps - 1, stepIndexRef.current + delta));
    setStepIndex(next);
    if (isPlaying) {
      void runSequenceFrom(next);
    }
  };

  const handleReset = () => {
    stopPlayback();
    setStepIndex(0);
  };

  const handleModeChange = (nextMode: VedicMode) => {
    const wasPlaying = isPlayingRef.current;
    const currentLineIdx = activeStep?.lineIndex ?? 0;
    const currentRoundNum = activeStep?.round ?? 1;
    stopPlayback();
    setMode(nextMode);
    const nextRoundUnits = buildVedicSingleRound(lines, nextMode);
    const nextIdx = findStepIndexForLine(
      nextRoundUnits,
      roundsRef.current,
      currentRoundNum,
      currentLineIdx
    );
    setStepIndex(nextIdx);
    if (wasPlaying && nextRoundUnits.length > 0) {
      singleRoundRef.current = nextRoundUnits;
      setTimeout(() => void runSequenceFrom(nextIdx), 0);
    }
  };

  const handleSelectRounds = (nextRounds: number) => {
    const normalized = normalizeRepeatRounds(nextRounds);
    roundsRef.current = normalized;
    setRounds(normalized);

    const newTotal = getVedicTotalSteps(singleRoundRef.current.length, normalized);
    if (newTotal > 0 && stepIndexRef.current >= newTotal) {
      const unitIdx =
        singleRoundRef.current.length > 0
          ? stepIndexRef.current % singleRoundRef.current.length
          : 0;
      const clamped = Math.min(unitIdx, newTotal - 1);
      stepIndexRef.current = clamped;
      setStepIndex(clamped);
    }
    setStatusMessage(
      isPlayingRef.current
        ? `Repeat loop updated to ${normalized}×`
        : `Repeat loop set to ${normalized}×`
    );
  };

  const handleTestVoice = async () => {
    if (testingVoice) {
      stopPlayback();
      return;
    }
    onBeforePlay();
    stopPlayback();
    const runId = ++runIdRef.current;
    setTestingVoice(true);
    const modelCfg = PRONUNCIATION_MODELS[pronunciationModel];
    const sample =
      activeStep?.speechText && activeStep.speechText.length <= 140
        ? activeStep.speechText
        : modelCfg.sampleText;
    const lang =
      engineMode === 'browser' && pronunciationModel === 'sanskrit' ? 'sa-IN' : modelCfg.language;

    try {
      const outcome = await vedicGuruEngine.speakSingleStep({
        text: sample,
        language: lang,
        voice,
        rate,
        svara: 'udatta',
        playSvaraCue: svaraToneOn,
        engineMode,
        browserVoiceURI: browserVoiceURI || undefined,
        style: modelCfg.style,
        pronunciationTag: modelCfg.id,
        onStatus: (st, detail) => {
          if (runId !== runIdRef.current) return;
          setVoiceStatus(st);
          setStatusMessage(
            st === 'loading'
              ? `Testing ${modelCfg.shortLabel} (${voice})...`
              : `Testing ${detail || voice} · ${modelCfg.shortLabel}`
          );
        },
      });
      if (runId === runIdRef.current && outcome === 'completed') {
        setStatusMessage(`Voice preview complete (${modelCfg.label})`);
      }
    } catch (err) {
      if (runId === runIdRef.current) {
        const msg = err instanceof Error ? err.message : 'Voice test failed.';
        setStatusMessage(msg);
        onToast(msg, 'error');
      }
    } finally {
      if (runId === runIdRef.current) {
        setTestingVoice(false);
        setVoiceStatus('idle');
      }
    }
  };

  const handleLoadPreset = (presetId: string) => {
    const preset = VEDIC_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    stopPlayback();
    setText(preset.text);
    setDraftText(preset.text);
    setTitle(preset.title);
    setSubtitle(preset.subtitle);
    setActivePhotoId(null);
    setPronunciationModel(preset.language === 'te-IN' ? 'telugu' : 'sanskrit');
    setStepIndex(0);
    onToast(`Loaded ${preset.title}`, 'info');
  };

  const handleUseActiveSloka = () => {
    if (!activeSloka) return;
    const chosenText = (
      activeSloka.telugu ||
      activeSloka.sanskrit ||
      activeSloka.transliteration ||
      ''
    ).trim();
    if (!chosenText) {
      onToast(
        'Selected sloka has no lyrics text yet. Paste lyrics in Learn & Lyrics or use the editor here.',
        'warning'
      );
      return;
    }
    stopPlayback();
    setText(chosenText);
    setDraftText(chosenText);
    setTitle(activeSloka.title);
    setSubtitle(`Loaded from Library · ${activeSloka.category}`);
    setActivePhotoId(null);
    setPronunciationModel(detectPronunciationFromText(chosenText));
    setStepIndex(0);
    onToast(`Loaded "${activeSloka.title}" into Vedic Guru`, 'success');
  };

  const handleFileUpload = async (file: File) => {
    setLoadingFile(true);
    try {
      let extracted = '';
      if (file.name.toLowerCase().endsWith('.pdf') || file.type === 'application/pdf') {
        const pdfjs = await import('pdfjs-dist');
        const workerUrl = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url);
        pdfjs.GlobalWorkerOptions.workerSrc = workerUrl.toString();
        const data = new Uint8Array(await file.arrayBuffer());
        const pdf = await pdfjs.getDocument({ data }).promise;
        const pageTexts: string[] = [];
        for (let p = 1; p <= Math.min(pdf.numPages, 25); p++) {
          const page = await pdf.getPage(p);
          const content = await page.getTextContent();
          const joined = content.items
            .map((item) => ('str' in item ? item.str : ''))
            .join(' ');
          pageTexts.push(joined);
        }
        extracted = pageTexts.join('\n').trim();
      } else {
        extracted = (await file.text()).trim();
      }

      if (!extracted) {
        onToast('No readable text found inside that file.', 'warning');
        return;
      }

      stopPlayback();
      setText(extracted);
      setDraftText(extracted);
      setTitle(file.name.replace(/\.[^.]+$/, ''));
      setSubtitle('Imported from document');
      setActivePhotoId(null);
      setPronunciationModel(detectPronunciationFromText(extracted));
      setStepIndex(0);
      onToast(`Loaded "${file.name}"`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not read document.', 'error');
    } finally {
      setLoadingFile(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handlePhotoUpload = async (file: File) => {
    setReadingPhoto(true);
    setStatusMessage('Reading photo & preserving Vedic svara marks...');
    try {
      const prepared = await preparePhotoForOcr(file);
      const res = await fetch('/api/vedic/ocr', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: prepared.base64,
          mimeType: prepared.mimeType,
          fileName: file.name,
        }),
      });

      const payload = (await res.json()) as {
        text?: string;
        language?: 'te-IN' | 'hi-IN';
        detectedTitle?: string;
        hasSvaraMarks?: boolean;
        error?: string;
      };

      if (!res.ok || !payload.text) {
        throw new Error(payload.error || `Could not read photo (${res.status}).`);
      }

      const extracted = payload.text.trim();
      const detectedLang = payload.language || detectScriptLanguage(extracted);
      const model = detectPronunciationFromText(extracted);
      const svaraFound = Boolean(payload.hasSvaraMarks) || hasVedicSvaraMarks(extracted);
      const photoTitle = buildPhotoTitle(file.name, payload.detectedTitle);

      const savedRecord: SavedVedicPhoto = {
        id: `vphoto-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        fileName: file.name,
        title: photoTitle,
        mimeType: prepared.mimeType,
        sizeBytes: prepared.storedBlob.size,
        extractedText: extracted,
        language: detectedLang,
        pronunciationModel: model,
        hasSvaraMarks: svaraFound,
        imageBlob: prepared.storedBlob,
        createdAt: Date.now(),
      };

      await saveVedicPhoto(savedRecord);
      setSavedPhotos((prev) => [savedRecord, ...prev]);

      stopPlayback();
      setActivePhotoId(savedRecord.id);
      setText(extracted);
      setDraftText(extracted);
      setTitle(photoTitle);
      setSubtitle(
        svaraFound
          ? 'Saved offline from photo · Svara marks preserved'
          : 'Saved offline from photo'
      );
      setPronunciationModel(model);
      setStepIndex(0);
      setStatusMessage(
        svaraFound
          ? 'Photo saved offline with svara marks preserved'
          : 'Photo saved offline and loaded'
      );
      onToast(
        svaraFound
          ? 'Photo read with Vedic svara marks preserved and saved offline'
          : 'Photo read and saved offline inside the app',
        'success'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to read photo.';
      setStatusMessage(msg);
      onToast(msg, 'error');
    } finally {
      setReadingPhoto(false);
      if (photoInputRef.current) photoInputRef.current.value = '';
    }
  };

  const handleLoadSavedPhoto = (photo: SavedVedicPhoto) => {
    stopPlayback();
    setActivePhotoId(photo.id);
    setText(photo.extractedText);
    setDraftText(photo.extractedText);
    setTitle(photo.title);
    setSubtitle(
      photo.hasSvaraMarks
        ? 'Loaded from offline photo · Svara marks preserved'
        : 'Loaded from offline photo'
    );
    setPronunciationModel(photo.pronunciationModel);
    setStepIndex(0);
    onToast(`Loaded "${photo.title}" offline`, 'info');
  };

  const handleDeleteSavedPhoto = async (photoId: string) => {
    try {
      await deleteVedicPhoto(photoId);
      setSavedPhotos((prev) => prev.filter((p) => p.id !== photoId));
      if (activePhotoId === photoId) setActivePhotoId(null);
      onToast('Deleted saved photo', 'info');
    } catch {
      onToast('Could not delete saved photo.', 'error');
    }
  };

  const activeSvaraInfo = SVARA_META[activeStep?.svara ?? 'udatta'];
  const progressPct =
    totalSteps > 0 ? Math.min(100, Math.round(((stepIndex + 1) / totalSteps) * 100)) : 0;

  const modeDescription =
    mode === 'word'
      ? `Each word chanted individually with a pause to repeat · ${rounds} repeat loops`
      : mode === 'line'
      ? `Each line chanted clearly twice for repetition · ${rounds} repeat loops`
      : `Full verse, sloka, or stotram chanted continuously for ${rounds} rounds`;

  return (
    <section aria-label="Vedic Guru Chanting Studio" className="mx-auto max-w-3xl space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-ink sm:text-[28px]">
            Vedic Guru
          </h1>
          <p className="mt-0.5 text-sm text-muted">{subtitle}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Choose Vedic chant preset"
            value={VEDIC_PRESETS.find((p) => p.title === title)?.id ?? ''}
            onChange={(e) => {
              if (e.target.value) handleLoadPreset(e.target.value);
            }}
            className="h-9 rounded-lg border border-line bg-surface px-2.5 text-xs font-medium text-ink"
          >
            <option value="">Choose Preset...</option>
            {VEDIC_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>

          {activeSloka && (activeSloka.telugu || activeSloka.sanskrit) && (
            <button
              type="button"
              onClick={handleUseActiveSloka}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-xs font-medium text-ink transition-colors hover:bg-subtle"
            >
              <BookText className="h-3.5 w-3.5 text-saffron" aria-hidden="true" />
              Use Active Sloka
            </button>
          )}

          <button
            type="button"
            disabled={readingPhoto}
            onClick={() => photoInputRef.current?.click()}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--accent-saffron)] bg-saffron-soft px-3 text-xs font-semibold text-saffron transition-colors hover:opacity-90 disabled:opacity-60"
          >
            {readingPhoto ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Camera className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            {readingPhoto ? 'Reading Photo...' : 'Photo / Screenshot'}
          </button>
          <input
            ref={photoInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif,.jpg,.jpeg,.png,.webp,.gif,.heic,.heif"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handlePhotoUpload(f);
            }}
          />

          <button
            type="button"
            disabled={loadingFile}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-xs font-medium text-ink transition-colors hover:bg-subtle disabled:opacity-50"
          >
            <FileUp className="h-3.5 w-3.5 text-saffron" aria-hidden="true" />
            {loadingFile ? 'Reading...' : 'Load TXT / PDF'}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".txt,.pdf,text/plain,application/pdf"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleFileUpload(f);
            }}
          />

          <button
            type="button"
            onClick={() => {
              setDraftText(text);
              setShowEditor((prev) => !prev);
            }}
            className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors ${
              showEditor
                ? 'border-[var(--accent-saffron)] bg-saffron-soft text-saffron'
                : 'border-line bg-surface text-ink hover:bg-subtle'
            }`}
          >
            <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
            Edit Text
          </button>
        </div>
      </div>

      {showEditor && (
        <div className="space-y-3 rounded-2xl border border-line bg-surface p-4 shadow-sm">
          <label htmlFor="vedic-text-editor" className="block text-xs font-semibold text-ink">
            Paste Telugu or Devanāgarī verses (one line per chant phrase, Vedic svara marks supported)
          </label>
          <textarea
            id="vedic-text-editor"
            rows={6}
            value={draftText}
            onChange={(e) => setDraftText(e.target.value)}
            className="w-full rounded-xl border border-line bg-subtle p-3 text-sm leading-relaxed text-ink focus:bg-surface"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowEditor(false)}
              className="rounded-lg border border-line bg-surface px-3.5 py-2 text-xs font-medium text-ink hover:bg-subtle"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                const updatedText = draftText.trim() || VEDIC_PRESETS[0].text;
                stopPlayback();
                setText(updatedText);
                setStepIndex(0);
                setShowEditor(false);
                if (activePhotoId) {
                  const svaraFound = hasVedicSvaraMarks(updatedText);
                  const lang = detectScriptLanguage(updatedText);
                  const model = detectPronunciationFromText(updatedText);
                  void updateVedicPhotoText(activePhotoId, {
                    extractedText: updatedText,
                    hasSvaraMarks: svaraFound,
                    language: lang,
                    pronunciationModel: model,
                  }).then((updated) => {
                    if (updated) {
                      setSavedPhotos((prev) =>
                        prev.map((p) => (p.id === updated.id ? updated : p))
                      );
                    }
                  });
                  onToast('Updated chant and saved offline photo text', 'success');
                } else {
                  setTitle('Custom Chant');
                  setSubtitle('Custom pasted verse');
                  setPronunciationModel(detectPronunciationFromText(updatedText));
                  onToast('Updated Vedic Guru verses', 'success');
                }
              }}
              className="rounded-lg bg-saffron px-4 py-2 text-xs font-semibold text-white hover:bg-saffron-hover"
            >
              Apply Text
            </button>
          </div>
        </div>
      )}

      <div className="space-y-5 rounded-2xl border border-line bg-surface p-5 shadow-sm sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="inline-flex w-full rounded-xl border border-line bg-subtle p-1 sm:w-auto">
            {(
              [
                { id: 'word', label: 'Word2Word' },
                { id: 'line', label: 'Line2Line' },
                { id: 'recitation', label: 'Recitation' },
              ] as Array<{ id: VedicMode; label: string }>
            ).map((tab) => {
              const active = mode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => handleModeChange(tab.id)}
                  className={`flex-1 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors sm:flex-initial sm:text-sm ${
                    active ? 'bg-saffron text-white shadow-sm' : 'text-muted hover:text-ink'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-pressed={svaraToneOn}
              onClick={() => setSvaraToneOn((p) => !p)}
              className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors ${
                svaraToneOn
                  ? 'border-[var(--accent-saffron)] bg-saffron-soft text-saffron'
                  : 'border-line bg-surface text-muted hover:text-ink'
              }`}
            >
              {svaraToneOn ? (
                <Volume2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <VolumeX className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span>{svaraToneOn ? 'Svara Tone On' : 'Svara Tone Off'}</span>
            </button>

            <div className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-surface px-2 text-xs font-medium text-ink">
              <button
                type="button"
                aria-label="Decrease text size"
                onClick={() => setFontSize((s) => Math.max(18, s - 2))}
                className="rounded p-1 hover:bg-subtle"
              >
                <Minus className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <span className="select-none text-muted">Size</span>
              <button
                type="button"
                aria-label="Increase text size"
                onClick={() => setFontSize((s) => Math.min(44, s + 2))}
                className="rounded p-1 hover:bg-subtle"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>

        <p className="text-sm text-muted">{modeDescription}</p>

        <div className="space-y-2.5 border-y border-line py-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-ink">Repeat Loops</span>
            <label className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 text-xs font-medium text-muted">
              <span>Speed</span>
              <select
                aria-label="Chanting speed"
                value={rate}
                onChange={(e) => setRate(Number(e.target.value))}
                className="font-mono-tabular bg-transparent font-semibold text-ink focus:outline-none"
              >
                {[0.75, 0.85, 0.95, 1.0, 1.15, 1.3].map((r) => (
                  <option key={r} value={r}>
                    {r}×
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div
            role="group"
            aria-label="Repeat loops selector"
            className="flex flex-wrap items-center gap-1.5"
          >
            {REPEAT_LOOP_OPTIONS.map((count) => {
              const selected = rounds === count;
              return (
                <button
                  key={count}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => handleSelectRounds(count)}
                  className={`font-mono-tabular min-w-[48px] rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                    selected
                      ? 'border-[var(--accent-saffron)] bg-saffron text-white shadow-sm'
                      : 'border-line bg-subtle/60 text-ink hover:bg-subtle'
                  }`}
                >
                  {count}×
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-3 rounded-xl border border-line bg-subtle/50 p-3.5 sm:p-4">
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-xs font-semibold text-ink">Voice Pronunciation Model</h2>
              <p className="text-[11px] text-muted">{activePronunciationConfig.description}</p>
            </div>
            <div className="inline-flex rounded-lg border border-line bg-surface p-0.5">
              {(
                [
                  { id: 'telugu', label: 'Telugu Pronunciation' },
                  { id: 'sanskrit', label: 'Sanskrit' },
                ] as Array<{ id: PronunciationModel; label: string }>
              ).map((item) => {
                const active = pronunciationModel === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setPronunciationModel(item.id);
                      setStatusMessage(`Pronunciation: ${PRONUNCIATION_MODELS[item.id].label}`);
                    }}
                    className={`whitespace-nowrap rounded-md px-2.5 py-1.5 text-[11px] font-semibold transition-colors sm:text-xs ${
                      active ? 'bg-saffron text-white' : 'text-muted hover:text-ink'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Voice engine"
              className="inline-flex h-9 rounded-lg border border-line bg-surface p-0.5"
            >
              <button
                type="button"
                aria-pressed={engineMode === 'gemini'}
                onClick={() => setEngineMode('gemini')}
                className={`rounded-md px-2.5 text-xs font-semibold transition-colors ${
                  engineMode === 'gemini' ? 'bg-saffron-soft text-saffron' : 'text-muted hover:text-ink'
                }`}
              >
                Studio Voice
              </button>
              <button
                type="button"
                aria-pressed={engineMode === 'browser'}
                onClick={() => setEngineMode('browser')}
                className={`rounded-md px-2.5 text-xs font-semibold transition-colors ${
                  engineMode === 'browser' ? 'bg-saffron-soft text-saffron' : 'text-muted hover:text-ink'
                }`}
              >
                Device Voice
              </button>
            </div>

            {engineMode === 'gemini' ? (
              <label className="inline-flex h-9 min-w-[200px] flex-1 items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 text-xs font-medium text-muted">
                <span className="shrink-0">Guru Voice</span>
                <select
                  aria-label="Guru Voice Character"
                  value={voice}
                  onChange={(e) => setVoice(e.target.value as GuruVoiceId)}
                  className="w-full min-w-0 bg-transparent font-semibold text-ink focus:outline-none"
                >
                  {GURU_VOICES.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.label}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <label className="inline-flex h-9 min-w-[200px] flex-1 items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 text-xs font-medium text-muted">
                <span className="shrink-0">Offline Voice</span>
                <select
                  aria-label="Device speech voice"
                  value={browserVoiceURI}
                  onChange={(e) => setBrowserVoiceURI(e.target.value)}
                  className="w-full min-w-0 bg-transparent font-semibold text-ink focus:outline-none"
                >
                  <option value="">Auto ({activePronunciationConfig.shortLabel})</option>
                  {uniqueBrowserVoices.map((v) => (
                    <option key={v.key} value={v.voiceURI}>
                      {v.label}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <button
              type="button"
              onClick={() => void handleTestVoice()}
              className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors ${
                testingVoice
                  ? 'border-[var(--accent-saffron)] bg-saffron text-white'
                  : 'border-[var(--accent-saffron)] bg-surface text-saffron hover:bg-saffron-soft'
              }`}
            >
              {testingVoice ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  <span>Stop Test</span>
                </>
              ) : (
                <>
                  <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Test Voice</span>
                </>
              )}
            </button>
          </div>

          {engineMode === 'gemini' && (
            <p className="text-[11px] text-muted">
              {activeVoiceInfo.label}: {activeVoiceInfo.description}
            </p>
          )}
        </div>

        <div className="space-y-4 rounded-xl border border-line bg-subtle/60 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold text-ink sm:text-sm">
              {activeStep ? activeStep.statusLabel : 'No verses loaded'}
            </p>
            <span className="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-2.5 py-1 text-xs font-semibold text-ink">
              <span aria-hidden="true">{activeSvaraInfo.symbol}</span>
              <span>{activeSvaraInfo.label}</span>
            </span>
          </div>

          <p aria-live="polite" className="min-h-[18px] text-xs font-medium text-saffron">
            {voiceStatus === 'loading'
              ? statusMessage || 'Loading voice...'
              : voiceStatus === 'speaking'
              ? `Speaking (${statusMessage || voice})`
              : statusMessage}
          </p>

          <p
            className={`min-h-[64px] break-words leading-relaxed text-saffron ${
              scriptLanguage === 'hi-IN' ? 'font-devanagari' : 'font-telugu'
            }`}
            style={{ fontSize: `${fontSize}px` }}
          >
            {activeStep
              ? activeStep.displayText
              : 'Load a preset, upload a photo, or paste text to begin chanting.'}
          </p>

          <div className="flex items-center gap-3">
            <div className="h-2 flex-1 overflow-hidden rounded-full bg-line">
              <div
                className="h-full rounded-full bg-saffron transition-[width] duration-200"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <span className="font-mono-tabular shrink-0 text-xs font-medium text-muted">
              {totalSteps > 0 ? stepIndex + 1 : 0} / {totalSteps}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              disabled={totalSteps === 0 || stepIndex === 0}
              onClick={() => handleStep(-1)}
              aria-label="Previous line or word"
              className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-line bg-surface text-ink transition-colors hover:bg-subtle disabled:opacity-40"
            >
              <ChevronLeft className="h-5 w-5" aria-hidden="true" />
            </button>

            <button
              type="button"
              disabled={totalSteps === 0}
              onClick={handleTogglePlay}
              className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-saffron px-5 text-sm font-semibold text-white transition-colors hover:bg-saffron-hover disabled:opacity-45 sm:flex-initial"
            >
              {isPlaying ? (
                <>
                  <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
                  <span>Pause Guru</span>
                </>
              ) : (
                <>
                  <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                  <span>Play Guru</span>
                </>
              )}
            </button>

            <button
              type="button"
              disabled={totalSteps === 0 || stepIndex >= totalSteps - 1}
              onClick={() => handleStep(1)}
              aria-label="Next line or word"
              className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-line bg-surface text-ink transition-colors hover:bg-subtle disabled:opacity-40"
            >
              <ChevronRight className="h-5 w-5" aria-hidden="true" />
            </button>

            <button
              type="button"
              disabled={!isPlaying && !testingVoice && voiceStatus === 'idle'}
              onClick={stopPlayback}
              className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl border border-line bg-surface px-4 text-sm font-semibold text-ink transition-colors hover:bg-subtle disabled:opacity-45"
            >
              <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
              <span>Stop</span>
            </button>

            <button
              type="button"
              onClick={handleReset}
              className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl border border-line bg-surface px-4 text-sm font-semibold text-ink transition-colors hover:bg-subtle"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              <span>Reset</span>
            </button>
          </div>
        </div>

        <div className="space-y-1.5 border-t border-line pt-4 text-xs sm:text-sm">
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1.5">
            <span className="font-semibold text-ink">Svara Guide:</span>
            <span className="text-saffron">
              <strong>↑ Svarita</strong> <span className="text-muted">(Raised pitch (mark above))</span>
            </span>
            <span className="text-sky-700 dark:text-sky-400">
              <strong>↓ Anudātta</strong> <span className="text-muted">(Lower pitch (underline below))</span>
            </span>
            <span className="text-rose-700 dark:text-rose-400">
              <strong>⇑ Dīrgha Svarita</strong> <span className="text-muted">(Extended high tone (double mark))</span>
            </span>
            <span className="text-ink">
              <strong>— Udātta</strong> <span className="text-muted">(Base neutral tone)</span>
            </span>
          </div>
        </div>
      </div>

      <div className="rounded-2xl border border-line bg-surface p-4 shadow-sm sm:p-5">
        <div className="flex flex-col gap-2.5 border-b border-line pb-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-semibold text-ink">{title}</h2>
            <p className="text-xs text-muted">
              {lines.length} lines · Tap any word to display &amp; loop it
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-0.5 inline-flex items-center gap-1 text-xs font-semibold text-ink">
              <Repeat className="h-3.5 w-3.5 text-saffron" aria-hidden="true" />
              Word Loop:
            </span>
            {WORD_LOOP_COUNTS.map((cnt) => {
              const selected = wordLoopTarget === cnt;
              return (
                <button
                  key={cnt}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => {
                    setWordLoopTarget(cnt);
                    wordLoopTargetRef.current = cnt;
                    setStatusMessage(`Word repeat loop set to ${cnt}×`);
                  }}
                  className={`font-mono-tabular min-w-[44px] rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors ${
                    selected
                      ? 'border-[var(--accent-saffron)] bg-saffron text-white shadow-sm'
                      : 'border-line bg-subtle/60 text-ink hover:bg-subtle'
                  }`}
                >
                  {cnt}×
                </button>
              );
            })}
          </div>
        </div>

        {/* Focused Word Display Banner when a word is tapped */}
        {activeWordLoop && (
          <div className="mt-3 flex flex-col gap-2.5 rounded-xl border border-[var(--accent-saffron)] bg-saffron-soft/60 p-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">
                Selected Word · Line {activeWordLoop.lineIndex + 1}, Word {activeWordLoop.wordIndex + 1}
              </p>
              <p
                className={`${
                  scriptLanguage === 'hi-IN' ? 'font-devanagari' : 'font-telugu'
                } mt-0.5 break-words text-2xl font-bold text-saffron sm:text-3xl`}
              >
                {activeWordLoop.text}
              </p>
              <p className="font-mono-tabular mt-1 text-xs font-medium text-ink">
                Repeat: {activeWordLoop.repeat} / {activeWordLoop.target}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {activeWordLoop.running ? (
                <button
                  type="button"
                  onClick={stopPlayback}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-saffron px-4 py-2 text-xs font-semibold text-white hover:bg-saffron-hover"
                >
                  <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                  Stop Word
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    const line = lines[activeWordLoop.lineIndex];
                    const word = line?.words[activeWordLoop.wordIndex];
                    if (word) {
                      void playSingleWordLoop(activeWordLoop.lineIndex, activeWordLoop.wordIndex, word);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-saffron px-4 py-2 text-xs font-semibold text-white hover:bg-saffron-hover"
                >
                  <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                  Play {wordLoopTarget}×
                </button>
              )}
            </div>
          </div>
        )}

        <div className="mt-2 divide-y divide-line">
          {lines.map((line, idx) => {
            const isActiveLine = activeStep?.lineIndex === idx;
            return (
              <div
                key={line.id}
                className={`flex flex-col gap-2 px-2 py-2.5 sm:flex-row sm:items-start sm:gap-3 ${
                  isActiveLine ? 'rounded-lg bg-saffron-soft/45' : ''
                }`}
              >
                <div className="flex shrink-0 items-center gap-2 pt-0.5 sm:w-20">
                  <span className="font-mono-tabular w-5 text-xs text-muted">{idx + 1}.</span>
                  <button
                    type="button"
                    onClick={() => {
                      const safeIdx = findStepIndexForLine(
                        singleRound,
                        rounds,
                        activeStep?.round ?? 1,
                        idx
                      );
                      setStepIndex(safeIdx);
                      if (isPlaying) void runSequenceFrom(safeIdx);
                    }}
                    title={`Jump to line ${idx + 1}`}
                    className="inline-flex items-center gap-1 rounded-lg border border-line bg-subtle px-2 py-1 text-[11px] font-semibold text-ink transition-colors hover:border-[var(--accent-saffron)] hover:text-saffron"
                  >
                    <Volume2 className="h-3 w-3 text-saffron" aria-hidden="true" />
                    <span>Line</span>
                  </button>
                </div>
                <div className="flex flex-1 flex-wrap gap-1.5">
                  {line.words.map((word, wIdx) => {
                    const isWordSelected =
                      activeWordLoop?.lineIndex === idx &&
                      activeWordLoop?.wordIndex === wIdx;
                    const isWordRunning = isWordSelected && activeWordLoop?.running;
                    return (
                      <button
                        key={word.id}
                        type="button"
                        onClick={() => void playSingleWordLoop(idx, wIdx, word)}
                        className={`${
                          scriptLanguage === 'hi-IN' ? 'font-devanagari' : 'font-telugu'
                        } rounded-lg border px-2.5 py-1 text-base leading-relaxed transition-all ${
                          isWordRunning
                            ? 'border-[var(--accent-saffron)] bg-saffron font-semibold text-white shadow-sm'
                            : isWordSelected
                            ? 'border-[var(--accent-saffron)] bg-saffron-soft font-semibold text-saffron'
                            : 'border-line bg-subtle/50 text-ink hover:border-[var(--accent-saffron)] hover:bg-saffron-soft/70 hover:text-saffron'
                        }`}
                      >
                        {word.text}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <VedicSavedPhotosPanel
        photos={savedPhotos}
        activePhotoId={activePhotoId}
        onLoadPhoto={handleLoadSavedPhoto}
        onDeletePhoto={(id) => void handleDeleteSavedPhoto(id)}
      />
    </section>
  );
}
