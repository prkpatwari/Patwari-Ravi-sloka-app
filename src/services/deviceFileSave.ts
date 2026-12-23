import {
  buildTelegramShareUrl,
  buildWhatsAppShareUrl,
  formatDeviceSaveMessage,
  getFileExtensionForPicker,
  resolveAudioMimeType,
  sanitizeDeviceFilename,
  SLOKAS_FOLDER_NAME,
  type DeviceSaveResult,
  type ShareChannel,
} from '../utils/deviceSaveUtils';
import { buildFolderZipBytes } from '../utils/zipBuilder';

const HANDLE_DB_NAME = 'patwari-ravi-device-handles-v1';
const HANDLE_STORE = 'handles';
const MUSIC_FOLDER_KEY = 'music-folder-handle';

interface FileSystemWritableLike {
  write: (data: Blob) => Promise<void>;
  close: () => Promise<void>;
}

interface FileSystemFileHandleLike {
  createWritable: () => Promise<FileSystemWritableLike>;
}

interface FileSystemDirectoryHandleLike {
  name: string;
  queryPermission?: (opts: { mode: 'read' | 'readwrite' }) => Promise<PermissionState>;
  requestPermission?: (opts: { mode: 'read' | 'readwrite' }) => Promise<PermissionState>;
  getFileHandle: (
    name: string,
    opts?: { create?: boolean }
  ) => Promise<FileSystemFileHandleLike>;
  getDirectoryHandle?: (
    name: string,
    opts?: { create?: boolean }
  ) => Promise<FileSystemDirectoryHandleLike>;
}

interface WindowWithPickers extends Window {
  showSaveFilePicker?: (options?: {
    suggestedName?: string;
    startIn?: 'downloads' | 'music' | 'documents';
    types?: Array<{ description: string; accept: Record<string, string[]> }>;
  }) => Promise<FileSystemFileHandleLike>;
  showDirectoryPicker?: (options?: {
    id?: string;
    mode?: 'read' | 'readwrite';
    startIn?: 'downloads' | 'music' | 'documents';
  }) => Promise<FileSystemDirectoryHandleLike>;
  Capacitor?: {
    Plugins?: {
      Filesystem?: {
        writeFile?: (opts: {
          path: string;
          data: string;
          directory?: string;
          recursive?: boolean;
        }) => Promise<unknown>;
      };
    };
  };
}

function getWin(): WindowWithPickers | null {
  return typeof window === 'undefined' ? null : (window as WindowWithPickers);
}

export function supportsDirectoryPicker(): boolean {
  const win = getWin();
  return Boolean(win && typeof win.showDirectoryPicker === 'function');
}

export function supportsSaveFilePicker(): boolean {
  const win = getWin();
  return Boolean(win && typeof win.showSaveFilePicker === 'function');
}

function openHandleDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(HANDLE_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(HANDLE_STORE)) {
        db.createObjectStore(HANDLE_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Unable to open folder handle store.'));
  });
}

