import test from 'node:test';
import assert from 'node:assert/strict';
import {
  base64ToBytes,
  buildBackupFileName,
  bytesToBase64,
  LOCAL_BACKUP_APP_ID,
  LOCAL_BACKUP_VERSION,
  parseLocalBackupJson,
} from './backupFileUtils';

test('bytesToBase64 and base64ToBytes round-trip binary data accurately', () => {
  const sample = new Uint8Array([0, 1, 2, 127, 128, 250, 255, 42, 99]);
  const encoded = bytesToBase64(sample);
  const decoded = base64ToBytes(encoded);
  assert.deepEqual(Array.from(decoded), Array.from(sample));
});

test('buildBackupFileName produces a dated safe filename', () => {
  const name = buildBackupFileName(Date.UTC(2026, 11, 20, 12, 0, 0));
  assert.match(name, /^patwari-ravi-sloka-backup-2026-12-20\.json$/);
});

test('parseLocalBackupJson validates structure and rejects invalid files', () => {
  assert.equal(parseLocalBackupJson('not json').ok, false);
  assert.equal(parseLocalBackupJson(JSON.stringify({ app: 'other-app' })).ok, false);

  const valid = parseLocalBackupJson(
    JSON.stringify({
      app: LOCAL_BACKUP_APP_ID,
      version: LOCAL_BACKUP_VERSION,
      exportedAt: 1700000000000,
      customCategories: [' Hanuman ', '', 'Sai Baba'],
      hiddenDefaultCategories: ['Ashtakam'],
      slokas: [
        {
          id: 's-1',
          title: 'Hanuman Chalisa',
          category: 'Hanuman',
          audioId: 'a-1',
          learningStatus: 'Memorized',
          favorite: true,
          bookmarks: [{ id: 'b-1', label: 'Doha', timeSec: 12.5 }],
        },
        { bad: 'skip me' },
      ],
      audioFiles: [
        {
          id: 'a-1',
          title: 'Hanuman Chalisa',
          originalName: 'chalisa.mp3',
          mimeType: 'audio/mpeg',
          formatLabel: 'MP3',
          sizeBytes: 3,
          durationSec: 180,
          peaks: [0.2, 0.8],
          base64Data: bytesToBase64(new Uint8Array([1, 2, 3])),
        },
      ],
    })
  );

  assert.equal(valid.ok, true);
  if (!valid.ok) return;
  assert.deepEqual(valid.backup.customCategories, ['Hanuman', 'Sai Baba']);
  assert.deepEqual(valid.backup.hiddenDefaultCategories, ['Ashtakam']);
  assert.equal(valid.backup.slokas.length, 1);
  assert.equal(valid.backup.audioFiles.length, 1);
  assert.equal(valid.backup.slokas[0].bookmarks[0].label, 'Doha');
});
