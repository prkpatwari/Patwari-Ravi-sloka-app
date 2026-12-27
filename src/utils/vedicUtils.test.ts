import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildUniqueBrowserVoiceOptions,
  buildVedicSingleRound,
  buildVedicSteps,
  detectScriptLanguage,
  detectSvara,
  findStepIndexForLine,
  getVedicStepAt,
  getVedicTotalSteps,
  parseVedicText,
  PRONUNCIATION_MODELS,
  REPEAT_LOOP_OPTIONS,
  stripSvaraMarksForSpeech,
} from './vedicUtils';

test('detectSvara identifies svarita, anudatta, dirgha_svarita, and udatta', () => {
  assert.equal(detectSvara('तत्स॑'), 'svarita');
  assert.equal(detectSvara('स्वः॒'), 'anudatta');
  assert.equal(detectSvara('प्र\u1CDA'), 'dirgha_svarita');
  assert.equal(detectSvara('నమః'), 'udatta');
});

test('stripSvaraMarksForSpeech removes combining svara accents cleanly', () => {
  assert.equal(stripSvaraMarksForSpeech('तत्स॑वि॒तुर्वरे॑ण्यं'), 'तत्सवितुर्वरेण्यं');
  assert.equal(stripSvaraMarksForSpeech('↑ అథ ↓ మహాన్యాస'), 'అథ మహాన్యాస');
});

test('parseVedicText splits lines and words and preserves Telugu text', () => {
  const lines = parseVedicText('ఓం శ్రీ గురుభ్యో నమః\nఅథ మహాన్యాస ప్రయోగః\n\n');
  assert.equal(lines.length, 2);
  assert.equal(lines[0].words.length, 4);
  assert.equal(lines[1].cleanText, 'అథ మహాన్యాస ప్రయోగః');
});

test('buildVedicSteps builds correct counts for word, line, and recitation modes', () => {
  const lines = parseVedicText('ఓం శాంతిః\nనమః శివాయ');
  assert.equal(buildVedicSteps(lines, 'word', 2).length, 8);
  assert.equal(buildVedicSteps(lines, 'line', 3).length, 6);
  assert.equal(buildVedicSteps(lines, 'recitation', 5).length, 10);
  assert.equal(buildVedicSteps(lines, 'recitation', 5)[1].statusLabel, 'Round 1/5 · Reciting Line 2 of 2');
});

test('REPEAT_LOOP_OPTIONS includes 5, 10, 20, 30, 40, 50, 108, 1008 and O(1) indexing works instantaneously', () => {
  assert.deepEqual([...REPEAT_LOOP_OPTIONS], [5, 10, 20, 30, 40, 50, 108, 1008]);
  const lines = parseVedicText('ఓం శాంతిః\nనమః శివాయ');
  const wordRound = buildVedicSingleRound(lines, 'word');
  const total1008 = getVedicTotalSteps(wordRound.length, 1008);
  assert.equal(total1008, 4032);
  const lastStep = getVedicStepAt(wordRound, 1008, total1008 - 1, 'word');
  assert.equal(lastStep?.round, 1008);
  assert.equal(lastStep?.displayText, 'శివాయ');
  assert.equal(lastStep?.statusLabel, 'Round 1008/1008 · Line 2/2 · Word 2/2');

  const lineRound = buildVedicSingleRound(lines, 'line');
  assert.equal(getVedicTotalSteps(lineRound.length, 108), 216);
  assert.equal(findStepIndexForLine(lineRound, 108, 108, 1), 215);
  assert.equal(PRONUNCIATION_MODELS.telugu.language, 'te-IN');
  assert.equal(PRONUNCIATION_MODELS.sanskrit.language, 'hi-IN');
});

test('detectScriptLanguage distinguishes Telugu and Devanagari', () => {
  assert.equal(detectScriptLanguage('అథ మహాన్యాస ప్రయోగః'), 'te-IN');
  assert.equal(detectScriptLanguage('ॐ भूर्भुवः स्वः'), 'hi-IN');
});

test('buildUniqueBrowserVoiceOptions guarantees unique React keys even for duplicate voice entries', () => {
  const dupes = [
    { name: 'Hindi India', lang: 'hi-IN', voiceURI: 'hi-IN' },
    { name: 'Hindi India', lang: 'hi-IN', voiceURI: 'hi-IN' },
    { name: 'Hindi India', lang: 'hi-IN', voiceURI: 'hi-IN' },
    { name: 'Bosnian Bosnia & Herzegovina', lang: 'bs-BA', voiceURI: 'bs-BA' },
    { name: 'Bosnian Bosnia & Herzegovina', lang: 'bs-BA', voiceURI: 'bs-BA' },
  ];
  const opts = buildUniqueBrowserVoiceOptions(dupes);
  const uniqueKeys = new Set(opts.map((o) => o.key));
  assert.equal(uniqueKeys.size, dupes.length);
  assert.equal(opts[0].label, 'Hindi India (hi-IN)');
  assert.equal(opts[1].label, 'Hindi India (hi-IN) #2');
});

test('WORD_LOOP_COUNTS provides 10, 20, 30, 108 and flattenVedicWords preserves indices', async () => {
  const { WORD_LOOP_COUNTS, flattenVedicWords } = await import('./vedicUtils');
  assert.deepEqual([...WORD_LOOP_COUNTS], [10, 20, 30, 108]);
  const lines = parseVedicText('ఓం నమః\nశివాయ నమః');
  const flat = flattenVedicWords(lines);
  assert.equal(flat.length, 4);
  assert.equal(flat[0].text, 'ఓం');
  assert.equal(flat[0].lineIndex, 0);
  assert.equal(flat[0].wordIndex, 0);
  assert.equal(flat[2].text, 'శివాయ');
  assert.equal(flat[2].lineIndex, 1);
  assert.equal(flat[2].wordIndex, 0);
  assert.equal(flat[3].totalWordsInLine, 2);
});
