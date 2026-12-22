import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildLineByLineSteps,
  buildRecitationSteps,
  buildVedicSteps,
  buildWordByWordSteps,
  convertVedicScript,
  detectScript,
  getVedicStepAt,
  getVedicStepCount,
  isSupportedImageFile,
  parseVedicLines,
  parseVedicWord,
  stripSvaraMarks,
  VEDIC_REPEAT_OPTIONS,
} from './vedicUtils.ts';

test('detectScript identifies Telugu, Devanagari, Tamil, Kannada, and English', () => {
  assert.equal(detectScript('ఓం నమః శివాయ'), 'telugu');
  assert.equal(detectScript('ॐ नमः शिवाय'), 'devanagari');
  assert.equal(detectScript('ஓம் நமஃ சிவாய'), 'tamil');
  assert.equal(detectScript('ಓಂ ನಮಃ ಶಿವಾಯ'), 'kannada');
  assert.equal(detectScript('Om namah shivaya'), 'english');
});

test('VEDIC_REPEAT_OPTIONS matches required 5..1008 loop counts', () => {
  assert.deepEqual([...VEDIC_REPEAT_OPTIONS], [5, 10, 20, 30, 40, 50, 108, 1008]);
});

test('isSupportedImageFile accepts mobile photos/screenshots and rejects non-images or SVGs', () => {
  assert.equal(isSupportedImageFile({ name: 'Screenshot_20261222.jpg', type: 'image/jpeg' }), true);
  assert.equal(isSupportedImageFile({ name: 'mantra.png', type: 'image/png' }), true);
  assert.equal(isSupportedImageFile({ name: 'photo.HEIC', type: '' }), true);
  assert.equal(isSupportedImageFile({ name: 'scan.webp', type: 'image/webp' }), true);
  assert.equal(isSupportedImageFile({ name: 'chant.pdf', type: 'application/pdf' }), false);
  assert.equal(isSupportedImageFile({ name: 'audio.mp3', type: 'audio/mpeg' }), false);
  assert.equal(isSupportedImageFile({ name: 'vector.svg', type: 'image/svg+xml' }), false);
});

test('parseVedicWord detects svarita, anudatta, dirgha svarita, and strips marks for speech', () => {
  const w1 = parseVedicWord('నమ॑స్తే', 0);
  assert.equal(w1.dominantSvara, 'svarita');
  assert.equal(w1.speakText, 'నమస్తే');

  const w2 = parseVedicWord('మ॒న్యవ॑', 1);
  assert.equal(w2.svaras.includes('anudatta'), true);
  assert.equal(w2.svaras.includes('svarita'), true);
  assert.equal(w2.dominantSvara, 'svarita');

  const w3 = parseVedicWord('వి॑ద్విषा॒वहै\u1CDA', 2);
  assert.equal(w3.dominantSvara, 'dirgha-svarita');

  const w4 = parseVedicWord('||', 3);
  assert.equal(w4.isPunctuation, true);
  assert.equal(w4.speakText, '');
});

test('stripSvaraMarks cleans Vedic diacritics and dandas cleanly', () => {
  assert.equal(stripSvaraMarks('ఓం నమ॑స్తే రుద్ర మ॒న్యవ॑ |'), 'ఓం నమస్తే రుద్ర మన్యవ');
});

test('convertVedicScript converts Telugu chant to Devanagari, Kannada, Tamil, and English preserving svara marks', () => {
  const telugu = 'నమ॑స్తే రుద్ర మ॒న్యవ॑';
  const deva = convertVedicScript(telugu, 'devanagari');
  assert.equal(detectScript(deva), 'devanagari');
  assert.equal(deva.includes('\u0951'), true);
  assert.equal(deva.includes('\u0952'), true);

  const kannada = convertVedicScript(telugu, 'kannada');
  assert.equal(detectScript(kannada), 'kannada');
  assert.equal(kannada.includes('\u0951'), true);

  const tamil = convertVedicScript(telugu, 'tamil');
  assert.equal(detectScript(tamil), 'tamil');
  assert.equal(tamil.includes('\u0951'), true);

  const english = convertVedicScript(telugu, 'english');
  assert.equal(english.toLowerCase().includes('nam'), true);
  assert.equal(english.toLowerCase().includes('rudra'), true);
});

test('buildWordByWordSteps performs exact cumulative Guru repetition (W1×10, W2×10, W1+W2×10, W3×10, W1+W2+W3×10)', () => {
  const lines = parseVedicLines('ఓం నమః శివాయ');
  const steps = buildWordByWordSteps(lines, 10, 0, 0);

  // 3 words -> W1(10) + W2(10) + W1+W2(10) + W3(10) + W1+W2+W3(10) = 50 steps
  assert.equal(steps.length, 50);
  assert.equal(steps[0].kind, 'word');
  assert.equal(steps[0].displayPhrase, 'ఓం');
  assert.equal(steps[0].rep, 1);
  assert.equal(steps[9].rep, 10);

  assert.equal(steps[10].kind, 'word');
  assert.equal(steps[10].displayPhrase, 'నమః');
  assert.equal(steps[20].kind, 'combine');
  assert.equal(steps[20].displayPhrase, 'ఓం నమః');
  assert.equal(steps[29].rep, 10);

  assert.equal(steps[30].kind, 'word');
  assert.equal(steps[30].displayPhrase, 'శివాయ');
  assert.equal(steps[40].kind, 'combine');
  assert.equal(steps[40].displayPhrase, 'ఓం నమః శివాయ');
  assert.equal(steps[49].rep, 10);
});

