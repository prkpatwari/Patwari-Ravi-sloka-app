import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CLOUD_LIMITS,
  mergeCloudSlokaWithLocal,
  sanitizeCloudId,
  sanitizeSlokaForCloud,
  sanitizeSoundSettingsForCloud,
  sanitizeStringListForCloud,
} from './cloudSyncUtils';
import { DEFAULT_SOUND_SETTINGS } from './audioUtils';
import type { SlokaEntry } from '../types/sloka';

function makeSloka(overrides: Partial<SlokaEntry> = {}): SlokaEntry {
  return {
    id: 'sloka-1',
    title: 'Sri Ganesha Pancharatnam',
    category: 'Daily Chants',
    tags: ['morning', 'ganesha'],
    telugu: 'ముదాకరాత్త మోదకం',
    sanskrit: 'मुदाकरात्त मोदकम्',
    transliteration: 'Mudakaratta modakam',
    meaning: 'Holding sweet modaka joyfully',
    source: 'Traditional',
    notes: 'Chant slowly',
    audioId: 'audio-1',
    favorite: true,
    learningStatus: 'Practicing',
    playCount: 4,
    lastPositionSec: 12.5,
    bookmarks: [{ id: 'bm-1', label: 'Verse 1', timeSec: 5, createdAt: 1000 }],
    queueOrder: 0,
    createdAt: 1000,
    updatedAt: 2000,
    ...overrides,
  };
}

test('sanitizeCloudId strips invalid characters and bounds length', () => {
  assert.equal(sanitizeCloudId('sloka-123_abc'), 'sloka-123_abc');
  assert.equal(sanitizeCloudId('bad$id/with spaces!'), 'bad_id_with_spaces_');
  assert.equal(sanitizeCloudId('a'.repeat(300)).length, CLOUD_LIMITS.maxIdLen);
});

test('sanitizeSlokaForCloud enforces schema bounds and omits undefined fields', () => {
  const dirty = makeSloka({
    title: 'T'.repeat(300),
    category: 'C'.repeat(200),
    tags: Array.from({ length: 40 }, (_, i) => `tag-${i}`),
    notes: 'N'.repeat(30000),
    playCount: -5,
    lastPositionSec: 999999,
    bookmarks: Array.from({ length: 120 }, (_, i) => ({
      id: `bm:${i}`,
      label: 'L'.repeat(250),
      timeSec: i,
      createdAt: 1000 + i,
    })),
  });
  const out = sanitizeSlokaForCloud(dirty, 'user-1');
  assert.equal(out.ownerId, 'user-1');
  assert.equal(out.title.length, CLOUD_LIMITS.maxTitleLen);
  assert.equal(out.category.length, CLOUD_LIMITS.maxCategoryLen);
  assert.equal(out.tags.length, CLOUD_LIMITS.maxTagItems);
  assert.equal(out.notes.length, CLOUD_LIMITS.maxNotesLen);
  assert.equal(out.playCount, 0);
  assert.equal(out.lastPositionSec, 86400);
  assert.equal(out.bookmarks.length, CLOUD_LIMITS.maxBookmarks);
  assert.equal(out.bookmarks[0].id, 'bm_0');
  assert.equal(out.bookmarks[0].label.length, CLOUD_LIMITS.maxBookmarkLabelLen);
  assert.equal('driveFileId' in out, false);
  assert.equal('categoryOrder' in out, false);
  assert.equal(out.localAudioId, 'audio-1');
});

test('sanitizeSoundSettingsForCloud clamps numeric fields and normalizes enums', () => {
  const out = sanitizeSoundSettingsForCloud({
    ...DEFAULT_SOUND_SETTINGS,
    volume: 99,
    playbackRate: 0.1,
    balance: -5,
    eqGains: [20, -20, 3, 0, NaN],
    loopMode: 'invalid' as never,
    sleepMode: '999' as never,
  });
  assert.equal(out.volume, 1.5);
  assert.equal(out.playbackRate, 0.5);
  assert.equal(out.balance, -1);
  assert.deepEqual(out.eqGains, [12, -12, 3, 0, 0]);
  assert.equal(out.loopMode, 'off');
  assert.equal(out.sleepMode, 'off');
});

test('sanitizeStringListForCloud deduplicates case-insensitively and limits count', () => {
  const out = sanitizeStringListForCloud(['Shiva', 'shiva', '  ', 'Devi', 'Vishnu'], 2, 60);
  assert.deepEqual(out, ['Shiva', 'Devi']);
});

test('mergeCloudSlokaWithLocal keeps newer local edits and preserves local audioId', () => {
  const local = makeSloka({ updatedAt: 5000, title: 'Local Newer', audioId: 'local-a' });
  const skipped = mergeCloudSlokaWithLocal(
    'sloka-1',
    { title: 'Cloud Older', clientUpdatedAt: 3000 },
    local
  );
  assert.equal(skipped.changed, false);
  assert.equal(skipped.merged.title, 'Local Newer');

  const updated = mergeCloudSlokaWithLocal(
    'sloka-1',
    {
      title: 'Cloud Newer',
      notes: 'Edited on Edge',
      clientUpdatedAt: 8000,
      playCount: 10,
      driveFileId: 'drive-123',
      cloudOnly: true,
    },
    local
  );
  assert.equal(updated.changed, true);
  assert.equal(updated.merged.title, 'Cloud Newer');
  assert.equal(updated.merged.notes, 'Edited on Edge');
  assert.equal(updated.merged.audioId, 'local-a');
  assert.equal(updated.merged.cloudOnly, false);
  assert.equal(updated.merged.playCount, 10);
});

test('mergeCloudSlokaWithLocal creates cloudOnly entry on a new browser with no local audio', () => {
  const res = mergeCloudSlokaWithLocal(
    'sloka-remote',
    {
      title: 'Added on Phone',
      category: 'Stotram',
      driveFileId: 'drv-99',
      cloudOnly: true,
      clientUpdatedAt: 9000,
    },
    undefined
  );
  assert.equal(res.changed, true);
  assert.equal(res.merged.id, 'sloka-remote');
  assert.equal(res.merged.audioId, null);
  assert.equal(res.merged.cloudOnly, true);
  assert.equal(res.merged.driveFileId, 'drv-99');
});
