import { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Download,
  Pause,
  Pencil,
  Play,
  Search,
  Star,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  AudioFileSummary,
  LearningStatus,
  SlokaEntry,
  SortOption,
} from '../types/sloka';
import {
  DEFAULT_CATEGORIES,
  formatFileSize,
  formatTime,
} from '../utils/audioUtils';

interface LibraryViewProps {
  slokas: SlokaEntry[];
  totalCount: number;
  customCategories: string[];
  audioById: Record<string, AudioFileSummary>;
  activeSlokaId: string | null;
  isPlaying: boolean;
  searchQuery: string;
  selectedCategory: string;
  sortBy: SortOption;
  onSearchChange: (q: string) => void;
  onCategoryChange: (cat: string) => void;
  onSortChange: (sort: SortOption) => void;
  onSelectSloka: (slokaId: string, autoPlay: boolean) => void;
  onToggleFavorite: (slokaId: string) => void;
  onReorderQueue: (fromIdx: number, toIdx: number) => void;
  onOpenEdit: (sloka: SlokaEntry) => void;
  onDownloadAudio: (audioId: string) => void;
  onRequestDelete: (sloka: SlokaEntry) => void;
  onOpenUpload: () => void;
  onQuickDropFiles: (files: FileList) => void;
  onPlayCategorySequence: () => void;
  onClearFilters: () => void;
}

const STATUS_STYLE: Record<LearningStatus, string> = {
  New: 'text-muted',
  Practicing: 'text-saffron font-medium',
  Memorized: 'text-emerald-700 dark:text-emerald-400 font-medium',
};

