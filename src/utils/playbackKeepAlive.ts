export interface SafeMediaPositionState {
  duration: number;
  playbackRate: number;
  position: number;
}

/**
 * Clamps a seek position safely into [0, duration] when duration is finite and positive.
 */
export function clampSeekPosition(positionSec: number, durationSec: number): number {
  const pos = Number.isFinite(positionSec) ? Math.max(0, positionSec) : 0;
  if (Number.isFinite(durationSec) && durationSec > 0) {
    return Math.min(pos, durationSec);
  }
  return pos;
}

/**
 * Builds a valid MediaPositionState payload for navigator.mediaSession.setPositionState,
 * returning null when duration/playbackRate are invalid (which would throw in browsers).
 */
export function buildMediaPositionState(
  durationSec: number,
  playbackRate: number,
  positionSec: number
): SafeMediaPositionState | null {
  if (!Number.isFinite(durationSec) || durationSec <= 0) return null;
  const safeRate =
    Number.isFinite(playbackRate) && playbackRate > 0 ? playbackRate : 1;
  const safePos = clampSeekPosition(positionSec, durationSec);
  return {
    duration: durationSec,
    playbackRate: safeRate,
    position: safePos,
  };
}

/**
 * Inline saffron diya SVG artwork data URI for Media Session lock-screen cards.
 */
export function getMediaArtworkDataUri(): string {
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">' +
    '<rect width="256" height="256" rx="48" fill="#C45A1A"/>' +
    '<path d="M128 34c11 25 32 45 32 72a32 32 0 0 1-64 0c0-27 21-47 32-72Z" fill="#FFF7EB"/>' +
    '<path d="M44 156c0 46 38 74 84 74s84-28 84-74c0-7-5-12-12-12H56c-7 0-12 5-12 12Z" fill="#FFF7EB"/>' +
    '</svg>';
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
