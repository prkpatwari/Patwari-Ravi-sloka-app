import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLoopClipFilename,
  buildTrimmedFilename,
  clampSelection,
  computeOutputDuration,
  detectSilenceBounds,
  encodeChannelsToWavArrayBuffer,
  formatPreciseTime,
  makeLoopClipTitle,
  parseTimeInput,
  processPcmChannels,
} from './audioLabUtils';

test('formatPreciseTime and parseTimeInput round-trip accurately', () => {
  assert.equal(formatPreciseTime(0), '0:00.00');
  assert.equal(formatPreciseTime(72.5), '1:12.50');
  assert.equal(parseTimeInput('12.25'), 12.25);
  assert.equal(parseTimeInput('1:12.50'), 72.5);
  assert.equal(parseTimeInput('1:02:03'), 3723);
  assert.equal(parseTimeInput('bad'), null);
  assert.equal(parseTimeInput('1:75'), null);
});

test('clampSelection keeps bounds within duration and enforces minimum gap', () => {
  const a = clampSelection(-2, 50, 20, 'start');
  assert.equal(a.startSec, 0);
  assert.equal(a.endSec, 20);

  const b = clampSelection(10, 10.01, 20, 'start');
  assert.ok(b.endSec - b.startSec >= 0.09);
});

test('computeOutputDuration handles keep and cut modes', () => {
  assert.equal(computeOutputDuration(30, 5, 15, 'keep'), 10);
  assert.equal(computeOutputDuration(30, 5, 15, 'cut'), 20);
});

test('detectSilenceBounds trims leading and trailing quiet sections', () => {
  const sr = 100;
  const samples = new Float32Array(400); // 4.0s
  for (let i = 100; i < 300; i++) samples[i] = 0.5;
  const bounds = detectSilenceBounds(samples, sr, 0.05, 0.05);
  assert.ok(bounds.startSec >= 0.9 && bounds.startSec <= 1.0);
  assert.ok(bounds.endSec >= 3.0 && bounds.endSec <= 3.1);
});

test('processPcmChannels supports keep/cut, mono mixdown, fade, and normalize', () => {
  const left = new Float32Array(1000).fill(0.2);
  const right = new Float32Array(1000).fill(0.4);

  const kept = processPcmChannels([left, right], 100, {
    startSec: 2,
    endSec: 6,
    mode: 'keep',
    gainDb: 0,
    normalize: true,
    fadeInSec: 0.5,
    fadeOutSec: 0.5,
    mono: true,
    reverse: false,
  });
  assert.equal(kept.length, 1);
  assert.equal(kept[0].length, 400);
  assert.equal(kept[0][0], 0); // faded in from 0
  assert.ok(kept[0][200] > 0.85 && kept[0][200] <= 0.91); // normalized near 0.891

  const cut = processPcmChannels([left], 100, {
    startSec: 2,
    endSec: 6,
    mode: 'cut',
    gainDb: 0,
    normalize: false,
    fadeInSec: 0,
    fadeOutSec: 0,
    mono: false,
    reverse: false,
  });
  assert.equal(cut[0].length, 600);
});

test('encodeChannelsToWavArrayBuffer produces valid RIFF WAVE header', () => {
  const buf = encodeChannelsToWavArrayBuffer([new Float32Array(100)], 22050);
  const view = new DataView(buf);
  const riff = String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3));
  const wave = String.fromCharCode(view.getUint8(8), view.getUint8(9), view.getUint8(10), view.getUint8(11));
  assert.equal(riff, 'RIFF');
  assert.equal(wave, 'WAVE');
  assert.equal(buf.byteLength, 44 + 200);
});

test('buildTrimmedFilename creates safe download names', () => {
  assert.equal(buildTrimmedFilename('Om Namah Shivaya.mp3', 'keep'), 'Om_Namah_Shivaya_trimmed.wav');
  assert.equal(buildTrimmedFilename('chant.m4a', 'cut'), 'chant_cut.wav');
});

test('makeLoopClipTitle and buildLoopClipFilename preserve clarity without overwriting original', () => {
  assert.equal(makeLoopClipTitle('Sri Rudram', 12.4, 28.8), 'Sri Rudram (Loop 0:12–0:29)');
  assert.equal(makeLoopClipTitle('', 0, 5), 'Sloka (Loop 0:00–0:05)');
  assert.equal(buildLoopClipFilename('Sri Rudram.mp3', 12.4, 28.8), 'Sri_Rudram_loop_12s-29s.wav');
});
