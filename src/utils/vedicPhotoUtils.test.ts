import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildPhotoTitle,
  detectPronunciationFromText,
  formatPhotoBytes,
  hasVedicSvaraMarks,
  isHeicMime,
  isSupportedVedicPhoto,
  resolveVedicPhotoMime,
} from './vedicPhotoUtils';

test('resolveVedicPhotoMime supports JPG, PNG, WebP, GIF, HEIC, and HEIF', () => {
  assert.equal(resolveVedicPhotoMime({ name: 'page.jpg', type: 'image/jpeg' }), 'image/jpeg');
  assert.equal(resolveVedicPhotoMime({ name: 'scan.png', type: '' }), 'image/png');
  assert.equal(resolveVedicPhotoMime({ name: 'shot.webp', type: '' }), 'image/webp');
  assert.equal(resolveVedicPhotoMime({ name: 'anim.gif', type: 'image/gif' }), 'image/gif');
  assert.equal(resolveVedicPhotoMime({ name: 'IMG_1023.HEIC', type: '' }), 'image/heic');
  assert.equal(resolveVedicPhotoMime({ name: 'IMG_1024.heif', type: 'application/octet-stream' }), 'image/heif');
  assert.equal(resolveVedicPhotoMime({ name: 'song.mp3', type: 'audio/mpeg' }), '');
  assert.equal(isSupportedVedicPhoto({ name: 'IMG_1023.HEIC' }), true);
  assert.equal(isSupportedVedicPhoto({ name: 'notes.txt', type: 'text/plain' }), false);
});

test('isHeicMime and hasVedicSvaraMarks detect accurately', () => {
  assert.equal(isHeicMime('image/heic'), true);
  assert.equal(isHeicMime('image/heif'), true);
  assert.equal(isHeicMime('image/jpeg'), false);
  assert.equal(hasVedicSvaraMarks('ॐ भूर्भुवः॒ स्वः॑'), true);
  assert.equal(hasVedicSvaraMarks('↑ అథ మహాన్యాస'), true);
  assert.equal(hasVedicSvaraMarks('ఓం నమః శివాయ'), false);
});

test('detectPronunciationFromText, formatPhotoBytes, and buildPhotoTitle behave cleanly', () => {
  assert.equal(detectPronunciationFromText('ఓం నమః శివాయ'), 'telugu');
  assert.equal(detectPronunciationFromText('ॐ नमः शिवाय'), 'sanskrit');
  assert.equal(formatPhotoBytes(512), '512 B');
  assert.equal(formatPhotoBytes(2048), '2.0 KB');
  assert.equal(formatPhotoBytes(2 * 1024 * 1024), '2.00 MB');
  assert.equal(buildPhotoTitle('IMG_1234.HEIC', 'అథ మహాన్యాస'), 'అథ మహాన్యాస');
  assert.equal(buildPhotoTitle('rudram_page-1.png', ''), 'rudram page 1');
});
