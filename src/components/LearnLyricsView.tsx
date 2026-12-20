import { useEffect, useState } from 'react';
import {
  BookmarkPlus,
  Minus,
  Pause,
  Pencil,
  Play,
  Plus,
  Repeat,
  Repeat1,
  RotateCcw,
  RotateCw,
  Trash2,
} from 'lucide-react';
import type {
  AudioFileSummary,
  LearningStatus,
  SlokaEntry,
  SoundSettings,
} from '../types/sloka';
import {
  clampSelection,
  formatPreciseTime,
  parseTimeInput,
} from '../utils/audioLabUtils';
import {
  formatFileSize,
  formatTime,
  JAPA_TARGETS,
  LEARNING_STATUSES,
  SPEED_OPTIONS,
} from '../utils/audioUtils';
import { WaveformScrubber } from './WaveformScrubber';

interface LearnLyricsViewProps {
  sloka: SlokaEntry | null;
  audio: AudioFileSummary | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  loopA: number | null;
  loopB: number | null;
  japaDone: number;
  soundSettings: SoundSettings;
  onTogglePlay: () => void;
  onSeek: (timeSec: number) => void;
  onSkipBy: (deltaSec: number) => void;
  onSetLoopA: () => void;
  onSetLoopB: () => void;
  onApplyLoopRange: (startSec: number, endSec: number, playNow: boolean) => void;
  onClearLoop: () => void;
  onCycleLoopMode: () => void;
  onChangeSpeed: (rate: number) => void;
  onChangeJapaTarget: (target: number) => void;
  onChangeLearningStatus: (slokaId: string, status: LearningStatus) => void;
  onAddBookmark: (slokaId: string, label: string, timeSec: number) => void;
  onRemoveBookmark: (slokaId: string, bookmarkId: string) => void;
  onSaveNotes: (slokaId: string, notes: string) => void;
  onOpenEdit: (sloka: SlokaEntry) => void;
  onOpenUpload: () => void;
}

type ScriptChoice = 'all' | 'telugu' | 'devanagari' | 'english';

