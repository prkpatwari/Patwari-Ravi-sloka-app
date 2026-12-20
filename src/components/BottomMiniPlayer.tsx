import { ChevronUp, Pause, Play, SkipBack, SkipForward } from 'lucide-react';
import type { SlokaEntry, SoundSettings } from '../types/sloka';
import { clampNumber, formatTime } from '../utils/audioUtils';

interface BottomMiniPlayerProps {
  activeSloka: SlokaEntry | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  japaDone: number;
  soundSettings: SoundSettings;
  sleepRemainingSec: number | null;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onExpand: () => void;
  queueContext?: { label: string; index: number; total: number } | null;
}

export function BottomMiniPlayer({
  activeSloka,
  isPlaying,
  currentTime,
  duration,
  japaDone,
  soundSettings,
  sleepRemainingSec,
  onTogglePlay,
  onPrev,
  onNext,
  onExpand,
  queueContext = null,
}: BottomMiniPlayerProps) {
  const pct = duration > 0 ? clampNumber((currentTime / duration) * 100, 0, 100) : 0;

  const japaReadout =
    soundSettings.japaTarget === -1
      ? `Chant ${japaDone + 1} / ∞`
      : soundSettings.japaTarget > 1
      ? `Chant ${Math.min(japaDone + 1, soundSettings.japaTarget)} / ${soundSettings.japaTarget}`
      : '';

  return (
    <div
      role="region"
      aria-label="Audio mini player"
      className="fixed right-0 bottom-0 left-0 z-30 h-16 border-t border-line bg-surface"
    >
      {/* Progress bar along top */}
      <div aria-hidden="true" className="pointer-events-none absolute top-0 right-0 left-0 h-[2px] bg-subtle">
        <div
          className="h-full bg-saffron transition-[width] duration-75"
          style={{ width: `${pct}%` }}
        />
      </div>

      <div className="mx-auto flex h-full max-w-[1360px] items-center justify-between gap-2 px-4 sm:gap-4 sm:px-6">
        {/* Clickable Track Summary to Expand Full-Screen Now Playing */}
        <button
          type="button"
          onClick={onExpand}
          disabled={!activeSloka}
          aria-label="Expand full screen player"
          className="flex min-w-0 flex-1 items-center gap-3 text-left disabled:opacity-60"
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-saffron-soft text-saffron">
            <ChevronUp className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-ink">
              {activeSloka ? activeSloka.title : 'No sloka selected'}
            </p>
            <p className="truncate text-xs text-muted">
              {activeSloka ? (
                <>
                  <span>
                    {queueContext
                      ? `${queueContext.label} (${queueContext.index + 1}/${queueContext.total})`
                      : activeSloka.category}
                  </span>
                  <span aria-hidden="true"> · </span>
                  <span className="font-mono-tabular">
                    {formatTime(currentTime)} / {formatTime(duration)}
                  </span>
                  {japaReadout && (
                    <>
                      <span aria-hidden="true"> · </span>
                      <span className="text-saffron font-medium">{japaReadout}</span>
                    </>
                  )}
                  {sleepRemainingSec !== null && (
                    <>
                      <span aria-hidden="true"> · </span>
                      <span className="font-mono-tabular">Sleep {formatTime(sleepRemainingSec)}</span>
                    </>
                  )}
                </>
              ) : (
                'Choose a sloka or upload audio'
              )}
            </p>
          </div>
        </button>

        {/* Quick Transport */}
        <div className="flex shrink-0 items-center gap-1 sm:gap-2">
          <span className="font-mono-tabular hidden text-xs text-muted md:inline">
            {soundSettings.playbackRate.toFixed(soundSettings.playbackRate === 1 ? 1 : 2)}×
          </span>
          <button
            type="button"
            onClick={onPrev}
            disabled={!activeSloka}
            aria-label="Previous track"
            className="flex h-9 w-9 items-center justify-center rounded-full text-ink transition-colors hover:bg-subtle disabled:opacity-40"
          >
            <SkipBack className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onTogglePlay}
            disabled={!activeSloka}
            aria-label={isPlaying ? 'Pause playback' : 'Play playback'}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-saffron text-white transition-colors hover:bg-saffron-hover disabled:opacity-40"
          >
            {isPlaying ? (
              <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
            ) : (
              <Play className="h-4 w-4 translate-x-[1px] fill-current" aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            onClick={onNext}
            disabled={!activeSloka}
            aria-label="Next track"
            className="flex h-9 w-9 items-center justify-center rounded-full text-ink transition-colors hover:bg-subtle disabled:opacity-40"
          >
            <SkipForward className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
