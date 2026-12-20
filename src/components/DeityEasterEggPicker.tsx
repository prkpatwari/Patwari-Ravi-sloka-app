import { useEffect } from 'react';
import { Sparkles, X } from 'lucide-react';
import {
  DEITY_ANIMATION_LIST,
  type DeityAnimationKey,
} from '../utils/deityAnimations';
import { DeityEmblemSvg } from './DeityCelebrationOverlay';

interface DeityEasterEggPickerProps {
  open: boolean;
  autoPlayOnDeityTab: boolean;
  onToggleAutoPlay: (enabled: boolean) => void;
  onTrigger: (key: DeityAnimationKey) => void;
  onClose: () => void;
}

export function DeityEasterEggPicker({
  open,
  autoPlayOnDeityTab,
  onToggleAutoPlay,
  onTrigger,
  onClose,
}: DeityEasterEggPickerProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="divine-celebrations-title"
      className="fixed inset-0 z-[65] flex items-center justify-center bg-black/50 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg rounded-2xl border border-line bg-surface p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2
              id="divine-celebrations-title"
              className="font-display flex items-center gap-2 text-xl font-semibold text-ink"
            >
              <Sparkles className="h-5 w-5 text-saffron" aria-hidden="true" />
              Divine Celebrations
            </h2>
            <p className="mt-1 text-xs text-muted">
              Tap any deity card to play a festive flower & symbol blessing across your screen, like holiday doodles.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close divine celebrations menu"
            className="rounded-lg p-1.5 text-muted hover:bg-subtle hover:text-ink"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          {DEITY_ANIMATION_LIST.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => {
                onTrigger(item.key);
                onClose();
              }}
              className="group flex flex-col items-center rounded-xl border border-line bg-subtle p-3.5 text-center transition-all hover:-translate-y-0.5 hover:border-[var(--accent-saffron)] hover:bg-saffron-soft hover:shadow-md"
            >
              <DeityEmblemSvg
                animationKey={item.key}
                animate={false}
                className="h-12 w-12 transition-transform group-hover:scale-110"
              />
              <span className="mt-2 text-xs font-semibold text-ink">{item.label}</span>
              <span className="mt-0.5 text-[11px] text-muted">{item.festivalName}</span>
            </button>
          ))}
        </div>

        <label
          htmlFor="auto-deity-celebration-toggle"
          className="mt-4 flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-line bg-subtle px-4 py-3 text-xs"
        >
          <div>
            <p className="font-semibold text-ink">Auto-celebrate on deity tabs</p>
            <p className="text-muted">
              Plays a gentle blessing shower when switching to Devi, Shiva, Vishnu, or custom deity tabs
            </p>
          </div>
          <input
            id="auto-deity-celebration-toggle"
            type="checkbox"
            checked={autoPlayOnDeityTab}
            onChange={(e) => onToggleAutoPlay(e.target.checked)}
            className="h-4 w-4 shrink-0 accent-[var(--accent-saffron)]"
          />
        </label>
      </div>
    </div>
  );
}
