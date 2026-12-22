import test from 'node:test';
import assert from 'node:assert/strict';
import type {
  AudioFileSummary,
  DriveFolderFile,
  DriveLibraryManifest,
  SlokaEntry,
} from '../types/sloka';
import {
  computeMissingDriveFiles,
  describeGoogleAuthError,
  findMatchingDriveFileId,
  findMatchingLocalSloka,
  mergeManifestForSave,
} from './driveSyncUtils';

function makeSloka(overrides: Partial<SlokaEntry> = {}): SlokaEntry {
  return {
    id: 'sloka-1',
    title: 'Test Sloka',
    category: 'Devi',
    tags: [],
    telugu: '',
    sanskrit: '',
    transliteration: '',
    meaning: '',
    source: '',
    notes: '',
    audioId: 'audio-1',
    favorite: false,
    learningStatus: 'New',
    playCount: 0,
    lastPositionSec: 0,
    bookmarks: [],
    queueOrder: 0,
    createdAt: 1000,
    updatedAt: 1000,
    ...overrides,
  };
}

function makeDriveFile(overrides: Partial<DriveFolderFile> = {}): DriveFolderFile {
  return {
    id: 'drive-1',
    name: 'test.mp3',
    mimeType: 'audio/mpeg',
    size: 1234,
    ...overrides,
  };
}

function makeAudioSummary(overrides: Partial<AudioFileSummary> = {}): AudioFileSummary {
  return {
    id: 'audio-1',
    title: 'Test Sloka',
    originalName: 'test.mp3',
    mimeType: 'audio/mpeg',
    formatLabel: 'MP3',
    sizeBytes: 1234,
    durationSec: 12,
    peaks: [0.5],
    isSeeded: false,
    createdAt: 1000,
    updatedAt: 1000,
    ...overrides,
  };
}

test('findMatchingDriveFileId prioritizes driveFileId, then slokaId, then case-insensitive fileName', () => {
  const files = [
    makeDriveFile({ id: 'd-by-id', name: 'old.mp3' }),
    makeDriveFile({ id: 'd-by-prop', name: 'other.mp3', appProperties: { slokaId: 'sloka-2' } }),
    makeDriveFile({ id: 'd-by-name', name: 'Mantram.MP3' }),
  ];

  assert.equal(
    findMatchingDriveFileId({ id: 'sloka-x', driveFileId: 'd-by-id' }, 'Mantram.mp3', files),
    'd-by-id'
  );
  assert.equal(
    findMatchingDriveFileId({ id: 'sloka-2', driveFileId: undefined }, 'Mantram.mp3', files),
    'd-by-prop'
  );
  assert.equal(
    findMatchingDriveFileId({ id: 'sloka-3', driveFileId: undefined }, 'mantram.mp3', files),
    'd-by-name'
  );
  assert.equal(
    findMatchingDriveFileId({ id: 'sloka-4', driveFileId: undefined }, 'brand-new.mp3', files),
    undefined
  );
});

test('computeMissingDriveFiles catches new files, cloud-only rows, and dangling audioIds', () => {
  const local = [
    makeSloka({ id: 's-ok', audioId: 'a-ok', driveFileId: 'd-ok' }),
    makeSloka({ id: 's-cloud', audioId: null, cloudOnly: true, driveFileId: 'd-cloud' }),
    makeSloka({ id: 's-broken', audioId: 'a-missing-blob', driveFileId: 'd-broken' }),
  ];
  const audioById = { 'a-ok': makeAudioSummary({ id: 'a-ok' }) };
  const driveFiles = [
    makeDriveFile({ id: 'd-ok', name: 'ok.mp3' }),
    makeDriveFile({ id: 'd-cloud', name: 'cloud.mp3' }),
    makeDriveFile({ id: 'd-broken', name: 'broken.mp3' }),
    makeDriveFile({ id: 'd-new', name: 'new.mp3' }),
  ];

  const missing = computeMissingDriveFiles(driveFiles, local, audioById);
  assert.deepEqual(
    missing.map((f) => f.id),
    ['d-cloud', 'd-broken', 'd-new']
  );
});