test('buildWordByWordSteps supports jumping to a specific word inside any line', () => {
  const lines = parseVedicLines('ఓం నమః శివాయ\nరుద్రాయ నమః');
  const steps = buildWordByWordSteps(lines, 2, 0, 1);

  // Line 0 from word 1 ('నమః'): నమః(2), శివాయ(2), నమః+శివాయ(2) = 6
  // Line 1 from word 0 ('రుద్రాయ'): రుద్రాయ(2), నమః(2), రుద్రాయ+నమః(2) = 6
  assert.equal(steps.length, 12);
  assert.equal(steps[0].displayPhrase, 'నమః');
  assert.equal(steps[4].kind, 'combine');
  assert.equal(steps[4].displayPhrase, 'నమః శివాయ');
  assert.equal(steps[6].lineIndex, 1);
  assert.equal(steps[6].displayPhrase, 'రుద్రాయ');
});

test('buildLineByLineSteps repeats each line 10 times then advances', () => {
  const lines = parseVedicLines('ఓం నమః శివాయ\nఅథ మహాన్యాస ప్రయోగః');
  const steps = buildLineByLineSteps(lines, 10, 0);
  assert.equal(steps.length, 20);
  assert.equal(steps[0].kind, 'line');
  assert.equal(steps[0].lineIndex, 0);
  assert.equal(steps[9].rep, 10);
  assert.equal(steps[10].lineIndex, 1);
  assert.equal(steps[10].rep, 1);
});

test('buildRecitationSteps walks every line in order and loops full chant for repeatCount rounds', () => {
  const lines = parseVedicLines('ఓం నమః శివాయ\nఅథ మహాన్యాస\nఓం నమో భగవతే');
  const single = buildRecitationSteps(lines, 0, 1);
  assert.equal(single.length, 3);
  assert.equal(single[0].kind, 'recite');
  assert.equal(single[0].lineIndex, 0);
  assert.equal(single[2].lineIndex, 2);

  const looped = buildRecitationSteps(lines, 0, 5);
  assert.equal(looped.length, 15);
  assert.equal(looped[0].rep, 1);
  assert.equal(looped[0].lineIndex, 0);
  assert.equal(looped[3].rep, 2);
  assert.equal(looped[3].lineIndex, 0);
  assert.equal(looped[14].rep, 5);
  assert.equal(looped[14].lineIndex, 2);
  assert.equal(looped[14].label.includes('Round 5/5'), true);
});

test('getVedicStepCount and getVedicStepAt match buildVedicSteps identically across all 3 modes', () => {
  const lines = parseVedicLines('ఓం నమః శివాయ\nరుద్రాయ నమః\nఅథ మహాన్యాస ప్రయోగః');

  for (const mode of ['word2word', 'line2line', 'recitation'] as const) {
    for (const [startLine, startWord] of [
      [0, 0],
      [0, 1],
      [1, 0],
    ]) {
      const expected = buildVedicSteps(mode, lines, 5, startLine, startWord);
      const count = getVedicStepCount(mode, lines, 5, startLine, startWord);
      assert.equal(count, expected.length, `count mismatch for ${mode} at (${startLine},${startWord})`);

      for (let i = 0; i < expected.length; i++) {
        const actual = getVedicStepAt(mode, lines, 5, startLine, startWord, i);
        assert.deepEqual(actual, expected[i], `step mismatch for ${mode} idx=${i}`);
      }
      assert.equal(getVedicStepAt(mode, lines, 5, startLine, startWord, expected.length), null);
    }
  }
});

test('getVedicStepCount and getVedicStepAt handle 1008× loops instantaneously', () => {
  const lines = parseVedicLines('ఓం నమః శివాయ\nరుద్రాయ నమః');
  // word2word: line0 has 3 words -> 5 groups; line1 has 2 words -> 3 groups; total = 8 * 1008 = 8064
  const totalW2W = getVedicStepCount('word2word', lines, 1008, 0, 0);
  assert.equal(totalW2W, 8064);
  const lastW2W = getVedicStepAt('word2word', lines, 1008, 0, 0, totalW2W - 1);
  assert.equal(lastW2W?.kind, 'combine');
  assert.equal(lastW2W?.rep, 1008);
  assert.equal(lastW2W?.repTotal, 1008);

  const totalRecite = getVedicStepCount('recitation', lines, 1008, 0, 0);
  assert.equal(totalRecite, 2016);
  const lastRecite = getVedicStepAt('recitation', lines, 1008, 0, 0, totalRecite - 1);
  assert.equal(lastRecite?.rep, 1008);
  assert.equal(lastRecite?.lineIndex, 1);
});
