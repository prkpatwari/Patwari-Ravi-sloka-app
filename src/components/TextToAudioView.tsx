import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  ChevronsLeft,
  ChevronsRight,
  Download,
  Edit3,
  FileUp,
  Loader2,
  Pause,
  Play,
  Square,
  Trash2,
  Volume2,
} from 'lucide-react';
import { saveAudioToDownloads } from '../services/deviceFileSave';
import type { SlokaCategory, ToastNotice } from '../types/sloka';
import { formatFileSize } from '../utils/audioUtils';
import {
  encodePcm16MonoWav,
  pickSingleTeluguVoice,
  prepareTextForTeluguSpeech,
  sanitizeAudioDownloadName,
  splitForGoogleTts,
  splitTextIntoSentences,
} from '../utils/textToAudioUtils';

interface TextToAudioViewProps {
  availableCategories: string[];
  stopSignal: number;
  onBeforePlay: () => void;
  onSaveToLibrary: (input: {
    file: File;
    title: string;
    category: SlokaCategory;
    text: string;
    language: 'te-IN' | 'hi-IN' | 'en-IN';
  }) => Promise<boolean>;
  onToast: (message: string, tone?: ToastNotice['tone']) => void;
}

type ReaderStatus = 'ready' | 'loading' | 'reading' | 'paused' | 'completed';

const TELUGU_LANG = 'te-IN' as const;
const PREFS_KEY = 'patwari-ravi-telugu-reader-v1';

interface ReaderPrefs {
  rate: number;
  pitch: number;
  text: string;
  fileName: string;
}

function loadPrefs(): ReaderPrefs {
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (!raw) return { rate: 1.0, pitch: 1.0, text: '', fileName: '' };
    const parsed = JSON.parse(raw) as Partial<ReaderPrefs>;
    return {
      rate:
        typeof parsed.rate === 'number'
          ? Math.min(2.0, Math.max(0.5, Number(parsed.rate.toFixed(1))))
          : 1.0,
      pitch:
        typeof parsed.pitch === 'number'
          ? Math.min(2.0, Math.max(0.5, Number(parsed.pitch.toFixed(1))))
          : 1.0,
      text: typeof parsed.text === 'string' ? parsed.text : '',
      fileName: typeof parsed.fileName === 'string' ? parsed.fileName : '',
    };
  } catch {
    return { rate: 1.0, pitch: 1.0, text: '', fileName: '' };
  }
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error('Could not read PDF file.'));
    reader.readAsDataURL(file);
  });
}

function createAudioContextForDecode(preferredRate = 24000): AudioContext {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    throw new Error('This browser does not support WAV audio conversion.');
  }
  try {
    return new AudioCtx({ sampleRate: preferredRate });
  } catch {
    return new AudioCtx();
  }
}

function mixAudioBufferToMono(buffer: AudioBuffer): Float32Array {
  if (buffer.numberOfChannels <= 1) {
    return new Float32Array(buffer.getChannelData(0));
  }
  const len = buffer.length;
  const mono = new Float32Array(len);
  const count = buffer.numberOfChannels;
  for (let ch = 0; ch < count; ch++) {
    const channel = buffer.getChannelData(ch);
    for (let i = 0; i < len; i++) {
      mono[i] += channel[i] / count;
    }
  }
  return mono;
}