async function getStoredMusicHandle(): Promise<FileSystemDirectoryHandleLike | null> {
  if (typeof indexedDB === 'undefined') return null;
  try {
    const db = await openHandleDb();
    return await new Promise<FileSystemDirectoryHandleLike | null>((resolve) => {
      const tx = db.transaction(HANDLE_STORE, 'readonly');
      const req = tx.objectStore(HANDLE_STORE).get(MUSIC_FOLDER_KEY);
      req.onsuccess = () => resolve((req.result as FileSystemDirectoryHandleLike) ?? null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

async function setStoredMusicHandle(handle: FileSystemDirectoryHandleLike | null): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  try {
    const db = await openHandleDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(HANDLE_STORE, 'readwrite');
      const store = tx.objectStore(HANDLE_STORE);
      if (handle) {
        store.put(handle, MUSIC_FOLDER_KEY);
      } else {
        store.delete(MUSIC_FOLDER_KEY);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Could not update folder preference.'));
    });
  } catch {
    // ignore storage errors
  }
}

export async function getConnectedMusicFolderName(): Promise<string | null> {
  const handle = await getStoredMusicHandle();
  return handle?.name ?? null;
}

export async function connectMusicFolder(): Promise<{
  connected: boolean;
  folderName: string | null;
  error?: string;
}> {
  const win = getWin();
  if (!win || typeof win.showDirectoryPicker !== 'function') {
    return {
      connected: false,
      folderName: null,
      error: 'Direct folder linking is not supported in this browser. Files will download via your browser Downloads folder.',
    };
  }
  try {
    const handle = await win.showDirectoryPicker({
      id: 'sloka-music-folder',
      mode: 'readwrite',
      startIn: 'music',
    });
    await setStoredMusicHandle(handle);
    return { connected: true, folderName: handle.name };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { connected: false, folderName: null };
    }
    return {
      connected: false,
      folderName: null,
      error: 'Folder picker was blocked here (try opening the app directly in Chrome/Edge).',
    };
  }
}

export async function disconnectMusicFolder(): Promise<void> {
  await setStoredMusicHandle(null);
}

function triggerBrowserDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function tryCapacitorSave(
  blob: Blob,
  fileName: string,
  target: 'downloads' | 'music'
): Promise<DeviceSaveResult | null> {
  const fs = getWin()?.Capacitor?.Plugins?.Filesystem;
  if (!fs || typeof fs.writeFile !== 'function') return null;

  const folderLabel = target === 'music' ? `Music/${SLOKAS_FOLDER_NAME}` : 'Download';
  try {
    const data = await blobToBase64(blob);
    await fs.writeFile({
      path: `${folderLabel}/${fileName}`,
      data,
      directory: 'EXTERNAL_STORAGE',
      recursive: true,
    });
    const base = {
      status: 'saved' as const,
      method: 'capacitor' as const,
      target,
      fileName,
      folderLabel: target === 'music' ? `Music/${SLOKAS_FOLDER_NAME}` : 'Downloads',
    };
    return { ...base, message: formatDeviceSaveMessage(base) };
  } catch {
    return null;
  }
}

async function resolveSlokasSubfolderHandle(
  rootHandle: FileSystemDirectoryHandleLike
): Promise<{ targetHandle: FileSystemDirectoryHandleLike; label: string }> {
  const rootName = rootHandle.name || 'Music';
  if (rootName.trim().toLowerCase() === SLOKAS_FOLDER_NAME.toLowerCase()) {
    return { targetHandle: rootHandle, label: rootName };
  }
  if (typeof rootHandle.getDirectoryHandle === 'function') {
    const sub = await rootHandle.getDirectoryHandle(SLOKAS_FOLDER_NAME, { create: true });
    return { targetHandle: sub, label: `${rootName}/${SLOKAS_FOLDER_NAME}` };
  }
  return { targetHandle: rootHandle, label: rootName };
}

async function tryWriteToConnectedMusicHandle(
  blob: Blob,
  fileName: string
): Promise<DeviceSaveResult | null> {
  const handle = await getStoredMusicHandle();
  if (!handle) return null;

  try {
    let perm: PermissionState = 'granted';
    if (typeof handle.queryPermission === 'function') {
      perm = await handle.queryPermission({ mode: 'readwrite' });
    }
    if (perm !== 'granted' && typeof handle.requestPermission === 'function') {
      perm = await handle.requestPermission({ mode: 'readwrite' });
    }
    if (perm !== 'granted') return null;

    const { targetHandle, label } = await resolveSlokasSubfolderHandle(handle);
    const fileHandle = await targetHandle.getFileHandle(fileName, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(blob);
    await writable.close();

    const base = {
      status: 'saved' as const,
      method: 'directory' as const,
      target: 'music' as const,
      fileName,
      folderLabel: label,
    };
    return { ...base, message: formatDeviceSaveMessage(base) };
  } catch {
    return null;
  }
}

async function trySaveFilePicker(
  blob: Blob,
  fileName: string,
  target: 'downloads' | 'music'
): Promise<DeviceSaveResult | null> {
  const win = getWin();
  if (!win || typeof win.showSaveFilePicker !== 'function') return null;

  const ext = getFileExtensionForPicker(fileName, blob.type);
  const mime = blob.type || (ext === 'mp3' ? 'audio/mpeg' : ext === 'wav' ? 'audio/wav' : 'application/octet-stream');

  try {
    const fileHandle = await win.showSaveFilePicker({
      suggestedName: fileName,
      startIn: target,
      types: [
        {
          description: 'Audio File',
          accept: { [mime]: [`.${ext}`] },
        },
      ],
    });
    const writable = await fileHandle.createWritable();
    await writable.write(blob);
    await writable.close();

    const base = {
      status: 'saved' as const,
      method: 'picker' as const,
      target,
      fileName,
      folderLabel: target === 'music' ? 'Music' : 'Downloads',
    };
    return { ...base, message: formatDeviceSaveMessage(base) };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      const base = {
        status: 'cancelled' as const,
        method: 'picker' as const,
        target,
        fileName,
        folderLabel: target === 'music' ? 'Music' : 'Downloads',
      };
      return { ...base, message: formatDeviceSaveMessage(base) };
    }
    // SecurityError (e.g. inside iframe) or unsupported picker → fall back to <a download>
    return null;
  }
}

/**
 * Saves a trimmed or exported audio file into the device's Downloads folder.
 * Uses native Android Capacitor storage when available, optional save picker,
 * and standard browser download (which lands in the device Downloads folder).
 */
export async function saveAudioToDownloads(
  blob: Blob,
  rawFileName: string,
  options?: { preferPicker?: boolean }
): Promise<DeviceSaveResult> {
  const fileName = sanitizeDeviceFilename(rawFileName, 'wav');

  const capResult = await tryCapacitorSave(blob, fileName, 'downloads');
  if (capResult) return capResult;

  if (options?.preferPicker) {
    const picked = await trySaveFilePicker(blob, fileName, 'downloads');
    if (picked) return picked;
  }

  triggerBrowserDownload(blob, fileName);
  const base = {
    status: 'downloaded' as const,
    method: 'anchor' as const,
    target: 'downloads' as const,
    fileName,
    folderLabel: 'Downloads',
  };
  return { ...base, message: formatDeviceSaveMessage(base) };
}

/**
 * Saves an uploaded or library audio file into the device's Music folder when
 * supported (Capacitor APK, connected Music folder handle, or Save dialog pointing
 * at Music). Falls back cleanly to the browser Downloads folder with an honest message.
 */
export async function saveAudioToMusicFolder(
  blob: Blob,
  rawFileName: string,
  options?: { interactivePicker?: boolean; skipAnchorFallback?: boolean }
): Promise<DeviceSaveResult> {
  const fileName = sanitizeDeviceFilename(rawFileName, 'mp3');

  const capResult = await tryCapacitorSave(blob, fileName, 'music');
  if (capResult) return capResult;

  const dirResult = await tryWriteToConnectedMusicHandle(blob, fileName);
  if (dirResult) return dirResult;

  if (options?.interactivePicker) {
    const picked = await trySaveFilePicker(blob, fileName, 'music');
    if (picked) return picked;
  }

  if (options?.skipAnchorFallback) {
    return {
      status: 'error',
      method: 'anchor',
      target: 'music',
      fileName,
      folderLabel: 'Music',
      message: `Connect a Music folder first to auto-save "${fileName}".`,
    };
  }

  triggerBrowserDownload(blob, fileName);
  const base = {
    status: 'downloaded' as const,
    method: 'anchor' as const,
    target: 'music' as const,
    fileName,
    folderLabel: 'Downloads',
  };
  return { ...base, message: formatDeviceSaveMessage(base) };
}

export interface BatchSlokasFolderResult {
  status: 'saved' | 'downloaded' | 'cancelled' | 'empty';
  count: number;
  folderLabel: string;
  message: string;
}

/**
 * Saves all provided uploaded audio files inside a dedicated "Slokas" folder:
 * - Capacitor Android APK: writes directly into Music/Slokas/
 * - Chromium desktop with linked (or newly selected) folder: creates/opens Slokas/ and writes every file directly
 * - Other browsers / mobile / iframe: packages all files into Slokas.zip (with Slokas/ folder inside) and saves to Downloads
 */
export async function saveAllAudioFilesToSlokasFolder(
  files: Array<{ blob: Blob; fileName: string }>
): Promise<BatchSlokasFolderResult> {
  if (files.length === 0) {
    return {
      status: 'empty',
      count: 0,
      folderLabel: SLOKAS_FOLDER_NAME,
      message: 'No uploaded audio files found to save yet.',
    };
  }

  // Deduplicate filenames safely so multiple tracks never overwrite each other
  const used = new Set<string>();
  const uniqueItems = files.map((item) => {
    const safe = sanitizeDeviceFilename(item.fileName, 'mp3');
    if (!used.has(safe.toLowerCase())) {
      used.add(safe.toLowerCase());
      return { blob: item.blob, fileName: safe };
    }
    const dot = safe.lastIndexOf('.');
    const stem = dot > 0 ? safe.slice(0, dot) : safe;
    const ext = dot > 0 ? safe.slice(dot) : '';
    let n = 2;
    while (used.has(`${stem} (${n})${ext}`.toLowerCase())) n += 1;
    const uniqueName = `${stem} (${n})${ext}`;
    used.add(uniqueName.toLowerCase());
    return { blob: item.blob, fileName: uniqueName };
  });

  // 1) Capacitor Android APK direct write to Music/Slokas/
  const fs = getWin()?.Capacitor?.Plugins?.Filesystem;
  if (fs && typeof fs.writeFile === 'function') {
    try {
      for (const item of uniqueItems) {
        const data = await blobToBase64(item.blob);
        await fs.writeFile({
          path: `Music/${SLOKAS_FOLDER_NAME}/${item.fileName}`,
          data,
          directory: 'EXTERNAL_STORAGE',
          recursive: true,
        });
      }
      return {
        status: 'saved',
        count: uniqueItems.length,
        folderLabel: `Music/${SLOKAS_FOLDER_NAME}`,
        message: `Saved ${uniqueItems.length} uploaded ${uniqueItems.length === 1 ? 'file' : 'files'} to your device Music/${SLOKAS_FOLDER_NAME} folder.`,
      };
    } catch {
      // fall through to folder picker or zip fallback
    }
  }

  // 2) Linked or newly chosen directory handle (creates Slokas/ subfolder automatically)
  let rootHandle = await getStoredMusicHandle();
  if (!rootHandle && supportsDirectoryPicker()) {
    const win = getWin();
    try {
      rootHandle = await win!.showDirectoryPicker!({
        id: 'sloka-music-folder',
        mode: 'readwrite',
        startIn: 'music',
      });
      await setStoredMusicHandle(rootHandle);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return {
          status: 'cancelled',
          count: 0,
          folderLabel: SLOKAS_FOLDER_NAME,
          message: 'Folder save cancelled.',
        };
      }
      // Cross-origin iframe or blocked picker → fall through to Slokas.zip download
      rootHandle = null;
    }
  }

  if (rootHandle) {
    try {
      let perm: PermissionState = 'granted';
      if (typeof rootHandle.queryPermission === 'function') {
        perm = await rootHandle.queryPermission({ mode: 'readwrite' });
      }
      if (perm !== 'granted' && typeof rootHandle.requestPermission === 'function') {
        perm = await rootHandle.requestPermission({ mode: 'readwrite' });
      }
      if (perm === 'granted') {
        const { targetHandle, label } = await resolveSlokasSubfolderHandle(rootHandle);
        for (const item of uniqueItems) {
          const fileHandle = await targetHandle.getFileHandle(item.fileName, { create: true });
          const writable = await fileHandle.createWritable();
          await writable.write(item.blob);
          await writable.close();
        }
        return {
          status: 'saved',
          count: uniqueItems.length,
          folderLabel: label,
          message: `Created "${label}" and saved all ${uniqueItems.length} uploaded ${uniqueItems.length === 1 ? 'file' : 'files'}.`,
        };
      }
    } catch {
      // fall through to zip download fallback
    }
  }

  // 3) Universal fallback: package every uploaded file inside a real Slokas/ folder ZIP
  const zipEntries = await Promise.all(
    uniqueItems.map(async (item) => ({
      fileName: item.fileName,
      data: new Uint8Array(await item.blob.arrayBuffer()),
    }))
  );
  const zipBytes = buildFolderZipBytes(SLOKAS_FOLDER_NAME, zipEntries);
  const copyBuf = new Uint8Array(zipBytes.byteLength);
  copyBuf.set(zipBytes);
  const zipBlob = new Blob([copyBuf.buffer], { type: 'application/zip' });
  triggerBrowserDownload(zipBlob, `${SLOKAS_FOLDER_NAME}.zip`);

  return {
    status: 'downloaded',
    count: uniqueItems.length,
    folderLabel: `${SLOKAS_FOLDER_NAME}.zip`,
    message: `Downloaded "${SLOKAS_FOLDER_NAME}.zip" with ${uniqueItems.length} audio ${uniqueItems.length === 1 ? 'file' : 'files'} inside the "${SLOKAS_FOLDER_NAME}" folder. Extract it into your device Music folder.`,
  };
}

/**
 * Saves an audio file to ANY user-chosen folder on the device with no default
 * Music/Downloads restriction:
 * 1) Uses showSaveFilePicker (no startIn restriction) when supported.
 * 2) Otherwise tries showDirectoryPicker (no startIn restriction).
 * 3) Falls back cleanly to a normal download on mobile/iframe browsers.
 */
export async function saveAudioToAnyFolder(
  blob: Blob,
  rawFileName: string
): Promise<DeviceSaveResult> {
  const fileName = sanitizeDeviceFilename(rawFileName, 'mp3');
  const mime = resolveAudioMimeType(fileName, blob.type);
  const ext = getFileExtensionForPicker(fileName, mime);
  const win = getWin();

  // 1) Save File Picker with NO startIn restriction so any folder can be picked
  if (win && typeof win.showSaveFilePicker === 'function') {
    try {
      const fileHandle = await win.showSaveFilePicker({
        suggestedName: fileName,
        types: [
          {
            description: 'Audio File',
            accept: { [mime]: [`.${ext}`] },
          },
        ],
      });
      const writable = await fileHandle.createWritable();
      await writable.write(blob);
      await writable.close();
      return {
        status: 'saved',
        method: 'picker',
        target: 'downloads',
        fileName,
        folderLabel: 'selected folder',
        message: `Saved "${fileName}" to your selected folder.`,
      };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return {
          status: 'cancelled',
          method: 'picker',
          target: 'downloads',
          fileName,
          folderLabel: 'selected folder',
          message: `Save cancelled for "${fileName}".`,
        };
      }
      // Blocked in iframe or unsupported — try directory picker next
    }
  }

  // 2) Directory Picker with NO startIn restriction
  if (win && typeof win.showDirectoryPicker === 'function') {
    try {
      const dirHandle = await win.showDirectoryPicker({ mode: 'readwrite' });
      const fileHandle = await dirHandle.getFileHandle(fileName, { create: true });
      const writable = await fileHandle.createWritable();
      await writable.write(blob);
      await writable.close();
      const label = dirHandle.name || 'selected folder';
      return {
        status: 'saved',
        method: 'directory',
        target: 'downloads',
        fileName,
        folderLabel: label,
        message: `Saved "${fileName}" directly to "${label}".`,
      };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return {
          status: 'cancelled',
          method: 'directory',
          target: 'downloads',
          fileName,
          folderLabel: 'selected folder',
          message: `Save cancelled for "${fileName}".`,
        };
      }
      // fall through to standard download
    }
  }

  // 3) Mobile / iframe fallback: download and remind user they can also Share → Save to Files
  triggerBrowserDownload(blob, fileName);
  return {
    status: 'downloaded',
    method: 'anchor',
    target: 'downloads',
    fileName,
    folderLabel: 'Downloads',
    message: `Downloaded "${fileName}" to Downloads. On mobile, you can also use Share Audio File → Save to Files to choose any folder.`,
  };
}

