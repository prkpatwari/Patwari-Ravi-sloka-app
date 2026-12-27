import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Edit3,
  FileUp,
  Loader2,
  Play,
  Repeat,
  Save,
  Square,
  Volume2,
} from 'lucide-react';
import { vedicGuruEngine } from '../services/vedicGuruEngine';
import type { ToastNotice } from '../types/sloka';
import {
  detectScriptLanguage,
  flattenVedicWords,
  parseVedicText,
  PRONUNCIATION_MODELS,
  WORD_LOOP_COUNTS,
  type FlattenedVedicWord,
  type VedicChantLine,
} from '../utils/vedicUtils';

interface PlayableSlokaWordsProps {
  slokaId: string;
  teluguText?: string;
  sanskritText?: string;
  transliterationText?: string;
  stopSignal: number;
  onBeforePlay: () => void;
  onSaveUploadedText?: (text: string, script: 'telugu' | 'sanskrit' | 'english') => void;
  onToast: (message: string, tone?: ToastNotice['tone']) => void;
}

type SourceTab = 'telugu' | 'sanskrit' | 'english' | 'uploaded';

const LOOP_CHOICES: readonly number[] = [1, ...WORD_LOOP_COUNTS]; // 1, 10, 20, 30, 108

export function PlayableSlokaWords({
  slokaId,
  teluguText = '',
  sanskritText = '',
  transliterationText = '',
  stopSignal,
  onBeforePlay,
  onSaveUploadedText,
  onToast,
}: PlayableSlokaWordsProps) {
  const defaultSource = useMemo<SourceTab>(() => {
    if (teluguText.trim()) return 'telugu';
    if (sanskritText.trim()) return 'sanskrit';
    if (transliterationText.trim()) return 'english';
    return 'uploaded';
  }, [teluguText, sanskritText, transliterationText]);

  const [sourceTab, setSourceTab] = useState<SourceTab>(defaultSource);
  const [uploadedText, setUploadedText] = useState('');
  const [uploadedName, setUploadedName] = useState('');
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [pasteDraft, setPasteDraft] = useState('');
  const [loadingFile, setLoadingFile] = useState(false);

  const [selectedWordIdx, setSelectedWordIdx] = useState(0);
  const [loopTarget, setLoopTarget] = useState<number>(10);
  const [rate, setRate] = useState<number>(0.9);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playTargetKind, setPlayTargetKind] = useState<'word' | 'line'>('word');
  const [activeLineIdx, setActiveLineIdx] = useState<number | null>(null);
  const [currentRepeat, setCurrentRepeat] = useState(0);
  const [voiceStatus, setVoiceStatus] = useState<'idle' | 'loading' | 'speaking'>('idle');
  const [statusNote, setStatusNote] = useState('');

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const runIdRef = useRef(0);
  const isPlayingRef = useRef(false);
  const loopTargetRef = useRef(loopTarget);
  const rateRef = useRef(rate);
  const waitTimerRef = useRef<number | null>(null);

  isPlayingRef.current = isPlaying;
  loopTargetRef.current = loopTarget;
  rateRef.current = rate;

  const stopPlayback = useCallback(() => {
    runIdRef.current += 1;
    if (waitTimerRef.current !== null) {
      window.clearTimeout(waitTimerRef.current);
      waitTimerRef.current = null;
    }
    vedicGuruEngine.stopAll();
    setIsPlaying(false);
    setVoiceStatus('idle');
    setCurrentRepeat(0);
  }, []);

  // Reset source tab when switching sloka
  useEffect(() => {
    stopPlayback();
    setSourceTab(defaultSource);
    setSelectedWordIdx(0);
    setActiveLineIdx(null);
    setStatusNote('');
  }, [slokaId, defaultSource, stopPlayback]);

  // Honor global single-voice stop signal
  useEffect(() => {
    if (stopSignal > 0) {
      stopPlayback();
    }
  }, [stopSignal, stopPlayback]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      stopPlayback();
    };
  }, [stopPlayback]);

  const activeText = useMemo(() => {
    if (sourceTab === 'uploaded') return uploadedText;
    if (sourceTab === 'telugu') return teluguText;
    if (sourceTab === 'sanskrit') return sanskritText;
    return transliterationText;
  }, [sourceTab, uploadedText, teluguText, sanskritText, transliterationText]);

  const lines = useMemo<VedicChantLine[]>(() => parseVedicText(activeText), [activeText]);
  const flatWords = useMemo<FlattenedVedicWord[]>(() => flattenVedicWords(lines), [lines]);
  const scriptLang = useMemo(() => {
    if (sourceTab === 'sanskrit') return 'hi-IN' as const;
    if (sourceTab === 'telugu') return 'te-IN' as const;
    return detectScriptLanguage(activeText);
  }, [sourceTab, activeText]);

  const selectedWord = flatWords[selectedWordIdx] ?? null;

  useEffect(() => {
    if (flatWords.length === 0) {
      setSelectedWordIdx(0);
    } else if (selectedWordIdx >= flatWords.length) {
      setSelectedWordIdx(flatWords.length - 1);
    }
  }, [flatWords.length, selectedWordIdx]);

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

  const playRepeatedText = useCallback(
    async (
      speechText: string,
      displayLabel: string,
      kind: 'word' | 'line',
      svara: FlattenedVedicWord['svara'],
      overrideTarget?: number
    ) => {
      const cleaned = speechText.trim();
      if (!cleaned) return;

      onBeforePlay();
      stopPlayback();

      const runId = ++runIdRef.current;
      const target = overrideTarget ?? loopTargetRef.current;
      const isSanskrit = scriptLang === 'hi-IN';
      const modelCfg = isSanskrit ? PRONUNCIATION_MODELS.sanskrit : PRONUNCIATION_MODELS.telugu;

      setIsPlaying(true);
      setPlayTargetKind(kind);
      setCurrentRepeat(1);
      setVoiceStatus('loading');
      setStatusNote(`Preparing "${displayLabel}"...`);

      for (let rep = 1; rep <= target; rep++) {
        if (runId !== runIdRef.current || !isPlayingRef.current) return;
        setCurrentRepeat(rep);

        try {
          const outcome = await vedicGuruEngine.speakSingleStep({
            text: cleaned,
            language: modelCfg.language,
            voice: 'Charon',
            rate: rateRef.current,
            svara,
            playSvaraCue: false,
            engineMode: 'gemini',
            allowFallbackToDevice: true,
            style: modelCfg.style,
            pronunciationTag: modelCfg.id,
            onStatus: (st, detail) => {
              if (runId !== runIdRef.current) return;
              setVoiceStatus(st);
              setStatusNote(
                st === 'loading'
                  ? `Loading voice (${rep}/${target})...`
                  : detail === 'Using device voice'
                  ? `Repeat ${rep} / ${target} · Device voice`
                  : `Repeat ${rep} / ${target}`
              );
            },
          });

          if (outcome === 'cancelled' || runId !== runIdRef.current || !isPlayingRef.current) {
            return;
          }
        } catch (err) {
          if (runId !== runIdRef.current) return;
          const msg = err instanceof Error ? err.message : 'Unable to play word audio.';
          setStatusNote(msg);
          onToast(msg, 'error');
          setIsPlaying(false);
          setVoiceStatus('idle');
          setCurrentRepeat(0);
          return;
        }

        if (rep < target) {
          const gapMs = kind === 'word' ? 480 : 650;
          const ok = await pauseBetween(gapMs, runId);
          if (!ok) return;
        }
      }

      if (runId === runIdRef.current) {
        setIsPlaying(false);
        setVoiceStatus('idle');
        setCurrentRepeat(target);
        setStatusNote(`Completed ${target}× repeat of "${displayLabel}"`);
        onToast(`Completed ${target}× repeat of "${displayLabel}"`, 'success');
      }
    },
    [onBeforePlay, stopPlayback, scriptLang, onToast]
  );

  const handleClickWord = (flatIdx: number) => {
    const word = flatWords[flatIdx];
    if (!word) return;
    setSelectedWordIdx(flatIdx);
    setActiveLineIdx(word.lineIndex);
    void playRepeatedText(word.cleanText, word.text, 'word', word.svara);
  };

  const handlePlayLine = (lineIdx: number) => {
    const line = lines[lineIdx];
    if (!line) return;
    const firstWordInLine = flatWords.findIndex((w) => w.lineIndex === lineIdx);
    if (firstWordInLine >= 0) setSelectedWordIdx(firstWordInLine);
    setActiveLineIdx(lineIdx);
    void playRepeatedText(
      line.cleanText,
      `Line ${lineIdx + 1}`,
      'line',
      line.dominantSvara
    );
  };

  const handleToggleSelectedWord = () => {
    if (isPlaying) {
      stopPlayback();
      return;
    }
    if (!selectedWord) return;
    setActiveLineIdx(selectedWord.lineIndex);
    void playRepeatedText(
      selectedWord.cleanText,
      selectedWord.text,
      'word',
      selectedWord.svara
    );
  };

  const handleStepWord = (delta: -1 | 1) => {
    if (flatWords.length === 0) return;
    const next = Math.max(0, Math.min(flatWords.length - 1, selectedWordIdx + delta));
    setSelectedWordIdx(next);
    const word = flatWords[next];
    if (word) setActiveLineIdx(word.lineIndex);
    if (isPlaying && word) {
      void playRepeatedText(word.cleanText, word.text, 'word', word.svara);
    }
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
      setUploadedText(extracted);
      setUploadedName(file.name);
      setPasteDraft(extracted);
      setSourceTab('uploaded');
      setSelectedWordIdx(0);
      setActiveLineIdx(0);
      setStatusNote(`Loaded "${file.name}" — tap any word to play & loop`);
      onToast(`Uploaded "${file.name}" for playable word practice`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not read sloka file.', 'error');
    } finally {
      setLoadingFile(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleApplyPastedText = () => {
    const cleaned = pasteDraft.trim();
    if (!cleaned) {
      onToast('Paste some sloka text first.', 'warning');
      return;
    }
    stopPlayback();
    setUploadedText(cleaned);
    setUploadedName('Pasted Sloka');
    setSourceTab('uploaded');
    setSelectedWordIdx(0);
    setActiveLineIdx(0);
    setShowPasteBox(false);
    setStatusNote('Custom sloka ready — tap any word to play & loop');
    onToast('Sloka text loaded — tap any word to play', 'success');
  };

  const handleSaveToActiveSloka = () => {
    if (!onSaveUploadedText || !uploadedText.trim()) return;
    const lang = detectScriptLanguage(uploadedText);
    const hasEnglishOnly =
      !/[\u0C00-\u0C7F\u0900-\u097F]/.test(uploadedText) && /[A-Za-z]/.test(uploadedText);
    const targetScript: 'telugu' | 'sanskrit' | 'english' = hasEnglishOnly
      ? 'english'
      : lang === 'hi-IN'
      ? 'sanskrit'
      : 'telugu';
    onSaveUploadedText(uploadedText.trim(), targetScript);
  };

  const progressPct =
    loopTarget > 0 ? Math.min(100, Math.round((currentRepeat / loopTarget) * 100)) : 0;

  const fontClass =
    scriptLang === 'hi-IN'
      ? 'font-devanagari'
      : sourceTab === 'english'
      ? ''
      : 'font-telugu';

  // Build line -> starting flat index lookup
  const lineStartOffsets = useMemo(() => {
    const offsets: number[] = [];
    let cursor = 0;
    for (const line of lines) {
      offsets.push(cursor);
      cursor += line.words.length;
    }
    return offsets;
  }, [lines]);

  return (
    <section
      aria-label="Playable words and repeat loop practice"
      data-testid="playable-sloka-words"
      className="rounded-2xl border border-line bg-surface p-5 sm:p-6"
    >
      {/* Header & Upload Sloka Text Actions */}
      <div className="flex flex-col gap-3 border-b border-line pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-sm font-semibold text-ink">
            Playable Sloka Words &amp; Repeat Loop
          </h2>
          <p className="mt-0.5 text-xs text-muted">
            Tap any word from the displayed or uploaded sloka to hear it and repeat 10, 20, 30, or 108 times.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={loadingFile}
            onClick={() => fileInputRef.current?.click()}
            data-testid="learn-upload-sloka-text-btn"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--accent-saffron)] bg-saffron-soft px-3 py-1.5 text-xs font-semibold text-saffron transition-colors hover:opacity-90 disabled:opacity-50"
          >
            {loadingFile ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <FileUp className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            {loadingFile ? 'Reading...' : 'Upload Sloka Text'}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".txt,.md,.pdf,text/plain,text/markdown,application/pdf"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleFileUpload(f);
            }}
          />

          <button
            type="button"
            onClick={() => {
              setPasteDraft(uploadedText || activeText);
              setShowPasteBox((prev) => !prev);
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
              showPasteBox
                ? 'border-[var(--accent-saffron)] bg-saffron-soft text-saffron'
                : 'border-line bg-surface text-ink hover:bg-subtle'
            }`}
          >
            <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
            Paste Text
          </button>

          {sourceTab === 'uploaded' && uploadedText.trim() && onSaveUploadedText && (
            <button
              type="button"
              onClick={handleSaveToActiveSloka}
              className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-ink hover:bg-subtle"
            >
              <Save className="h-3.5 w-3.5 text-saffron" aria-hidden="true" />
              Save to Sloka
            </button>
          )}
        </div>
      </div>

      {/* Inline Paste Box */}
      {showPasteBox && (
        <div className="mt-4 space-y-2.5 rounded-xl border border-line bg-subtle/70 p-3.5">
          <label htmlFor="learn-sloka-paste-input" className="block text-xs font-semibold text-ink">
            Paste sloka text (Telugu, Devanagari, or English — one line per verse)
          </label>
          <textarea
            id="learn-sloka-paste-input"
            rows={4}
            value={pasteDraft}
            onChange={(e) => setPasteDraft(e.target.value)}
            placeholder={'ఓం నమః శివాయ\nఓం భూర్భువః స్వః'}
            className="font-telugu w-full resize-y rounded-lg border border-line bg-surface p-2.5 text-sm leading-relaxed text-ink"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowPasteBox(false)}
              className="rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-canvas"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleApplyPastedText}
              className="rounded-lg bg-saffron px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-saffron-hover"
            >
              Display Words
            </button>
          </div>
        </div>
      )}

      {/* Source Tabs */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
        <div
          role="tablist"
          aria-label="Choose text source for playable words"
          className="flex flex-wrap gap-1 rounded-lg bg-subtle p-1"
        >
          {(
            [
              { id: 'telugu', label: 'తెలుగు', available: Boolean(teluguText.trim()) },
              { id: 'sanskrit', label: 'देवनागरी', available: Boolean(sanskritText.trim()) },
              { id: 'english', label: 'English', available: Boolean(transliterationText.trim()) },
              {
                id: 'uploaded',
                label: uploadedName ? `Uploaded (${uploadedName.slice(0, 16)})` : 'Uploaded',
                available: Boolean(uploadedText.trim()),
              },
            ] as Array<{ id: SourceTab; label: string; available: boolean }>
          )
            .filter((t) => t.available || t.id === sourceTab)
            .map((tab) => (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={sourceTab === tab.id}
                onClick={() => {
                  stopPlayback();
                  setSourceTab(tab.id);
                  setSelectedWordIdx(0);
                  setActiveLineIdx(null);
                  setStatusNote('');
                }}
                className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                  sourceTab === tab.id
                    ? 'bg-surface text-ink shadow-sm'
                    : 'text-muted hover:text-ink'
                }`}
              >
                {tab.label}
              </button>
            ))}
        </div>

        <span className="font-mono-tabular text-xs text-muted">
          {flatWords.length} {flatWords.length === 1 ? 'word' : 'words'} · {lines.length}{' '}
          {lines.length === 1 ? 'line' : 'lines'}
        </span>
      </div>

      {flatWords.length === 0 ? (
        <div className="mt-4 rounded-xl border border-dashed border-line bg-subtle p-6 text-center text-sm text-muted">
          Upload a <strong className="text-ink">.txt</strong> /{' '}
          <strong className="text-ink">.pdf</strong> sloka file or tap{' '}
          <button
            type="button"
            onClick={() => setShowPasteBox(true)}
            className="font-semibold text-saffron underline underline-offset-2"
          >
            Paste Text
          </button>{' '}
          to display clickable playable words.
        </div>
      ) : (
        <>
          {/* Focused Word Display & Loop Controls */}
          <div className="mt-4 space-y-4 rounded-xl border border-line bg-subtle/70 p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-ink">
                {playTargetKind === 'line' && activeLineIdx !== null && isPlaying
                  ? `Playing Line ${activeLineIdx + 1} of ${lines.length}`
                  : selectedWord
                  ? `Line ${selectedWord.lineIndex + 1} · Word ${selectedWord.wordIndex + 1} of ${selectedWord.totalWordsInLine}`
                  : 'Word Display'}
              </span>

              <div className="flex items-center gap-2">
                <label className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2 py-1 text-[11px] font-medium text-muted">
                  <span>Speed</span>
                  <select
                    aria-label="Word playback speed"
                    value={rate}
                    onChange={(e) => setRate(Number(e.target.value))}
                    className="font-mono-tabular bg-transparent font-semibold text-ink focus:outline-none"
                  >
                    {[0.7, 0.8, 0.9, 1.0, 1.15, 1.3].map((r) => (
                      <option key={r} value={r}>
                        {r}×
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </div>

            {/* Giant Word Display */}
            <div className="flex min-h-[76px] flex-col items-center justify-center rounded-xl border border-line bg-surface px-4 py-4 text-center">
              <p
                data-testid="playable-active-word"
                className={`${fontClass} break-words text-3xl font-bold leading-snug text-saffron sm:text-4xl`}
              >
                {selectedWord?.text}
              </p>
              <p
                aria-live="polite"
                className="mt-1.5 min-h-[16px] text-xs font-medium text-muted"
              >
                {voiceStatus === 'loading'
                  ? statusNote || 'Loading voice...'
                  : isPlaying
                  ? statusNote
                  : statusNote || 'Tap any word below or press Play Word'}
              </p>
            </div>

            {/* Repeat Loop Count Selector: 1, 10, 20, 30, 108 */}
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 inline-flex items-center gap-1 text-xs font-semibold text-ink">
                  <Repeat className="h-3.5 w-3.5 text-saffron" aria-hidden="true" />
                  Loop:
                </span>
                {LOOP_CHOICES.map((count) => {
                  const active = loopTarget === count;
                  return (
                    <button
                      key={count}
                      type="button"
                      aria-pressed={active}
                      data-testid={`word-loop-btn-${count}`}
                      onClick={() => {
                        setLoopTarget(count);
                        loopTargetRef.current = count;
                        setStatusNote(
                          count === 1
                            ? 'Loop set to play once (1×)'
                            : `Loop set to repeat ${count} times`
                        );
                      }}
                      className={`font-mono-tabular min-w-[46px] rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                        active
                          ? 'border-[var(--accent-saffron)] bg-saffron text-white shadow-sm'
                          : 'border-line bg-surface text-ink hover:bg-canvas'
                      }`}
                    >
                      {count}×
                    </button>
                  );
                })}
              </div>

              <span
                data-testid="word-loop-counter"
                className="font-mono-tabular text-xs font-semibold text-saffron"
              >
                {currentRepeat > 0 ? `${currentRepeat} / ${loopTarget}` : `0 / ${loopTarget}`}
              </span>
            </div>

            {/* Repeat Progress Bar */}
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-line">
              <div
                className="h-full rounded-full bg-saffron transition-[width] duration-200"
                style={{ width: `${progressPct}%` }}
              />
            </div>

            {/* Transport Controls */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={selectedWordIdx === 0}
                onClick={() => handleStepWord(-1)}
                aria-label="Previous word"
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-line bg-surface text-ink transition-colors hover:bg-canvas disabled:opacity-40"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </button>

              <button
                type="button"
                data-testid="playable-word-play-btn"
                onClick={handleToggleSelectedWord}
                className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-xl bg-saffron px-4 text-sm font-semibold text-white transition-colors hover:bg-saffron-hover sm:flex-initial"
              >
                {isPlaying ? (
                  <>
                    <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                    <span>Stop ({currentRepeat}/{loopTarget})</span>
                  </>
                ) : (
                  <>
                    <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                    <span>Play Word ({loopTarget}×)</span>
                  </>
                )}
              </button>

              <button
                type="button"
                disabled={selectedWordIdx >= flatWords.length - 1}
                onClick={() => handleStepWord(1)}
                aria-label="Next word"
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-line bg-surface text-ink transition-colors hover:bg-canvas disabled:opacity-40"
              >
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Clickable Sloka Lines with Playable Words */}
          <div className="mt-4 divide-y divide-line rounded-xl border border-line bg-surface">
            {lines.map((line, lineIdx) => {
              const offset = lineStartOffsets[lineIdx] ?? 0;
              return (
                <div
                  key={line.id}
                  className="flex flex-col gap-2 px-3.5 py-3 sm:flex-row sm:items-start sm:gap-3"
                >
                  <div className="flex shrink-0 items-center gap-2 pt-0.5 sm:w-20">
                    <span className="font-mono-tabular w-5 text-xs font-medium text-muted">
                      {lineIdx + 1}.
                    </span>
                    <button
                      type="button"
                      onClick={() => handlePlayLine(lineIdx)}
                      title={`Play line ${lineIdx + 1} (${loopTarget}×)`}
                      className="inline-flex items-center gap-1 rounded-lg border border-line bg-subtle px-2 py-1 text-[11px] font-semibold text-ink transition-colors hover:border-[var(--accent-saffron)] hover:text-saffron"
                    >
                      <Volume2 className="h-3 w-3 text-saffron" aria-hidden="true" />
                      <span>Line</span>
                    </button>
                  </div>

                  <div className="flex flex-1 flex-wrap gap-1.5">
                    {line.words.map((word, wIdx) => {
                      const flatIdx = offset + wIdx;
                      const isSelected = flatIdx === selectedWordIdx;
                      const isActivelyRepeating =
                        isPlaying && playTargetKind === 'word' && isSelected;
                      return (
                        <button
                          key={word.id}
                          type="button"
                          onClick={() => handleClickWord(flatIdx)}
                          className={`${fontClass} rounded-lg border px-2.5 py-1.5 text-base font-medium leading-snug transition-all sm:text-lg ${
                            isActivelyRepeating
                              ? 'border-[var(--accent-saffron)] bg-saffron text-white shadow-sm'
                              : isSelected
                              ? 'border-[var(--accent-saffron)] bg-saffron-soft font-semibold text-saffron'
                              : 'border-line bg-subtle/60 text-ink hover:border-[var(--accent-saffron)] hover:bg-saffron-soft/70 hover:text-saffron'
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
        </>
      )}
    </section>
  );
}
