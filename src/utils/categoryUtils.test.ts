import test from 'node:test';
import assert from 'node:assert/strict';
import type { SlokaEntry } from '../types/sloka';
import { filterAndSortSlokas } from './audioUtils';
import {
  buildMoveCategoryPatch,
  computeCategoryDeletePlan,
  computeSectionReorder,
  getNextCategoryOrder,
  getVisibleCategories,
  mergeCustomCategories,
  validateCategoryName,
} from './categoryUtils';
import { getCategoryColorTheme } from './categoryTheme';

function makeSloka(overrides: Partial<SlokaEntry> & Pick<SlokaEntry, 'id' | 'title' | 'category'>): SlokaEntry {
  return {
    tags: [],
    telugu: '',
    sanskrit: '',
    transliteration: '',
    meaning: '',
    source: '',
    notes: '',
    audioId: `audio-${overrides.id}`,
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

test('validateCategoryName rejects empty, reserved, too-long, and duplicate names', () => {
  assert.equal(validateCategoryName('   ', []).valid, false);
  assert.equal(validateCategoryName('All', ['Devi']).valid, false);
  assert.equal(validateCategoryName('favorites', ['Devi']).valid, false);
  assert.equal(validateCategoryName('devi', ['Devi']).valid, false);
  assert.equal(validateCategoryName('x'.repeat(41), []).valid, false);

  const ok = validateCategoryName('  Hanuman   Chants ', ['Devi', 'Shiva']);
  assert.equal(ok.valid, true);
  assert.equal(ok.cleaned, 'Hanuman Chants');
});

test('mergeCustomCategories preserves saved custom categories and existing sloka categories without duplicates', () => {
  const merged = mergeCustomCategories(
    ['Devi', 'Shiva', 'Vishnu'],
    ['Hanuman', 'devi', '   '],
    [
      { category: 'Sai Baba' },
      { category: 'hanuman' },
      { category: 'Shiva' },
    ]
  );
  assert.deepEqual(merged, ['Hanuman', 'Sai Baba']);
});

test('computeSectionReorder inside a specific category updates only categoryOrder and preserves other categories', () => {
  const slokas: SlokaEntry[] = [
    makeSloka({ id: 'd1', title: 'Devi 1', category: 'Devi', queueOrder: 0, categoryOrder: 0 }),
    makeSloka({ id: 'd2', title: 'Devi 2', category: 'Devi', queueOrder: 1, categoryOrder: 1 }),
    makeSloka({ id: 'd3', title: 'Devi 3', category: 'Devi', queueOrder: 2, categoryOrder: 2 }),
    makeSloka({ id: 's1', title: 'Shiva 1', category: 'Shiva', queueOrder: 3, categoryOrder: 0 }),
  ];

  const deviVisible = filterAndSortSlokas(slokas, {
    query: '',
    category: 'Devi',
    sortBy: 'sequence',
    durationsByAudioId: {},
    fileNamesByAudioId: {},
  });

  // Move Devi 3 (index 2) to top (index 0)
  const result = computeSectionReorder(slokas, deviVisible, 2, 0, 'Devi');
  assert.equal(result.mode, 'category');
  assert.deepEqual(result.categoryUpdates, [
    { id: 'd3', categoryOrder: 0 },
    { id: 'd1', categoryOrder: 1 },
    { id: 'd2', categoryOrder: 2 },
  ]);

  // Shiva track and global queueOrder values remain completely untouched
  const shiva = result.nextSlokas.find((s) => s.id === 's1')!;
  assert.equal(shiva.queueOrder, 3);
  assert.equal(shiva.categoryOrder, 0);

  // Playback sequence inside Devi tab now plays d3 -> d1 -> d2
  const deviAfter = filterAndSortSlokas(result.nextSlokas, {
    query: '',
    category: 'Devi',
    sortBy: 'sequence',
    durationsByAudioId: {},
    fileNamesByAudioId: {},
  });
  assert.deepEqual(deviAfter.map((s) => s.id), ['d3', 'd1', 'd2']);

  // All tab still uses original queueOrder d1 -> d2 -> d3 -> s1
  const allAfter = filterAndSortSlokas(result.nextSlokas, {
    query: '',
    category: 'All',
    sortBy: 'sequence',
    durationsByAudioId: {},
    fileNamesByAudioId: {},
  });
  assert.deepEqual(allAfter.map((s) => s.id), ['d1', 'd2', 'd3', 's1']);
});

test('buildMoveCategoryPatch appends moved track to end of destination category without disturbing others', () => {
  const slokas: SlokaEntry[] = [
    makeSloka({ id: 'd1', title: 'Devi 1', category: 'Devi', queueOrder: 0, categoryOrder: 0 }),
    makeSloka({ id: 's1', title: 'Shiva 1', category: 'Shiva', queueOrder: 1, categoryOrder: 4 }),
  ];

  assert.equal(buildMoveCategoryPatch(slokas, 'd1', 'Devi'), null);
  assert.equal(getNextCategoryOrder(slokas, 'Vishnu'), 0);

  const patch = buildMoveCategoryPatch(slokas, 'd1', 'Shiva');
  assert.deepEqual(patch, { category: 'Shiva', categoryOrder: 5 });
});

test('computeSectionReorder in All tab updates queueOrder only and preserves categoryOrder', () => {
  const slokas: SlokaEntry[] = [
    makeSloka({ id: 'a', title: 'A', category: 'Devi', queueOrder: 0, categoryOrder: 1 }),
    makeSloka({ id: 'b', title: 'B', category: 'Shiva', queueOrder: 1, categoryOrder: 0 }),
  ];
  const res = computeSectionReorder(slokas, slokas, 1, 0, 'All');
  assert.equal(res.mode, 'queue');
  assert.deepEqual(res.queueOrderedIds, ['b', 'a']);
  assert.equal(res.nextSlokas.find((s) => s.id === 'a')!.categoryOrder, 1);
  assert.equal(res.nextSlokas.find((s) => s.id === 'b')!.categoryOrder, 0);
});

test('getVisibleCategories hides empty hidden defaults while keeping categories that still have tracks', () => {
  const visible = getVisibleCategories(
    ['Devi', 'Shiva', 'Vishnu'],
    ['Hanuman'],
    ['Shiva', 'Vishnu'],
    [makeSloka({ id: 'v1', title: 'Vishnu 1', category: 'Vishnu' })]
  );
  assert.deepEqual(visible, ['Devi', 'Vishnu', 'Hanuman']);
});

test('computeCategoryDeletePlan safely deletes empty default or custom section and moves tracks without loss', () => {
  const slokas = [
    makeSloka({ id: 'h1', title: 'Hanuman 1', category: 'Hanuman', categoryOrder: 0 }),
    makeSloka({ id: 'd1', title: 'Devi 1', category: 'Devi', categoryOrder: 2 }),
  ];

  const emptyDefaultPlan = computeCategoryDeletePlan({
    targetCategory: 'Shiva',
    defaultCategories: ['Devi', 'Shiva'],
    customCategories: ['Hanuman'],
    hiddenDefaultCategories: [],
    allSlokas: slokas,
  });
  assert.equal(emptyDefaultPlan.ok, true);
  assert.deepEqual(emptyDefaultPlan.nextHiddenDefaultCategories, ['Shiva']);
  assert.equal(emptyDefaultPlan.slokaUpdates.length, 0);

  const nonEmptyCustomPlan = computeCategoryDeletePlan({
    targetCategory: 'Hanuman',
    destinationCategory: 'Devi',
    defaultCategories: ['Devi', 'Shiva'],
    customCategories: ['Hanuman'],
    hiddenDefaultCategories: [],
    allSlokas: slokas,
  });
  assert.equal(nonEmptyCustomPlan.ok, true);
  assert.deepEqual(nonEmptyCustomPlan.nextCustomCategories, []);
  assert.deepEqual(nonEmptyCustomPlan.slokaUpdates, [
    { id: 'h1', category: 'Devi', categoryOrder: 3 },
  ]);

  const lastOne = computeCategoryDeletePlan({
    targetCategory: 'Devi',
    defaultCategories: ['Devi'],
    customCategories: [],
    hiddenDefaultCategories: [],
    allSlokas: [],
  });
  assert.equal(lastOne.ok, false);
});

test('getCategoryColorTheme returns distinct preset colors and deterministic custom colors', () => {
  assert.notEqual(
    getCategoryColorTheme('Devi').textLight,
    getCategoryColorTheme('Shiva').textLight
  );
  assert.deepEqual(
    getCategoryColorTheme('Hanuman'),
    getCategoryColorTheme('hanuman')
  );
});