export function LearnLyricsView({
  sloka,
  audio,
  isPlaying,
  currentTime,
  duration,
  loopA,
  loopB,
  japaDone,
  soundSettings,
  onTogglePlay,
  onSeek,
  onSkipBy,
  onSetLoopA,
  onSetLoopB,
  onApplyLoopRange,
  onClearLoop,
  onCycleLoopMode,
  onChangeSpeed,
  onChangeJapaTarget,
  onChangeLearningStatus,
  onAddBookmark,
  onRemoveBookmark,
  onSaveNotes,
  onOpenEdit,
  onOpenUpload,
}: LearnLyricsViewProps) {
  const [scriptView, setScriptView] = useState<ScriptChoice>('all');
  const [textScale, setTextScale] = useState(1);
  const [bookmarkLabel, setBookmarkLabel] = useState('');
  const [notesDraft, setNotesDraft] = useState('');
  const [notesSaved, setNotesSaved] = useState(false);

  // Repeat & Learn Section (A–B loop) input state
  const [startInput, setStartInput] = useState('0:00.00');
  const [endInput, setEndInput] = useState('0:00.00');
  const [loopError, setLoopError] = useState<string | null>(null);

  const resolvedDuration = duration > 0 ? duration : audio?.durationSec ?? 0;

  useEffect(() => {
    setNotesDraft(sloka?.notes ?? '');
    setBookmarkLabel('');
    setNotesSaved(false);
    setLoopError(null);
  }, [sloka?.id, sloka?.notes]);

  // Keep input boxes synced whenever loopA/loopB or active track changes
  useEffect(() => {
    const startVal = loopA ?? 0;
    const endVal = loopB ?? resolvedDuration;
    setStartInput(formatPreciseTime(startVal));
    setEndInput(formatPreciseTime(endVal));
  }, [loopA, loopB, resolvedDuration, sloka?.id]);

  if (!sloka) {
    return (
      <section className="rounded-2xl border border-line bg-surface p-10 text-center">
        <h2 className="font-display text-2xl font-semibold text-ink">
          Select a sloka to learn
        </h2>
        <p className="mt-2 text-sm text-muted">
          Choose a track from Library or upload a new audio recording to study
          lyrics, drop verse timestamps, and loop difficult lines.
        </p>
        <button
          type="button"
          onClick={onOpenUpload}
          className="mt-5 rounded-lg bg-saffron px-5 py-2.5 text-sm font-semibold text-white hover:bg-saffron-hover"
        >
          + Upload Audio
        </button>
      </section>
    );
  }

  const peaks = audio?.peaks?.length ? audio.peaks : Array.from({ length: 64 }, () => 0.35);
  const effectiveStart = loopA ?? 0;
  const effectiveEnd = loopB ?? resolvedDuration;
  const hasActiveLoop =
    loopA !== null && loopB !== null && resolvedDuration > 0 && loopB > loopA;
  const sectionLengthSec = Math.max(0, effectiveEnd - effectiveStart);

  const handleDragLoopChange = (which: 'A' | 'B', timeSec: number) => {
    if (resolvedDuration <= 0) return;
    if (which === 'A') {
      const clamped = clampSelection(timeSec, effectiveEnd, resolvedDuration, 'start');
      onApplyLoopRange(clamped.startSec, clamped.endSec, false);
    } else {
      const clamped = clampSelection(effectiveStart, timeSec, resolvedDuration, 'end');
      onApplyLoopRange(clamped.startSec, clamped.endSec, false);
    }
    setLoopError(null);
  };

  const commitStartInput = (playNow = false) => {
    if (resolvedDuration <= 0) return;
    const parsed = parseTimeInput(startInput);
    if (parsed === null) {
      setLoopError('Enter start time as seconds (e.g. 2.5) or mm:ss.ms (e.g. 0:02.50).');
      setStartInput(formatPreciseTime(effectiveStart));
      return;
    }
    const clamped = clampSelection(parsed, effectiveEnd, resolvedDuration, 'start');
    setLoopError(null);
    onApplyLoopRange(clamped.startSec, clamped.endSec, playNow);
  };

  const commitEndInput = (playNow = false) => {
    if (resolvedDuration <= 0) return;
    const parsed = parseTimeInput(endInput);
    if (parsed === null) {
      setLoopError('Enter end time as seconds (e.g. 8.0) or mm:ss.ms (e.g. 0:08.00).');
      setEndInput(formatPreciseTime(effectiveEnd));
      return;
    }
    const clamped = clampSelection(effectiveStart, parsed, resolvedDuration, 'end');
    setLoopError(null);
    onApplyLoopRange(clamped.startSec, clamped.endSec, playNow);
  };

  const nudgeLoop = (which: 'A' | 'B', delta: number) => {
    if (resolvedDuration <= 0) return;
    if (which === 'A') {
      const c = clampSelection(effectiveStart + delta, effectiveEnd, resolvedDuration, 'start');
      onApplyLoopRange(c.startSec, c.endSec, false);
    } else {
      const c = clampSelection(effectiveStart, effectiveEnd + delta, resolvedDuration, 'end');
      onApplyLoopRange(c.startSec, c.endSec, false);
    }
    setLoopError(null);
  };

  const handleLoopAndListen = () => {
    if (!audio || resolvedDuration <= 0) return;
    const parsedStart = parseTimeInput(startInput);
    const parsedEnd = parseTimeInput(endInput);
    if (parsedStart === null || parsedEnd === null) {
      setLoopError('Enter valid Start and End times (e.g. 2.0 or 0:02.00).');
      return;
    }
    if (parsedEnd <= parsedStart) {
      setLoopError('End time must be after Start time.');
      return;
    }
    const clamped = clampSelection(parsedStart, parsedEnd, resolvedDuration, 'start');
    setLoopError(null);
    onApplyLoopRange(clamped.startSec, clamped.endSec, true);
  };

  const LoopIcon = soundSettings.loopMode === 'one' ? Repeat1 : Repeat;
  const japaReadout =
    soundSettings.japaTarget === -1
      ? `Chant ${japaDone + 1} / ∞`
      : `Chant ${Math.min(japaDone + 1, soundSettings.japaTarget)} / ${soundSettings.japaTarget}`;

  const scriptSizeClass =
    textScale <= 0.9
      ? 'text-lg leading-[1.9]'
      : textScale <= 1.05
      ? 'text-xl leading-[1.9] sm:text-2xl'
      : textScale <= 1.2
      ? 'text-2xl leading-[1.85] sm:text-[28px]'
      : 'text-[28px] leading-[1.8] sm:text-[32px]';

  const handleBookmarkSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onAddBookmark(
      sloka.id,
      bookmarkLabel.trim() || `Verse at ${formatTime(currentTime)}`,
      currentTime
    );
    setBookmarkLabel('');
  };

  return (
    <div className="space-y-5">
      {/* Main Sloka Study Card */}
      <section className="rounded-2xl border border-line bg-surface p-5 sm:p-6">
        <div className="flex flex-col gap-4 border-b border-line pb-5 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <p className="text-xs text-muted">
              <span>{sloka.category}</span>
              {audio && (
                <>
                  <span aria-hidden="true"> · </span>
                  <span className="font-mono-tabular">
                    {audio.formatLabel} ({formatFileSize(audio.sizeBytes)})
                  </span>
                </>
              )}
              <span aria-hidden="true"> · </span>
              <span className="tabular-nums">
                {sloka.playCount} {sloka.playCount === 1 ? 'play' : 'plays'}
              </span>
            </p>
            <h1 className="font-display mt-1 text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
              {sloka.title}
            </h1>
            {sloka.source && (
              <p className="mt-0.5 text-xs text-muted">{sloka.source}</p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="learn-status-select" className="sr-only">
              Learning status
            </label>
            <select
              id="learn-status-select"
              value={sloka.learningStatus}
              onChange={(e) =>
                onChangeLearningStatus(sloka.id, e.target.value as LearningStatus)
              }
              className="rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-ink"
            >
              {LEARNING_STATUSES.map((st) => (
                <option key={st} value={st}>
                  Status: {st}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => onOpenEdit(sloka)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-ink hover:bg-subtle"
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
              Edit Lyrics
            </button>
          </div>
        </div>

        {/* Waveform + Controls */}
        <div className="border-b border-line py-5">
          <WaveformScrubber
            peaks={peaks}
            currentTime={currentTime}
            duration={resolvedDuration}
            loopA={loopA}
            loopB={loopB}
            bookmarks={sloka.bookmarks}
            isPlaying={isPlaying}
            disabled={!audio}
            onSeek={onSeek}
            onDragLoopChange={audio ? handleDragLoopChange : undefined}
          />

          <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center justify-center gap-1.5 sm:justify-start">
              <button
                type="button"
                onClick={() => onSkipBy(-10)}
                aria-label="Rewind 10 seconds"
                className="rounded-lg px-2 py-1.5 text-xs font-medium text-muted hover:bg-subtle hover:text-ink"
              >
                −10s
              </button>
              <button
                type="button"
                onClick={() => onSkipBy(-5)}
                aria-label="Rewind 5 seconds"
                className="inline-flex items-center gap-0.5 rounded-lg px-2 py-1.5 text-xs font-medium text-muted hover:bg-subtle hover:text-ink"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                5s
              </button>
              <button
                type="button"
                onClick={onTogglePlay}
                disabled={!audio}
                className="inline-flex h-10 items-center gap-2 rounded-full bg-saffron px-5 text-sm font-semibold text-white transition-colors hover:bg-saffron-hover disabled:opacity-40"
              >
                {isPlaying ? (
                  <>
                    <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
                    Pause
                  </>
                ) : (
                  <>
                    <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                    Play
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => onSkipBy(10)}
                aria-label="Forward 10 seconds"
                className="inline-flex items-center gap-0.5 rounded-lg px-2 py-1.5 text-xs font-medium text-muted hover:bg-subtle hover:text-ink"
              >
                10s
                <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => onSkipBy(30)}
                aria-label="Forward 30 seconds"
                className="rounded-lg px-2 py-1.5 text-xs font-medium text-muted hover:bg-subtle hover:text-ink"
              >
                +30s
              </button>
              <button
                type="button"
                onClick={onCycleLoopMode}
                aria-label={`Repeat mode: ${soundSettings.loopMode}`}
                className={`rounded-lg p-2 transition-colors ${
                  soundSettings.loopMode !== 'off'
                    ? 'bg-saffron-soft text-saffron'
                    : 'text-muted hover:bg-subtle hover:text-ink'
                }`}
              >
                <LoopIcon className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-end">
              <label htmlFor="learn-speed-select" className="sr-only">
                Playback speed
              </label>
              <select
                id="learn-speed-select"
                value={soundSettings.playbackRate}
                onChange={(e) => onChangeSpeed(Number(e.target.value))}
                className="font-mono-tabular rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs font-medium text-ink"
              >
                {SPEED_OPTIONS.map((rate) => (
                  <option key={rate} value={rate}>
                    {rate.toFixed(rate === 1 ? 1 : 2)}×
                  </option>
                ))}
              </select>

              <label htmlFor="learn-japa-select" className="sr-only">
                Japa chant loop count
              </label>
              <select
                id="learn-japa-select"
                value={soundSettings.japaTarget}
                onChange={(e) => onChangeJapaTarget(Number(e.target.value))}
                className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs font-medium text-ink"
              >
                {JAPA_TARGETS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    Japa: {opt.label}
                  </option>
                ))}
              </select>

              {soundSettings.japaTarget !== 1 && (
                <span className="font-mono-tabular text-xs font-semibold text-saffron">
                  {japaReadout}
                </span>
              )}
            </div>
          </div>

          {/* Dedicated Repeat & Learn Section (A–B Loop) Panel */}
          {audio && resolvedDuration > 0 && (
            <div className="mt-4 rounded-xl border border-line bg-subtle/70 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Repeat
                    className={`h-4 w-4 ${hasActiveLoop ? 'text-saffron' : 'text-muted'}`}
                    aria-hidden="true"
                  />
                  <h2 className="text-xs font-semibold uppercase tracking-wide text-ink">
                    Repeat &amp; Learn Audio Portion (A–B Loop)
                  </h2>
                </div>
                <span
                  data-testid="learn-loop-summary"
                  className={`font-mono-tabular text-xs font-medium ${
                    hasActiveLoop ? 'text-saffron' : 'text-muted'
                  }`}
                >
                  {hasActiveLoop
                    ? `Looping ${formatPreciseTime(loopA)} – ${formatPreciseTime(loopB)} (${sectionLengthSec.toFixed(2)}s)`
                    : `Selected length: ${sectionLengthSec.toFixed(2)}s`}
                </span>
              </div>

              <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-12 lg:items-end">
                {/* Start Time (A) */}
                <div className="lg:col-span-4">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="learn-loop-start-input"
                      className="text-[11px] font-medium text-muted"
                    >
                      Start Time (A)
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setLoopError(null);
                        onSetLoopA();
                      }}
                      className="text-[11px] font-semibold text-saffron hover:underline"
                    >
                      Use current ({formatTime(currentTime)})
                    </button>
                  </div>
                  <div className="mt-1 flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => nudgeLoop('A', -0.5)}
                      aria-label="Nudge loop start back 0.5 seconds"
                      className="font-mono-tabular rounded-lg border border-line bg-surface px-2 py-1.5 text-xs text-ink hover:bg-canvas"
                    >
                      −0.5
                    </button>
                    <input
                      id="learn-loop-start-input"
                      type="text"
                      value={startInput}
                      onChange={(e) => {
                        setStartInput(e.target.value);
                        setLoopError(null);
                      }}
                      onBlur={() => commitStartInput(false)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          commitStartInput(false);
                        }
                      }}
                      placeholder="0:00.00"
                      className="font-mono-tabular min-w-0 flex-1 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-sm font-medium text-ink"
                    />
                    <button
                      type="button"
                      onClick={() => nudgeLoop('A', 0.5)}
                      aria-label="Nudge loop start forward 0.5 seconds"
                      className="font-mono-tabular rounded-lg border border-line bg-surface px-2 py-1.5 text-xs text-ink hover:bg-canvas"
                    >
                      +0.5
                    </button>
                  </div>
                </div>

                {/* End Time (B) */}
                <div className="lg:col-span-4">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="learn-loop-end-input"
                      className="text-[11px] font-medium text-muted"
                    >
                      End Time (B)
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setLoopError(null);
                        onSetLoopB();
                      }}
                      className="text-[11px] font-semibold text-saffron hover:underline"
                    >
                      Use current ({formatTime(currentTime)})
                    </button>
                  </div>
                  <div className="mt-1 flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => nudgeLoop('B', -0.5)}
                      aria-label="Nudge loop end back 0.5 seconds"
                      className="font-mono-tabular rounded-lg border border-line bg-surface px-2 py-1.5 text-xs text-ink hover:bg-canvas"
                    >
                      −0.5
                    </button>
                    <input
                      id="learn-loop-end-input"
                      type="text"
                      value={endInput}
                      onChange={(e) => {
                        setEndInput(e.target.value);
                        setLoopError(null);
                      }}
                      onBlur={() => commitEndInput(false)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          commitEndInput(false);
                        }
                      }}
                      placeholder={formatPreciseTime(resolvedDuration)}
                      className="font-mono-tabular min-w-0 flex-1 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-sm font-medium text-ink"
                    />
                    <button
                      type="button"
                      onClick={() => nudgeLoop('B', 0.5)}
                      aria-label="Nudge loop end forward 0.5 seconds"
                      className="font-mono-tabular rounded-lg border border-line bg-surface px-2 py-1.5 text-xs text-ink hover:bg-canvas"
                    >
                      +0.5
                    </button>
                  </div>
                </div>

                {/* Actions */}
                <div className="flex flex-wrap items-center gap-2 lg:col-span-4 lg:justify-end">
                  <button
                    type="button"
                    onClick={handleLoopAndListen}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-saffron px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-saffron-hover lg:flex-initial"
                  >
                    <Repeat className="h-3.5 w-3.5" aria-hidden="true" />
                    {hasActiveLoop && isPlaying ? 'Restart Loop' : 'Loop & Listen'}
                  </button>
                  {(loopA !== null || loopB !== null) && (
                    <button
                      type="button"
                      onClick={() => {
                        setLoopError(null);
                        onClearLoop();
                      }}
                      className="inline-flex items-center justify-center whitespace-nowrap rounded-lg border border-line bg-surface px-3 py-2 text-xs font-semibold text-ink hover:bg-canvas"
                    >
                      Clear Loop
                    </button>
                  )}
                </div>
              </div>

              {loopError && (
                <p
                  role="alert"
                  className="mt-2.5 text-xs font-medium text-red-700 dark:text-red-400"
                >
                  {loopError}
                </p>
              )}
            </div>
          )}
        </div>

        {/* Script Selector & Text Size */}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
          <div
            role="tablist"
            aria-label="Choose script display"
            className="flex flex-wrap gap-1 rounded-lg bg-subtle p-1"
          >
            {(
              [
                { id: 'all', label: 'All Scripts' },
                { id: 'telugu', label: 'తెలుగు' },
                { id: 'devanagari', label: 'देवनागरी' },
                { id: 'english', label: 'English' },
              ] as Array<{ id: ScriptChoice; label: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                role="tab"
                type="button"
                aria-selected={scriptView === opt.id}
                onClick={() => setScriptView(opt.id)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  scriptView === opt.id
                    ? 'bg-surface text-ink shadow-sm'
                    : 'text-muted hover:text-ink'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="inline-flex items-center rounded-lg border border-line bg-surface">
            <button
              type="button"
              onClick={() => setTextScale((s) => Math.max(0.88, Number((s - 0.14).toFixed(2))))}
              aria-label="Decrease script size"
              className="px-2.5 py-1 text-muted hover:text-ink"
            >
              <Minus className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <span className="text-[11px] font-medium text-muted">Size</span>
            <button
              type="button"
              onClick={() => setTextScale((s) => Math.min(1.32, Number((s + 0.14).toFixed(2))))}
              aria-label="Increase script size"
              className="px-2.5 py-1 text-muted hover:text-ink"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Script Content */}
        {sloka.telugu || sloka.sanskrit || sloka.transliteration || sloka.meaning ? (
          <div className="mt-4 space-y-5 rounded-xl bg-subtle px-5 py-6 sm:px-7">
            {(scriptView === 'all' || scriptView === 'telugu') && sloka.telugu && (
              <div>
                <p className="text-[11px] font-medium text-muted">Telugu</p>
                <p className={`font-telugu mt-1 whitespace-pre-line font-semibold text-ink ${scriptSizeClass}`}>
                  {sloka.telugu}
                </p>
              </div>
            )}

            {(scriptView === 'all' || scriptView === 'devanagari') && sloka.sanskrit && (
              <div className={scriptView === 'all' && sloka.telugu ? 'border-t border-line pt-4' : ''}>
                <p className="text-[11px] font-medium text-muted">Devanagari</p>
                <p className={`font-devanagari mt-1 whitespace-pre-line font-semibold text-ink ${scriptSizeClass}`}>
                  {sloka.sanskrit}
                </p>
              </div>
            )}

            {(scriptView === 'all' || scriptView === 'english') && sloka.transliteration && (
              <div className={scriptView === 'all' && (sloka.telugu || sloka.sanskrit) ? 'border-t border-line pt-4' : ''}>
                <p className="text-[11px] font-medium text-muted">Transliteration</p>
                <p className="mt-1 whitespace-pre-line text-base leading-relaxed italic text-ink">
                  {sloka.transliteration}
                </p>
              </div>
            )}

            {sloka.meaning && (
              <div className="border-t border-line pt-4">
                <p className="text-[11px] font-medium text-muted">Meaning</p>
                <p className="mt-1 max-w-[68ch] text-sm leading-relaxed text-muted">
                  {sloka.meaning}
                </p>
              </div>
            )}
          </div>
        ) : (
          <div className="mt-4 rounded-xl border border-dashed border-line bg-subtle p-6 text-sm text-muted">
            No lyrics saved yet.{' '}
            <button
              type="button"
              onClick={() => onOpenEdit(sloka)}
              className="font-semibold text-saffron underline underline-offset-2"
            >
              Add Telugu, Devanagari, or English text
            </button>
            .
          </div>
        )}
      </section>

      {/* Bookmarks & Practice Notes */}
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        <section className="rounded-2xl border border-line bg-surface p-5">
          <h2 className="text-sm font-semibold text-ink">
            Verse Timestamp Markers ({sloka.bookmarks.length})
          </h2>
          <form onSubmit={handleBookmarkSubmit} className="mt-3 flex gap-2">
            <label htmlFor="verse-bookmark-input" className="sr-only">
              Verse bookmark label
            </label>
            <input
              id="verse-bookmark-input"
              type="text"
              value={bookmarkLabel}
              onChange={(e) => setBookmarkLabel(e.target.value)}
              placeholder={`e.g. Verse 2 at ${formatTime(currentTime)}`}
              className="min-w-0 flex-1 rounded-lg border border-line bg-subtle px-3 py-1.5 text-sm text-ink placeholder:text-muted focus:bg-surface"
            />
            <button
              type="submit"
              disabled={!audio}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-saffron px-3 py-1.5 text-xs font-semibold text-white hover:bg-saffron-hover disabled:opacity-40"
            >
              <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
              Mark
            </button>
          </form>

          {sloka.bookmarks.length > 0 ? (
            <ul className="mt-3 divide-y divide-[var(--border-line)]">
              {sloka.bookmarks.map((bm) => (
                <li key={bm.id} className="flex items-center justify-between gap-2 py-2">
                  <button
                    type="button"
                    onClick={() => onSeek(bm.timeSec)}
                    className="flex min-w-0 flex-1 items-center gap-2.5 text-left hover:text-saffron"
                  >
                    <span className="font-mono-tabular shrink-0 text-xs font-semibold text-saffron">
                      {formatTime(bm.timeSec)}
                    </span>
                    <span className="truncate text-sm text-ink">{bm.label}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemoveBookmark(sloka.id, bm.id)}
                    aria-label={`Remove marker ${bm.label}`}
                    className="rounded p-1 text-muted hover:bg-red-100 hover:text-red-700 dark:hover:bg-red-950/60 dark:hover:text-red-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-xs text-muted">
              Drop a bookmark while listening to jump directly to any verse.
            </p>
          )}
        </section>

        <section className="rounded-2xl border border-line bg-surface p-5">
          <div className="flex items-center justify-between">
            <label htmlFor="practice-notes-box" className="text-sm font-semibold text-ink">
              Personal Practice Notes
            </label>
            {notesSaved && <span className="text-xs font-medium text-saffron">Saved</span>}
          </div>
          <textarea
            id="practice-notes-box"
            rows={4}
            value={notesDraft}
            onChange={(e) => {
              setNotesDraft(e.target.value);
              setNotesSaved(false);
            }}
            placeholder="Pronunciation cues, breath pauses, meaning reflections..."
            className="mt-3 w-full resize-y rounded-lg border border-line bg-subtle px-3 py-2 text-sm leading-relaxed text-ink placeholder:text-muted focus:bg-surface"
          />
          <div className="mt-2.5 flex justify-end">
            <button
              type="button"
              onClick={() => {
                onSaveNotes(sloka.id, notesDraft);
                setNotesSaved(true);
              }}
              className="rounded-lg bg-saffron px-4 py-1.5 text-xs font-semibold text-white hover:bg-saffron-hover"
            >
              Save Notes
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
