import { ChevronUp, Cloud, Pause, Play, Power, SkipBack, SkipForward, Sparkles } from 'lucide-react';
import type { SlokaEntry, SoundSettings } from '../types/sloka';
import { clampNumber, formatFileSize, formatTime } from '../utils/audioUtils';

interface BottomMiniPlayerProps {
  activeSloka: SlokaEntry | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  japaDone: number;
  soundSettings: SoundSettings;
  sleepRemainingSec: number | null;
  storageBytes: number;
  hasDriveBackups?: boolean;
  cloudOnlyCount?: number;
  hasActiveCelebration?: boolean;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onExpand: () => void;
  onOpenDrive: () => void;
  onOpenCelebrations: () => void;
  onExitApp: () => void;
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
  storageBytes,
  hasDriveBackups = false,
  cloudOnlyCount = 0,
  hasActiveCelebration = false,
  onTogglePlay,
  onPrev,
  onNext,
  onExpand,
  onOpenDrive,
  onOpenCelebrations,
  onExitApp,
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
      aria-label="Audio mini player and quick actions"
      className="fixed right-0 bottom-0 left-0 z-30 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_16px_rgba(30,26,23,0.06)] dark:shadow-[0_-4px_16px_rgba(0,0,0,0.35)]"
    >
      {/* Progress bar along top */}
      <div aria-hidden="true" className="pointer-events-none absolute top-0 right-0 left-0 h-[2.5px] bg-subtle">
        <div
          className="h-full bg-saffron transition-[width] duration-75"
          style={{ width: `${pct}%` }}
        />
      </div>

      {/* Row 1: Now Playing Mini Controls */}
      <div className="mx-auto flex h-14 max-w-[1360px] items-center justify-between gap-2 px-3 sm:h-16 sm:gap-4 sm:px-6">
        <button
          type="button"
          onClick={onExpand}
          disabled={!activeSloka}
          aria-label="Expand full screen player"
          className="flex min-w-0 flex-1 items-center gap-2.5 text-left disabled:opacity-60 sm:gap-3"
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
                      <span className="font-medium text-saffron">{japaReadout}</span>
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

      {/* Row 2: Thumb-Friendly Bottom Actions (Drive Sync · Festivals · Exit App) */}
      <nav
        aria-label="Quick app actions"
        className="border-t border-line bg-subtle"
      >
        <div className="mx-auto flex h-11 max-w-[1360px] items-center justify-between gap-2 px-3 sm:gap-3 sm:px-6">
          <div className="flex flex-1 items-center gap-1.5 sm:flex-initial sm:gap-2">
            <button
              type="button"
              onClick={onOpenDrive}
              aria-label="Google Drive backup and restore"
              className={`inline-flex h-8 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 text-xs font-semibold transition-colors sm:flex-initial sm:px-3.5 ${
                hasDriveBackups
                  ? 'border-emerald-600/45 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-500/40 dark:bg-emerald-950/40 dark:text-emerald-300'
                  : 'border-line bg-surface text-ink hover:border-[var(--accent-saffron)] hover:bg-saffron-soft'
              }`}
            >
              <Cloud className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{hasDriveBackups ? 'Drive Synced' : 'Drive Sync'}</span>
              {cloudOnlyCount > 0 && (
                <span className="font-mono-tabular rounded bg-saffron/15 px-1 py-0.5 text-[10px] leading-none text-saffron">
                  {cloudOnlyCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={onOpenCelebrations}
              aria-label="Divine celebration animations"
              className={`inline-flex h-8 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 text-xs font-semibold transition-colors sm:flex-initial sm:px-3.5 ${
                hasActiveCelebration
                  ? 'border-[var(--accent-saffron)] bg-saffron-soft text-saffron'
                  : 'border-line bg-surface text-saffron hover:border-[var(--accent-saffron)] hover:bg-saffron-soft'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Festivals</span>
            </button>
          </div>

          <span className="font-mono-tabular hidden text-[11px] text-muted md:inline">
            {formatFileSize(storageBytes)} stored inside app
          </span>

          <button
            type="button"
            onClick={onExitApp}
            aria-label="Exit app"
            className="inline-flex h-8 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-line bg-surface px-3 text-xs font-semibold text-muted transition-colors hover:border-red-300 hover:bg-red-50 hover:text-red-700 sm:px-3.5 dark:hover:border-red-900 dark:hover:bg-red-950/60 dark:hover:text-red-400"
          >
            <Power className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Exit App</span>
          </button>
        </div>
      </nav>
    </div>
  );
}

