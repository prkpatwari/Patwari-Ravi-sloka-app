import { useEffect, useState } from 'react';
import { Image as ImageIcon, Trash2, Upload, X } from 'lucide-react';
import type { AppTab } from '../types/sloka';
import { DEFAULT_CATEGORIES, formatFileSize } from '../utils/audioUtils';
import {
  FEATURED_CATEGORY_WALLPAPERS,
  isSupportedWallpaperFile,
  makeCategoryWallpaperKey,
  makeTabWallpaperKey,
  MAX_WALLPAPER_BYTES,
  WORKSPACE_WALLPAPER_TABS,
} from '../utils/wallpaperUtils';

export interface WallpaperViewItem {
  targetKey: string;
  url: string;
  fileName: string;
  sizeBytes: number;
}

interface WallpaperModalProps {
  open: boolean;
  activeTab: AppTab;
  selectedCategory: string;
  customCategories: string[];
  availableCategories?: string[];
  wallpapers: Record<string, WallpaperViewItem>;
  overlayOpacity: number;
  onChangeOverlayOpacity: (opacity: number) => void;
  onUploadWallpaper: (targetKey: string, file: File) => Promise<void>;
  onRemoveWallpaper: (targetKey: string) => Promise<void>;
  onClearAllWallpapers: () => Promise<void>;
  onClose: () => void;
}

