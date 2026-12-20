import { useEffect, useState } from 'react';
import { FolderMinus, X } from 'lucide-react';

interface DeleteCategoryModalProps {
  open: boolean;
  categoryName: string;
  trackCount: number;
  destinationOptions: string[];
  onCancel: () => void;
  onConfirm: (destinationCategory?: string) => void;
}

export function DeleteCategoryModal({
  open,
  categoryName,
  trackCount,
  destinationOptions,
  onCancel,
  onConfirm,
}: DeleteCategoryModalProps) {
  const [destination, setDestination] = useState(destinationOptions[0] ?? '');

  useEffect(() => {
    if (open) {
      setDestination(destinationOptions[0] ?? '');
    }
  }, [open, destinationOptions]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onCancel]);

  if (!open) return null;

  const canDelete = destinationOptions.length > 0;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/55 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-category-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div className="w-full max-w-md rounded-2xl border border-line bg-surface p-6 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-400">
              <FolderMinus className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <h3
                id="delete-category-title"
                className="font-display text-lg font-semibold text-ink"
              >
                Delete "{categoryName}" section?
              </h3>
              <p className="mt-1 text-sm text-muted">
                {!canDelete
                  ? 'Keep at least one category section so uploaded audio always has a home.'
                  : trackCount === 0
                  ? 'This section is empty. Removing it will hide the tab without affecting any stored audio files. You can re-add it anytime.'
                  : `All ${trackCount} stored ${trackCount === 1 ? 'track' : 'tracks'} in "${categoryName}" will be moved safely to your chosen section. No audio files will be deleted.`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close delete section dialog"
            className="rounded-lg p-1 text-muted hover:bg-subtle hover:text-ink"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {canDelete && trackCount > 0 && (
          <div className="mt-4">
            <label
              htmlFor="delete-category-destination"
              className="block text-xs font-semibold text-ink"
            >
              Move existing audio files to
            </label>
            <select
              id="delete-category-destination"
              value={destination}
              onChange={(e) => setDestination(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-line bg-subtle px-3 py-2 text-sm text-ink focus:bg-surface"
            >
              {destinationOptions.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="mt-5 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg border border-line bg-surface px-4 py-2 text-sm font-medium text-ink hover:bg-subtle"
          >
            Cancel
          </button>
          {canDelete && (
            <button
              type="button"
              onClick={() => onConfirm(trackCount > 0 ? destination : undefined)}
              className="rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-red-800"
            >
              {trackCount > 0 ? 'Move Tracks & Delete' : 'Delete Section'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
