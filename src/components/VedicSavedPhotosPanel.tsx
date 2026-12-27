import { useEffect, useState } from 'react';
import { Eye, Image as ImageIcon, Loader2, Trash2, X } from 'lucide-react';
import type { SavedVedicPhoto } from '../services/vedicPhotoDb';
import { formatPhotoBytes, isHeicMime } from '../utils/vedicPhotoUtils';

interface VedicSavedPhotosPanelProps {
  photos: SavedVedicPhoto[];
  activePhotoId: string | null;
  onLoadPhoto: (photo: SavedVedicPhoto) => void;
  onDeletePhoto: (id: string) => void;
}

function PhotoThumb({
  photo,
  className,
}: {
  photo: SavedVedicPhoto;
  className: string;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [broken, setBroken] = useState(false);

  useEffect(() => {
    setBroken(false);
    if (!photo.imageBlob || isHeicMime(photo.mimeType)) {
      setUrl(null);
      return;
    }
    const objUrl = URL.createObjectURL(photo.imageBlob);
    setUrl(objUrl);
    return () => {
      URL.revokeObjectURL(objUrl);
    };
  }, [photo.id, photo.imageBlob, photo.mimeType]);

  if (!url || broken) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-subtle text-muted ${className}`}
        aria-label={photo.title}
      >
        <ImageIcon className="h-5 w-5" aria-hidden="true" />
        <span className="mt-1 text-[10px] font-semibold uppercase tracking-wide">
          {isHeicMime(photo.mimeType) ? 'HEIC' : 'Photo'}
        </span>
      </div>
    );
  }

  return (
    <img
      src={url}
      alt={photo.title}
      onError={() => setBroken(true)}
      className={`object-cover ${className}`}
    />
  );
}

export function VedicSavedPhotosPanel({
  photos,
  activePhotoId,
  onLoadPhoto,
  onDeletePhoto,
}: VedicSavedPhotosPanelProps) {
  const [previewPhoto, setPreviewPhoto] = useState<SavedVedicPhoto | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewBroken, setPreviewBroken] = useState(false);

  useEffect(() => {
    setPreviewBroken(false);
    if (!previewPhoto || !previewPhoto.imageBlob || isHeicMime(previewPhoto.mimeType)) {
      setPreviewUrl(null);
      return;
    }
    const objUrl = URL.createObjectURL(previewPhoto.imageBlob);
    setPreviewUrl(objUrl);
    return () => {
      URL.revokeObjectURL(objUrl);
    };
  }, [previewPhoto]);

  if (photos.length === 0) return null;

  return (
    <>
      <div className="rounded-2xl border border-line bg-surface p-4 shadow-sm sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-ink">Saved Photos &amp; Screenshots</h2>
            <p className="text-xs text-muted">
              Stored offline inside this app with extracted Vedic text &amp; svara marks
            </p>
          </div>
          <span className="font-mono-tabular text-xs font-medium text-muted">
            {photos.length} saved
          </span>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          {photos.map((photo) => {
            const isActive = activePhotoId === photo.id;
            const dateStr = new Date(photo.createdAt).toLocaleDateString(undefined, {
              month: 'short',
              day: 'numeric',
            });
            return (
              <div
                key={photo.id}
                className={`flex gap-3 rounded-xl border p-3 transition-colors ${
                  isActive
                    ? 'border-[var(--accent-saffron)] bg-saffron-soft/45'
                    : 'border-line bg-subtle/40 hover:bg-subtle/80'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setPreviewPhoto(photo)}
                  aria-label={`View photo ${photo.title}`}
                  className="shrink-0 overflow-hidden rounded-lg border border-line focus:outline-none focus:ring-2 focus:ring-[var(--accent-saffron)]"
                >
                  <PhotoThumb photo={photo} className="h-16 w-16" />
                </button>

                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-semibold text-ink sm:text-sm">
                    {photo.title}
                  </p>
                  <p className="mt-0.5 text-[11px] text-muted">
                    {photo.pronunciationModel === 'sanskrit' ? 'Sanskrit' : 'Telugu'} ·{' '}
                    {dateStr} · {formatPhotoBytes(photo.sizeBytes)}
                    {photo.hasSvaraMarks ? ' · Svaras kept' : ''}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onLoadPhoto(photo)}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                        isActive
                          ? 'bg-saffron text-white'
                          : 'border border-line bg-surface text-ink hover:bg-subtle'
                      }`}
                    >
                      {isActive ? 'Loaded' : 'Load Chant'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewPhoto(photo)}
                      aria-label={`Preview ${photo.title}`}
                      className="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-2 py-1 text-[11px] font-medium text-ink hover:bg-subtle"
                    >
                      <Eye className="h-3 w-3" aria-hidden="true" />
                      <span>Photo</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeletePhoto(photo.id)}
                      aria-label={`Delete ${photo.title}`}
                      className="inline-flex items-center rounded-md border border-line bg-surface p-1 text-muted hover:border-red-300 hover:text-red-600 dark:hover:border-red-800 dark:hover:text-red-400"
                    >
                      <Trash2 className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {previewPhoto && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Photo preview: ${previewPhoto.title}`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          onClick={() => setPreviewPhoto(null)}
        >
          <div
            className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
              <div className="min-w-0">
                <h3 className="truncate text-sm font-semibold text-ink">{previewPhoto.title}</h3>
                <p className="truncate text-xs text-muted">
                  {previewPhoto.fileName} · {formatPhotoBytes(previewPhoto.sizeBytes)}
                  {previewPhoto.hasSvaraMarks ? ' · Vedic svara marks preserved' : ''}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close photo preview"
                onClick={() => setPreviewPhoto(null)}
                className="rounded-lg p-1.5 text-muted hover:bg-subtle hover:text-ink"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <div className="grid max-h-[76vh] gap-4 overflow-y-auto p-4 sm:grid-cols-2">
              <div className="flex items-center justify-center overflow-hidden rounded-xl border border-line bg-subtle p-2">
                {isHeicMime(previewPhoto.mimeType) || previewBroken ? (
                  <div className="flex flex-col items-center justify-center gap-2 py-10 text-center text-xs text-muted">
                    <ImageIcon className="h-8 w-8" aria-hidden="true" />
                    <p>
                      Original HEIC image saved offline in app storage. Preview isn&apos;t supported in
                      this browser, but the extracted text is ready to chant.
                    </p>
                  </div>
                ) : !previewUrl ? (
                  <Loader2 className="h-6 w-6 animate-spin text-muted" aria-hidden="true" />
                ) : (
                  <img
                    src={previewUrl}
                    alt={previewPhoto.title}
                    onError={() => setPreviewBroken(true)}
                    className="max-h-[55vh] w-full rounded-lg object-contain"
                  />
                )}
              </div>

              <div className="flex flex-col gap-2">
                <span className="text-xs font-semibold text-ink">
                  Extracted Text (with Svara Marks)
                </span>
                <pre
                  className={`max-h-[50vh] overflow-y-auto whitespace-pre-wrap break-words rounded-xl border border-line bg-subtle p-3 text-sm leading-relaxed text-ink ${
                    previewPhoto.language === 'hi-IN' ? 'font-devanagari' : 'font-telugu'
                  }`}
                >
                  {previewPhoto.extractedText}
                </pre>
                <button
                  type="button"
                  onClick={() => {
                    onLoadPhoto(previewPhoto);
                    setPreviewPhoto(null);
                  }}
                  className="mt-auto rounded-lg bg-saffron px-4 py-2 text-xs font-semibold text-white hover:bg-saffron-hover"
                >
                  Load into Vedic Guru
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
