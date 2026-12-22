export const SLOKAS_FOLDER_NAME = 'Slokas';

export type DeviceFolderTarget = 'downloads' | 'music';

export type DeviceSaveMethod = 'capacitor' | 'directory' | 'picker' | 'anchor';

export interface DeviceSaveResult {
  status: 'saved' | 'downloaded' | 'cancelled' | 'error';
  method: DeviceSaveMethod;
  target: DeviceFolderTarget;
  fileName: string;
  folderLabel: string;
  message: string;
}

/**
 * Cleans a filename so it is safe to save into Android, Windows, macOS, or Linux folders.
 */
export function sanitizeDeviceFilename(name: string, fallbackExt = 'wav'): string {
  const cleaned = name
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\s+\.([a-zA-Z0-9]+)$/g, '.$1')
    .trim()
    .replace(/\.+$/g, '');

  if (!cleaned) return `sloka-audio.${fallbackExt}`;
  return cleaned.length > 140 ? cleaned.slice(0, 140).trim() : cleaned;
}

/**
 * Returns a clean extension (without leading dot) for picker file-type filtering.
 */
export function getFileExtensionForPicker(fileName: string, mimeType?: string): string {
  const dot = fileName.lastIndexOf('.');
  if (dot > 0 && dot < fileName.length - 1) {
    const ext = fileName.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, '');
    if (ext) return ext;
  }
  const mime = (mimeType ?? '').toLowerCase();
  if (mime.includes('mpeg') || mime.includes('mp3')) return 'mp3';
  if (mime.includes('wav')) return 'wav';
  if (mime.includes('mp4') || mime.includes('m4a')) return 'm4a';
  if (mime.includes('aac')) return 'aac';
  if (mime.includes('ogg')) return 'ogg';
  if (mime.includes('flac')) return 'flac';
  if (mime.includes('webm')) return 'webm';
  return 'wav';
}

/**
 * Formats a concise, honest user-facing message describing where the saved file landed.
 */
export function formatDeviceSaveMessage(result: Omit<DeviceSaveResult, 'message'>): string {
  if (result.status === 'cancelled') {
    return `Save cancelled for "${result.fileName}".`;
  }
  if (result.status === 'error') {
    return `Could not save "${result.fileName}" to your device ${result.target === 'music' ? 'Music' : 'Downloads'} folder.`;
  }
  if (result.method === 'capacitor') {
    return `Saved "${result.fileName}" to your device ${result.folderLabel} folder.`;
  }
  if (result.method === 'directory') {
    return `Saved "${result.fileName}" directly to your "${result.folderLabel}" folder.`;
  }
  if (result.method === 'picker') {
    return `Saved "${result.fileName}" to your chosen ${result.folderLabel} folder.`;
  }
  // Standard browser <a download> fallback
  if (result.target === 'music') {
    return `Downloaded "${result.fileName}" to your device Downloads folder. Move it to Music if needed (browser security blocks silent writes to Music).`;
  }
  return `Saved "${result.fileName}" to your device Downloads folder.`;
}
