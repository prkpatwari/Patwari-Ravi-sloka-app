import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Download,
  FileText,
  Image as ImageIcon,
  Loader2,
  Music,
  Pause,
  Play,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { saveAudioToDownloads } from '../services/deviceFileSave';
import {
  deleteSlokaAttachment,
  listSlokaAttachments,
  saveSlokaAttachment,
} from '../services/storageDb';
import type {
  SlokaAttachmentCounts,
  SlokaAttachmentKind,
  SlokaAttachmentRecord,
  SlokaEntry,
  ToastNotice,
} from '../types/sloka';
import { formatFileSize } from '../utils/audioUtils';

interface SlokaAttachmentsModalProps {
  sloka: SlokaEntry | null;
  initialTab: SlokaAttachmentKind;
  stopSignal: number;
  onBeforePlayAudio: () => void;
  onClose: () => void;
  onSaveMeaning: (slokaId: string, meaning: string) => Promise<void>;
  onCountsChange: (slokaId: string, counts: SlokaAttachmentCounts) => void;
  onToast: (message: string, tone?: ToastNotice['tone']) => void;
}

const IMAGE_ACCEPT = 'image/*,.jpg,.jpeg,.png,.webp,.gif,.heic,.heif';
const AUDIO_ACCEPT = 'audio/*,.mp3,.wav,.m4a,.aac,.ogg,.flac,.webm,.opus';
const MEANING_ACCEPT = '.txt,.md,.pdf,text/plain,text/markdown,application/pdf';

function computeCounts(items: SlokaAttachmentRecord[]): SlokaAttachmentCounts {
  const counts: SlokaAttachmentCounts = { meaning: 0, image: 0, audio: 0 };
  for (const item of items) {
    if (item.kind === 'meaning') counts.meaning += 1;
    else if (item.kind === 'image') counts.image += 1;
    else if (item.kind === 'audio') counts.audio += 1;
  }
  return counts;
}

