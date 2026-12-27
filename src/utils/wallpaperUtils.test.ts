import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampOverlayOpacity,
  getWallpaperDisplayLabel,
  isSupportedWallpaperFile,
  makeCategoryWallpaperKey,
  makeTabWallpaperKey,
  resolveActiveWallpaperKey,
} from './wallpaperUtils';

test('isSupportedWallpaperFile accepts common raster image formats and rejects SVG/audio', () => {
  assert.equal(isSupportedWallpaperFile({ name: 'devi.jpg', type: 'image/jpeg' }), true);
  assert.equal(isSupportedWallpaperFile({ name: 'shiva.png', type: 'image/png' }), true);
  assert.equal(isSupportedWallpaperFile({ name: 'vishnu.webp', type: '' }), true);
  assert.equal(isSupportedWallpaperFile({ name: 'icon.svg', type: 'image/svg+xml' }), false);
  assert.equal(isSupportedWallpaperFile({ name: 'chant.mp3', type: 'audio/mpeg' }), false);
});

test('resolveActiveWallpaperKey prioritizes category wallpaper inside Library and falls back to tab wallpaper', () => {
  const keys = new Set([
    makeTabWallpaperKey('library'),
    makeTabWallpaperKey('learn'),
    makeCategoryWallpaperKey('Devi'),
  ]);

  assert.equal(resolveActiveWallpaperKey('library', 'Devi', keys), 'category:Devi');
  assert.equal(resolveActiveWallpaperKey('library', 'Shiva', keys), 'tab:library');
  assert.equal(resolveActiveWallpaperKey('library', 'All', keys), 'tab:library');
  assert.equal(resolveActiveWallpaperKey('learn', 'Devi', keys), 'tab:learn');
  assert.equal(resolveActiveWallpaperKey('learn', 'All', keys), 'tab:learn');
});

test('clampOverlayOpacity keeps readability scrim within safe bounds', () => {
  assert.equal(clampOverlayOpacity(0), 0.1);
  assert.equal(clampOverlayOpacity(1.5), 0.9);
  assert.equal(clampOverlayOpacity(0.62), 0.62);
  assert.equal(clampOverlayOpacity(Number.NaN), 0.58);
});

test('getWallpaperDisplayLabel produces readable labels', () => {
  assert.equal(getWallpaperDisplayLabel('tab:learn'), 'Learn & Lyrics tab');
  assert.equal(getWallpaperDisplayLabel('tab:vedic'), 'Vedic Guru tab');
  assert.equal(getWallpaperDisplayLabel('tab:text-to-audio'), 'Text to Audio tab');
  assert.equal(getWallpaperDisplayLabel('category:Vishnu'), 'Vishnu category');
});
