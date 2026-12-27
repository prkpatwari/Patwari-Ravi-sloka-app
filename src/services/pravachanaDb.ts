import type { PravachanaRecord } from '../utils/pravachanaUtils';

const DB_NAME = 'patwari-ravi-pravachana-db';
const DB_VERSION = 1;
const STORE_NAME = 'discourses';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('createdAt', 'createdAt', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error ?? new Error('Unable to open offline Pravachana storage.'));
    };
  });
  return dbPromise;
}

export async function listSavedPravachanas(): Promise<PravachanaRecord[]> {
  if (typeof indexedDB === 'undefined') return [];
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).getAll();
    req.onsuccess = () => {
      const rows = (req.result as PravachanaRecord[]) ?? [];
      rows.sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
      resolve(rows);
    };
    req.onerror = () => reject(req.error ?? new Error('Could not load saved pravachanas.'));
  });
}

export async function savePravachanaRecord(record: PravachanaRecord): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to save pravachana offline.'));
  });
}

export async function deletePravachanaRecord(id: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to delete saved pravachana.'));
  });
}