export function LibraryView({
  slokas,
  totalCount,
  customCategories,
  audioById,
  activeSlokaId,
  isPlaying,
  searchQuery,
  selectedCategory,
  sortBy,
  onSearchChange,
  onCategoryChange,
  onSortChange,
  onSelectSloka,
  onToggleFavorite,
  onReorderQueue,
  onOpenEdit,
  onDownloadAudio,
  onRequestDelete,
  onOpenUpload,
  onQuickDropFiles,
  onPlayCategorySequence,
  onClearFilters,
}: LibraryViewProps) {
  const [draggingFile, setDraggingFile] = useState(false);
  const [dragRowIdx, setDragRowIdx] = useState<number | null>(null);

  const categoryTabs = [
    'All',
    ...DEFAULT_CATEGORIES,
    ...customCategories,
    'Favorites',
  ];

  const totalBytes = Object.values(audioById).reduce((sum, a) => sum + a.sizeBytes, 0);
  const playableCount = slokas.filter((s) => Boolean(s.audioId)).length;
  const playButtonLabel =
    selectedCategory === 'All' ? 'Play All' : `Play ${selectedCategory}`;

  return (
    <div
      className="space-y-5"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setDraggingFile(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDraggingFile(false);
      }}
      onDrop={(e) => {
        if (e.dataTransfer.files.length > 0) {
          e.preventDefault();
          setDraggingFile(false);
          onQuickDropFiles(e.dataTransfer.files);
        }
      }}
    >
      {/* Mobile Search Input */}
      <div className="relative md:hidden">
        <Search
          className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted"
          aria-hidden="true"
        />
        <label htmlFor="mobile-sloka-search" className="sr-only">
          Search slokas
        </label>
        <input
          id="mobile-sloka-search"
          type="search"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="Search title, Telugu, Devanagari, notes..."
          className="w-full rounded-lg border border-line bg-surface py-2 pr-3 pl-9 text-sm text-ink placeholder:text-muted"
        />
      </div>

      {/* Category Filter Strip + Sort */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          role="tablist"
          aria-label="Filter by category"
          className="flex flex-wrap gap-1.5"
        >
          {categoryTabs.map((cat) => {
            const active = selectedCategory === cat;
            return (
              <button
                key={cat}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => onCategoryChange(cat)}
                className={`shrink-0 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                  active
                    ? 'bg-saffron text-white'
                    : 'bg-subtle text-muted hover:text-ink'
                }`}
              >
                {cat}
              </button>
            );
          })}
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2.5 sm:justify-end">
          <span className="font-mono-tabular rounded-lg bg-surface px-2.5 py-1.5 text-xs text-muted border border-line">
            {slokas.length} of {totalCount} · {formatFileSize(totalBytes)}
          </span>
          {playableCount > 0 && (
            <button
              type="button"
              onClick={onPlayCategorySequence}
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-saffron px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-saffron-hover"
            >
              <Play className="h-3 w-3 fill-current" aria-hidden="true" />
              {playButtonLabel}
            </button>
          )}
          <label htmlFor="library-sort-select" className="sr-only">
            Sort slokas
          </label>
          <select
            id="library-sort-select"
            value={sortBy}
            onChange={(e) => onSortChange(e.target.value as SortOption)}
            className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs font-medium text-ink"
          >
            <option value="sequence">Stored Sequence</option>
            <option value="recent">Recently Added</option>
            <option value="title-asc">Title A–Z</option>
            <option value="played-desc">Most Played</option>
            <option value="duration-desc">Duration</option>
          </select>
        </div>
      </div>

      {/* Drop highlight strip */}
      {draggingFile && (
        <div className="rounded-xl border-2 border-dashed border-[var(--accent-saffron)] bg-saffron-soft px-5 py-6 text-center text-sm font-medium text-saffron">
          Drop MP3, WAV, M4A, AAC, OGG, FLAC, WebM, or Opus files to store inside the app
        </div>
      )}

      {/* Sloka Listing */}
      {totalCount === 0 ? (
        <div className="rounded-2xl border border-line bg-surface p-10 text-center">
          <Upload className="mx-auto h-8 w-8 text-saffron" aria-hidden="true" />
          <h2 className="font-display mt-3 text-xl font-semibold text-ink">
            No slokas stored yet
          </h2>
          <p className="mx-auto mt-1.5 max-w-md text-sm text-muted">
            Upload your audio files (MP3, WAV, M4A, AAC, OGG, FLAC, WebM, Opus)
            to store them privately inside this browser and practice daily.
          </p>
          <button
            type="button"
            onClick={onOpenUpload}
            className="mt-5 rounded-lg bg-saffron px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-saffron-hover"
          >
            + Upload Audio
          </button>
        </div>
      ) : slokas.length === 0 ? (
        <div className="rounded-2xl border border-line bg-surface p-10 text-center">
          <p className="text-sm font-semibold text-ink">
            {searchQuery.trim()
              ? 'No matching slokas'
              : `No slokas in ${selectedCategory} yet`}
          </p>
          <p className="mt-1 text-xs text-muted">
            {searchQuery.trim()
              ? 'Try clearing your search or choosing another category.'
              : `Upload audio into ${selectedCategory} or edit an existing sloka's category to build this sequence.`}
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            {!searchQuery.trim() && selectedCategory !== 'All' && selectedCategory !== 'Favorites' && (
              <button
                type="button"
                onClick={onOpenUpload}
                className="rounded-lg bg-saffron px-4 py-1.5 text-xs font-semibold text-white hover:bg-saffron-hover"
              >
                + Upload to {selectedCategory}
              </button>
            )}
            <button
              type="button"
              onClick={onClearFilters}
              className="rounded-lg border border-line bg-surface px-4 py-1.5 text-xs font-semibold text-ink hover:bg-subtle"
            >
              {searchQuery.trim() ? 'Clear Filters' : 'Show All Slokas'}
            </button>
          </div>
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-line bg-surface">
          <ul className="divide-y divide-[var(--border-line)]">
            {slokas.map((sloka, idx) => {
              const isActive = sloka.id === activeSlokaId;
              const audio = sloka.audioId ? audioById[sloka.audioId] : undefined;

              return (
                <li
                  key={sloka.id}
                  draggable
                  onDragStart={() => setDragRowIdx(idx)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    if (dragRowIdx !== null && dragRowIdx !== idx) {
                      onReorderQueue(dragRowIdx, idx);
                    }
                    setDragRowIdx(null);
                  }}
                  onDragEnd={() => setDragRowIdx(null)}
                  className={`flex flex-col gap-3 px-4 py-3.5 transition-colors sm:flex-row sm:items-center sm:px-5 ${
                    isActive ? 'bg-saffron-soft/55' : 'hover:bg-subtle/60'
                  }`}
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    {/* Play/Pause Button */}
                    <button
                      type="button"
                      onClick={() => onSelectSloka(sloka.id, true)}
                      aria-label={
                        isActive && isPlaying
                          ? `Pause ${sloka.title}`
                          : `Play ${sloka.title}`
                      }
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-colors ${
                        isActive
                          ? 'bg-saffron text-white'
                          : 'bg-subtle text-ink hover:bg-saffron hover:text-white'
                      }`}
                    >
                      {isActive && isPlaying ? (
                        <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
                      ) : (
                        <Play className="h-4 w-4 translate-x-[1px] fill-current" aria-hidden="true" />
                      )}
                    </button>

                    {/* Title + Clean Unboxed Metadata */}
                    <button
                      type="button"
                      onClick={() => onSelectSloka(sloka.id, false)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <p
                        className={`truncate text-[15px] font-semibold ${
                          isActive ? 'text-saffron' : 'text-ink'
                        }`}
                      >
                        {sloka.title}
                      </p>
                      <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted">
                        <span>{sloka.category}</span>
                        <span aria-hidden="true">·</span>
                        <span className={STATUS_STYLE[sloka.learningStatus]}>
                          {sloka.learningStatus}
                        </span>
                        {audio && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono-tabular">
                              {formatTime(audio.durationSec)}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono-tabular">
                              {audio.formatLabel} ({formatFileSize(audio.sizeBytes)})
                            </span>
                          </>
                        )}
                        {sloka.playCount > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums">
                              {sloka.playCount} {sloka.playCount === 1 ? 'play' : 'plays'}
                            </span>
                          </>
                        )}
                      </p>
                    </button>
                  </div>

                  {/* Row Actions */}
                  <div className="flex shrink-0 items-center justify-end gap-1 sm:gap-1.5">
                    <button
                      type="button"
                      onClick={() => onToggleFavorite(sloka.id)}
                      aria-pressed={sloka.favorite}
                      aria-label={
                        sloka.favorite
                          ? `Remove ${sloka.title} from favorites`
                          : `Favorite ${sloka.title}`
                      }
                      title="Favorite"
                      className={`rounded-lg p-2 transition-colors ${
                        sloka.favorite
                          ? 'text-saffron hover:bg-subtle'
                          : 'text-muted hover:bg-subtle hover:text-ink'
                      }`}
                    >
                      <Star
                        className={`h-4 w-4 ${sloka.favorite ? 'fill-current' : ''}`}
                        aria-hidden="true"
                      />
                    </button>

                    <div className="hidden items-center sm:flex">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => onReorderQueue(idx, idx - 1)}
                        aria-label={`Move ${sloka.title} up in queue`}
                        title="Move up"
                        className="rounded-lg p-1.5 text-muted hover:bg-subtle hover:text-ink disabled:opacity-30"
                      >
                        <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === slokas.length - 1}
                        onClick={() => onReorderQueue(idx, idx + 1)}
                        aria-label={`Move ${sloka.title} down in queue`}
                        title="Move down"
                        className="rounded-lg p-1.5 text-muted hover:bg-subtle hover:text-ink disabled:opacity-30"
                      >
                        <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => onOpenEdit(sloka)}
                      aria-label={`Edit ${sloka.title}`}
                      title="Edit title & details"
                      className="rounded-lg p-2 text-muted transition-colors hover:bg-subtle hover:text-ink"
                    >
                      <Pencil className="h-4 w-4" aria-hidden="true" />
                    </button>

                    {audio && (
                      <button
                        type="button"
                        onClick={() => onDownloadAudio(audio.id)}
                        aria-label={`Download ${sloka.title}`}
                        title="Download original file"
                        className="rounded-lg p-2 text-muted transition-colors hover:bg-subtle hover:text-ink"
                      >
                        <Download className="h-4 w-4" aria-hidden="true" />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => onRequestDelete(sloka)}
                      aria-label={`Delete ${sloka.title}`}
                      title="Delete audio"
                      className="rounded-lg p-2 text-muted transition-colors hover:bg-red-100 hover:text-red-700 dark:hover:bg-red-950/60 dark:hover:text-red-400"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
