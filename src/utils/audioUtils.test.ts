import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanTitleFromFilename,
  computeWaveformPeaks,
  DEFAULT_CATEGORIES,
  detectMatchingEqPreset,
  EQ_PRESETS,
  filterAndSortSlokas,
  formatFileSize,
  formatTime,
  getAudioFormatLabel,
  getNextQueueIndex,
  getNextSequenceIndex,
  isSupportedAudioFile,
  moveItemInArray,
  validateTitle,
} from './audioUtils';
import type { SlokaEntry } from '../types/sloka';

test('isSupportedAudioFile accepts standard audio formats and rejects non-audio', () => {
  assert.equal(isSupportedAudioFile({ name: 'suprabhatam.mp3', type: 'audio/mpeg' }), true);
  assert.equal(isSupportedAudioFile({ name: 'stotram.m4a', type: 'audio/mp4' }), true);
  assert.equal(isSupportedAudioFile({ name: 'mantra.flac', type: '' }), true);
  assert.equal(isSupportedAudioFile({ name: 'chant.opus', type: '' }), true);
  assert.equal(isSupportedAudioFile({ name: 'image.png', type: 'image/png' }), false);
});

test('getAudioFormatLabel normalizes extensions and MIME types', () => {
  assert.equal(getAudioFormatLabel('om.wav'), 'WAV');
  assert.equal(getAudioFormatLabel('track', 'audio/mpeg'), 'MP3');
  assert.equal(getAudioFormatLabel('track', 'audio/mp4'), 'M4A');
});

test('cleanTitleFromFilename handles underscores, numbering, and dotfiles', () => {
  assert.equal(cleanTitleFromFilename('01_venkateswara-suprabhatam.mp3'), 'Venkateswara Suprabhatam');
  assert.equal(cleanTitleFromFilename('.wav'), 'Untitled Sloka');
});

test('validateTitle rejects blank and overly long titles', () => {
  assert.equal(validateTitle('   ').valid, false);
  assert.equal(validateTitle('x'.repeat(121)).valid, false);
  const res = validateTitle('  Om   Namaḥ Śivāya  ');
  assert.equal(res.valid, true);
  assert.equal(res.cleaned, 'Om Namaḥ Śivāya');
});

test('formatTime and formatFileSize format accurately', () => {
  assert.equal(formatTime(0), '0:00');
  assert.equal(formatTime(75), '1:15');
  assert.equal(formatTime(3723), '1:02:03');
  assert.equal(formatFileSize(1024 * 1024 * 3.5), '3.5 MB');
});

test('computeWaveformPeaks normalizes peaks within bounds', () => {
  const peaks = computeWaveformPeaks(new Float32Array([0, 0.5, -1, 0.25]), 4);
  assert.equal(peaks.length, 4);
  assert.equal(peaks[2], 1);
  assert.ok(peaks.every((p) => p >= 0.1 && p <= 1));
});

test('filterAndSortSlokas supports Favorites, Telugu search, tags, and Most Played sort', () => {
  const rows: SlokaEntry[] = [
    {
      id: '1',
      title: 'Om Invocation',
      category: 'Daily Chants',
      tags: ['morning'],
      telugu: 'ఓం',
      sanskrit: 'ॐ',
      transliteration: 'Om',
      meaning: 'Primordial sound',
      source: '',
      notes: 'soft tone',
      audioId: 'a1',
      favorite: true,
      learningStatus: 'Memorized',
      playCount: 15,
      lastPositionSec: 0,
      bookmarks: [],
      queueOrder: 0,
      createdAt: 100,
      updatedAt: 100,
    },
    {
      id: '2',
      title: 'Vakratunda Mahakaya',
      category: 'Mantras',
      tags: ['ganesha'],
      telugu: 'వక్రతుండ మహాకాయ',
      sanskrit: 'वक्रतुण्ड महाकाय',
      transliteration: 'Vakratunda',
      meaning: 'Remover of obstacles',
      source: '',
      notes: '',
      audioId: 'a2',
      favorite: false,
      learningStatus: 'Practicing',
      playCount: 4,
      lastPositionSec: 0,
      bookmarks: [],
      queueOrder: 1,
      createdAt: 200,
      updatedAt: 200,
    },
  ];

  const favs = filterAndSortSlokas(rows, {
    query: '',
    category: 'Favorites',
    sortBy: 'recent',
    durationsByAudioId: {},
    fileNamesByAudioId: {},
  });
  assert.deepEqual(favs.map((r) => r.id), ['1']);

  const teluguMatch = filterAndSortSlokas(rows, {
    query: 'వక్రతుండ',
    category: 'All',
    sortBy: 'recent',
    durationsByAudioId: {},
    fileNamesByAudioId: {},
  });
  assert.deepEqual(teluguMatch.map((r) => r.id), ['2']);

  const mostPlayed = filterAndSortSlokas(rows, {
    query: '',
    category: 'All',
    sortBy: 'played-desc',
    durationsByAudioId: {},
    fileNamesByAudioId: {},
  });
  assert.deepEqual(mostPlayed.map((r) => r.id), ['1', '2']);
});

