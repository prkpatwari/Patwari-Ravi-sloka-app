import { Image as ImageIcon, Moon, Search, Sun, Upload } from 'lucide-react';
import type { StorageUsageInfo } from '../types/sloka';
import { formatFileSize } from '../utils/audioUtils';

interface TopBarProps {
  searchQuery: string;
  onSearchChange: (query: string) => void;
  storageInfo: StorageUsageInfo;
  darkMode: boolean;
  hasActiveWallpaper: boolean;
  onToggleDarkMode: () => void;
  onOpenWallpapers: () => void;
  onOpenUpload: () => void;
  onGoHome: () => void;
}

export function TopBar({
  searchQuery,
  onSearchChange,
  storageInfo,
  darkMode,
  hasActiveWallpaper,
  onToggleDarkMode,
  onOpenWallpapers,
  onOpenUpload,
  onGoHome,
}: TopBarProps) {
  const displayBytes = storageInfo.blobBytes;
  const nearLimit =
    storageInfo.estimateUsageBytes !== null &&
    storageInfo.estimateQuotaBytes !== null &&
    storageInfo.estimateQuotaBytes > 0 &&
    storageInfo.estimateUsageBytes / storageInfo.estimateQuotaBytes > 0.85;

  return (
    <header className="sticky top-0 z-30 border-b border-line bg-surface pt-[env(safe-area-inset-top)]">
      <div className="mx-auto flex h-14 max-w-[1360px] items-center justify-between gap-2 px-3 sm:h-16 sm:gap-4 sm:px-6">
        {/* Logo + Title */}
        <button
          type="button"
          onClick={onGoHome}
          title="Library Home · Tap diya for festival animation"
          className="flex min-w-0 flex-1 items-center gap-2 text-left sm:flex-initial"
        >
          <span
            aria-hidden="true"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-saffron text-white shadow-sm sm:h-9 sm:w-9"
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4 fill-current sm:h-[18px] sm:w-[18px]" aria-hidden="true">
              <path d="M12 2.5c.9 2.1 2.7 3.8 2.7 6.1a2.7 2.7 0 0 1-5.4 0C9.3 6.3 11.1 4.6 12 2.5ZM4.5 13.5c0 4 3.4 6.5 7.5 6.5s7.5-2.5 7.5-6.5c0-.6-.4-1-1-1h-13c-.6 0-1 .4-1 1Z" />
            </svg>
          </span>
          <span className="font-display truncate text-[15.5px] font-semibold tracking-tight text-ink sm:text-[19px]">
            Patwari Ravi Sloka Player
          </span>
        </button>

        {/* Desktop Search Bar */}
        <div className="relative hidden max-w-sm flex-1 md:block">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted"
            aria-hidden="true"
          />
          <label htmlFor="global-sloka-search" className="sr-only">
            Search slokas
          </label>
          <input
            id="global-sloka-search"
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search title, Telugu, Devanagari, notes..."
            className="w-full rounded-lg border border-line bg-subtle py-2 pr-3 pl-9 text-sm text-ink placeholder:text-muted focus:bg-surface"
          />
        </div>

        {/* Right Controls: Storage + Wallpapers + Theme + Upload */}
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <span
            title={
              storageInfo.estimateUsageBytes !== null && storageInfo.estimateQuotaBytes !== null
                ? `Audio stored: ${formatFileSize(displayBytes)} · Browser quota: ${formatFileSize(
                    storageInfo.estimateQuotaBytes
                  )}`
                : `Audio stored inside app: ${formatFileSize(displayBytes)}`
            }
            className={`font-mono-tabular hidden whitespace-nowrap text-xs xl:inline ${
              nearLimit ? 'font-semibold text-red-700 dark:text-red-400' : 'text-muted'
            }`}
          >
            {formatFileSize(displayBytes)} stored
          </span>

          <button
            type="button"
            onClick={onOpenWallpapers}
            aria-label="Manage tab wallpapers"
            title="Tab wallpapers"
            className={`inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border px-2 transition-colors sm:px-2.5 ${
              hasActiveWallpaper
                ? 'border-[var(--accent-saffron)] bg-saffron-soft text-saffron'
                : 'border-line bg-surface text-ink hover:bg-subtle'
            }`}
          >
            <ImageIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="hidden text-xs font-medium lg:inline">Wallpapers</span>
          </button>

          <button
            type="button"
            onClick={onToggleDarkMode}
            aria-label={darkMode ? 'Switch to Light mode' : 'Switch to Night Chanting dark mode'}
            title={darkMode ? 'Switch to Light mode' : 'Night Chanting dark mode'}
            className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-line bg-surface px-2 text-ink transition-colors hover:bg-subtle sm:px-2.5"
          >
            {darkMode ? (
              <Sun className="h-4 w-4 shrink-0 text-saffron" aria-hidden="true" />
            ) : (
              <Moon className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span className="hidden text-xs font-medium lg:inline">
              {darkMode ? 'Light' : 'Night'}
            </span>
          </button>

          <button
            type="button"
            onClick={onOpenUpload}
            aria-label="Upload audio"
            title="Upload Audio"
            className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-saffron px-2.5 text-xs font-semibold text-white transition-colors hover:bg-saffron-hover sm:px-4 sm:text-sm"
          >
            <Upload className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Upload</span>
            <span className="hidden sm:inline">Audio</span>
          </button>
        </div>
      </div>
    </header>
  );
}

