import { useEffect, useState } from 'react';
import {
  Download,
  ExternalLink,
  FolderOpen,
  MessageCircle,
  Music,
  Send,
  Share2,
  X,
} from 'lucide-react';
import {
  canShareAudioFiles,
  saveAudioToAnyFolder,
  saveAudioToDownloads,
  saveAudioToMusicFolder,
  shareAudioFile,
} from '../services/deviceFileSave';
import { getAudioBlob } from '../services/storageDb';
import type { ToastNotice } from '../types/sloka';
import { formatFileSize } from '../utils/audioUtils';
import type { ShareChannel } from '../utils/deviceSaveUtils';

export interface AudioActionsTarget {
  audioId?: string;
  directBlob?: Blob;
  title: string;
  fileName: string;
  formatLabel?: string;
  sizeBytes?: number;
}

interface AudioFileActionsMenuProps {
  target: AudioActionsTarget | null;
  onClose: () => void;
  onToast: (message: string, tone?: ToastNotice['tone']) => void;
}

export function AudioFileActionsMenu({
  target,
  onClose,
  onToast,
}: AudioFileActionsMenuProps) {
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [shareFallback, setShareFallback] = useState<{
    channel: 'whatsapp' | 'telegram';
    url: string;
    fileName: string;
  } | null>(null);

  useEffect(() => {
    setShareFallback(null);
    setBusyAction(null);
  }, [target]);

  useEffect(() => {
    if (!target) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busyAction) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [target, onClose, busyAction]);

  if (!target) return null;

  const nativeFileShareReady = canShareAudioFiles();

  const loadBlob = async (): Promise<{ blob: Blob; fileName: string }> => {
    if (target.directBlob) {
      return { blob: target.directBlob, fileName: target.fileName };
    }
    if (!target.audioId) {
      throw new Error('Audio file is not available offline on this device.');
    }
    const rec = await getAudioBlob(target.audioId);
    if (!rec?.blob) {
      throw new Error('Stored audio file could not be found. Restore it first and try again.');
    }
    return {
      blob: rec.blob,
      fileName: rec.originalName || target.fileName || `${rec.title}.${rec.formatLabel.toLowerCase()}`,
    };
  };

  const runSave = async (kind: 'downloads' | 'any' | 'music') => {
    setBusyAction(kind);
    setShareFallback(null);
    try {
      const { blob, fileName } = await loadBlob();
      const res =
        kind === 'downloads'
          ? await saveAudioToDownloads(blob, fileName)
          : kind === 'any'
          ? await saveAudioToAnyFolder(blob, fileName)
          : await saveAudioToMusicFolder(blob, fileName, { interactivePicker: true });

      onToast(
        res.message,
        res.status === 'cancelled' ? 'info' : res.status === 'error' ? 'error' : 'success'
      );
      if (res.status === 'saved' || res.status === 'downloaded') {
        onClose();
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not save audio file.', 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const runShare = async (channel: ShareChannel) => {
    setBusyAction(`share-${channel}`);
    setShareFallback(null);
    try {
      const { blob, fileName } = await loadBlob();
      const res = await shareAudioFile(blob, fileName, target.title, channel);
      if (res.status === 'fallback_downloaded' && res.fallbackUrl && (channel === 'whatsapp' || channel === 'telegram')) {
        setShareFallback({
          channel,
          url: res.fallbackUrl,
          fileName: res.fileName,
        });
        onToast(res.message, 'info');
      } else {
        onToast(res.message, res.status === 'cancelled' ? 'info' : 'success');
        if (res.status === 'shared') onClose();
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not share audio file.', 'error');
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="audio-actions-dialog-title"
      data-testid="audio-actions-sheet"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-3 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busyAction) onClose();
      }}
    >
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div className="min-w-0">
            <h2
              id="audio-actions-dialog-title"
              className="font-display truncate text-lg font-semibold text-ink"
            >
              {target.title}
            </h2>
            <p className="font-mono-tabular mt-0.5 truncate text-xs text-muted">
              {target.formatLabel ? `${target.formatLabel} · ` : ''}
              {typeof target.sizeBytes === 'number' && target.sizeBytes > 0
                ? `${formatFileSize(target.sizeBytes)} · `
                : ''}
              {target.fileName}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={Boolean(busyAction)}
            aria-label="Close save and share options"
            className="shrink-0 rounded-lg p-1.5 text-muted hover:bg-subtle hover:text-ink"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          {/* Save / Download Section */}
          <div>
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-muted">
              Save Audio File to Device
            </p>
            <div className="space-y-2">
              <button
                type="button"
                data-testid="audio-action-any-folder"
                disabled={Boolean(busyAction)}
                onClick={() => void runSave('any')}
                className="flex w-full items-center gap-3 rounded-xl border border-[var(--accent-saffron)] bg-saffron-soft px-3.5 py-2.5 text-left transition-colors hover:bg-saffron hover:text-white disabled:opacity-50"
              >
                <FolderOpen className="h-4 w-4 shrink-0 text-saffron" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold">
                    {busyAction === 'any' ? 'Opening folder picker…' : 'Save to Any Folder…'}
                  </span>
                  <span className="block text-[11px] opacity-80">
                    Choose any folder anywhere on your device without restriction
                  </span>
                </span>
              </button>

              <button
                type="button"
                data-testid="audio-action-downloads"
                disabled={Boolean(busyAction)}
                onClick={() => void runSave('downloads')}
                className="flex w-full items-center gap-3 rounded-xl border border-line bg-surface px-3.5 py-2.5 text-left text-ink transition-colors hover:bg-subtle disabled:opacity-50"
              >
                <Download className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">
                    {busyAction === 'downloads' ? 'Downloading…' : 'Download to Downloads'}
                  </span>
                  <span className="block text-[11px] text-muted">
                    One-tap save to your device Downloads folder
                  </span>
                </span>
              </button>

              <button
                type="button"
                data-testid="audio-action-music-slokas"
                disabled={Boolean(busyAction)}
                onClick={() => void runSave('music')}
                className="flex w-full items-center gap-3 rounded-xl border border-line bg-surface px-3.5 py-2.5 text-left text-ink transition-colors hover:bg-subtle disabled:opacity-50"
              >
                <Music className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">
                    {busyAction === 'music' ? 'Saving to Slokas…' : 'Save to Music / Slokas'}
                  </span>
                  <span className="block text-[11px] text-muted">
                    Store inside your Music/Slokas folder
                  </span>
                </span>
              </button>
            </div>
          </div>

          {/* Share Section */}
          <div>
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-muted">
              Share Audio File
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                data-testid="audio-action-whatsapp"
                disabled={Boolean(busyAction)}
                onClick={() => void runShare('whatsapp')}
                className="flex items-center justify-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2.5 text-sm font-semibold text-emerald-900 transition-colors hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200 dark:hover:bg-emerald-900/60"
              >
                <MessageCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                {busyAction === 'share-whatsapp' ? 'Preparing…' : 'WhatsApp'}
              </button>

              <button
                type="button"
                data-testid="audio-action-telegram"
                disabled={Boolean(busyAction)}
                onClick={() => void runShare('telegram')}
                className="flex items-center justify-center gap-2 rounded-xl border border-sky-300 bg-sky-50 px-3.5 py-2.5 text-sm font-semibold text-sky-900 transition-colors hover:bg-sky-100 disabled:opacity-50 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-200 dark:hover:bg-sky-900/60"
              >
                <Send className="h-4 w-4 shrink-0" aria-hidden="true" />
                {busyAction === 'share-telegram' ? 'Preparing…' : 'Telegram'}
              </button>
            </div>

            {nativeFileShareReady && (
              <button
                type="button"
                data-testid="audio-action-system-share"
                disabled={Boolean(busyAction)}
                onClick={() => void runShare('system')}
                className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl border border-line bg-subtle px-3.5 py-2 text-xs font-semibold text-ink transition-colors hover:bg-canvas disabled:opacity-50"
              >
                <Share2 className="h-3.5 w-3.5 text-saffron" aria-hidden="true" />
                More Apps (Drive, Gmail, Files, Bluetooth…)
              </button>
            )}

            {/* Direct clickable WhatsApp / Telegram fallback when browser downloads file first */}
            {shareFallback && (
              <div
                data-testid="audio-share-fallback-box"
                className="mt-3 rounded-xl border border-line bg-subtle p-3 text-xs"
              >
                <p className="text-ink">
                  <strong>{shareFallback.fileName}</strong> has been downloaded to your device. Open{' '}
                  {shareFallback.channel === 'whatsapp' ? 'WhatsApp' : 'Telegram'} below and attach the downloaded file:
                </p>
                <a
                  href={shareFallback.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-saffron px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-saffron-hover"
                >
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  Open {shareFallback.channel === 'whatsapp' ? 'WhatsApp' : 'Telegram'}
                </a>
              </div>
            )}

            {!nativeFileShareReady && !shareFallback && (
              <p className="mt-2 text-[11px] leading-relaxed text-muted">
                On desktop browsers, tapping WhatsApp or Telegram downloads the audio file first and gives you a direct link to open the app and attach it. On phones, the OS share sheet attaches the audio file directly.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
