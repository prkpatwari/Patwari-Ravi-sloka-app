import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMediaPositionState,
  clampSeekPosition,
  getMediaArtworkDataUri,
} from './playbackKeepAlive';

test('clampSeekPosition bounds values inside [0, duration]', () => {
  assert.equal(clampSeekPosition(-5, 120), 0);
  assert.equal(clampSeekPosition(45, 120), 45);
  assert.equal(clampSeekPosition(180, 120), 120);
  assert.equal(clampSeekPosition(NaN, 120), 0);
  assert.equal(clampSeekPosition(12, 0), 12);
});

test('buildMediaPositionState returns null for invalid durations and clamps position', () => {
  assert.equal(buildMediaPositionState(0, 1, 0), null);
  assert.equal(buildMediaPositionState(NaN, 1, 0), null);
  assert.deepEqual(buildMediaPositionState(100, 1.25, 150), {
    duration: 100,
    playbackRate: 1.25,
    position: 100,
  });
  assert.deepEqual(buildMediaPositionState(100, 0, -3), {
    duration: 100,
    playbackRate: 1,
    position: 0,
  });
});

test('getMediaArtworkDataUri returns an encoded SVG data URI', () => {
  const uri = getMediaArtworkDataUri();
  assert.match(uri, /^data:image\/svg\+xml;charset=utf-8,/);
  assert.ok(uri.includes('%23C45A1A'));
});
