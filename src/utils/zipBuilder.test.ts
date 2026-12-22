import test from 'node:test';
import assert from 'node:assert/strict';
import { buildFolderZipBytes, computeCrc32 } from './zipBuilder';

test('computeCrc32 matches standard IEEE vector for 123456789', () => {
  const bytes = new TextEncoder().encode('123456789');
  assert.equal(computeCrc32(bytes), 0xcbf43926);
});

test('buildFolderZipBytes creates valid ZIP containing Slokas/ folder and deduplicated files', () => {
  const a = new TextEncoder().encode('audio-one');
  const b = new TextEncoder().encode('audio-two');
  const zip = buildFolderZipBytes('Slokas', [
    { fileName: 'chant.mp3', data: a },
    { fileName: 'chant.mp3', data: b },
    { fileName: 'ఓం నమః శివాయ.wav', data: a },
  ]);

  const dv = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  // First local file header signature PK\x03\x04
  assert.equal(dv.getUint32(0, true), 0x04034b50);
  // End of central directory signature PK\x05\x06 at tail
  assert.equal(dv.getUint32(zip.length - 22, true), 0x06054b50);
  // Total entries = 1 directory ("Slokas/") + 3 files = 4
  assert.equal(dv.getUint16(zip.length - 12, true), 4);

  const asText = new TextDecoder('utf-8', { fatal: false }).decode(zip);
  assert.ok(asText.includes('Slokas/'));
  assert.ok(asText.includes('Slokas/chant.mp3'));
  assert.ok(asText.includes('Slokas/chant (2).mp3'));
  assert.ok(asText.includes('Slokas/ఓం నమః శివాయ.wav'));
});
