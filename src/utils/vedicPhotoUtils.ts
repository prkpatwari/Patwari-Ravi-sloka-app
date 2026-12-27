import type { PronunciationModel } from './vedicUtils';

export const SUPPORTED_PHOTO_EXTENSIONS = [
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.gif',
  '.heic',
  '.heif',
] as const;

export const SUPPORTED_PHOTO_MIMES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/heic',
  'image/heif',
] as const;

export function resolveVedicPhotoMime(file: { name: string; type?: string }): string {
  const mime = (file.type || '').trim().toLowerCase();
  if (mime === 'image/jpg') return 'image/jpeg';
  if ((SUPPORTED_PHOTO_MIMES as readonly string[]).includes(mime)) return mime;

  const lower = file.name.toLowerCase();
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.heic')) return 'image/heic';
  if (lower.endsWith('.heif')) return 'image/heif';
  return '';
}

export function isSupportedVedicPhoto(file: { name: string; type?: string }): boolean {
  return resolveVedicPhotoMime(file) !== '';
}

export function isHeicMime(mimeType: string): boolean {
  const m = mimeType.trim().toLowerCase();
  return m === 'image/heic' || m === 'image/heif';
}

export function hasVedicSvaraMarks(text: string): boolean {
  return /[\u0951-\u0954\u1CD0-\u1CFF↑↓⇑ˈ]/.test(text);
}

export function detectPronunciationFromText(text: string): PronunciationModel {
  if (/[\u0C00-\u0C7F]/.test(text)) return 'telugu';
  if (/[\u0900-\u097F]/.test(text)) return 'sanskrit';
  return 'telugu';
}

export function formatPhotoBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function buildPhotoTitle(fileName: string, detectedTitle?: string): string {
  const cleanDetected = (detectedTitle || '').trim();
  if (cleanDetected.length >= 3) {
    return cleanDetected.slice(0, 60);
  }
  const base = fileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
  return (base || 'Saved Vedic Photo').slice(0, 60);
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export interface PreparedOcrImage {
  base64: string;
  mimeType: string;
  storedBlob: Blob;
}

export async function preparePhotoForOcr(file: File): Promise<PreparedOcrImage> {
  const mimeType = resolveVedicPhotoMime(file);
  if (!mimeType) {
    throw new Error('Please choose a JPG, PNG, WebP, GIF, or HEIC photo/screenshot.');
  }

  if (isHeicMime(mimeType) || mimeType === 'image/gif') {
    const buffer = await file.arrayBuffer();
    return {
      base64: arrayBufferToBase64(buffer),
      mimeType,
      storedBlob: file,
    };
  }

  if (file.size <= 1.6 * 1024 * 1024) {
    const buffer = await file.arrayBuffer();
    return {
      base64: arrayBufferToBase64(buffer),
      mimeType,
      storedBlob: file,
    };
  }

  try {
    const objectUrl = URL.createObjectURL(file);
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode photo'));
      el.src = objectUrl;
    });
    URL.revokeObjectURL(objectUrl);

    const maxDim = 2048;
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const targetW = Math.max(1, Math.round(img.naturalWidth * scale));
    const targetH = Math.max(1, Math.round(img.naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      const buffer = await file.arrayBuffer();
      return { base64: arrayBufferToBase64(buffer), mimeType, storedBlob: file };
    }
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const outMime = mimeType === 'image/png' ? 'image/png' : 'image/jpeg';
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Image compression failed'))),
        outMime,
        0.92
      );
    });
    const buffer = await blob.arrayBuffer();
    return {
      base64: arrayBufferToBase64(buffer),
      mimeType: outMime,
      storedBlob: blob,
    };
  } catch {
    const buffer = await file.arrayBuffer();
    return {
      base64: arrayBufferToBase64(buffer),
      mimeType,
      storedBlob: file,
    };
  }
}