test('findMatchingLocalSloka matches by driveFileId, slokaId, manifest, and filename', () => {
  const local = [
    makeSloka({ id: 's-1', driveFileId: 'd-1' }),
    makeSloka({ id: 's-2', cachedOriginalName: 'Shiva.mp3' }),
  ];
  const manifest: DriveLibraryManifest = {
    version: 1,
    appName: 'App',
    updatedAt: 1,
    customCategories: [],
    slokas: [{ ...makeSloka({ id: 's-2', driveFileId: 'd-2' }) }],
  };

  assert.equal(findMatchingLocalSloka(makeDriveFile({ id: 'd-1' }), local)?.id, 's-1');
  assert.equal(
    findMatchingLocalSloka(makeDriveFile({ id: 'd-2', name: 'anything.mp3' }), local, manifest)?.id,
    's-2'
  );
  assert.equal(
    findMatchingLocalSloka(makeDriveFile({ id: 'd-9', name: 'shiva.MP3' }), local)?.id,
    's-2'
  );
});

test('mergeManifestForSave preserves remote entries and categories not on current device', () => {
  const existingManifest: DriveLibraryManifest = {
    version: 1,
    appName: 'Patwari Ravi Sloka Player',
    updatedAt: 500,
    customCategories: ['Hanuman', 'Morning'],
    slokas: [
      {
        id: 'sloka-old',
        title: 'Old Backup Track',
        category: 'Hanuman',
        tags: [],
        telugu: '',
        sanskrit: '',
        transliteration: '',
        meaning: '',
        source: '',
        notes: '',
        favorite: true,
        learningStatus: 'Memorized',
        playCount: 10,
        lastPositionSec: 0,
        bookmarks: [],
        queueOrder: 0,
        driveFileId: 'drive-old',
        driveFileName: 'old.mp3',
        createdAt: 100,
        updatedAt: 200,
      },
      {
        id: 'sloka-local',
        title: 'Stale Title',
        category: 'Devi',
        tags: [],
        telugu: '',
        sanskrit: '',
        transliteration: '',
        meaning: '',
        source: '',
        notes: '',
        favorite: false,
        learningStatus: 'New',
        playCount: 0,
        lastPositionSec: 0,
        bookmarks: [],
        queueOrder: 1,
        driveFileId: 'drive-local-old',
        driveFileName: 'local.mp3',
        createdAt: 100,
        updatedAt: 200,
      },
    ],
  };

  const merged = mergeManifestForSave({
    appName: 'Patwari Ravi Sloka Player',
    localSlokas: [makeSloka({ id: 'sloka-local', title: 'Updated Title', audioId: 'a1' })],
    localCustomCategories: ['hanuman', 'Sai Baba'],
    audioById: { a1: makeAudioSummary({ id: 'a1' }) },
    overrideDriveRefs: new Map([
      ['sloka-local', { driveFileId: 'drive-local-updated', driveFileName: 'local-updated.mp3' }],
    ]),
    existingManifest,
    now: 9999,
  });

  assert.equal(merged.updatedAt, 9999);
  assert.deepEqual(merged.customCategories, ['Hanuman', 'Morning', 'Sai Baba']);
  assert.equal(merged.slokas.length, 2);
  const updated = merged.slokas.find((s) => s.id === 'sloka-local');
  const preserved = merged.slokas.find((s) => s.id === 'sloka-old');
  assert.equal(updated?.title, 'Updated Title');
  assert.equal(updated?.driveFileId, 'drive-local-updated');
  assert.equal(preserved?.title, 'Old Backup Track');
  assert.equal(preserved?.driveFileId, 'drive-old');
});

test('describeGoogleAuthError returns clear guidance for common sign-in failures', () => {
  assert.match(describeGoogleAuthError({ code: 'auth/popup-blocked' }), /pop-up/i);
  assert.match(describeGoogleAuthError({ code: 'auth/unauthorized-domain' }), /authorized/i);
  assert.match(
    describeGoogleAuthError({ code: 'auth/operation-not-supported-in-this-environment' }),
    /APK/i
  );
  assert.match(describeGoogleAuthError({ code: 'auth/network-request-failed' }), /internet/i);
  assert.match(describeGoogleAuthError(new Error('Token missing')), /Token missing/);
});

