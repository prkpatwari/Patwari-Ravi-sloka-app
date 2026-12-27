import assert from 'node:assert/strict';
import test from 'node:test';
import {
  concatWavBuffers,
  detectTtsLanguage,
  estimateAudioDurationSec,
  resolveTtsLanguage,
  sanitizeAudioDownloadName,
  splitTextIntoTtsChunks,
} from './textToAudioUtils';

function buildSyntheticWav(
  pcmSamples: number[],
  sampleRate = 24000,
  extraChunk?: { id: string; bytes: number[] }
): Uint8Array {
  const dataBytes = pcmSamples.length * 2;
  const extraSize = extraChunk ? 8 + extraChunk.bytes.length + (extraChunk.bytes.length % 2) : 0;
  const out = new Uint8Array(44 + dataBytes + extraSize);
  const view = new DataView(out.buffer);
  const writeTag = (off: number, s: string) => {
    for (let i = 0; i < 4; i++) view.setUint8(off + i, s.charCodeAt(i));
  };
  writeTag(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes + extraSize, true);
  writeTag(8, 'WAVE');
  writeTag(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeTag(36, 'data');
  view.setUint32(40, dataBytes, true);
  pcmSamples.forEach((s, i) => view.setInt16(44 + i * 2, s, true));

  if (extraChunk) {
    const off = 44 + dataBytes;
    writeTag(off, extraChunk.id);
    view.setUint32(off + 4, extraChunk.bytes.length, true);
    extraChunk.bytes.forEach((b, i) => view.setUint8(off + 8 + i, b));
  }
  return out;
}

test('detectTtsLanguage and resolveTtsLanguage detect Telugu, Devanagari, and English', () => {
  assert.equal(detectTtsLanguage('ఓం నమః శివాయ శ్రీ గురుభ్యో నమః'), 'te-IN');
  assert.equal(detectTtsLanguage('ॐ भूर्भुवः स्वः तत्सवितुर्वरेण्यं'), 'hi-IN');
  assert.equal(detectTtsLanguage('Om Namah Shivaya sacred chant meaning'), 'en-IN');
  assert.equal(resolveTtsLanguage('Hello world', 'te-IN'), 'te-IN');
  assert.equal(resolveTtsLanguage('ఓం నమః శివాయ', 'auto'), 'te-IN');
});

test('splitTextIntoTtsChunks keeps chunks under maxChars and splits paragraphs cleanly', () => {
  const longText = Array.from({ length: 10 }, (_, i) => `Sentence ${i + 1} with sacred words.`).join('\n\n');
  const chunks = splitTextIntoTtsChunks(longText, 160);
  assert.ok(chunks.length >= 2);
  assert.ok(chunks.every((c) => c.length <= 160));
  assert.deepEqual(splitTextIntoTtsChunks('   \n  '), []);
});

test('concatWavBuffers strips trailing C2PA metadata and inserts pure silence gap', () => {
  const wav1 = buildSyntheticWav([100, 200, 300], 1000, {
    id: 'C2PA',
    bytes: [255, 255, 255, 255],
  });
  const wav2 = buildSyntheticWav([400, 500], 1000, {
    id: 'C2PA',
    bytes: [123, 123, 123, 123],
  });
  // 10ms gap at 1000 Hz = 10 samples = 20 bytes
  const merged = concatWavBuffers([wav1, wav2], 10);
  const view = new DataView(merged.buffer);

  const expectedDataBytes = (3 + 10 + 2) * 2;
  assert.equal(merged.byteLength, 44 + expectedDataBytes);
  assert.equal(view.getUint32(40, true), expectedDataBytes);
  assert.equal(view.getInt16(44, true), 100);
  assert.equal(view.getInt16(46, true), 200);
  assert.equal(view.getInt16(48, true), 300);
  // Silence gap
  assert.equal(view.getInt16(50, true), 0);
  // Second chunk immediately after 10 silence samples
  assert.equal(view.getInt16(44 + (3 + 10) * 2, true), 400);
  assert.equal(view.getInt16(44 + (3 + 10 + 1) * 2, true), 500);
});

test('sanitizeAudioDownloadName and estimateAudioDurationSec return clean values', () => {
  assert.equal(sanitizeAudioDownloadName('Sri_Rudram: Part 1?.pdf'), 'Sri_Rudram Part 1.wav');
  assert.equal(sanitizeAudioDownloadName(''), 'text-to-audio.wav');
  assert.ok(estimateAudioDurationSec('word '.repeat(120), 'narration') >= 40);
  assert.equal(estimateAudioDurationSec('   '), 0);
});

test('splitTextIntoSentences splits Telugu sentences and preserves trailing punctuation', async () => {
  const { splitTextIntoSentences } = await import('./textToAudioUtils');
  const sample =
    'ఓం నమః శివాయ. ఇది మొదటి వాక్యం! ఇది రెండవ వాక్యం?\nమూడవ వాక్యం కూడా ఇక్కడ ఉంది।';
  const sentences = splitTextIntoSentences(sample);
  assert.equal(sentences.length, 4);
  assert.equal(sentences[0], 'ఓం నమః శివాయ.');
  assert.equal(sentences[1], 'ఇది మొదటి వాక్యం!');
  assert.equal(sentences[2], 'ఇది రెండవ వాక్యం?');
  assert.equal(sentences[3], 'మూడవ వాక్యం కూడా ఇక్కడ ఉంది।');
  assert.deepEqual(splitTextIntoSentences('   \n '), []);
});

test('pickSingleTeluguVoice picks exactly one deterministic Telugu voice or null', async () => {
  const { pickSingleTeluguVoice } = await import('./textToAudioUtils');
  const list = [
    { name: 'English US', lang: 'en-US' },
    { name: 'Telugu Standard', lang: 'te-IN' },
    { name: 'Google Telugu', lang: 'te-IN' },
    { name: 'Hindi India', lang: 'hi-IN' },
  ];
  assert.equal(pickSingleTeluguVoice(list)?.name, 'Google Telugu');
  assert.equal(pickSingleTeluguVoice([{ name: 'English US', lang: 'en-US' }]), null);
});

test('splitTextIntoSentences splits pipe-separated Telugu stotram lines cleanly', async () => {
  const { splitTextIntoSentences, prepareTextForTeluguSpeech, splitForGoogleTts } = await import(
    './textToAudioUtils'
  );
  const piped = 'ఓం భూర్భువస్సువః | ఓం మం | నిధనపతయే నమః | శివాయ నమః';
  const result = splitTextIntoSentences(piped);
  assert.deepEqual(result, [
    'ఓం భూర్భువస్సువః',
    'ఓం మం',
    'నిధనపతయే నమః',
    'శివాయ నమః',
  ]);
  assert.equal(prepareTextForTeluguSpeech('ఓం | నమః ॥'), 'ఓం నమః .');
  const chunks = splitForGoogleTts('ఓం నమః శివాయ '.repeat(30), 140);
  assert.ok(chunks.length >= 2);
  assert.ok(chunks.every((c) => c.length <= 140));
});

test('encodePcm16MonoWav encodes valid RIFF/WAVE PCM16 mono with silence gap and resampling', async () => {
  const { encodePcm16MonoWav } = await import('./textToAudioUtils');
  const seg1 = { samples: new Float32Array([-1.5, 0, 1.5]), sampleRate: 1000 };
  const seg2 = { samples: new Float32Array([0.5, 0.5, 0.5, 0.5]), sampleRate: 2000 };
  // 2ms gap at 8000 Hz = 16 samples
  const wav = encodePcm16MonoWav([seg1, seg2], 8000, 2);
  const view = new DataView(wav.buffer);

  const tag = (off: number) =>
    String.fromCharCode(
      view.getUint8(off),
      view.getUint8(off + 1),
      view.getUint8(off + 2),
      view.getUint8(off + 3)
    );
  assert.equal(tag(0), 'RIFF');
  assert.equal(tag(8), 'WAVE');
  assert.equal(tag(12), 'fmt ');
  assert.equal(tag(36), 'data');
  assert.equal(view.getUint16(20, true), 1); // PCM
  assert.equal(view.getUint16(22, true), 1); // mono
  assert.equal(view.getUint32(24, true), 8000);
  assert.equal(view.getUint16(34, true), 16);

  // seg1 resampled 1000->8000 = 24 samples, gap = 16, seg2 resampled 2000->8000 = 16 -> total 56
  const dataBytes = view.getUint32(40, true);
  assert.equal(dataBytes, 56 * 2);
  assert.equal(wav.byteLength, 44 + dataBytes);
  // First sample clamped to -32768
  assert.equal(view.getInt16(44, true), -32768);
  // Silence gap starts at sample 24
  assert.equal(view.getInt16(44 + 24 * 2, true), 0);
  // seg2 starts at sample 40 (~0.5 * 32767)
  assert.ok(Math.abs(view.getInt16(44 + 40 * 2, true) - 16384) <= 2);
});

