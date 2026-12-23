import { useEffect, useState } from 'react';
import {
  BookmarkPlus,
  ChevronDown,
  Pause,
  Pencil,
  Play,
  Repeat,
  Repeat1,
  Share2,
  Shuffle,
  SkipBack,
  SkipForward,
  Timer,
} from 'lucide-react';
import type {
  AudioFileSummary,
  LoopMode,
  SlokaEntry,
  SleepTimerMode,
  SoundSettings,
} from '../types/sloka';
import {
  formatTime,
  JAPA_TARGETS,
  SLEEP_TIMER_OPTIONS,
  SPEED_OPTIONS,
} from '../utils/audioUtils';
import { WaveformScrubber } from './WaveformScrubber';

interface NowPlayingSheetProps {
  open: boolean;
  sloka: SlokaEntry | null;
  audio: AudioFileSummary | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  loopA: number | null;
  loopB: number | null;
  japaDone: number;
  soundSettings: SoundSettings;
  sleepRemainingSec: number | null;
  onClose: () => void;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (timeSec: number) => void;
  onSkipBy: (deltaSec: number) => void;
  onSetLoopA: () => void;
  onSetLoopB: () => void;
  onClearLoop: () => void;
  onCycleLoopMode: () => void;
  onToggleShuffle: () => void;
  onToggleAutoPlayNext: () => void;
  onChangeSpeed: (rate: number) => void;
  onChangeJapaTarget: (target: number) => void;
  onChangeSleepMode: (mode: SleepTimerMode) => void;
  onAddBookmark: (slokaId: string, label: string, timeSec: number) => void;
  onOpenEdit: (sloka: SlokaEntry) => void;
  onOpenAudioActions?: (sloka: SlokaEntry, audio: AudioFileSummary) => void;
}

