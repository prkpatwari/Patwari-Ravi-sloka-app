import { useEffect, useState } from 'react';
import { Play, Sparkles, X } from 'lucide-react';
import {
  DEITY_ANIMATION_LIST,
  DEITY_ANIMATION_MAP,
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
  const [selectedKey, setSelectedKey] = useState<DeityAnimationKey>('devi');

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const activeModel = DEITY_ANIMATION_MAP[selectedKey];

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
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-line bg-surface p-5 shadow-2xl sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2
              id="divine-celebrations-title"
              className="font-display flex items-center gap-2 text-xl font-semibold text-ink"
            >
              <Sparkles className="h-5 w-5 text-saffron" aria-hidden="true" />
              Festival Celebrations
            </h2>
            <p className="mt-1 text-xs text-muted">
              Choose a Hindu holiday theme to preview its sacred greeting and play a full-screen flower &amp; bell blessing animation.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close festival celebrations menu"
            className="rounded-lg p-1.5 text-muted hover:bg-subtle hover:text-ink"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Selected Holiday Model Preview Stage */}
        <div
          style={{
            borderColor: activeModel.accentColor + '55',
            backgroundColor: activeModel.accentColor + '10',
          }}
          className="mt-4 flex flex-col items-center gap-3 rounded-2xl border p-4 text-center sm:flex-row sm:text-left"
        >
          <DeityEmblemSvg
            animationKey={activeModel.key}
            animate={false}
            className="h-16 w-16 shrink-0 drop-shadow-sm"
          />
          <div className="min-w-0 flex-1">
            <p
              style={{ color: activeModel.accentColor }}
              className="text-[11px] font-semibold tracking-[0.14em] uppercase"
            >
              {activeModel.festivalName}
            </p>
            <p className="font-display text-lg font-semibold text-ink">
              {activeModel.greeting}
            </p>
            <p className="text-xs text-muted">{activeModel.subGreeting}</p>
          </div>
          <button
            type="button"
            onClick={() => {
              onTrigger(activeModel.key);
              onClose();
            }}
            style={{ backgroundColor: activeModel.accentColor }}
            className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg px-4 text-xs font-semibold text-white shadow-sm transition-opacity hover:opacity-90"
          >
            <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
            <span>Play Animation</span>
          </button>
        </div>

        {/* 6 Holiday Model Cards */}
        <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          {DEITY_ANIMATION_LIST.map((item) => {
            const isSelected = item.key === selectedKey;
            return (
              <button
                key={item.key}
                type="button"
                aria-pressed={isSelected}
                onClick={() => setSelectedKey(item.key)}
                onDoubleClick={() => {
                  onTrigger(item.key);
                  onClose();
                }}
                style={
                  isSelected
                    ? {
                        borderColor: item.accentColor,
                        backgroundColor: item.accentColor + '14',
                      }
                    : undefined
                }
                className={`group flex flex-col items-center rounded-xl border p-3 text-center transition-all hover:-translate-y-0.5 hover:shadow-md ${
                  isSelected
                    ? 'shadow-sm'
                    : 'border-line bg-subtle hover:border-[var(--accent-saffron)] hover:bg-saffron-soft'
                }`}
              >
                <DeityEmblemSvg
                  animationKey={item.key}
                  animate={false}
                  className="h-12 w-12 transition-transform group-hover:scale-105"
                />
                <span className="mt-2 text-xs font-semibold text-ink">{item.label}</span>
                <span className="mt-0.5 text-[11px] text-muted">{item.festivalName}</span>
              </button>
            );
          })}
        </div>

        <label
          htmlFor="auto-deity-celebration-toggle"
          className="mt-4 flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-line bg-subtle px-4 py-3 text-xs"
        >
          <div>
            <p className="font-semibold text-ink">Auto-play celebration on deity tabs</p>
            <p className="text-muted">
              Plays the matching blessing animation when opening Devi, Shiva, Vishnu, or custom deity tabs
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