export function TextToAudioView({
  stopSignal,
  onBeforePlay,
  onToast,
}: TextToAudioViewProps) {
  const initial = useMemo(() => loadPrefs(), []);

  const [text, setText] = useState(initial.text);
  const [draftText, setDraftText] = useState(initial.text);
  const [fileName, setFileName] = useState(initial.fileName);
  const [showEditor, setShowEditor] = useState(!initial.text.trim());
  const [readingFile, setReadingFile] = useState(false);
  const [exportingWav, setExportingWav] = useState(false);
  const [exportProgress, setExportProgress] = useState('');

  const [currentIndex, setCurrentIndex] = useState(0);
  const [status, setStatus] = useState<ReaderStatus>('ready');
  const [rate, setRate] = useState(initial.rate);
  const [pitch, setPitch] = useState(initial.pitch);
  const [localTeluguVoice, setLocalTeluguVoice] = useState<SpeechSynthesisVoice | null>(null);
  const [voicesChecked, setVoicesChecked] = useState(false);
  const [usingServerTelugu, setUsingServerTelugu] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const sentenceRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlCacheRef = useRef<Map<string, string>>(new Map());
  const pendingFetchRef = useRef<Map<string, Promise<string>>>(new Map());
  const runIdRef = useRef(0);
  const isReadingRef = useRef(false);
  const rateRef = useRef(rate);
  const pitchRef = useRef(pitch);
  const localVoiceRef = useRef<SpeechSynthesisVoice | null>(null);
  const exportAbortRef = useRef<AbortController | null>(null);

  rateRef.current = rate;
  pitchRef.current = pitch;
  localVoiceRef.current = localTeluguVoice;

  const sentences = useMemo(() => splitTextIntoSentences(text), [text]);
  const sentencesRef = useRef(sentences);
  sentencesRef.current = sentences;

  // Ensure a single reusable <audio> element exists (important for mobile autoplay unlock)
  const ensureAudioElement = useCallback((): HTMLAudioElement => {
    if (!audioElRef.current) {
      const el = new Audio();
      el.preload = 'auto';
      el.setAttribute('playsinline', 'true');
      audioElRef.current = el;
    }
    return audioElRef.current;
  }, []);

  // Persist user text, speed & pitch locally
  useEffect(() => {
    try {
      const payload: ReaderPrefs = { rate, pitch, text, fileName };
      window.localStorage.setItem(PREFS_KEY, JSON.stringify(payload));
    } catch {
      // ignore storage quota errors
    }
  }, [rate, pitch, text, fileName]);

  // Discover the single local Telugu (te-IN) browser voice
  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      setVoicesChecked(true);
      return;
    }
    const syncVoice = () => {
      try {
        const voices = window.speechSynthesis.getVoices();
        const picked = pickSingleTeluguVoice(voices);
        setLocalTeluguVoice(picked);
        if (voices.length > 0) setVoicesChecked(true);
      } catch {
        setVoicesChecked(true);
      }
    };
    syncVoice();
    window.speechSynthesis.addEventListener?.('voiceschanged', syncVoice);
    const timer = window.setTimeout(() => setVoicesChecked(true), 1000);
    return () => {
      window.clearTimeout(timer);
      window.speechSynthesis.removeEventListener?.('voiceschanged', syncVoice);
    };
  }, []);

  const stopActiveAudio = useCallback(() => {
    runIdRef.current += 1;
    isReadingRef.current = false;

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
    if (audioElRef.current) {
      audioElRef.current.onended = null;
      audioElRef.current.onerror = null;
      audioElRef.current.pause();
      try {
        audioElRef.current.currentTime = 0;
      } catch {
        // ignore
      }
    }
  }, []);

  const handleStop = useCallback(() => {
    stopActiveAudio();
    setCurrentIndex(0);
    setStatus('ready');
    setUsingServerTelugu(false);
  }, [stopActiveAudio]);

  const handlePause = useCallback(() => {
    stopActiveAudio();
    setStatus('paused');
  }, [stopActiveAudio]);

  // Respect global single-voice coordination across tabs
  useEffect(() => {
    if (stopSignal > 0 && isReadingRef.current) {
      stopActiveAudio();
      setStatus('paused');
    }
  }, [stopSignal, stopActiveAudio]);

  // Cleanup on unmount
  useEffect(() => {
    const urlCache = audioUrlCacheRef.current;
    return () => {
      stopActiveAudio();
      exportAbortRef.current?.abort();
      urlCache.forEach((url) => URL.revokeObjectURL(url));
      urlCache.clear();
    };
  }, [stopActiveAudio]);

  // Clamp currentIndex whenever sentence count changes
  useEffect(() => {
    if (sentences.length === 0) {
      setCurrentIndex(0);
    } else if (currentIndex >= sentences.length) {
      setCurrentIndex(sentences.length - 1);
    }
  }, [sentences.length, currentIndex]);

  // Keep active sentence scrolled comfortably into view
  useEffect(() => {
    const el = sentenceRefs.current[currentIndex];
    if (el && (status === 'reading' || status === 'paused')) {
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [currentIndex, status]);

  // Live playbackRate update if using server Telugu MP3 audio
  useEffect(() => {
    if (audioElRef.current) {
      audioElRef.current.playbackRate = Math.min(2.0, Math.max(0.5, rate));
    }
  }, [rate]);

  const fetchServerTeluguUrl = useCallback(async (speechText: string): Promise<string> => {
    const cleaned = prepareTextForTeluguSpeech(speechText);
    if (!cleaned) throw new Error('Empty sentence.');

    const cached = audioUrlCacheRef.current.get(cleaned);
    if (cached) return cached;

    const inflight = pendingFetchRef.current.get(cleaned);
    if (inflight) return inflight;

    const promise = (async () => {
      const res = await fetch('/api/tts/telugu', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: cleaned }),
      });
      if (!res.ok) {
        let msg = `Telugu voice unavailable (${res.status})`;
        try {
          const j = (await res.json()) as { error?: string };
          if (j?.error) msg = j.error;
        } catch {
          // ignore
        }
        throw new Error(msg);
      }
      const blob = await res.blob();
      if (!blob || blob.size === 0) {
        throw new Error('Telugu voice returned empty audio.');
      }
      // Guarantee clean audio/mpeg MIME type for all mobile browsers
      const mp3Blob =
        blob.type === 'audio/mpeg' ? blob : new Blob([blob], { type: 'audio/mpeg' });
      const objectUrl = URL.createObjectURL(mp3Blob);

      if (audioUrlCacheRef.current.size >= 100) {
        const oldest = audioUrlCacheRef.current.keys().next().value;
        if (oldest) {
          const oldUrl = audioUrlCacheRef.current.get(oldest);
          if (oldUrl) URL.revokeObjectURL(oldUrl);
          audioUrlCacheRef.current.delete(oldest);
        }
      }
      audioUrlCacheRef.current.set(cleaned, objectUrl);
      return objectUrl;
    })();

    pendingFetchRef.current.set(cleaned, promise);
    try {
      return await promise;
    } finally {
      pendingFetchRef.current.delete(cleaned);
    }
  }, []);

  const speakSentenceViaBrowser = (
    sentenceText: string,
    voice: SpeechSynthesisVoice | null,
    runId: number
  ): Promise<'completed' | 'cancelled'> =>
    new Promise((resolve, reject) => {
      if (runId !== runIdRef.current || !isReadingRef.current) {
        resolve('cancelled');
        return;
      }
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        reject(new Error('Web Speech API unavailable.'));
        return;
      }
      window.speechSynthesis.cancel();
      const cleaned = prepareTextForTeluguSpeech(sentenceText);
      const utterance = new SpeechSynthesisUtterance(cleaned);
      if (voice) {
        utterance.voice = voice;
        utterance.lang = voice.lang || TELUGU_LANG;
      } else {
        utterance.lang = TELUGU_LANG;
      }
      utterance.rate = Math.min(2.0, Math.max(0.5, rateRef.current));
      utterance.pitch = Math.min(2.0, Math.max(0.5, pitchRef.current));

      utterance.onend = () => {
        resolve(runId === runIdRef.current ? 'completed' : 'cancelled');
      };
      utterance.onerror = (ev) => {
        if (runId !== runIdRef.current || ev.error === 'canceled' || ev.error === 'interrupted') {
          resolve('cancelled');
        } else {
          reject(new Error(ev.error || 'Speech error'));
        }
      };

      window.speechSynthesis.speak(utterance);
    });

  const playSentenceViaServerTelugu = useCallback(
    async (sentenceText: string, runId: number): Promise<'completed' | 'cancelled'> => {
      if (runId !== runIdRef.current || !isReadingRef.current) return 'cancelled';

      const objectUrl = await fetchServerTeluguUrl(sentenceText);
      if (runId !== runIdRef.current || !isReadingRef.current) return 'cancelled';

      const el = ensureAudioElement();
      return new Promise((resolve, reject) => {
        el.onended = () => {
          el.onended = null;
          el.onerror = null;
          resolve(runId === runIdRef.current ? 'completed' : 'cancelled');
        };
        el.onerror = () => {
          el.onended = null;
          el.onerror = null;
          if (runId !== runIdRef.current) resolve('cancelled');
          else reject(new Error('Browser could not decode Telugu MP3 audio.'));
        };
        el.src = objectUrl;
        el.playbackRate = Math.min(2.0, Math.max(0.5, rateRef.current));
        void el.play().catch((err) => {
          if (runId !== runIdRef.current) resolve('cancelled');
          else reject(err instanceof Error ? err : new Error('Tap Play again to start audio.'));
        });
      });
    },
    [ensureAudioElement, fetchServerTeluguUrl]
  );

  const readFromIndex = useCallback(
    async (startIndex: number) => {
      const list = sentencesRef.current;
      if (list.length === 0) {
        onToast('Upload a TXT/PDF file or paste Telugu text first.', 'warning');
        return;
      }

      // Create/touch audio element synchronously inside user tap gesture for mobile autoplay
      ensureAudioElement();
      onBeforePlay();
      stopActiveAudio();

      const runId = ++runIdRef.current;
      isReadingRef.current = true;
      setStatus('reading');

      let idx = Math.max(0, Math.min(list.length - 1, startIndex));

      while (runId === runIdRef.current && isReadingRef.current) {
        const liveList = sentencesRef.current;
        if (idx >= liveList.length) break;

        setCurrentIndex(idx);
        const sentenceText = liveList[idx];

        // Prefetch next sentence in the background for gapless Telugu reading
        const nextText = liveList[idx + 1];
        if (!localVoiceRef.current && nextText) {
          void fetchServerTeluguUrl(nextText).catch(() => {});
        }

        try {
          const browserVoice = localVoiceRef.current;
          let outcome: 'completed' | 'cancelled' = 'cancelled';

          if (browserVoice) {
            setUsingServerTelugu(false);
            try {
              outcome = await speakSentenceViaBrowser(sentenceText, browserVoice, runId);
            } catch {
              if (runId !== runIdRef.current || !isReadingRef.current) return;
              setUsingServerTelugu(true);
              outcome = await playSentenceViaServerTelugu(sentenceText, runId);
            }
          } else {
            // Fast single Telugu MP3 voice (never hangs, zero C2PA metadata)
            setUsingServerTelugu(true);
            try {
              outcome = await playSentenceViaServerTelugu(sentenceText, runId);
            } catch {
              // Secondary fallback: browser Web Speech API requesting te-IN directly
              if (runId !== runIdRef.current || !isReadingRef.current) return;
              setUsingServerTelugu(false);
              outcome = await speakSentenceViaBrowser(sentenceText, null, runId);
            }
          }

          if (outcome === 'cancelled' || runId !== runIdRef.current || !isReadingRef.current) {
            return;
          }
        } catch (err) {
          if (runId !== runIdRef.current) return;
          isReadingRef.current = false;
          setStatus('paused');
          const msg =
            err instanceof Error
              ? err.message
              : 'Unable to play Telugu voice audio. Tap Play to try again.';
          onToast(msg, 'error');
          return;
        }

        idx += 1;
      }

      if (runId === runIdRef.current) {
        isReadingRef.current = false;
        setStatus('completed');
        onToast('Finished reading all sentences.', 'success');
      }
    },
    [ensureAudioElement, onBeforePlay, stopActiveAudio, fetchServerTeluguUrl, playSentenceViaServerTelugu, onToast]
  );

  const handleTogglePlay = () => {
    if (status === 'reading') {
      handlePause();
      return;
    }
    const startAt = status === 'completed' ? 0 : currentIndex;
    void readFromIndex(startAt);
  };

  const handleStep = (delta: -1 | 1) => {
    if (sentences.length === 0) return;
    const next = Math.max(0, Math.min(sentences.length - 1, currentIndex + delta));
    setCurrentIndex(next);
    if (status === 'reading') {
      void readFromIndex(next);
    }
  };

  const handleJumpToSentence = (idx: number) => {
    setCurrentIndex(idx);
    void readFromIndex(idx);
  };

  const handleFileUpload = async (file: File) => {
    const lower = file.name.toLowerCase();
    const isPdf = file.type === 'application/pdf' || lower.endsWith('.pdf');
    const isText =
      file.type.startsWith('text/') ||
      lower.endsWith('.txt') ||
      lower.endsWith('.md') ||
      lower.endsWith('.csv');

    if (!isPdf && !isText) {
      onToast('Please choose a .txt, .md, .csv, or .pdf file.', 'warning');
      return;
    }

    stopActiveAudio();
    setReadingFile(true);
    setStatus('loading');

    try {
      let extracted = '';
      if (isPdf) {
        const pdfjs = await import('pdfjs-dist');
        const workerUrl = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url);
        pdfjs.GlobalWorkerOptions.workerSrc = workerUrl.toString();
        const data = new Uint8Array(await file.arrayBuffer());
        const pdf = await pdfjs.getDocument({ data }).promise;

        const maxPages = Math.min(pdf.numPages, 40);
        const pageTexts: string[] = [];
        for (let p = 1; p <= maxPages; p++) {
          const page = await pdf.getPage(p);
          const content = await page.getTextContent();
          const joined = content.items
            .map((item) => ('str' in item ? item.str : ''))
            .join(' ')
            .replace(/\s+/g, ' ')
            .trim();
          if (joined) pageTexts.push(joined);
        }
        extracted = pageTexts.join('\n\n').trim();

        // Scanned PDF fallback
        if (!extracted) {
          const base64 = await fileToBase64(file);
          const res = await fetch('/api/text-to-audio/extract-pdf', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ fileBase64: base64, fileName: file.name }),
          });
          const payload = (await res.json()) as { text?: string; error?: string };
          if (!res.ok || !payload.text) {
            throw new Error(payload.error || 'No readable text found inside this PDF.');
          }
          extracted = payload.text.trim();
        }
      } else {
        extracted = (await file.text()).trim();
      }

      if (!extracted) {
        throw new Error('This file appears to be empty.');
      }

      setText(extracted);
      setDraftText(extracted);
      setFileName(file.name);
      setCurrentIndex(0);
      setShowEditor(false);
      setStatus('ready');
      onToast(`Loaded "${file.name}"`, 'success');
    } catch (err) {
      setStatus('ready');
      onToast(err instanceof Error ? err.message : 'Unable to read file.', 'error');
    } finally {
      setReadingFile(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleExportWav = async (explicitText?: string) => {
    const sourceText = (explicitText ?? (showEditor ? draftText : text)).trim();
    if (!sourceText) {
      onToast('Paste Telugu text or upload a TXT / PDF file first.', 'warning');
      return;
    }
    const chunks = splitForGoogleTts(sourceText, 170);
    if (chunks.length === 0) {
      onToast('No speakable Telugu text found to convert.', 'warning');
      return;
    }

    // Keep editor/reader in sync when user clicks Download WAV right after pasting
    if (showEditor && sourceText !== text) {
      stopActiveAudio();
      setText(sourceText);
      setCurrentIndex(0);
      setStatus('ready');
    }

    setExportingWav(true);
    setExportProgress(`0 / ${chunks.length}`);
    const controller = new AbortController();
    exportAbortRef.current = controller;

    let audioCtx: AudioContext | null = null;
    try {
      audioCtx = createAudioContextForDecode(24000);
      const mp3Buffers: ArrayBuffer[] = new Array(chunks.length);
      let completed = 0;

      // Fetch clean single-stream chunks with small concurrency for speed and iOS/Safari decode reliability
      const concurrency = Math.min(3, chunks.length);
      let nextIdx = 0;
      const worker = async () => {
        while (nextIdx < chunks.length) {
          const idx = nextIdx++;
          const res = await fetch('/api/tts/telugu', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text: chunks[idx] }),
            signal: controller.signal,
          });
          if (!res.ok) {
            let errMsg = `Audio export failed (${res.status})`;
            try {
              const j = (await res.json()) as { error?: string };
              if (j?.error) errMsg = j.error;
            } catch {
              // ignore
            }
            throw new Error(errMsg);
          }
          mp3Buffers[idx] = await res.arrayBuffer();
          completed += 1;
          setExportProgress(`${completed} / ${chunks.length}`);
        }
      };

      await Promise.all(Array.from({ length: concurrency }, () => worker()));

      const segments: Array<{ samples: Float32Array; sampleRate: number }> = [];
      for (const buf of mp3Buffers) {
        const decoded = await audioCtx.decodeAudioData(buf.slice(0));
        segments.push({
          samples: mixAudioBufferToMono(decoded),
          sampleRate: decoded.sampleRate,
        });
      }

      const wavBytes = encodePcm16MonoWav(segments, 24000, 220);
      const blob = new Blob([wavBytes.buffer as ArrayBuffer], { type: 'audio/wav' });
      const outName = sanitizeAudioDownloadName(fileName || 'telugu-voice');
      const dl = await saveAudioToDownloads(blob, outName);
      onToast(`${dl.message} (${formatFileSize(blob.size)})`, dl.status === 'cancelled' ? 'info' : 'success');
    } catch (err) {
      if (!controller.signal.aborted) {
        onToast(
          err instanceof Error ? err.message : 'Unable to convert Telugu text to WAV audio.',
          'error'
        );
      }
    } finally {
      if (audioCtx) {
        void audioCtx.close().catch(() => {});
      }
      exportAbortRef.current = null;
      setExportingWav(false);
      setExportProgress('');
    }
  };

  const handleClear = () => {
    handleStop();
    setText('');
    setDraftText('');
    setFileName('');
    setShowEditor(true);
  };

  const totalSentences = sentences.length;
  const completedPct =
    totalSentences === 0
      ? 0
      : status === 'completed'
      ? 100
      : Math.round((currentIndex / totalSentences) * 100);

  const statusBadgeLabel =
    status === 'loading'
      ? 'Loading...'
      : status === 'reading'
      ? 'Reading'
      : status === 'paused'
      ? 'Paused'
      : status === 'completed'
      ? 'Done'
      : 'Ready';

  const activeSourceText = (showEditor ? draftText : text).trim();
  const voiceDisplayLabel = !voicesChecked
    ? 'Loading Telugu voice...'
    : localTeluguVoice && !usingServerTelugu
    ? `${localTeluguVoice.name} (te-IN)`
    : 'Telugu (te-IN) · Single Voice';

  return (
    <section
      aria-label="Telugu Reader"
      data-testid="telugu-reader-view"
      className="mx-auto max-w-xl space-y-4"
    >
      {/* Main Reader Card */}
      <div className="overflow-hidden rounded-2xl border border-line bg-surface shadow-sm">
        {/* Card Header: Icon + Telugu Reader | తెలుగు రీడర్ + Status Pill */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3.5 sm:px-5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-saffron text-white shadow-sm dark:text-[#1C140C]">
              <BookOpen className="h-5 w-5" aria-hidden="true" />
            </span>
            <h1 className="font-telugu truncate text-base font-bold text-ink sm:text-lg">
              <span>Telugu Reader</span>
              <span className="mx-1.5 font-normal text-muted">|</span>
              <span className="text-saffron">తెలుగు రీడర్</span>
            </h1>
          </div>

          <span
            data-testid="reader-status-badge"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-line bg-subtle px-2.5 py-1 text-xs font-medium text-ink"
          >
            <span
              className={`h-2 w-2 rounded-full ${
                status === 'reading'
                  ? 'animate-pulse bg-saffron'
                  : status === 'completed'
                  ? 'bg-emerald-500'
                  : 'bg-muted'
              }`}
              aria-hidden="true"
            />
            {statusBadgeLabel}
          </span>
        </div>

        {/* Compact File Upload / Edit / Export Row */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-subtle/50 px-4 py-2.5 sm:px-5">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={readingFile}
              onClick={() => fileInputRef.current?.click()}
              data-testid="tta-upload-btn"
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--accent-saffron)] bg-saffron-soft px-3 py-1.5 text-xs font-semibold text-saffron transition-colors hover:opacity-90 disabled:opacity-50"
            >
              {readingFile ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <FileUp className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {readingFile ? 'Reading...' : 'Upload TXT / PDF'}
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".txt,.md,.csv,.pdf,text/plain,text/markdown,text/csv,application/pdf"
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
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                showEditor
                  ? 'border-[var(--accent-saffron)] bg-surface text-saffron'
                  : 'border-line bg-surface text-ink hover:bg-subtle'
              }`}
            >
              <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
              {showEditor ? 'Done' : 'Edit / Paste'}
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            {activeSourceText.length > 0 && (
              <button
                type="button"
                disabled={exportingWav}
                onClick={() => void handleExportWav()}
                title="Download as single Telugu voice WAV audio file"
                data-testid="tta-download-btn"
                className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs font-semibold text-ink transition-colors hover:bg-subtle disabled:opacity-50"
              >
                {exportingWav ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-saffron" aria-hidden="true" />
                ) : (
                  <Download className="h-3.5 w-3.5 text-saffron" aria-hidden="true" />
                )}
                <span>{exportingWav ? exportProgress || 'Converting...' : 'Download WAV'}</span>
              </button>
            )}

            {text && (
              <button
                type="button"
                onClick={handleClear}
                aria-label="Clear reader text"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-surface text-muted hover:bg-subtle hover:text-ink"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        {/* Scrollable Telugu Reading Body or Paste Editor */}
        <div className="max-h-[420px] min-h-[220px] overflow-y-auto px-5 py-5 sm:px-6">
          {showEditor ? (
            <div className="space-y-3">
              <label htmlFor="telugu-reader-textarea" className="block text-xs font-semibold text-muted">
                Paste Telugu text here or upload a TXT / PDF file above
              </label>
              <textarea
                id="telugu-reader-textarea"
                rows={8}
                value={draftText}
                onChange={(e) => setDraftText(e.target.value)}
                placeholder={'ఓం నమః శివాయ.\nఇక్కడ మీ తెలుగు పాఠాన్ని పేస్ట్ చేయండి లేదా పై బటన్ ద్వారా TXT / PDF ఫైల్ అప్‌లోడ్ చేయండి.'}
                className="font-telugu w-full resize-y rounded-xl border border-line bg-subtle p-3.5 text-base leading-[1.8] text-ink placeholder:text-muted focus:bg-surface"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-muted">
                  Single Telugu voice · Output: WAV audio
                </span>
                <div className="flex flex-wrap items-center justify-end gap-2">
                  {text && (
                    <button
                      type="button"
                      onClick={() => setShowEditor(false)}
                      className="rounded-lg border border-line bg-surface px-3.5 py-1.5 text-xs font-medium text-ink hover:bg-subtle"
                    >
                      Cancel
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={exportingWav || !draftText.trim()}
                    onClick={() => void handleExportWav(draftText)}
                    data-testid="tta-editor-download-wav-btn"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--accent-saffron)] bg-saffron-soft px-3.5 py-1.5 text-xs font-semibold text-saffron transition-colors hover:opacity-90 disabled:opacity-45"
                  >
                    {exportingWav ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>{exportingWav ? exportProgress || 'Converting...' : 'Download WAV'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const cleaned = draftText.trim();
                      if (!cleaned) {
                        onToast('Paste some Telugu text first.', 'warning');
                        return;
                      }
                      stopActiveAudio();
                      setText(cleaned);
                      setCurrentIndex(0);
                      setStatus('ready');
                      setShowEditor(false);
                    }}
                    className="rounded-lg bg-saffron px-4 py-1.5 text-xs font-semibold text-white hover:bg-saffron-hover dark:text-[#1C140C]"
                  >
                    Open in Reader
                  </button>
                </div>
              </div>
            </div>
          ) : totalSentences === 0 ? (
            <div className="flex min-h-[180px] flex-col items-center justify-center text-center text-sm text-muted">
              <p className="font-telugu text-base font-medium text-ink">
                తెలుగు టెక్స్ట్ లేదా PDF అప్‌లోడ్ చేయండి
              </p>
              <p className="mt-1 text-xs text-muted">
                Upload a .txt or .pdf file, or tap Edit / Paste to begin reading sentence by sentence.
              </p>
            </div>
          ) : (
            <div className="space-y-1.5">
              {fileName && (
                <p className="mb-2 truncate text-[11px] font-medium text-muted">
                  {fileName}
                </p>
              )}
              {sentences.map((sentence, idx) => {
                const isActive = idx === currentIndex;
                return (
                  <button
                    key={`${idx}-${sentence.slice(0, 12)}`}
                    ref={(el) => {
                      sentenceRefs.current[idx] = el;
                    }}
                    type="button"
                    onClick={() => handleJumpToSentence(idx)}
                    className={`font-telugu block w-full rounded-xl px-3 py-2 text-left text-[19px] leading-[1.8] transition-colors sm:text-[21px] ${
                      isActive
                        ? 'border-l-4 border-[var(--accent-saffron)] bg-saffron-soft font-semibold text-ink'
                        : 'text-ink/90 hover:bg-subtle'
                    }`}
                  >
                    {sentence}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Controls Card */}
      <div className="space-y-5 rounded-2xl border border-line bg-surface p-5 shadow-sm sm:p-6">
        {/* Progress Header + Bar */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs font-medium sm:text-sm">
            <span data-testid="reader-sentence-counter" className="text-ink">
              {totalSentences > 0
                ? `Sentence ${currentIndex + 1} of ${totalSentences}`
                : 'Sentence 0 of 0'}
            </span>
            <span className="font-mono-tabular text-muted">{completedPct}% completed</span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--track-line)]">
            <div
              className="h-full rounded-full bg-saffron transition-[width] duration-200"
              style={{ width: `${completedPct}%` }}
            />
          </div>
        </div>

        {/* Transport Controls: <<  [ ▶ Play ]  ■  >> */}
        <div className="flex items-center justify-center gap-2.5 sm:gap-3">
          <button
            type="button"
            disabled={totalSentences === 0 || currentIndex === 0}
            onClick={() => handleStep(-1)}
            aria-label="Previous sentence"
            className="inline-flex h-12 w-12 items-center justify-center rounded-xl border border-line bg-surface text-ink transition-colors hover:bg-subtle disabled:opacity-35"
          >
            <ChevronsLeft className="h-5 w-5" aria-hidden="true" />
          </button>

          <button
            type="button"
            disabled={totalSentences === 0}
            onClick={handleTogglePlay}
            data-testid="reader-play-btn"
            className="inline-flex h-12 min-w-[140px] flex-1 items-center justify-center gap-2 rounded-xl bg-saffron px-6 text-base font-semibold text-white shadow-sm transition-colors hover:bg-saffron-hover disabled:opacity-45 sm:flex-initial dark:text-[#1C140C]"
          >
            {status === 'reading' ? (
              <>
                <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
                <span>Pause</span>
              </>
            ) : (
              <>
                <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                <span>Play</span>
              </>
            )}
          </button>

          <button
            type="button"
            disabled={totalSentences === 0}
            onClick={handleStop}
            aria-label="Stop reading"
            className="inline-flex h-12 w-12 items-center justify-center rounded-xl border border-line bg-surface text-ink transition-colors hover:bg-subtle disabled:opacity-35"
          >
            <Square className="h-4 w-4 fill-current" aria-hidden="true" />
          </button>

          <button
            type="button"
            disabled={totalSentences === 0 || currentIndex >= totalSentences - 1}
            onClick={() => handleStep(1)}
            aria-label="Next sentence"
            className="inline-flex h-12 w-12 items-center justify-center rounded-xl border border-line bg-surface text-ink transition-colors hover:bg-subtle disabled:opacity-35"
          >
            <ChevronsRight className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Single Telugu Voice Field */}
        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-ink">Voice</p>
          <div
            data-testid="reader-single-voice"
            className="flex items-center justify-between gap-2 rounded-xl border border-[var(--accent-saffron)] bg-subtle/60 px-3.5 py-2.5 text-sm font-medium text-ink"
          >
            <span className="inline-flex min-w-0 items-center gap-2 truncate">
              <Volume2 className="h-4 w-4 shrink-0 text-saffron" aria-hidden="true" />
              <span className="truncate">{voiceDisplayLabel}</span>
            </span>
            <span className="shrink-0 text-[11px] font-semibold text-saffron">
              Single Telugu
            </span>
          </div>
        </div>

        {/* Speed (Rate) Slider — uses .studio-slider for crisp Light & Dark track visibility */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs font-semibold">
            <label htmlFor="reader-rate-slider" className="text-ink">
              Speed (Rate)
            </label>
            <span className="font-mono-tabular text-saffron">{rate.toFixed(1)}x</span>
          </div>
          <input
            id="reader-rate-slider"
            type="range"
            min={0.5}
            max={2.0}
            step={0.1}
            value={rate}
            onChange={(e) => setRate(Number(Number(e.target.value).toFixed(1)))}
            className="studio-slider h-5 w-full"
          />
        </div>

        {/* Pitch Slider — uses .studio-slider for crisp Light & Dark track visibility */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs font-semibold">
            <label htmlFor="reader-pitch-slider" className="text-ink">
              Pitch
            </label>
            <span className="font-mono-tabular text-saffron">{pitch.toFixed(1)}</span>
          </div>
          <input
            id="reader-pitch-slider"
            type="range"
            min={0.5}
            max={2.0}
            step={0.1}
            value={pitch}
            onChange={(e) => setPitch(Number(Number(e.target.value).toFixed(1)))}
            className="studio-slider h-5 w-full"
          />
        </div>
      </div>

      {/* Subtle Footer */}
      <p className="font-telugu px-2 text-center text-xs text-muted">
        Telugu Reader (తెలుగు రీడర్) · Single Telugu voice · Web Speech API &amp; PDF.js
      </p>
    </section>
  );
}
