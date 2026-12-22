import { useEffect, useState } from 'react';
import { FileAudio, FolderCheck, Music, Trash2, Upload, X } from 'lucide-react';
import {
  connectMusicFolder,
  disconnectMusicFolder,
  getConnectedMusicFolderName,
  supportsDirectoryPicker,
} from '../services/deviceFileSave';
import type { SlokaCategory, UploadDraft } from '../types/sloka';
import {
  cleanTitleFromFilename,
  DEFAULT_CATEGORIES,
  formatFileSize,
  getAudioFormatLabel,
  isSupportedAudioFile,
  MAX_AUDIO_FILE_BYTES,
  SUPPORTED_AUDIO_EXTENSIONS,
  validateTitle,
} from '../utils/audioUtils';

interface UploadModalProps {
  open: boolean;
  customCategories: string[];
  availableCategories?: string[];
  defaultCategory?: SlokaCategory;
  onClose: () => void;
  onUploadFiles: (
    items: Array<{ file: File; title: string; category: SlokaCategory }>,
    options?: { saveToMusicFolder?: boolean }
  ) => Promise<Array<{ fileName: string; error: string }>>;
}

export function UploadModal({
  open,
  customCategories,
  availableCategories,
  defaultCategory = 'Daily Chants',
  onClose,
  onUploadFiles,
}: UploadModalProps) {
  const [drafts, setDrafts] = useState<UploadDraft[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [saveToMusicFolder, setSaveToMusicFolder] = useState(true);
  const [musicFolderName, setMusicFolderName] = useState<string | null>(null);
  const [musicFolderNotice, setMusicFolderNotice] = useState<string | null>(null);
  const canLinkFolder = supportsDirectoryPicker();

  const allCategories =
    availableCategories && availableCategories.length > 0
      ? availableCategories
      : [...DEFAULT_CATEGORIES, ...customCategories];

  useEffect(() => {
    if (!open) return;
    void getConnectedMusicFolderName().then(setMusicFolderName);
  }, [open]);

  useEffect(() => {
    if (!open) {
      setDrafts([]);
      setGlobalError(null);
      setIsDragging(false);
      setSubmitting(false);
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose, submitting]);

  if (!open) return null;

  const appendFiles = (fileList: FileList | File[]) => {
    setGlobalError(null);
    const incoming = Array.from(fileList);
    if (incoming.length === 0) return;

    const accepted: UploadDraft[] = [];
    const skipped: string[] = [];

    for (const file of incoming) {
      if (!isSupportedAudioFile(file)) {
        skipped.push(`${file.name} (unsupported format — try MP3, M4A, or WAV)`);
        continue;
      }
      if (file.size > MAX_AUDIO_FILE_BYTES) {
        skipped.push(`${file.name} (over 200 MB limit)`);
        continue;
      }
      accepted.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        file,
        title: cleanTitleFromFilename(file.name),
        category: defaultCategory,
      });
    }

    if (skipped.length > 0) setGlobalError(`Skipped: ${skipped.join('; ')}`);
    if (accepted.length > 0) setDrafts((prev) => [...prev, ...accepted]);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setGlobalError(null);
    if (drafts.length === 0) {
      setGlobalError('Select one or more audio files first.');
      return;
    }

    let invalid = false;
    const validated = drafts.map((d) => {
      const check = validateTitle(d.title);
      if (!check.valid) {
        invalid = true;
        return { ...d, error: check.error };
      }
      return { ...d, title: check.cleaned };
    });

    if (invalid) {
      setDrafts(validated);
      return;
    }

    setSubmitting(true);
    try {
      const failures = await onUploadFiles(
        validated.map((d) => ({ file: d.file, title: d.title, category: d.category })),
        { saveToMusicFolder }
      );
      if (failures.length === 0) {
        onClose();
      } else {
        setGlobalError(
          failures.map((f) => f.error).join(' · ')
        );
        const failedNames = new Set(failures.map((f) => f.fileName));
        setDrafts((prev) => prev.filter((d) => failedNames.has(d.file.name)));
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="upload-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-xl">
        <div className="flex items-start justify-between border-b border-line px-6 py-4">
          <div>
            <h2 id="upload-modal-title" className="font-display text-xl font-semibold text-ink">
              {defaultCategory ? `Upload Audio to ${defaultCategory}` : 'Upload Audio to App'}
            </h2>
            <p className="mt-0.5 text-xs text-muted">
              {SUPPORTED_AUDIO_EXTENSIONS.map((e) => e.toUpperCase()).join(', ')} · Saved persistently in IndexedDB
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Close upload dialog"
            className="rounded-lg p-1.5 text-muted hover:bg-subtle hover:text-ink"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 space-y-4 overflow-y-auto p-6">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              appendFiles(e.dataTransfer.files);
            }}
            className={`rounded-xl border-2 border-dashed p-6 text-center transition-colors ${
              isDragging
                ? 'border-[var(--accent-saffron)] bg-saffron-soft'
                : 'border-line bg-subtle'
            }`}
          >
            <Upload className="mx-auto h-7 w-7 text-saffron" aria-hidden="true" />
            <p className="mt-2 text-sm font-medium text-ink">
              Drag & drop audio files here
            </p>
            <input
              id="audio-upload-file-input"
              type="file"
              accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.flac,.webm,.opus"
              multiple
              onChange={(e) => {
                if (e.target.files) appendFiles(e.target.files);
                e.target.value = '';
              }}
              className="sr-only"
            />
            <label
              htmlFor="audio-upload-file-input"
              className="mt-3 inline-flex cursor-pointer items-center gap-2 rounded-lg border border-line bg-surface px-4 py-2 text-xs font-semibold text-ink hover:bg-canvas"
            >
              Browse Audio Files
            </label>
          </div>

          {globalError && (
            <p
              role="alert"
              className="rounded-lg bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800 dark:bg-red-950/60 dark:text-red-300"
            >
              {globalError}
            </p>
          )}

          {drafts.length > 0 && (
            <ul className="space-y-3">
              {drafts.map((d) => (
                <li key={d.id} className="rounded-xl border border-line bg-surface p-4">
                  <div className="flex items-center justify-between gap-2">
                    <p className="flex min-w-0 items-center gap-2 text-xs text-muted">
                      <FileAudio className="h-4 w-4 shrink-0 text-saffron" aria-hidden="true" />
                      <span className="truncate">{d.file.name}</span>
                      <span className="font-mono-tabular shrink-0">
                        · {getAudioFormatLabel(d.file.name, d.file.type)} · {formatFileSize(d.file.size)}
                      </span>
                    </p>
                    <button
                      type="button"
                      onClick={() => setDrafts((prev) => prev.filter((item) => item.id !== d.id))}
                      aria-label={`Remove ${d.file.name}`}
                      className="rounded p-1 text-muted hover:bg-red-100 hover:text-red-700"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>

                  <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className="sm:col-span-2">
                      <label htmlFor={`up-title-${d.id}`} className="block text-[11px] font-medium text-muted">
                        Title
                      </label>
                      <input
                        id={`up-title-${d.id}`}
                        type="text"
                        value={d.title}
                        onChange={(e) =>
                          setDrafts((prev) =>
                            prev.map((item) =>
                              item.id === d.id ? { ...item, title: e.target.value, error: undefined } : item
                            )
                          )
                        }
                        className="mt-1 w-full rounded-lg border border-line bg-subtle px-3 py-1.5 text-sm text-ink focus:bg-surface"
                      />
                      {d.error && <p className="mt-1 text-xs text-red-700 dark:text-red-400">{d.error}</p>}
                    </div>
                    <div>
                      <label htmlFor={`up-cat-${d.id}`} className="block text-[11px] font-medium text-muted">
                        Category
                      </label>
                      <select
                        id={`up-cat-${d.id}`}
                        value={d.category}
                        onChange={(e) =>
                          setDrafts((prev) =>
                            prev.map((item) =>
                              item.id === d.id ? { ...item, category: e.target.value } : item
                            )
                          )
                        }
                        className="mt-1 w-full rounded-lg border border-line bg-subtle px-2.5 py-1.5 text-sm text-ink"
                      >
                        {allCategories.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}

          {/* Device Music Folder Copy Option */}
          <div className="rounded-xl border border-line bg-subtle p-3.5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <label className="flex cursor-pointer items-start gap-2.5 text-xs text-ink">
                <input
                  type="checkbox"
                  data-testid="upload-save-music-folder"
                  checked={saveToMusicFolder}
                  onChange={(e) => setSaveToMusicFolder(e.target.checked)}
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 rounded accent-[var(--accent-saffron)]"
                />
                <span>
                  <span className="inline-flex items-center gap-1.5 font-semibold">
                    <Music className="h-3.5 w-3.5 text-saffron" aria-hidden="true" />
                    Save uploaded audio to &ldquo;Slokas&rdquo; folder (Music/Slokas)
                  </span>
                  <span className="mt-0.5 block text-[11px] leading-relaxed text-muted">
                    {musicFolderName
                      ? musicFolderName.trim().toLowerCase() === 'slokas'
                        ? `Linked to "${musicFolderName}" — every uploaded file saves straight inside this folder.`
                        : `Linked to "${musicFolderName}" — uploads save automatically inside "${musicFolderName}/Slokas".`
                      : canLinkFolder
                      ? 'Connect your Music folder once so the app creates a "Slokas" subfolder and saves every uploaded file inside it.'
                      : 'Saves a copy to your device Downloads folder (use "Save to Slokas Folder" in Library to export all uploaded files in a Slokas folder).'}
                  </span>
                </span>
              </label>

              {canLinkFolder && (
                <div className="flex shrink-0 items-center gap-1.5">
                  {musicFolderName ? (
                    <>
                      <span className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                        <FolderCheck className="h-3 w-3" aria-hidden="true" />
                        {musicFolderName}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          void disconnectMusicFolder().then(() => setMusicFolderName(null));
                        }}
                        className="rounded-lg border border-line bg-surface px-2 py-1 text-[11px] font-medium text-muted hover:text-ink"
                      >
                        Unlink
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setMusicFolderNotice(null);
                        void connectMusicFolder().then((res) => {
                          if (res.connected && res.folderName) {
                            setMusicFolderName(res.folderName);
                            setSaveToMusicFolder(true);
                          } else if (res.error) {
                            setMusicFolderNotice(res.error);
                          }
                        });
                      }}
                      className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[11px] font-semibold text-ink hover:bg-canvas"
                    >
                      Connect Music Folder
                    </button>
                  )}
                </div>
              )}
            </div>
            {musicFolderNotice && (
              <p className="mt-2 text-[11px] text-muted">{musicFolderNotice}</p>
            )}
          </div>

          <div className="flex items-center justify-end gap-3 border-t border-line pt-4">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="rounded-lg border border-line bg-surface px-4 py-2 text-sm font-medium text-ink hover:bg-subtle"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || drafts.length === 0}
              className="rounded-lg bg-saffron px-5 py-2 text-sm font-semibold text-white hover:bg-saffron-hover disabled:opacity-45"
            >
              {submitting
                ? 'Decoding & Saving...'
                : drafts.length > 1
                ? `Save ${drafts.length} Files`
                : 'Save to Library'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
