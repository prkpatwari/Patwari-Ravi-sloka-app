import type { PronunciationModel } from '../utils/vedicUtils';

export interface SavedVedicPhoto {
  id: string;
  fileName: string;
  title: string;
  mimeType: string;
  sizeBytes: number;
  extractedText: string;
  language: 'te-IN' | 'hi-IN';
  pronunciationModel: PronunciationModel;
  hasSvaraMarks: boolean;
  imageBlob: Blob;
  createdAt: number;
}

const PHOTO_DB_NAME = 'patwari-ravi-vedic-photos-db';
const PHOTO_DB_VERSION = 1;
const PHOTO_STORE = 'photos';

let photoDbPromise: Promise<IDBDatabase> | null = null;

function openPhotoDb(): Promise<IDBDatabase> {
  if (photoDbPromise) return photoDbPromise;
  photoDbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(PHOTO_DB_NAME, PHOTO_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(PHOTO_STORE)) {
        const store = db.createObjectStore(PHOTO_STORE, { keyPath: 'id' });
        store.createIndex('createdAt', 'createdAt', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      photoDbPromise = null;
      reject(req.error ?? new Error('Unable to open offline photo storage.'));
    };
  });
  return photoDbPromise;
}

export async function listSavedVedicPhotos(): Promise<SavedVedicPhoto[]> {
  if (typeof indexedDB === 'undefined') return [];
  const db = await openPhotoDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PHOTO_STORE, 'readonly');
    const store = tx.objectStore(PHOTO_STORE);
    const req = store.getAll();
    req.onsuccess = () => {
      const rows = (req.result as SavedVedicPhoto[]) ?? [];
      rows.sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
      resolve(rows);
    };
    req.onerror = () => reject(req.error ?? new Error('Failed to load saved photos.'));
  });
}

export async function saveVedicPhoto(record: SavedVedicPhoto): Promise<void> {
  const db = await openPhotoDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PHOTO_STORE, 'readwrite');
    tx.objectStore(PHOTO_STORE).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to save photo offline.'));
    tx.onabort = () => reject(tx.error ?? new Error('Saving photo offline was aborted.'));
  });
}

export async function updateVedicPhotoText(
  id: string,
  patch: Partial<
    Pick<
      SavedVedicPhoto,
      'title' | 'extractedText' | 'hasSvaraMarks' | 'language' | 'pronunciationModel'
    >
  >
): Promise<SavedVedicPhoto | null> {
  const db = await openPhotoDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PHOTO_STORE, 'readwrite');
    const store = tx.objectStore(PHOTO_STORE);
    const getReq = store.get(id);
    let updated: SavedVedicPhoto | null = null;
    getReq.onsuccess = () => {
      const existing = getReq.result as SavedVedicPhoto | undefined;
      if (!existing) return;
      updated = { ...existing, ...patch };
      store.put(updated);
    };
    getReq.onerror = () => reject(getReq.error ?? new Error('Could not read saved photo.'));
    tx.oncomplete = () => resolve(updated);
    tx.onerror = () => reject(tx.error ?? new Error('Failed to update saved photo.'));
  });
}

export async function deleteVedicPhoto(id: string): Promise<void> {
  const db = await openPhotoDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PHOTO_STORE, 'readwrite');
    tx.objectStore(PHOTO_STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to delete saved photo.'));
  });
}
