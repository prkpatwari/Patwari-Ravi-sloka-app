import { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  Check,
  Cloud,
  CloudDownload,
  Download,
  FolderDown,
  FolderInput,
  FolderMinus,
  Image as ImageIcon,
  Music,
  Pause,
  Pencil,
  Play,
  Plus,
  Search,
  Share2,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  AudioFileSummary,
  LearningStatus,
  SlokaAttachmentCounts,
  SlokaAttachmentKind,
  SlokaCategory,
  SlokaEntry,
  SortOption,
} from '../types/sloka';
import {
  DEFAULT_CATEGORIES,
  formatFileSize,
  formatTime,
} from '../utils/audioUtils';
import { getCategoryColorTheme } from '../utils/categoryTheme';
import { isSpecificCategoryTab, validateCategoryName } from '../utils/categoryUtils';

interface LibraryViewProps {
  slokas: SlokaEntry[];
  totalCount: number;
  customCategories: string[];
  availableCategories?: string[];
  categoryCounts?: Record<string, number>;
  darkMode?: boolean;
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
  onMoveSlokaToCategory: (slokaId: string, targetCategory: SlokaCategory) => void;
  onAddCustomCategory: (name: string) => boolean;
  onRequestDeleteCategory: (category: string) => void;
  onOpenEdit: (sloka: SlokaEntry) => void;
  onDownloadAudio: (audioId: string) => void;
  onSaveToMusicFolder: (audioId: string) => void;
  onOpenAudioActions: (sloka: SlokaEntry, audio: AudioFileSummary) => void;
  onSaveAllToSlokasFolder: () => void;
  savingSlokasFolder?: boolean;
  onRequestDelete: (sloka: SlokaEntry) => void;
  onOpenUpload: (targetCategory?: SlokaCategory) => void;
  onOpenDriveRestore: () => void;
  onQuickDropFiles: (files: FileList) => void;
  onPlayCategorySequence: () => void;
  onClearFilters: () => void;
  attachmentCountsBySloka?: Record<string, SlokaAttachmentCounts>;
  onOpenAttachments?: (sloka: SlokaEntry, tab: SlokaAttachmentKind) => void;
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
  availableCategories,
  categoryCounts,
  darkMode = false,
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
  onMoveSlokaToCategory,
  onAddCustomCategory,
  onRequestDeleteCategory,
  onOpenEdit,
  onDownloadAudio,
  onSaveToMusicFolder,
  onOpenAudioActions,
  onSaveAllToSlokasFolder,
  savingSlokasFolder = false,
  onRequestDelete,
  onOpenUpload,
  onOpenDriveRestore,
  onQuickDropFiles,
  onPlayCategorySequence,
  onClearFilters,
  attachmentCountsBySloka,
  onOpenAttachments,
}: LibraryViewProps) {
  const [draggingFile, setDraggingFile] = useState(false);
  const [dragRowIdx, setDragRowIdx] = useState<number | null>(null);
  const [addingCategory, setAddingCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [categoryError, setCategoryError] = useState<string | null>(null);
  const [movingSlokaId, setMovingSlokaId] = useState<string | null>(null);

  const manageableCategories =
    availableCategories && availableCategories.length > 0
      ? availableCategories
      : [...DEFAULT_CATEGORIES, ...customCategories];
  const categoryTabs = ['All', ...manageableCategories, 'Favorites'];
  const inSpecificCategory = isSpecificCategoryTab(selectedCategory);
  const canDeleteSelectedSection = manageableCategories.length > 1;
  const activeTheme = getCategoryColorTheme(selectedCategory);

  const totalBytes = Object.values(audioById).reduce((sum, a) => sum + a.sizeBytes, 0);
  const playableCount = slokas.filter((s) => Boolean(s.audioId)).length;
  const selectedSectionTrackCount =
    categoryCounts && inSpecificCategory
      ? categoryCounts[selectedCategory] ?? slokas.length
      : slokas.length;
  const playButtonLabel =
    selectedCategory === 'All' ? 'Play All' : `Play ${selectedCategory}`;

  const handleSubmitNewCategory = (e: React.FormEvent) => {
    e.preventDefault();
    const check = validateCategoryName(newCategoryName, manageableCategories);
    if (!check.valid) {
      setCategoryError(check.error ?? 'Invalid category name.');
      return;
    }
    const created = onAddCustomCategory(check.cleaned);
    if (created) {
      onCategoryChange(check.cleaned);
      setNewCategoryName('');
      setCategoryError(null);
      setAddingCategory(false);
    }
  };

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

      {/* Category Filter Strip + Add Category, followed by Section Banner & Toolbar */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <div
            role="tablist"
            aria-label="Filter by category"
            className="flex flex-wrap items-center gap-1.5"
          >
            {categoryTabs.map((cat) => {
              const active = selectedCategory === cat;
              const theme = getCategoryColorTheme(cat);
              const count = categoryCounts?.[cat];
              return (
                <button
                  key={cat}
                  role="tab"
                  type="button"
                  aria-selected={active}
                  onClick={() => {
                    onCategoryChange(cat);
                    setMovingSlokaId(null);
                  }}
                  style={
                    active
                      ? {
                          backgroundColor: darkMode ? theme.softDark : theme.softLight,
                          borderColor: darkMode ? theme.borderDark : theme.borderLight,
                          color: darkMode ? theme.textDark : theme.textLight,
                        }
                      : undefined
                  }
                  className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 py-1.5 text-xs transition-colors ${
                    active
                      ? 'font-semibold shadow-[0_1px_2px_rgba(0,0,0,0.04)]'
                      : 'border-line bg-surface font-medium text-muted hover:bg-subtle hover:text-ink'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: darkMode ? theme.dotDark : theme.dotLight }}
                  />
                  <span>{cat}</span>
                  {typeof count === 'number' && (
                    <span
                      className={`font-mono-tabular text-[11px] ${
                        active ? 'opacity-80' : 'text-muted/80'
                      }`}
                    >
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => {
              setAddingCategory((prev) => !prev);
              setCategoryError(null);
            }}
            aria-expanded={addingCategory}
            aria-label="Add new category section"
            className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-dashed border-[var(--accent-saffron)] bg-surface px-2.5 py-1.5 text-xs font-semibold text-saffron transition-colors hover:bg-saffron-soft"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            New Category
          </button>
        </div>

        {/* Specific Section Header Banner */}
        {inSpecificCategory && (
          <div
            style={{
              backgroundColor: darkMode ? activeTheme.softDark : activeTheme.softLight,
              borderColor: darkMode ? activeTheme.borderDark : activeTheme.borderLight,
            }}
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <span
                aria-hidden="true"
                className="h-3 w-3 shrink-0 rounded-full"
                style={{
                  backgroundColor: darkMode ? activeTheme.dotDark : activeTheme.dotLight,
                }}
              />
              <div className="min-w-0">
                <h2
                  style={{
                    color: darkMode ? activeTheme.textDark : activeTheme.textLight,
                  }}
                  className="font-display truncate text-lg leading-tight font-semibold"
                >
                  {selectedCategory}
                </h2>
                <p className="text-xs text-muted">
                  {selectedSectionTrackCount === 0
                    ? 'Empty section — upload audio or remove this section if not needed'
                    : `${selectedSectionTrackCount} ${selectedSectionTrackCount === 1 ? 'track' : 'tracks'} · plays in stored section order`}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onOpenUpload(selectedCategory)}
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--accent-saffron)] bg-surface px-3 py-1.5 text-xs font-semibold text-saffron transition-colors hover:bg-saffron hover:text-white"
              >
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                Upload to {selectedCategory}
              </button>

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

              <button
                type="button"
                disabled={!canDeleteSelectedSection}
                onClick={() => onRequestDeleteCategory(selectedCategory)}
                aria-label={`Delete ${selectedCategory} section`}
                title={
                  canDeleteSelectedSection
                    ? `Delete "${selectedCategory}" section (keeps all audio files safe)`
                    : 'Keep at least one category section'
                }
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-red-200 bg-surface px-3 py-1.5 text-xs font-medium text-red-700 transition-colors hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-red-900/70 dark:text-red-400 dark:hover:bg-red-950/50"
              >
                <FolderMinus className="h-3.5 w-3.5" aria-hidden="true" />
                Delete Section
              </button>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-mono-tabular text-xs text-muted">
            {slokas.length} of {totalCount} {totalCount === 1 ? 'sloka' : 'slokas'} · {formatFileSize(totalBytes)}
          </span>

          <div className="flex flex-wrap items-center gap-2">
            {!inSpecificCategory && playableCount > 0 && (
              <button
                type="button"
                onClick={onPlayCategorySequence}
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-saffron px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-saffron-hover"
              >
                <Play className="h-3 w-3 fill-current" aria-hidden="true" />
                {playButtonLabel}
              </button>
            )}

            {Object.keys(audioById).length > 0 && (
              <button
                type="button"
                data-testid="save-all-slokas-folder"
                disabled={savingSlokasFolder}
                onClick={onSaveAllToSlokasFolder}
                title="Create a Slokas folder and save all uploaded audio files inside it"
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-ink transition-colors hover:bg-subtle disabled:opacity-50"
              >
                <FolderDown className="h-3.5 w-3.5 text-saffron" aria-hidden="true" />
                {savingSlokasFolder ? 'Saving Slokas…' : 'Save to Slokas Folder'}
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

        {/* Inline Add Category Form */}
        {addingCategory && (
          <form
            onSubmit={handleSubmitNewCategory}
            className="flex flex-col gap-2 rounded-xl border border-line bg-surface p-3.5 sm:flex-row sm:items-center"
          >
            <label htmlFor="new-category-name-input" className="sr-only">
              New category name
            </label>
            <input
              id="new-category-name-input"
              type="text"
              autoFocus
              value={newCategoryName}
              onChange={(e) => {
                setNewCategoryName(e.target.value);
                setCategoryError(null);
              }}
              placeholder="Enter new category name (e.g., Hanuman, Sai Baba, Morning)"
              className="min-w-0 flex-1 rounded-lg border border-line bg-subtle px-3 py-2 text-sm text-ink placeholder:text-muted focus:bg-surface"
            />
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="submit"
                className="rounded-lg bg-saffron px-4 py-2 text-xs font-semibold text-white hover:bg-saffron-hover"
              >
                Create Section
              </button>
              <button
                type="button"
                onClick={() => {
                  setAddingCategory(false);
                  setNewCategoryName('');
                  setCategoryError(null);
                }}
                className="rounded-lg border border-line bg-surface px-3 py-2 text-xs font-medium text-muted hover:text-ink"
              >
                Cancel
              </button>
            </div>
            {categoryError && (
              <p role="alert" className="text-xs font-medium text-red-700 dark:text-red-400 sm:ml-2">
                {categoryError}
              </p>
            )}
          </form>
        )}
      </div>

      {/* Drop highlight strip */}
      {draggingFile && (
        <div className="rounded-xl border-2 border-dashed border-[var(--accent-saffron)] bg-saffron-soft px-5 py-6 text-center text-sm font-medium text-saffron">
          {inSpecificCategory
            ? `Drop audio files to store directly inside "${selectedCategory}"`
            : 'Drop MP3, WAV, M4A, AAC, OGG, FLAC, WebM, or Opus files to store inside the app'}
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
            to store them privately inside this browser, or restore a backup from Google Drive.
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => onOpenUpload()}
              className="rounded-lg bg-saffron px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-saffron-hover"
            >
              + Upload Audio
            </button>
            <button
              type="button"
              onClick={onOpenDriveRestore}
              className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-4 py-2.5 text-sm font-medium text-ink hover:bg-subtle"
            >
              <CloudDownload className="h-4 w-4 text-saffron" aria-hidden="true" />
              Restore from Drive
            </button>
          </div>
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
              : `Upload audio directly into ${selectedCategory} or move an existing track here to build this section's playback sequence.`}
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            {!searchQuery.trim() && inSpecificCategory && (
              <button
                type="button"
                onClick={() => onOpenUpload(selectedCategory)}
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
              const isCloudOnly = Boolean(sloka.cloudOnly && sloka.driveFileId && !audio);
              const isBackedUp = Boolean(sloka.driveFileId);
              const isMoveOpen = movingSlokaId === sloka.id;
              const targetCategories = manageableCategories.filter((c) => c !== sloka.category);
              const rowCatTheme = getCategoryColorTheme(sloka.category);
              const attCounts = attachmentCountsBySloka?.[sloka.id];
              const meaningCount = (attCounts?.meaning ?? 0) + (sloka.meaning.trim() ? 1 : 0);
              const imageCount = attCounts?.image ?? 0;
              const extraAudioCount = attCounts?.audio ?? 0;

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
                  className={`px-4 py-3.5 transition-colors sm:px-5 ${
                    isActive ? 'bg-saffron-soft/55' : 'hover:bg-subtle/60'
                  }`}
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      {sortBy === 'sequence' && (
                        <span
                          aria-label={`Order ${idx + 1}`}
                          className="font-mono-tabular w-5 shrink-0 text-center text-xs font-semibold text-muted"
                        >
                          {idx + 1}
                        </span>
                      )}

                      {/* Play/Pause or Cloud Restore Trigger */}
                      {isCloudOnly ? (
                        <button
                          type="button"
                          onClick={onOpenDriveRestore}
                          aria-label={`Restore ${sloka.title} from Google Drive`}
                          title="Stored in Google Drive — click to restore"
                          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--accent-saffron)] bg-saffron-soft text-saffron transition-colors hover:bg-saffron hover:text-white"
                        >
                          <CloudDownload className="h-4 w-4" aria-hidden="true" />
                        </button>
                      ) : (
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
                      )}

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
                          <span
                            className="font-medium"
                            style={{
                              color: darkMode ? rowCatTheme.textDark : rowCatTheme.textLight,
                            }}
                          >
                            {sloka.category}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className={STATUS_STYLE[sloka.learningStatus]}>
                            {sloka.learningStatus}
                          </span>
                          {audio ? (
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
                          ) : isCloudOnly ? (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="inline-flex items-center gap-1 font-medium text-saffron">
                                <Cloud className="h-3 w-3" aria-hidden="true" />
                                Offloaded to Drive
                                {sloka.cachedSizeBytes
                                  ? ` (${formatFileSize(sloka.cachedSizeBytes)})`
                                  : ''}
                              </span>
                            </>
                          ) : null}
                          {!isCloudOnly && isBackedUp && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="inline-flex items-center gap-0.5 text-emerald-700 dark:text-emerald-400">
                                <Check className="h-3 w-3" aria-hidden="true" />
                                Drive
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

                    {/* Row Actions (visible on both mobile and desktop) */}
                    <div className="flex shrink-0 items-center justify-end gap-0.5 sm:gap-1">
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
                        className={`rounded-lg p-1.5 transition-colors sm:p-2 ${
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

                      {/* Manual Priority Sort Buttons (Move Up / Down) */}
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => onReorderQueue(idx, idx - 1)}
                        aria-label={`Move ${sloka.title} up in ${selectedCategory}`}
                        title={`Move up in ${selectedCategory}`}
                        className="rounded-lg p-1.5 text-muted hover:bg-subtle hover:text-ink disabled:opacity-30"
                      >
                        <ArrowUp className="h-4 w-4" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === slokas.length - 1}
                        onClick={() => onReorderQueue(idx, idx + 1)}
                        aria-label={`Move ${sloka.title} down in ${selectedCategory}`}
                        title={`Move down in ${selectedCategory}`}
                        className="rounded-lg p-1.5 text-muted hover:bg-subtle hover:text-ink disabled:opacity-30"
                      >
                        <ArrowDown className="h-4 w-4" aria-hidden="true" />
                      </button>

                      {/* Move to Another Category Trigger */}
                      <button
                        type="button"
                        onClick={() => setMovingSlokaId(isMoveOpen ? null : sloka.id)}
                        aria-expanded={isMoveOpen}
                        aria-label={`Move ${sloka.title} to another category`}
                        title="Move to category"
                        className={`rounded-lg p-1.5 transition-colors sm:p-2 ${
                          isMoveOpen
                            ? 'bg-saffron-soft text-saffron'
                            : 'text-muted hover:bg-subtle hover:text-ink'
                        }`}
                      >
                        <FolderInput className="h-4 w-4" aria-hidden="true" />
                      </button>

                      <button
                        type="button"
                        onClick={() => onOpenEdit(sloka)}
                        aria-label={`Edit ${sloka.title}`}
                        title="Edit title & details"
                        className="rounded-lg p-1.5 text-muted transition-colors hover:bg-subtle hover:text-ink sm:p-2"
                      >
                        <Pencil className="h-4 w-4" aria-hidden="true" />
                      </button>

                      {audio ? (
                        <>
                          <button
                            type="button"
                            onClick={() => onSaveToMusicFolder(audio.id)}
                            aria-label={`Save ${sloka.title} to Music/Slokas folder`}
                            title="Save to device Music/Slokas folder"
                            className="rounded-lg p-1.5 text-muted transition-colors hover:bg-subtle hover:text-saffron sm:p-2"
                          >
                            <Music className="h-4 w-4" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDownloadAudio(audio.id)}
                            aria-label={`Download ${sloka.title} to Downloads folder`}
                            title="Save to device Downloads folder"
                            className="rounded-lg p-1.5 text-muted transition-colors hover:bg-subtle hover:text-ink sm:p-2"
                          >
                            <Download className="h-4 w-4" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            data-testid="library-row-share-save"
                            onClick={() => onOpenAudioActions(sloka, audio)}
                            aria-label={`Save to any folder or share ${sloka.title} to WhatsApp or Telegram`}
                            title="Save to any folder or share (WhatsApp / Telegram)"
                            className="rounded-lg p-1.5 text-muted transition-colors hover:bg-saffron-soft hover:text-saffron sm:p-2"
                          >
                            <Share2 className="h-4 w-4" aria-hidden="true" />
                          </button>
                        </>
                      ) : isCloudOnly ? (
                        <button
                          type="button"
                          onClick={onOpenDriveRestore}
                          aria-label={`Restore ${sloka.title}`}
                          title="Restore from Google Drive"
                          className="rounded-lg bg-saffron-soft px-2 py-1 text-xs font-semibold text-saffron hover:bg-saffron hover:text-white"
                        >
                          Restore
                        </button>
                      ) : null}

                      <button
                        type="button"
                        onClick={() => onRequestDelete(sloka)}
                        aria-label={`Delete ${sloka.title}`}
                        title="Delete audio"
                        className="rounded-lg p-1.5 text-muted transition-colors hover:bg-red-100 hover:text-red-700 dark:hover:bg-red-950/60 dark:hover:text-red-400 sm:p-2"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  {/* Per-Audio Companion Buttons: Meaning · Image · Audio */}
                  {onOpenAttachments && (
                    <div
                      className="mt-2.5 flex flex-wrap items-center gap-1.5 sm:pl-[52px]"
                      aria-label={`Add or view attachments for ${sloka.title}`}
                    >
                      <button
                        type="button"
                        data-testid="row-att-meaning-btn"
                        onClick={() => onOpenAttachments(sloka, 'meaning')}
                        className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                          meaningCount > 0
                            ? 'border-[var(--accent-saffron)] bg-saffron-soft text-saffron'
                            : 'border-line bg-subtle/60 text-muted hover:border-[var(--accent-saffron)] hover:text-saffron'
                        }`}
                      >
                        <BookOpen className="h-3 w-3 shrink-0" aria-hidden="true" />
                        <span>Meaning</span>
                        {meaningCount > 0 && (
                          <span className="font-mono-tabular opacity-85">({meaningCount})</span>
                        )}
                      </button>

                      <button
                        type="button"
                        data-testid="row-att-image-btn"
                        onClick={() => onOpenAttachments(sloka, 'image')}
                        className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                          imageCount > 0
                            ? 'border-[var(--accent-saffron)] bg-saffron-soft text-saffron'
                            : 'border-line bg-subtle/60 text-muted hover:border-[var(--accent-saffron)] hover:text-saffron'
                        }`}
                      >
                        <ImageIcon className="h-3 w-3 shrink-0" aria-hidden="true" />
                        <span>Image</span>
                        {imageCount > 0 && (
                          <span className="font-mono-tabular opacity-85">({imageCount})</span>
                        )}
                      </button>

                      <button
                        type="button"
                        data-testid="row-att-audio-btn"
                        onClick={() => onOpenAttachments(sloka, 'audio')}
                        className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                          extraAudioCount > 0
                            ? 'border-[var(--accent-saffron)] bg-saffron-soft text-saffron'
                            : 'border-line bg-subtle/60 text-muted hover:border-[var(--accent-saffron)] hover:text-saffron'
                        }`}
                      >
                        <Music className="h-3 w-3 shrink-0" aria-hidden="true" />
                        <span>Audio</span>
                        {extraAudioCount > 0 && (
                          <span className="font-mono-tabular opacity-85">({extraAudioCount})</span>
                        )}
                      </button>
                    </div>
                  )}

                  {/* Inline Move-to-Category Drawer */}
                  {isMoveOpen && (
                    <div
                      role="region"
                      aria-label={`Choose destination category for ${sloka.title}`}
                      className="mt-3 flex flex-wrap items-center gap-1.5 rounded-xl border border-line bg-subtle p-2.5"
                    >
                      <span className="mr-1 text-xs font-medium text-muted">
                        Move to:
                      </span>
                      {targetCategories.map((cat) => {
                        const destTheme = getCategoryColorTheme(cat);
                        return (
                          <button
                            key={cat}
                            type="button"
                            onClick={() => {
                              onMoveSlokaToCategory(sloka.id, cat);
                              setMovingSlokaId(null);
                            }}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 py-1 text-xs font-medium text-ink transition-colors hover:border-[var(--accent-saffron)] hover:bg-saffron-soft hover:text-saffron"
                          >
                            <span
                              aria-hidden="true"
                              className="h-1.5 w-1.5 shrink-0 rounded-full"
                              style={{
                                backgroundColor: darkMode
                                  ? destTheme.dotDark
                                  : destTheme.dotLight,
                              }}
                            />
                            {cat}
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        onClick={() => setMovingSlokaId(null)}
                        aria-label="Close move menu"
                        className="ml-auto rounded-lg p-1 text-muted hover:text-ink"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
