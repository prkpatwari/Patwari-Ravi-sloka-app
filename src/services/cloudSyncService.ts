import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import type { SlokaEntry, SoundSettings } from '../types/sloka';
import {
  CLOUD_LIMITS,
  sanitizeCloudId,
  sanitizeSlokaForCloud,
  sanitizeSoundSettingsForCloud,
  sanitizeStringListForCloud,
  type SanitizedCloudSlokaData,
} from '../utils/cloudSyncUtils';
import { db, handleFirestoreError, OperationType } from './firebase';

export interface CloudPreferencesPayload {
  customCategories: string[];
  hiddenDefaultCategories: string[];
  darkMode: boolean;
  wallpaperOpacity: number;
  autoDeityCelebrations: boolean;
  soundSettings: SoundSettings;
}

export interface CloudSlokaSnapshotItem {
  id: string;
  data: Partial<SanitizedCloudSlokaData>;
}

export async function ensureCloudUserProfile(
  uid: string,
  displayName: string | null | undefined
): Promise<void> {
  const safeUid = sanitizeCloudId(uid);
  const path = `users/${safeUid}`;
  const ref = doc(db, 'users', safeUid);
  try {
    const snap = await getDoc(ref);
    const safeName = (displayName ?? '').trim().slice(0, CLOUD_LIMITS.maxDisplayNameLen);
    if (!snap.exists()) {
      await setDoc(ref, {
        ownerId: safeUid,
        displayName: safeName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else if (safeName && snap.data()?.displayName !== safeName) {
      await updateDoc(ref, {
        displayName: safeName,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveSlokaToCloud(
  uid: string,
  sloka: SlokaEntry,
  audioMeta?: {
    cachedDurationSec?: number;
    cachedSizeBytes?: number;
    cachedFormatLabel?: string;
    cachedOriginalName?: string;
  }
): Promise<void> {
  const safeUid = sanitizeCloudId(uid);
  const safeId = sanitizeCloudId(sloka.id);
  const path = `users/${safeUid}/slokas/${safeId}`;
  const ref = doc(db, 'users', safeUid, 'slokas', safeId);
  const sanitized = sanitizeSlokaForCloud(sloka, safeUid, audioMeta);

  try {
    const existing = await getDoc(ref);
    if (!existing.exists()) {
      await setDoc(ref, {
        ...sanitized,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        ...sanitized,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveMultipleSlokasToCloud(
  uid: string,
  slokas: SlokaEntry[],
  audioMetaById?: Record<
    string,
    {
      durationSec?: number;
      sizeBytes?: number;
      formatLabel?: string;
      originalName?: string;
    }
  >
): Promise<number> {
  if (slokas.length === 0) return 0;
  const safeUid = sanitizeCloudId(uid);
  const colPath = `users/${safeUid}/slokas`;

  try {
    // Load existing IDs once so creates set createdAt and updates preserve createdAt
    const q = query(
      collection(db, 'users', safeUid, 'slokas'),
      where('ownerId', '==', safeUid),
      limit(500)
    );
    const existingSnap = await getDocs(q);
    const existingDataMap = new Map<string, number>();
    existingSnap.forEach((d) => {
      const data = d.data() as { clientUpdatedAt?: number };
      existingDataMap.set(d.id, typeof data.clientUpdatedAt === 'number' ? data.clientUpdatedAt : 0);
    });

    const toWrite = slokas.filter((s) => {
      const safeId = sanitizeCloudId(s.id);
      if (!existingDataMap.has(safeId)) return true;
      const remoteUpdatedAt = existingDataMap.get(safeId) ?? 0;
      return s.updatedAt > remoteUpdatedAt;
    });

    if (toWrite.length === 0) return 0;

    // Firestore batch cap is 500 writes
    for (let i = 0; i < toWrite.length; i += 400) {
      const slice = toWrite.slice(i, i + 400);
      const batch = writeBatch(db);
      for (const s of slice) {
        const safeId = sanitizeCloudId(s.id);
        const ref = doc(db, 'users', safeUid, 'slokas', safeId);
        const a = s.audioId ? audioMetaById?.[s.audioId] : undefined;
        const sanitized = sanitizeSlokaForCloud(
          s,
          safeUid,
          a
            ? {
                cachedDurationSec: a.durationSec,
                cachedSizeBytes: a.sizeBytes,
                cachedFormatLabel: a.formatLabel,
                cachedOriginalName: a.originalName,
              }
            : undefined
        );
        if (existingDataMap.has(safeId)) {
          batch.update(ref, { ...sanitized, updatedAt: serverTimestamp() });
        } else {
          batch.set(ref, {
            ...sanitized,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }
      await batch.commit();
    }
    return toWrite.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, colPath);
  }
}

export async function deleteSlokaFromCloud(uid: string, slokaId: string): Promise<void> {
  const safeUid = sanitizeCloudId(uid);
  const safeId = sanitizeCloudId(slokaId);
  const path = `users/${safeUid}/slokas/${safeId}`;
  try {
    await deleteDoc(doc(db, 'users', safeUid, 'slokas', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function savePreferencesToCloud(
  uid: string,
  prefs: CloudPreferencesPayload
): Promise<void> {
  const safeUid = sanitizeCloudId(uid);
  const path = `users/${safeUid}/settings/preferences`;
  const ref = doc(db, 'users', safeUid, 'settings', 'preferences');

  const payload = {
    ownerId: safeUid,
    customCategories: sanitizeStringListForCloud(
      prefs.customCategories,
      CLOUD_LIMITS.maxCustomCategories,
      CLOUD_LIMITS.maxCategoryNameLen
    ),
    hiddenDefaultCategories: sanitizeStringListForCloud(
      prefs.hiddenDefaultCategories,
      CLOUD_LIMITS.maxHiddenDefaultCategories,
      CLOUD_LIMITS.maxCategoryNameLen
    ),
    darkMode: Boolean(prefs.darkMode),
    wallpaperOpacity: Math.min(1, Math.max(0.1, Number(prefs.wallpaperOpacity) || 0.72)),
    autoDeityCelebrations: Boolean(prefs.autoDeityCelebrations),
    soundSettings: sanitizeSoundSettingsForCloud(prefs.soundSettings),
  };

  try {
    const existing = await getDoc(ref);
    if (!existing.exists()) {
      await setDoc(ref, {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        ...payload,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadPreferencesFromCloud(
  uid: string
): Promise<CloudPreferencesPayload | null> {
  const safeUid = sanitizeCloudId(uid);
  const path = `users/${safeUid}/settings/preferences`;
  try {
    const snap = await getDoc(doc(db, 'users', safeUid, 'settings', 'preferences'));
    if (!snap.exists()) return null;
    const d = snap.data() as Partial<CloudPreferencesPayload>;
    return {
      customCategories: Array.isArray(d.customCategories) ? d.customCategories : [],
      hiddenDefaultCategories: Array.isArray(d.hiddenDefaultCategories)
        ? d.hiddenDefaultCategories
        : [],
      darkMode: Boolean(d.darkMode),
      wallpaperOpacity:
        typeof d.wallpaperOpacity === 'number' ? d.wallpaperOpacity : 0.72,
      autoDeityCelebrations:
        typeof d.autoDeityCelebrations === 'boolean' ? d.autoDeityCelebrations : true,
      soundSettings: d.soundSettings as SoundSettings,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export function subscribeCloudSlokas(
  uid: string,
  onData: (items: CloudSlokaSnapshotItem[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const safeUid = sanitizeCloudId(uid);
  const path = `users/${safeUid}/slokas`;
  const q = query(
    collection(db, 'users', safeUid, 'slokas'),
    where('ownerId', '==', safeUid),
    limit(500)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items: CloudSlokaSnapshotItem[] = [];
      snapshot.forEach((d) => {
        items.push({ id: d.id, data: d.data() as Partial<SanitizedCloudSlokaData> });
      });
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export function subscribeCloudPreferences(
  uid: string,
  onData: (prefs: CloudPreferencesPayload | null) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const safeUid = sanitizeCloudId(uid);
  const path = `users/${safeUid}/settings/preferences`;
  const ref = doc(db, 'users', safeUid, 'settings', 'preferences');
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      const d = snap.data() as Partial<CloudPreferencesPayload>;
      onData({
        customCategories: Array.isArray(d.customCategories) ? d.customCategories : [],
        hiddenDefaultCategories: Array.isArray(d.hiddenDefaultCategories)
          ? d.hiddenDefaultCategories
          : [],
        darkMode: Boolean(d.darkMode),
        wallpaperOpacity:
          typeof d.wallpaperOpacity === 'number' ? d.wallpaperOpacity : 0.72,
        autoDeityCelebrations:
          typeof d.autoDeityCelebrations === 'boolean' ? d.autoDeityCelebrations : true,
        soundSettings: d.soundSettings as SoundSettings,
      });
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}