test('moveItemInArray reorders queue cleanly', () => {
  assert.deepEqual(moveItemInArray(['a', 'b', 'c'], 0, 2), ['b', 'c', 'a']);
  assert.deepEqual(moveItemInArray(['a', 'b', 'c'], 2, 0), ['c', 'a', 'b']);
});

test('getNextQueueIndex and detectMatchingEqPreset work deterministically', () => {
  assert.equal(getNextQueueIndex(1, 3, 1, 'all', false), 2);
  assert.notEqual(getNextQueueIndex(1, 3, 1, 'all', true, 0), 1);
  assert.equal(detectMatchingEqPreset(EQ_PRESETS['vocal-clarity'].gains), 'vocal-clarity');
  assert.equal(detectMatchingEqPreset([1, 0, -2, 3, -4]), 'custom');
});

test('Devi, Shiva, and Vishnu categories are included and isolate sequential playback', () => {
  assert.ok(DEFAULT_CATEGORIES.includes('Devi'));
  assert.ok(DEFAULT_CATEGORIES.includes('Shiva'));
  assert.ok(DEFAULT_CATEGORIES.includes('Vishnu'));

  const base: Omit<SlokaEntry, 'id' | 'title' | 'category' | 'queueOrder'> = {
    tags: [],
    telugu: '',
    sanskrit: '',
    transliteration: '',
    meaning: '',
    source: '',
    notes: '',
    audioId: 'a',
    favorite: false,
    learningStatus: 'New',
    playCount: 0,
    lastPositionSec: 0,
    bookmarks: [],
    createdAt: 100,
    updatedAt: 100,
  };

  const list: SlokaEntry[] = [
    { ...base, id: 'd2', title: 'Devi Two', category: 'Devi', queueOrder: 3 },
    { ...base, id: 's1', title: 'Shiva One', category: 'Shiva', queueOrder: 1 },
    { ...base, id: 'd1', title: 'Devi One', category: 'Devi', queueOrder: 0 },
    { ...base, id: 'v1', title: 'Vishnu One', category: 'Vishnu', queueOrder: 2 },
  ];

  const deviSeq = filterAndSortSlokas(list, {
    query: '',
    category: 'Devi',
    sortBy: 'sequence',
    durationsByAudioId: {},
    fileNamesByAudioId: {},
  });
  assert.deepEqual(deviSeq.map((r) => r.id), ['d1', 'd2']);

  const allSeq = filterAndSortSlokas(list, {
    query: '',
    category: 'All',
    sortBy: 'sequence',
    durationsByAudioId: {},
    fileNamesByAudioId: {},
  });
  assert.deepEqual(allSeq.map((r) => r.id), ['d1', 's1', 'v1', 'd2']);

  // Enters at index 0 when active track is outside the current tab
  assert.equal(getNextSequenceIndex(-1, 2, 1, 'off', false, true), 0);
  // Steps sequentially within Devi
  assert.equal(getNextSequenceIndex(0, 2, 1, 'off', false, true), 1);
  // Stops at end of Devi sequence when loopMode is off (never leaks to another category)
  assert.equal(getNextSequenceIndex(1, 2, 1, 'off', false, true), -1);
  // Wraps within Devi when loopMode is 'all'
  assert.equal(getNextSequenceIndex(1, 2, 1, 'all', false, true), 0);
  // Single-track category stops cleanly when stopAtEnd is true and loopMode is off
  assert.equal(getNextSequenceIndex(0, 1, 1, 'off', false, true), -1);
});