export function canShareAudioFiles(): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') return false;
  if (typeof navigator.canShare !== 'function') return false;
  try {
    const probe = new File([new Uint8Array(1)], 'probe.mp3', { type: 'audio/mpeg' });
    return navigator.canShare({ files: [probe] });
  } catch {
    return false;
  }
}

export interface ShareAudioResult {
  status: 'shared' | 'cancelled' | 'fallback_downloaded';
  channel: ShareChannel;
  fileName: string;
  fallbackUrl?: string;
  message: string;
}

/**
 * Shares an actual audio File object to WhatsApp, Telegram, or any installed app
 * via the OS Web Share API when supported. On browsers/iframes without file sharing,
 * downloads the audio file cleanly and returns the direct WhatsApp/Telegram link so
 * the user can open the chat app and attach the file immediately.
 */
export async function shareAudioFile(
  blob: Blob,
  rawFileName: string,
  title: string,
  channel: ShareChannel
): Promise<ShareAudioResult> {
  const fileName = sanitizeDeviceFilename(rawFileName, 'mp3');
  const mime = resolveAudioMimeType(fileName, blob.type);
  const file = new File([blob], fileName, { type: mime });
  const shareText = title.trim() ? `${title.trim()} (${fileName})` : fileName;

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    const canAttach =
      typeof navigator.canShare === 'function'
        ? (() => {
            try {
              return navigator.canShare({ files: [file] });
            } catch {
              return false;
            }
          })()
        : false;

    if (canAttach) {
      try {
        await navigator.share({
          files: [file],
          title: title.trim() || fileName,
          text: shareText,
        });
        return {
          status: 'shared',
          channel,
          fileName,
          message:
            channel === 'whatsapp'
              ? `Shared "${fileName}" — pick WhatsApp to send the audio file.`
              : channel === 'telegram'
              ? `Shared "${fileName}" — pick Telegram to send the audio file.`
              : `Shared "${fileName}".`,
        };
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return {
            status: 'cancelled',
            channel,
            fileName,
            message: 'Sharing cancelled.',
          };
        }
        // If share sheet failed/blocked (e.g. iframe), fall through to download + link fallback
      }
    }
  }

  // Fallback: download the audio file and provide safe HTTPS link to open WhatsApp/Telegram
  triggerBrowserDownload(file, fileName);
  const fallbackUrl =
    channel === 'whatsapp'
      ? buildWhatsAppShareUrl(title, fileName)
      : channel === 'telegram'
      ? buildTelegramShareUrl(title, fileName)
      : undefined;

  const channelLabel =
    channel === 'whatsapp' ? 'WhatsApp' : channel === 'telegram' ? 'Telegram' : 'your app';

  return {
    status: 'fallback_downloaded',
    channel,
    fileName,
    fallbackUrl,
    message: fallbackUrl
      ? `Downloaded "${fileName}". Tap Open ${channelLabel} below to attach and send the file.`
      : `Downloaded "${fileName}" — attach it in ${channelLabel}.`,
  };
}