export function NowPlayingSheet({
  open,
  sloka,
  audio,
  isPlaying,
  currentTime,
  duration,
  loopA,
  loopB,
  japaDone,
  soundSettings,
  sleepRemainingSec,
  onClose,
  onTogglePlay,
  onPrev,
  onNext,
  onSeek,
  onSkipBy,
  onSetLoopA,
  onSetLoopB,
  onClearLoop,
  onCycleLoopMode,
  onToggleShuffle,
  onToggleAutoPlayNext,
  onChangeSpeed,
  onChangeJapaTarget,
  onChangeSleepMode,
  onAddBookmark,
  onOpenEdit,
  onOpenAudioActions,
}: NowPlayingSheetProps) {
  const [bmLabel, setBmLabel] = useState('');

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open || !sloka) return null;

  const LoopIcon = soundSettings.loopMode === 'one' ? Repeat1 : Repeat;
  const repeatText: Record<LoopMode, string> = {
    off: 'Off',
    all: 'All',
    one: 'One',
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Full screen now playing"
      className="fixed inset-0 z-40 flex flex-col overflow-y-auto bg-canvas"
    >
      <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-between gap-6 px-5 py-5 sm:py-8">
        {/* Top bar */}
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={onClose}
            aria-label="Collapse now playing"
            className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-ink hover:bg-subtle"
          >
            <ChevronDown className="h-4 w-4" aria-hidden="true" />
            Minimize
          </button>
          <span className="text-xs font-medium text-muted">Now Playing</span>
          <div className="flex items-center gap-1.5">
            {audio && onOpenAudioActions && (
              <button
                type="button"
                data-testid="now-playing-share-save"
                onClick={() => onOpenAudioActions(sloka, audio)}
                aria-label={`Save or share ${sloka.title}`}
                className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs font-semibold text-ink hover:bg-saffron-soft hover:text-saffron"
              >
                <Share2 className="h-3.5 w-3.5 text-saffron" aria-hidden="true" />
                Save / Share
              </button>
            )}
            <button
              type="button"
              onClick={() => onOpenEdit(sloka)}
              aria-label={`Edit ${sloka.title}`}
              className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-ink hover:bg-subtle"
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
              Edit
            </button>
          </div>
        </div>

        {/* Title & Verse Preview */}
        <div className="space-y-2 text-center">
          <p className="text-xs text-muted">
            {sloka.category} · {sloka.learningStatus}
            {soundSettings.japaTarget !== 1 && (
              <>
                {' '}·{' '}
                <span className="font-semibold text-saffron">
                  Chant {soundSettings.japaTarget === -1 ? `${japaDone + 1} / ∞` : `${Math.min(japaDone + 1, soundSettings.japaTarget)} / ${soundSettings.japaTarget}`}
                </span>
              </>
            )}
          </p>
          <h2 className="font-display text-2xl font-semibold text-ink sm:text-3xl">
            {sloka.title}
          </h2>
          {sloka.telugu && (
            <p className="font-telugu mx-auto max-w-lg text-base text-muted line-clamp-2">
              {sloka.telugu}
            </p>
          )}
          {!sloka.telugu && sloka.sanskrit && (
            <p className="font-devanagari mx-auto max-w-lg text-base text-muted line-clamp-2">
              {sloka.sanskrit}
            </p>
          )}
        </div>

        {/* Waveform */}
        <WaveformScrubber
          peaks={audio?.peaks?.length ? audio.peaks : Array.from({ length: 64 }, () => 0.35)}
          currentTime={currentTime}
          duration={duration > 0 ? duration : audio?.durationSec ?? 0}
          loopA={loopA}
          loopB={loopB}
          bookmarks={sloka.bookmarks}
          isPlaying={isPlaying}
          disabled={!audio}
          onSeek={onSeek}
        />

        {/* Main Transport */}
        <div className="space-y-4">
          <div className="flex items-center justify-center gap-3 sm:gap-5">
            <button
              type="button"
              onClick={onToggleShuffle}
              aria-pressed={soundSettings.shuffle}
              aria-label="Toggle shuffle"
              className={`rounded-full p-2.5 ${soundSettings.shuffle ? 'bg-saffron-soft text-saffron' : 'text-muted hover:text-ink'}`}
            >
              <Shuffle className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onPrev}
              aria-label="Previous sloka"
              className="rounded-full p-2.5 text-ink hover:bg-subtle"
            >
              <SkipBack className="h-5 w-5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onTogglePlay}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="flex h-16 w-16 items-center justify-center rounded-full bg-saffron text-white shadow-md hover:bg-saffron-hover"
            >
              {isPlaying ? (
                <Pause className="h-7 w-7 fill-current" aria-hidden="true" />
              ) : (
                <Play className="h-7 w-7 translate-x-[2px] fill-current" aria-hidden="true" />
              )}
            </button>
            <button
              type="button"
              onClick={onNext}
              aria-label="Next sloka"
              className="rounded-full p-2.5 text-ink hover:bg-subtle"
            >
              <SkipForward className="h-5 w-5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onCycleLoopMode}
              aria-label={`Repeat ${repeatText[soundSettings.loopMode]}`}
              title={`Repeat: ${repeatText[soundSettings.loopMode]}`}
              className={`rounded-full p-2.5 ${soundSettings.loopMode !== 'off' ? 'bg-saffron-soft text-saffron' : 'text-muted hover:text-ink'}`}
            >
              <LoopIcon className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {/* Jumps */}
          <div className="flex flex-wrap items-center justify-center gap-2">
            {[-10, -5, 10, 30].map((delta) => (
              <button
                key={delta}
                type="button"
                onClick={() => onSkipBy(delta)}
                className="font-mono-tabular rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-subtle"
              >
                {delta > 0 ? `+${delta}s` : `${delta}s`}
              </button>
            ))}
          </div>
        </div>

        {/* Loop, Speed, Japa, Sleep, Auto-play */}
        <div className="space-y-4 rounded-2xl border border-line bg-surface p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted">A–B Segment Loop</span>
            <div className="inline-flex items-center gap-1.5">
              <button
                type="button"
                onClick={onSetLoopA}
                className={`rounded-md px-2.5 py-1 text-xs font-medium tabular-nums ${loopA !== null ? 'bg-saffron text-white' : 'bg-subtle text-ink'}`}
              >
                {loopA !== null ? `A ${formatTime(loopA)}` : 'Set A'}
              </button>
              <button
                type="button"
                onClick={onSetLoopB}
                className={`rounded-md px-2.5 py-1 text-xs font-medium tabular-nums ${loopB !== null ? 'bg-saffron text-white' : 'bg-subtle text-ink'}`}
              >
                {loopB !== null ? `B ${formatTime(loopB)}` : 'Set B'}
              </button>
              {(loopA !== null || loopB !== null) && (
                <button
                  type="button"
                  onClick={onClearLoop}
                  className="rounded-md px-2 py-1 text-xs text-muted hover:text-ink"
                >
                  Clear A–B
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label htmlFor="np-speed" className="block text-[11px] text-muted">Speed</label>
              <select
                id="np-speed"
                value={soundSettings.playbackRate}
                onChange={(e) => onChangeSpeed(Number(e.target.value))}
                className="font-mono-tabular mt-1 w-full rounded-lg border border-line bg-subtle px-2 py-1.5 text-xs font-medium text-ink"
              >
                {SPEED_OPTIONS.map((r) => (
                  <option key={r} value={r}>{r}×</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="np-japa" className="block text-[11px] text-muted">Japa Loop</label>
              <select
                id="np-japa"
                value={soundSettings.japaTarget}
                onChange={(e) => onChangeJapaTarget(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-line bg-subtle px-2 py-1.5 text-xs font-medium text-ink"
              >
                {JAPA_TARGETS.map((j) => (
                  <option key={j.value} value={j.value}>{j.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="np-sleep" className="flex items-center gap-1 text-[11px] text-muted">
                <Timer className="h-3 w-3" aria-hidden="true" />
                Sleep {sleepRemainingSec !== null ? `(${formatTime(sleepRemainingSec)})` : ''}
              </label>
              <select
                id="np-sleep"
                value={soundSettings.sleepMode}
                onChange={(e) => onChangeSleepMode(e.target.value as SleepTimerMode)}
                className="mt-1 w-full rounded-lg border border-line bg-subtle px-2 py-1.5 text-xs font-medium text-ink"
              >
                {SLEEP_TIMER_OPTIONS.map((s) => (
                  <option key={s.value} value={s.value}>{s.label}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex items-center justify-between border-t border-line pt-3">
            <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-ink">
              <input
                type="checkbox"
                checked={soundSettings.autoPlayNext}
                onChange={onToggleAutoPlayNext}
                className="h-4 w-4 accent-[var(--accent-saffron)]"
              />
              Auto-play Next Track
            </label>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                onAddBookmark(sloka.id, bmLabel.trim() || `Verse at ${formatTime(currentTime)}`, currentTime);
                setBmLabel('');
              }}
              className="flex items-center gap-1.5"
            >
              <input
                type="text"
                value={bmLabel}
                onChange={(e) => setBmLabel(e.target.value)}
                placeholder="Bookmark label"
                aria-label="Quick bookmark label"
                className="w-28 rounded-lg border border-line bg-subtle px-2 py-1 text-xs text-ink sm:w-36"
              />
              <button
                type="submit"
                aria-label="Drop timestamp bookmark"
                className="inline-flex items-center gap-1 rounded-lg bg-saffron px-2.5 py-1 text-xs font-semibold text-white"
              >
                <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
                Save
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
