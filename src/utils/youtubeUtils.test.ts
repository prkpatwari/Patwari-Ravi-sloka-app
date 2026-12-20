import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildExtractedAudioFileName,
  buildYouTubeEmbedUrl,
  isSupportedVideoFile,
  parseYouTubeUrl,
  sanitizeVideoTitle,
} from './youtubeUtils';

test('parseYouTubeUrl accepts standard watch, short, shorts, live, embed, and music links', () => {
  const id = 'dQw4w9WgXcQ';
  const urls = [
    `https://www.youtube.com/watch?v=${id}`,
    `https://youtu.be/${id}?t=42`,
    `https://www.youtube.com/shorts/${id}`,
    `https://www.youtube.com/live/${id}`,
    `https://www.youtube.com/embed/${id}`,
    `https://music.youtube.com/watch?v=${id}`,
    `youtube.com/watch?v=${id}`,
  ];

  for (const url of urls) {
    const res = parseYouTubeUrl(url);
    assert.equal(res.valid, true, `Expected valid for ${url}`);
    assert.equal(res.videoId, id);
    assert.equal(res.embedUrl, `https://www.youtube-nocookie.com/embed/${id}?rel=0`);
  }
});

test('parseYouTubeUrl rejects unsafe schemes, non-YouTube hosts, and malformed IDs', () => {
  const bad = [
    '',
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'https://evil.example.com/watch?v=dQw4w9WgXcQ',
    'https://youtube.com.evil.com/watch?v=dQw4w9WgXcQ',
    'https://127.0.0.1/watch?v=dQw4w9WgXcQ',
    'https://www.youtube.com/watch?v=short',
    'https://www.youtube.com/channel/UC1234567890',
  ];

  for (const url of bad) {
    const res = parseYouTubeUrl(url);
    assert.equal(res.valid, false, `Expected invalid for ${url}`);
    assert.equal(res.videoId, undefined);
  }
});

test('buildYouTubeEmbedUrl guards video ID format', () => {
  assert.equal(buildYouTubeEmbedUrl('abc12345678'), 'https://www.youtube-nocookie.com/embed/abc12345678?rel=0');
  assert.equal(buildYouTubeEmbedUrl('../bad'), '');
  assert.equal(buildYouTubeEmbedUrl(''), '');
});

test('sanitizeVideoTitle and buildExtractedAudioFileName produce safe labels', () => {
  assert.equal(sanitizeVideoTitle('  Lalitha\u0000Sahasranamam\nFull  '), 'Lalitha Sahasranamam Full');
  assert.equal(sanitizeVideoTitle('   '), 'YouTube Sloka Audio');
  assert.equal(buildExtractedAudioFileName('Vishnu: Sahasranamam / Full*'), 'Vishnu-Sahasranamam-Full.wav');
});

test('isSupportedVideoFile detects common video formats and rejects non-video files', () => {
  assert.equal(isSupportedVideoFile({ name: 'sloka.mp4', type: 'video/mp4' }), true);
  assert.equal(isSupportedVideoFile({ name: 'chant.MOV', type: '' }), true);
  assert.equal(isSupportedVideoFile({ name: 'recording.webm', type: 'video/webm' }), true);
  assert.equal(isSupportedVideoFile({ name: 'notes.pdf', type: 'application/pdf' }), false);
  assert.equal(isSupportedVideoFile({ name: 'image.png', type: 'image/png' }), false);
});