export function SlokaAttachmentsModal({
  sloka,
  initialTab,
  stopSignal,
  onBeforePlayAudio,
  onClose,
  onSaveMeaning,
  onCountsChange,
  onToast,
}: SlokaAttachmentsModalProps) {
  const [activeTab, setActiveTab] = useState<SlokaAttachmentKind>(initialTab);
  const [items, setItems] = useState<SlokaAttachmentRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);

  const [meaningDraft, setMeaningDraft] = useState('');
  const [savingMeaning, setSavingMeaning] = useState(false);
  const [customLabel, setCustomLabel] = useState('');

  const [playingId, setPlayingId] = useState<string | null>(null);
  const [lightboxItem, setLightboxItem] = useState<{ url: string; label: string } | null>(null);

  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Maintain object URLs for all blob attachments so previews and audio playback are instant
  const blobUrls = useMemo(() => {
    const map: Record<string, string> = {};
    for (const item of items) {
      if (item.blob instanceof Blob) {
        map[item.id] = URL.createObjectURL(item.blob);
      }
    }
    return map;
  }, [items]);

  useEffect(() => {
    return () => {
      Object.values(blobUrls).forEach((url) => URL.revokeObjectURL(url));
    };
  }, [blobUrls]);

  const stopPreviewAudio = useCallback(() => {
    if (audioElRef.current) {
      audioElRef.current.onended = null;
      audioElRef.current.onerror = null;
      audioElRef.current.pause();
    }
    setPlayingId(null);
  }, []);

  // Respect single-voice coordination across tabs
  useEffect(() => {
    if (stopSignal > 0) {
      stopPreviewAudio();
    }
  }, [stopSignal, stopPreviewAudio]);

  // Cleanup audio on close/unmount
  useEffect(() => {
    return () => stopPreviewAudio();
  }, [stopPreviewAudio]);

  // Sync active tab and load attachments whenever sloka changes
  useEffect(() => {
    if (!sloka) return;
    setActiveTab(initialTab);
    setMeaningDraft(sloka.meaning || '');
    setCustomLabel('');
    setLightboxItem(null);
    stopPreviewAudio();

    let cancelled = false;
    setLoading(true);
    void listSlokaAttachments(sloka.id)
      .then((list) => {
        if (cancelled) return;
        setItems(list);
        onCountsChange(sloka.id, computeCounts(list));
      })
      .catch(() => {
        if (!cancelled) onToast('Unable to load saved attachments.', 'error');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sloka?.id, initialTab]);

  // Escape closes lightbox first, then modal
  useEffect(() => {
    if (!sloka) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (lightboxItem) {
        setLightboxItem(null);
      } else if (!busy && !savingMeaning) {
        stopPreviewAudio();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sloka, lightboxItem, busy, savingMeaning, onClose, stopPreviewAudio]);

  if (!sloka) return null;

  const meaningFiles = items.filter((i) => i.kind === 'meaning');
  const imageFiles = items.filter((i) => i.kind === 'image');
  const audioAttachments = items.filter((i) => i.kind === 'audio');

  const handleSaveInlineMeaning = async () => {
    setSavingMeaning(true);
    try {
      await onSaveMeaning(sloka.id, meaningDraft.trim());
      onToast('Saved meaning for this sloka.', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to save meaning.', 'error');
    } finally {
      setSavingMeaning(false);
    }
  };

  const handleUploadFiles = async (fileList: FileList | null, kind: SlokaAttachmentKind) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);

    setBusy(true);
    try {
      const added: SlokaAttachmentRecord[] = [];
      let importedMeaningText = '';

      for (const file of files) {
        let textContent: string | undefined;
        if (kind === 'meaning') {
          const lower = file.name.toLowerCase();
          if (
            file.type.startsWith('text/') ||
            lower.endsWith('.txt') ||
            lower.endsWith('.md')
          ) {
            textContent = (await file.text()).trim();
            if (textContent && !importedMeaningText) {
              importedMeaningText = textContent;
            }
          }
        }
        const saved = await saveSlokaAttachment({
          slokaId: sloka.id,
          kind,
          label: files.length === 1 && customLabel.trim() ? customLabel.trim() : undefined,
          file,
          textContent,
        });
        added.push(saved);
      }

      const nextList = [...added, ...items];
      setItems(nextList);
      onCountsChange(sloka.id, computeCounts(nextList));
      setCustomLabel('');

      // Auto-populate inline meaning text when uploading a text meaning file to an empty field
      if (importedMeaningText && !meaningDraft.trim()) {
        setMeaningDraft(importedMeaningText);
        await onSaveMeaning(sloka.id, importedMeaningText);
      }

      const labelWord =
        kind === 'meaning' ? 'meaning file' : kind === 'image' ? 'image' : 'audio file';
      onToast(
        `Uploaded ${added.length} ${labelWord}${added.length === 1 ? '' : 's'} to "${sloka.title}".`,
        'success'
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to upload file.', 'error');
    } finally {
      setBusy(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleDelete = async (item: SlokaAttachmentRecord) => {
    if (playingId === item.id) stopPreviewAudio();
    try {
      await deleteSlokaAttachment(sloka.id, item.id);
      const nextList = items.filter((i) => i.id !== item.id);
      setItems(nextList);
      onCountsChange(sloka.id, computeCounts(nextList));
      onToast(`Removed "${item.label}".`, 'info');
    } catch {
      onToast('Could not remove attachment.', 'error');
    }
  };

  const handleDownload = async (item: SlokaAttachmentRecord) => {
    try {
      if (item.blob instanceof Blob) {
        const res = await saveAudioToDownloads(item.blob, item.fileName);
        onToast(res.message, res.status === 'cancelled' ? 'info' : 'success');
      } else if (item.textContent) {
        const blob = new Blob([item.textContent], { type: 'text/plain;charset=utf-8' });
        const res = await saveAudioToDownloads(blob, item.fileName || `${item.label}.txt`);
        onToast(res.message, res.status === 'cancelled' ? 'info' : 'success');
      }
    } catch {
      onToast('Could not download file.', 'error');
    }
  };

  const handleTogglePreviewAudio = async (item: SlokaAttachmentRecord) => {
    if (playingId === item.id) {
      stopPreviewAudio();
      return;
    }
    const url = blobUrls[item.id];
    if (!url) {
      onToast('Audio preview is not available for this file.', 'warning');
      return;
    }
    onBeforePlayAudio();
    stopPreviewAudio();

    if (!audioElRef.current) {
      const el = new Audio();
      el.preload = 'auto';
      audioElRef.current = el;
    }
    const el = audioElRef.current;
    el.src = url;
    el.onended = () => setPlayingId(null);
    el.onerror = () => {
      setPlayingId(null);
      onToast('Could not play attached audio file.', 'error');
    };
    setPlayingId(item.id);
    try {
      await el.play();
    } catch {
      setPlayingId(null);
      onToast('Tap Play again to play the attached audio.', 'warning');
    }
  };

  const currentAccept =
    activeTab === 'meaning'
      ? MEANING_ACCEPT
      : activeTab === 'image'
      ? IMAGE_ACCEPT
      : AUDIO_ACCEPT;

  const tabs: Array<{
    id: SlokaAttachmentKind;
    label: string;
    count: number;
    icon: typeof BookOpen;
  }> = [
    {
      id: 'meaning',
      label: 'Meaning',
      count: meaningFiles.length + (sloka.meaning.trim() ? 1 : 0),
      icon: BookOpen,
    },
    { id: 'image', label: 'Image', count: imageFiles.length, icon: ImageIcon },
    { id: 'audio', label: 'Audio', count: audioAttachments.length, icon: Music },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="sloka-attachments-title"
      data-testid="sloka-attachments-modal"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-2 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy && !savingMeaning) {
          stopPreviewAudio();
          onClose();
        }
      }}
    >
      <div className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div className="min-w-0">
            <h2
              id="sloka-attachments-title"
              className="font-display truncate text-lg font-semibold text-ink"
            >
              {sloka.title}
            </h2>
            <p className="mt-0.5 text-xs text-muted">
              Add companion Meaning, Images, or extra Audio files for this track
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              stopPreviewAudio();
              onClose();
            }}
            aria-label="Close attachments dialog"
            className="shrink-0 rounded-lg p-1.5 text-muted hover:bg-subtle hover:text-ink"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Tab Strip: Meaning | Image | Audio */}
        <div
          role="tablist"
          aria-label="Attachment type"
          className="grid grid-cols-3 gap-1.5 border-b border-line bg-subtle/60 px-4 py-2.5 sm:px-5"
        >
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={active}
                data-testid={`att-tab-${tab.id}`}
                onClick={() => {
                  setActiveTab(tab.id);
                  setCustomLabel('');
                }}
                className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-semibold transition-colors ${
                  active
                    ? 'border-[var(--accent-saffron)] bg-surface text-saffron shadow-sm'
                    : 'border-transparent text-muted hover:bg-surface/70 hover:text-ink'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{tab.label}</span>
                {tab.count > 0 && (
                  <span className="font-mono-tabular text-[11px] opacity-80">
                    ({tab.count})
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-10 text-xs text-muted">
              <Loader2 className="h-4 w-4 animate-spin text-saffron" aria-hidden="true" />
              Loading saved items...
            </div>
          ) : (
            <>
              {/* Shared hidden file input */}
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept={currentAccept}
                className="hidden"
                onChange={(e) => void handleUploadFiles(e.target.files, activeTab)}
              />

              {/* Meaning Tab */}
              {activeTab === 'meaning' && (
                <div className="space-y-4">
                  <div className="space-y-2">
                    <label
                      htmlFor="att-meaning-textarea"
                      className="block text-xs font-semibold text-ink"
                    >
                      Meaning / Translation Text
                    </label>
                    <textarea
                      id="att-meaning-textarea"
                      rows={5}
                      value={meaningDraft}
                      onChange={(e) => setMeaningDraft(e.target.value)}
                      placeholder="Write or paste the Telugu, Sanskrit, or English meaning of this sloka..."
                      className="font-telugu w-full resize-y rounded-xl border border-line bg-subtle p-3 text-sm leading-relaxed text-ink placeholder:text-muted focus:bg-surface"
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => fileInputRef.current?.click()}
                        data-testid="att-upload-meaning-file-btn"
                        className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-ink transition-colors hover:bg-subtle disabled:opacity-50"
                      >
                        {busy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-saffron" aria-hidden="true" />
                        ) : (
                          <Upload className="h-3.5 w-3.5 text-saffron" aria-hidden="true" />
                        )}
                        Upload Meaning (.txt / .pdf)
                      </button>
                      <button
                        type="button"
                        disabled={savingMeaning}
                        onClick={() => void handleSaveInlineMeaning()}
                        className="rounded-lg bg-saffron px-4 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-saffron-hover disabled:opacity-50 dark:text-[#1C140C]"
                      >
                        {savingMeaning ? 'Saving...' : 'Save Meaning'}
                      </button>
                    </div>
                  </div>

                  {meaningFiles.length > 0 && (
                    <div className="space-y-2 border-t border-line pt-4">
                      <p className="text-xs font-semibold text-muted">
                        Uploaded Meaning Files ({meaningFiles.length})
                      </p>
                      <ul className="space-y-2">
                        {meaningFiles.map((item) => (
                          <li
                            key={item.id}
                            className="rounded-xl border border-line bg-subtle/50 p-3"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex min-w-0 items-center gap-2">
                                <FileText
                                  className="h-4 w-4 shrink-0 text-saffron"
                                  aria-hidden="true"
                                />
                                <div className="min-w-0">
                                  <p className="truncate text-xs font-semibold text-ink">
                                    {item.label}
                                  </p>
                                  <p className="font-mono-tabular text-[11px] text-muted">
                                    {item.fileName} · {formatFileSize(item.sizeBytes)}
                                  </p>
                                </div>
                              </div>
                              <div className="flex shrink-0 items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => void handleDownload(item)}
                                  aria-label={`Download ${item.label}`}
                                  className="rounded-lg p-1.5 text-muted hover:bg-surface hover:text-ink"
                                >
                                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleDelete(item)}
                                  aria-label={`Delete ${item.label}`}
                                  className="rounded-lg p-1.5 text-muted hover:bg-red-100 hover:text-red-700 dark:hover:bg-red-950/60 dark:hover:text-red-400"
                                >
                                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                              </div>
                            </div>
                            {item.textContent && (
                              <p className="font-telugu mt-2 line-clamp-3 whitespace-pre-line rounded-lg bg-surface p-2 text-xs leading-relaxed text-ink/90">
                                {item.textContent}
                              </p>
                            )}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              {/* Image Tab */}
              {activeTab === 'image' && (
                <div className="space-y-4">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <input
                      type="text"
                      value={customLabel}
                      onChange={(e) => setCustomLabel(e.target.value)}
                      placeholder="Optional caption (e.g., Verse page, Deity photo)"
                      className="min-w-0 flex-1 rounded-lg border border-line bg-subtle px-3 py-2 text-xs text-ink placeholder:text-muted focus:bg-surface"
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => fileInputRef.current?.click()}
                      data-testid="att-upload-image-btn"
                      className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-saffron px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-saffron-hover disabled:opacity-50 dark:text-[#1C140C]"
                    >
                      {busy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      Upload Image
                    </button>
                  </div>

                  {imageFiles.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-line bg-subtle/40 px-4 py-8 text-center text-xs text-muted">
                      No images attached yet. Upload sloka pages, deity photos, or study sheets.
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                      {imageFiles.map((item) => {
                        const url = blobUrls[item.id];
                        return (
                          <div
                            key={item.id}
                            className="group overflow-hidden rounded-xl border border-line bg-subtle/50"
                          >
                            {url && (
                              <button
                                type="button"
                                onClick={() => setLightboxItem({ url, label: item.label })}
                                className="block aspect-square w-full overflow-hidden bg-canvas"
                              >
                                <img
                                  src={url}
                                  alt={item.label}
                                  className="h-full w-full object-cover transition-transform group-hover:scale-105"
                                />
                              </button>
                            )}
                            <div className="flex items-center justify-between gap-1 px-2.5 py-2">
                              <span className="truncate text-[11px] font-medium text-ink">
                                {item.label}
                              </span>
                              <div className="flex shrink-0 items-center gap-0.5">
                                <button
                                  type="button"
                                  onClick={() => void handleDownload(item)}
                                  aria-label={`Download ${item.label}`}
                                  className="rounded p-1 text-muted hover:text-ink"
                                >
                                  <Download className="h-3 w-3" aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleDelete(item)}
                                  aria-label={`Delete ${item.label}`}
                                  className="rounded p-1 text-muted hover:text-red-600 dark:hover:text-red-400"
                                >
                                  <Trash2 className="h-3 w-3" aria-hidden="true" />
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* Audio Tab */}
              {activeTab === 'audio' && (
                <div className="space-y-4">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <input
                      type="text"
                      value={customLabel}
                      onChange={(e) => setCustomLabel(e.target.value)}
                      placeholder="Optional label (e.g., Slow chant, Explanation)"
                      className="min-w-0 flex-1 rounded-lg border border-line bg-subtle px-3 py-2 text-xs text-ink placeholder:text-muted focus:bg-surface"
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => fileInputRef.current?.click()}
                      data-testid="att-upload-audio-btn"
                      className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-saffron px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-saffron-hover disabled:opacity-50 dark:text-[#1C140C]"
                    >
                      {busy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      Upload Audio
                    </button>
                  </div>

                  {audioAttachments.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-line bg-subtle/40 px-4 py-8 text-center text-xs text-muted">
                      No extra audio files attached yet. Upload an explanation, slow chanting guide, or alternate recording.
                    </div>
                  ) : (
                    <ul className="space-y-2">
                      {audioAttachments.map((item) => {
                        const isItemPlaying = playingId === item.id;
                        return (
                          <li
                            key={item.id}
                            className="flex items-center justify-between gap-3 rounded-xl border border-line bg-subtle/50 px-3 py-2.5"
                          >
                            <div className="flex min-w-0 items-center gap-2.5">
                              <button
                                type="button"
                                onClick={() => void handleTogglePreviewAudio(item)}
                                aria-label={
                                  isItemPlaying ? `Pause ${item.label}` : `Play ${item.label}`
                                }
                                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors ${
                                  isItemPlaying
                                    ? 'bg-saffron text-white dark:text-[#1C140C]'
                                    : 'border border-line bg-surface text-ink hover:bg-saffron hover:text-white dark:hover:text-[#1C140C]'
                                }`}
                              >
                                {isItemPlaying ? (
                                  <Pause className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                                ) : (
                                  <Play className="h-3.5 w-3.5 translate-x-[0.5px] fill-current" aria-hidden="true" />
                                )}
                              </button>
                              <div className="min-w-0">
                                <p className="truncate text-xs font-semibold text-ink">
                                  {item.label}
                                </p>
                                <p className="font-mono-tabular truncate text-[11px] text-muted">
                                  {item.fileName} · {formatFileSize(item.sizeBytes)}
                                </p>
                              </div>
                            </div>

                            <div className="flex shrink-0 items-center gap-1">
                              <button
                                type="button"
                                onClick={() => void handleDownload(item)}
                                aria-label={`Download ${item.label}`}
                                className="rounded-lg p-1.5 text-muted hover:bg-surface hover:text-ink"
                              >
                                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDelete(item)}
                                aria-label={`Delete ${item.label}`}
                                className="rounded-lg p-1.5 text-muted hover:bg-red-100 hover:text-red-700 dark:hover:bg-red-950/60 dark:hover:text-red-400"
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Fullscreen Image Lightbox */}
      {lightboxItem && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={lightboxItem.label}
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/90 p-4"
          onClick={() => setLightboxItem(null)}
        >
          <button
            type="button"
            onClick={() => setLightboxItem(null)}
            aria-label="Close image preview"
            className="absolute top-4 right-4 rounded-full bg-white/15 p-2 text-white hover:bg-white/25"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
          <img
            src={lightboxItem.url}
            alt={lightboxItem.label}
            className="max-h-[88vh] max-w-[92vw] rounded-xl object-contain shadow-2xl"
          />
        </div>
      )}
    </div>
  );
}