export function WallpaperModal({
  open,
  activeTab,
  selectedCategory,
  customCategories,
  availableCategories,
  wallpapers,
  overlayOpacity,
  onChangeOverlayOpacity,
  onUploadWallpaper,
  onRemoveWallpaper,
  onClearAllWallpapers,
  onClose,
}: WallpaperModalProps) {
  const [error, setError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [extraCategory, setExtraCategory] = useState<string>('Daily Chants');

  useEffect(() => {
    if (!open) {
      setError(null);
      setBusyKey(null);
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busyKey) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose, busyKey]);

  if (!open) return null;

  const baseCategories =
    availableCategories && availableCategories.length > 0
      ? availableCategories
      : [...DEFAULT_CATEGORIES, ...customCategories];
  const extraCategories = [
    ...baseCategories.filter(
      (c) => !(FEATURED_CATEGORY_WALLPAPERS as readonly string[]).includes(c)
    ),
    'Favorites',
  ];

  const handleSelectFile = async (targetKey: string, file: File | undefined) => {
    if (!file) return;
    setError(null);
    if (!isSupportedWallpaperFile(file)) {
      setError(`"${file.name}" is not a supported image. Choose JPG, PNG, WebP, or GIF.`);
      return;
    }
    if (file.size > MAX_WALLPAPER_BYTES) {
      setError(`"${file.name}" exceeds the 15 MB image limit.`);
      return;
    }
    setBusyKey(targetKey);
    try {
      await onUploadWallpaper(targetKey, file);
    } catch {
      setError(`Could not save "${file.name}". Please try another image.`);
    } finally {
      setBusyKey(null);
    }
  };

  const renderSlot = (targetKey: string, label: string, isCurrent: boolean) => {
    const item = wallpapers[targetKey];
    const inputId = `wallpaper-upload-${targetKey.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
    const isBusy = busyKey === targetKey;

    return (
      <div
        key={targetKey}
        className={`flex items-center gap-3 rounded-xl border p-3 transition-colors ${
          isCurrent
            ? 'border-[var(--accent-saffron)] bg-saffron-soft/45'
            : 'border-line bg-subtle/60'
        }`}
      >
        {/* Thumbnail */}
        <div className="flex h-12 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-line bg-surface">
          {item ? (
            <img
              src={item.url}
              alt={`${label} wallpaper preview`}
              className="h-full w-full object-cover"
            />
          ) : (
            <ImageIcon className="h-4 w-4 text-muted" aria-hidden="true" />
          )}
        </div>

        {/* Name & File Metadata */}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p className="truncate text-sm font-semibold text-ink">{label}</p>
            {isCurrent && (
              <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wide text-saffron">
                Active
              </span>
            )}
          </div>
          <p className="truncate text-xs text-muted">
            {item ? `${item.fileName} · ${formatFileSize(item.sizeBytes)}` : 'Default warm canvas'}
          </p>
        </div>

        {/* Upload / Remove */}
        <div className="flex shrink-0 items-center gap-1.5">
          <input
            id={inputId}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif"
            disabled={isBusy}
            onChange={(e) => {
              void handleSelectFile(targetKey, e.target.files?.[0]);
              e.target.value = '';
            }}
            className="sr-only"
          />
          <label
            htmlFor={inputId}
            className={`inline-flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors ${
              item
                ? 'border border-line bg-surface text-ink hover:bg-canvas'
                : 'bg-saffron text-white hover:bg-saffron-hover'
            }`}
          >
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            {isBusy ? 'Saving...' : item ? 'Change' : 'Upload'}
          </label>
          {item && (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void onRemoveWallpaper(targetKey)}
              aria-label={`Remove ${label} wallpaper`}
              title="Remove wallpaper"
              className="rounded-lg p-1.5 text-muted transition-colors hover:bg-red-100 hover:text-red-700 dark:hover:bg-red-950/60 dark:hover:text-red-400"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    );
  };

  const totalWallpapers = Object.keys(wallpapers).length;
  const extraKey = makeCategoryWallpaperKey(extraCategory);
  const configuredExtraKeys = Object.keys(wallpapers).filter(
    (k) =>
      k.startsWith('category:') &&
      !(FEATURED_CATEGORY_WALLPAPERS as readonly string[]).includes(k.slice(9)) &&
      k !== extraKey
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="wallpaper-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busyKey) onClose();
      }}
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-xl">
        <div className="flex items-start justify-between border-b border-line px-6 py-4">
          <div>
            <h2 id="wallpaper-modal-title" className="font-display text-xl font-semibold text-ink">
              Tab Wallpapers
            </h2>
            <p className="mt-0.5 text-xs text-muted">
              Upload custom images saved locally in the app for each tab or deity category.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close wallpaper dialog"
            className="rounded-lg p-1.5 text-muted hover:bg-subtle hover:text-ink"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-6">
          {error && (
            <p
              role="alert"
              className="rounded-lg bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800 dark:bg-red-950/60 dark:text-red-300"
            >
              {error}
            </p>
          )}

          {/* Readability Scrim Control */}
          <div className="rounded-xl border border-line bg-subtle/60 px-4 py-3">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="wallpaper-dim-slider" className="font-semibold text-ink">
                Background Softness / Readability Tint
              </label>
              <span className="font-mono-tabular font-medium text-saffron">
                {Math.round(overlayOpacity * 100)}%
              </span>
            </div>
            <input
              id="wallpaper-dim-slider"
              type="range"
              min={0.1}
              max={0.9}
              step={0.02}
              value={overlayOpacity}
              onChange={(e) => onChangeOverlayOpacity(Number(e.target.value))}
              className="studio-slider mt-2 w-full"
            />
          </div>

          {/* Workspace Tabs */}
          <section className="space-y-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">
              Workspace Tabs
            </h3>
            <div className="space-y-2">
              {WORKSPACE_WALLPAPER_TABS.map((tab) =>
                renderSlot(makeTabWallpaperKey(tab.id), tab.label, activeTab === tab.id)
              )}
            </div>
          </section>

          {/* Featured Category Tabs inside Library */}
          <section className="space-y-2.5">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">
                Library Category Tabs
              </h3>
              <p className="mt-0.5 text-[11px] text-muted">
                Overrides the Library wallpaper whenever you open that category tab.
              </p>
            </div>
            <div className="space-y-2">
              {FEATURED_CATEGORY_WALLPAPERS.map((cat) =>
                renderSlot(
                  makeCategoryWallpaperKey(cat),
                  cat,
                  activeTab === 'library' && selectedCategory === cat
                )
              )}
            </div>

            {/* Any other category selector */}
            <div className="pt-2">
              <div className="mb-2 flex items-center gap-2">
                <label htmlFor="wallpaper-extra-category" className="text-xs font-medium text-muted">
                  Other category:
                </label>
                <select
                  id="wallpaper-extra-category"
                  value={extraCategory}
                  onChange={(e) => setExtraCategory(e.target.value)}
                  className="rounded-lg border border-line bg-surface px-2.5 py-1 text-xs font-medium text-ink"
                >
                  {extraCategories.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              {renderSlot(
                extraKey,
                extraCategory,
                activeTab === 'library' && selectedCategory === extraCategory
              )}
              {configuredExtraKeys.length > 0 && (
                <div className="mt-2 space-y-2">
                  {configuredExtraKeys.map((k) => {
                    const catName = k.slice(9);
                    return renderSlot(
                      k,
                      catName,
                      activeTab === 'library' && selectedCategory === catName
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-line px-6 py-3.5">
          {totalWallpapers > 0 ? (
            <button
              type="button"
              disabled={Boolean(busyKey)}
              onClick={() => void onClearAllWallpapers()}
              className="text-xs font-medium text-red-700 hover:underline dark:text-red-400"
            >
              Reset all ({totalWallpapers})
            </button>
          ) : (
            <span className="text-xs text-muted">JPG, PNG, WebP, or GIF · Max 15 MB each</span>
          )}
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-saffron px-5 py-2 text-xs font-semibold text-white hover:bg-saffron-hover"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
