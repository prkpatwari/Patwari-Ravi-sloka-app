import { sanitizeDeviceFilename } from './deviceSaveUtils';

export interface ZipFolderEntry {
  fileName: string;
  data: Uint8Array;
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function computeCrc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makeUniqueEntryName(rawName: string, usedLower: Set<string>): string {
  const safe = sanitizeDeviceFilename(rawName, 'mp3');
  if (!usedLower.has(safe.toLowerCase())) {
    usedLower.add(safe.toLowerCase());
    return safe;
  }
  const dot = safe.lastIndexOf('.');
  const stem = dot > 0 ? safe.slice(0, dot) : safe;
  const ext = dot > 0 ? safe.slice(dot) : '';
  let n = 2;
  while (usedLower.has(`${stem} (${n})${ext}`.toLowerCase())) {
    n += 1;
  }
  const unique = `${stem} (${n})${ext}`;
  usedLower.add(unique.toLowerCase());
  return unique;
}

function getDosDateTime(now = new Date()): { dosTime: number; dosDate: number } {
  const year = Math.max(1980, now.getFullYear());
  const dosTime =
    ((now.getHours() & 0x1f) << 11) |
    ((now.getMinutes() & 0x3f) << 5) |
    ((Math.floor(now.getSeconds() / 2)) & 0x1f);
  const dosDate =
    (((year - 1980) & 0x7f) << 9) |
    (((now.getMonth() + 1) & 0x0f) << 5) |
    (now.getDate() & 0x1f);
  return { dosTime, dosDate };
}

/**
 * Builds a standards-compliant uncompressed (STORE) ZIP archive containing a
 * top-level folder (e.g. "Slokas/") and all provided audio files inside it.
 * Uses UTF-8 flags so Telugu/Sanskrit filenames are preserved across OSes.
 */
export function buildFolderZipBytes(
  folderName: string,
  entries: ZipFolderEntry[]
): Uint8Array {
  const encoder = new TextEncoder();
  const safeFolder = sanitizeDeviceFilename(folderName, 'Slokas').replace(/\.+$/g, '') || 'Slokas';
  const { dosTime, dosDate } = getDosDateTime();
  const usedNames = new Set<string>();

  const chunks: Uint8Array[] = [];
  const centralEntries: Uint8Array[] = [];
  let offset = 0;

  // Explicit directory entry so extractors always create the Slokas folder even if empty
  const folderPathBytes = encoder.encode(`${safeFolder}/`);
  {
    const local = new Uint8Array(30 + folderPathBytes.length);
    const dv = new DataView(local.buffer);
    dv.setUint32(0, 0x04034b50, true);
    dv.setUint16(4, 20, true);
    dv.setUint16(6, 0x0800, true); // UTF-8
    dv.setUint16(8, 0, true); // STORE
    dv.setUint16(10, dosTime, true);
    dv.setUint16(12, dosDate, true);
    dv.setUint32(14, 0, true);
    dv.setUint32(18, 0, true);
    dv.setUint32(22, 0, true);
    dv.setUint16(26, folderPathBytes.length, true);
    dv.setUint16(28, 0, true);
    local.set(folderPathBytes, 30);
    chunks.push(local);

    const central = new Uint8Array(46 + folderPathBytes.length);
    const cdv = new DataView(central.buffer);
    cdv.setUint32(0, 0x02014b50, true);
    cdv.setUint16(4, 20, true);
    cdv.setUint16(6, 20, true);
    cdv.setUint16(8, 0x0800, true);
    cdv.setUint16(10, 0, true);
    cdv.setUint16(12, dosTime, true);
    cdv.setUint16(14, dosDate, true);
    cdv.setUint32(16, 0, true);
    cdv.setUint32(20, 0, true);
    cdv.setUint32(24, 0, true);
    cdv.setUint16(28, folderPathBytes.length, true);
    cdv.setUint16(30, 0, true);
    cdv.setUint16(32, 0, true);
    cdv.setUint16(34, 0, true);
    cdv.setUint16(36, 0, true);
    cdv.setUint32(38, 0x10, true); // directory attribute
    cdv.setUint32(42, offset, true);
    central.set(folderPathBytes, 46);
    centralEntries.push(central);

    offset += local.length;
  }

  for (const entry of entries) {
    const uniqueName = makeUniqueEntryName(entry.fileName, usedNames);
    const fullPathBytes = encoder.encode(`${safeFolder}/${uniqueName}`);
    const crc = computeCrc32(entry.data);
    const size = entry.data.length;

    const local = new Uint8Array(30 + fullPathBytes.length);
    const dv = new DataView(local.buffer);
    dv.setUint32(0, 0x04034b50, true);
    dv.setUint16(4, 20, true);
    dv.setUint16(6, 0x0800, true); // UTF-8
    dv.setUint16(8, 0, true); // STORE (no re-compression loss or CPU overhead)
    dv.setUint16(10, dosTime, true);
    dv.setUint16(12, dosDate, true);
    dv.setUint32(14, crc, true);
    dv.setUint32(18, size, true);
    dv.setUint32(22, size, true);
    dv.setUint16(26, fullPathBytes.length, true);
    dv.setUint16(28, 0, true);
    local.set(fullPathBytes, 30);

    chunks.push(local);
    chunks.push(entry.data);

    const central = new Uint8Array(46 + fullPathBytes.length);
    const cdv = new DataView(central.buffer);
    cdv.setUint32(0, 0x02014b50, true);
    cdv.setUint16(4, 20, true);
    cdv.setUint16(6, 20, true);
    cdv.setUint16(8, 0x0800, true);
    cdv.setUint16(10, 0, true);
    cdv.setUint16(12, dosTime, true);
    cdv.setUint16(14, dosDate, true);
    cdv.setUint32(16, crc, true);
    cdv.setUint32(20, size, true);
    cdv.setUint32(24, size, true);
    cdv.setUint16(28, fullPathBytes.length, true);
    cdv.setUint16(30, 0, true);
    cdv.setUint16(32, 0, true);
    cdv.setUint16(34, 0, true);
    cdv.setUint16(36, 0, true);
    cdv.setUint32(38, 0, true);
    cdv.setUint32(42, offset, true);
    central.set(fullPathBytes, 46);
    centralEntries.push(central);

    offset += local.length + size;
  }

  const centralStart = offset;
  let centralSize = 0;
  for (const c of centralEntries) {
    chunks.push(c);
    centralSize += c.length;
  }

  const totalCount = 1 + entries.length;
  const eocd = new Uint8Array(22);
  const edv = new DataView(eocd.buffer);
  edv.setUint32(0, 0x06054b50, true);
  edv.setUint16(4, 0, true);
  edv.setUint16(6, 0, true);
  edv.setUint16(8, totalCount, true);
  edv.setUint16(10, totalCount, true);
  edv.setUint32(12, centralSize, true);
  edv.setUint32(16, centralStart, true);
  edv.setUint16(20, 0, true);
  chunks.push(eocd);

  const totalBytes = centralStart + centralSize + eocd.length;
  const out = new Uint8Array(totalBytes);
  let cursor = 0;
  for (const c of chunks) {
    out.set(c, cursor);
    cursor += c.length;
  }
  return out;
}
