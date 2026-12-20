import { useCallback, useRef } from 'react';
import type { SlokaBookmark } from '../types/sloka';
import { clampNumber, formatTime } from '../utils/audioUtils';

interface WaveformScrubberProps {
  peaks: number[];
  currentTime: number;
  duration: number;
  loopA: number | null;
  loopB: number | null;
  bookmarks: SlokaBookmark[];
  isPlaying?: boolean;
  disabled?: boolean;
  onSeek: (timeSec: number) => void;
  onDragLoopChange?: (which: 'A' | 'B', timeSec: number) => void;
}

export function WaveformScrubber({
  peaks,
  currentTime,
  duration,
  loopA,
  loopB,
  bookmarks,
  isPlaying = false,
  disabled = false,
  onSeek,
  onDragLoopChange,
}: WaveformScrubberProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const dragModeRef = useRef<'seek' | 'A' | 'B' | null>(null);

  const safeDuration = duration > 0 ? duration : 1;
  const progressRatio = duration > 0 ? clampNumber(currentTime / safeDuration, 0, 1) : 0;
  const remainingSec = Math.max(0, duration - currentTime);

  const timeFromClientX = useCallback(
    (clientX: number) => {
      if (!trackRef.current || duration <= 0) return 0;
      const rect = trackRef.current.getBoundingClientRect();
      const ratio = clampNumber((clientX - rect.left) / Math.max(rect.width, 1), 0, 1);
      return ratio * duration;
    },
    [duration]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || duration <= 0) return;
    dragModeRef.current = 'seek';
    e.currentTarget.setPointerCapture(e.pointerId);
    onSeek(timeFromClientX(e.clientX));
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const mode = dragModeRef.current;
    if (!mode || disabled || duration <= 0) return;
    const t = timeFromClientX(e.clientX);
    if (mode === 'seek') {
      onSeek(t);
    } else if (onDragLoopChange) {
      onDragLoopChange(mode, t);
    }
  };

  const handlePointerUp = () => {
    dragModeRef.current = null;
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (disabled || duration <= 0) return;
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      onSeek(clampNumber(currentTime + 5, 0, duration));
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      onSeek(clampNumber(currentTime - 5, 0, duration));
    } else if (e.key === 'Home') {
      e.preventDefault();
      onSeek(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      onSeek(duration);
    }
  };

  const hasValidLoop = loopA !== null && loopB !== null && duration > 0 && loopB > loopA;
  const loopLeftPct = hasValidLoop ? clampNumber((loopA / safeDuration) * 100, 0, 100) : 0;
  const loopWidthPct = hasValidLoop
    ? clampNumber(((loopB - loopA) / safeDuration) * 100, 0, 100 - loopLeftPct)
    : 0;
  const draggableHandles = Boolean(onDragLoopChange) && !disabled && duration > 0;

  return (
    <div className="space-y-2">
      <div
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label="Audio playback progress"
        aria-valuemin={0}
        aria-valuemax={Math.round(duration)}
        aria-valuenow={Math.round(currentTime)}
        aria-valuetext={`${formatTime(currentTime)} elapsed, ${formatTime(remainingSec)} remaining`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onKeyDown={handleKeyDown}
        className={`relative flex h-24 w-full select-none items-center rounded-xl bg-subtle px-3 py-2 touch-none ${
          disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'
        }`}
      >
        <div ref={trackRef} className="relative flex h-full w-full items-center">
          {/* A–B Loop Highlight */}
          {hasValidLoop && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-0 bottom-0 rounded-sm border-y border-[var(--accent-saffron)] bg-[var(--accent-saffron)]/15"
              style={{
                left: `${loopLeftPct}%`,
                width: `${Math.max(0.5, loopWidthPct)}%`,
              }}
            />
          )}

          {/* Waveform Bars */}
          <div className="relative z-10 flex h-full w-full items-center justify-between gap-[2px]">
            {peaks.map((peak, idx) => {
              const barRatio = idx / Math.max(peaks.length - 1, 1);
              const barSec = barRatio * safeDuration;
              const played = barRatio <= progressRatio;
              const insideLoop =
                hasValidLoop && barSec >= (loopA as number) && barSec <= (loopB as number);
              const pulse = isPlaying && Math.abs(barRatio - progressRatio) < 0.03 ? 1.15 : 1;
              const hPct = Math.round(Math.max(12, Math.min(100, peak * 100 * pulse)));
              return (
                <span
                  key={idx}
                  aria-hidden="true"
                  className={`block flex-1 rounded-full transition-colors duration-75 ${
                    played
                      ? 'bg-saffron'
                      : insideLoop
                      ? 'bg-[#D9955B] dark:bg-[#8E5728]'
                      : 'bg-[#C9BBA7] dark:bg-[#493F36]'
                  }`}
                  style={{ height: `${hPct}%` }}
                />
              );
            })}
          </div>

          {/* Live Playhead */}
          {duration > 0 && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute top-0 bottom-0 z-20 w-[2px] -translate-x-1/2 rounded-full bg-ink/80"
              style={{ left: `${progressRatio * 100}%` }}
            />
          )}

          {/* Loop A Marker / Draggable Handle */}
          {loopA !== null && duration > 0 && (
            draggableHandles ? (
              <div
                role="slider"
                tabIndex={0}
                aria-label="Loop start time A"
                aria-valuemin={0}
                aria-valuemax={Number(duration.toFixed(2))}
                aria-valuenow={Number(loopA.toFixed(2))}
                aria-valuetext={`${loopA.toFixed(2)} seconds`}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  dragModeRef.current = 'A';
                  e.currentTarget.parentElement?.parentElement?.setPointerCapture(e.pointerId);
                }}
                onKeyDown={(e) => {
                  if (!onDragLoopChange) return;
                  if (e.key === 'ArrowRight') {
                    e.preventDefault();
                    e.stopPropagation();
                    onDragLoopChange('A', clampNumber(loopA + (e.shiftKey ? 0.5 : 0.1), 0, duration));
                  } else if (e.key === 'ArrowLeft') {
                    e.preventDefault();
                    e.stopPropagation();
                    onDragLoopChange('A', clampNumber(loopA - (e.shiftKey ? 0.5 : 0.1), 0, duration));
                  }
                }}
                style={{ left: `${clampNumber((loopA / safeDuration) * 100, 0, 100)}%` }}
                className="absolute top-0 bottom-0 z-30 flex w-6 -translate-x-1/2 cursor-ew-resize items-center justify-center focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-saffron)]"
              >
                <span className="h-full w-[2.5px] bg-saffron" />
                <span className="absolute top-0.5 left-1/2 flex h-5 w-4 items-center justify-center rounded-r bg-saffron text-[9px] font-bold text-white shadow">
                  A
                </span>
              </div>
            ) : (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute top-0.5 z-20 -translate-x-1/2 rounded bg-saffron px-1 text-[9px] font-semibold text-white"
                style={{ left: `${clampNumber((loopA / safeDuration) * 100, 3, 97)}%` }}
              >
                A
              </span>
            )
          )}

          {/* Loop B Marker / Draggable Handle */}
          {loopB !== null && duration > 0 && (
            draggableHandles ? (
              <div
                role="slider"
                tabIndex={0}
                aria-label="Loop end time B"
                aria-valuemin={0}
                aria-valuemax={Number(duration.toFixed(2))}
                aria-valuenow={Number(loopB.toFixed(2))}
                aria-valuetext={`${loopB.toFixed(2)} seconds`}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  dragModeRef.current = 'B';
                  e.currentTarget.parentElement?.parentElement?.setPointerCapture(e.pointerId);
                }}
                onKeyDown={(e) => {
                  if (!onDragLoopChange) return;
                  if (e.key === 'ArrowRight') {
                    e.preventDefault();
                    e.stopPropagation();
                    onDragLoopChange('B', clampNumber(loopB + (e.shiftKey ? 0.5 : 0.1), 0, duration));
                  } else if (e.key === 'ArrowLeft') {
                    e.preventDefault();
                    e.stopPropagation();
                    onDragLoopChange('B', clampNumber(loopB - (e.shiftKey ? 0.5 : 0.1), 0, duration));
                  }
                }}
                style={{ left: `${clampNumber((loopB / safeDuration) * 100, 0, 100)}%` }}
                className="absolute top-0 bottom-0 z-30 flex w-6 -translate-x-1/2 cursor-ew-resize items-center justify-center focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-saffron)]"
              >
                <span className="h-full w-[2.5px] bg-saffron" />
                <span className="absolute top-0.5 right-1/2 flex h-5 w-4 items-center justify-center rounded-l bg-saffron text-[9px] font-bold text-white shadow">
                  B
                </span>
              </div>
            ) : (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute top-0.5 z-20 -translate-x-1/2 rounded bg-saffron px-1 text-[9px] font-semibold text-white"
                style={{ left: `${clampNumber((loopB / safeDuration) * 100, 3, 97)}%` }}
              >
                B
              </span>
            )
          )}

          {duration > 0 &&
            bookmarks.map((bm) => (
              <span
                key={bm.id}
                title={`${bm.label} (${formatTime(bm.timeSec)})`}
                aria-hidden="true"
                className="pointer-events-none absolute bottom-0.5 z-20 h-2.5 w-[2px] -translate-x-1/2 rounded-full bg-saffron"
                style={{ left: `${clampNumber((bm.timeSec / safeDuration) * 100, 1, 99)}%` }}
              />
            ))}
        </div>
      </div>

      <div className="font-mono-tabular flex items-center justify-between text-xs text-muted">
        <span>{formatTime(currentTime)}</span>
        <span className="font-sans text-[11px]">
          {hasValidLoop
            ? `Repeating section: ${formatTime(loopA)} – ${formatTime(loopB)}`
            : 'Click waveform to seek · Drag A/B handles to adjust loop'}
        </span>
        <span>−{formatTime(remainingSec)}</span>
      </div>
    </div>
  );
}
