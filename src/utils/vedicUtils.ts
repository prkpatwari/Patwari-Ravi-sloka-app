export type VedicMode = 'word' | 'line' | 'recitation';

export type SvaraType = 'udatta' | 'svarita' | 'anudatta' | 'dirgha_svarita';

export type GuruVoiceId = 'Charon' | 'Kore' | 'Puck' | 'Fenrir' | 'Zephyr';

export interface GuruVoiceOption {
  id: GuruVoiceId;
  label: string;
  description: string;
}

export const GURU_VOICES: GuruVoiceOption[] = [
  { id: 'Charon', label: 'Charon (Deep Guru)', description: 'Calm, resonant traditional male cadence' },
  { id: 'Kore', label: 'Kore (Clear Guide)', description: 'Warm, articulate chanting clarity' },
  { id: 'Puck', label: 'Puck (Steady)', description: 'Balanced, clear recitation tone' },
  { id: 'Fenrir', label: 'Fenrir (Baritone)', description: 'Strong, grounded Vedic resonance' },
  { id: 'Zephyr', label: 'Zephyr (Gentle)', description: 'Soft, meditative chanting voice' },
];

export interface VedicChantLine {
  id: string;
  text: string;
  cleanText: string;
  words: VedicChantWord[];
  dominantSvara: SvaraType;
}

export interface VedicChantWord {
  id: string;
  text: string;
  cleanText: string;
  svara: SvaraType;
}

export interface VedicPreset {
  id: string;
  title: string;
  subtitle: string;
  language: 'te-IN' | 'hi-IN' | 'sa-IN';
  text: string;
}

export const VEDIC_PRESETS: VedicPreset[] = [
  {
    id: 'mahanyasa',
    title: 'Mahānyāsa Prayogaḥ (Telugu)',
    subtitle: 'Natural Telugu Vedic chanting cadence',
    language: 'te-IN',
    text: [
      'ఓం శ్రీ గురుభ్యో నమః',
      'అథ మహాన్యాస ప్రయోగః',
      'ఓం అగ్నిమీళే పురోహితం యజ్ఞస్య దేవమృత్విజమ్',
      'హోతారం రత్నధాతమమ్',
      'ఓం నమస్తే రుద్ర మన్యవ ఉతోత ఇషవే నమః',
      'నమస్తే అస్తు ధన్వనే బాహుభ్యాముత తే నమః',
      'యా త ఇషుః శివతమా శివం బభూవ తే ధనుః',
      'శివా శరవ్యా యా తవ తయా నో రుద్ర మృడయ',
      'ఓం శాంతిః శాంతిః శాంతిః',
      'శ్రీ సాంబ సదాశివార్పణమస్తు',
    ].join('\n'),
  },
  {
    id: 'ganesha',
    title: 'Vakratuṇḍa & Gaṇapati Prārthana (Telugu)',
    subtitle: 'Opening Vedic invocation',
    language: 'te-IN',
    text: [
      'ఓం శ్రీ గణేశాయ నమః',
      'గణానాం త్వా గణపతిం హవామహే',
      'కవిం కవీనాముపమశ్రవస్తమమ్',
      'జ్యేష్ఠరాజం బ్రహ్మణాం బ్రహ్మణస్పత',
      'ఆ నః శృణ్వన్నూతిభిస్సీద సాదనమ్',
      'శుక్లాంబరధరం విష్ణుం శశివర్ణం చతుర్భుజమ్',
      'ప్రసన్నవదనం ధ్యాయేత్ సర్వవిఘ్నోపశాంతయే',
      'ఓం శాంతిః శాంతిః శాంతిః',
    ].join('\n'),
  },
  {
    id: 'gayatri-deva',
    title: 'Gāyatrī Mantra (Devanāgarī with Svaras)',
    subtitle: 'Traditional svara-marked Vedic recitation',
    language: 'hi-IN',
    text: [
      'ॐ भूर्भुवः॒ स्वः॑',
      'तत्स॑वि॒तुर्वरे॑ण्यं',
      'भर्गो॑ दे॒वस्य॑ धीमहि',
      'धियो॒ यो नः॑ प्रचो॒दया॑त्',
      'ॐ शान्तिः॒ शान्तिः॒ शान्तिः॑',
    ].join('\n'),
  },
];

export const SVARA_META: Record<
  SvaraType,
  { symbol: string; label: string; desc: string; freqHz: number }
> = {
  svarita: {
    symbol: '↑',
    label: 'Svarita',
    desc: 'Raised pitch (mark above)',
    freqHz: 293.66,
  },
  anudatta: {
    symbol: '↓',
    label: 'Anudātta',
    desc: 'Lower pitch (underline below)',
    freqHz: 220.0,
  },
  dirgha_svarita: {
    symbol: '⇑',
    label: 'Dīrgha Svarita',
    desc: 'Extended high tone (double mark)',
    freqHz: 329.63,
  },
  udatta: {
    symbol: '—',
    label: 'Udātta',
    desc: 'Base neutral tone',
    freqHz: 261.63,
  },
};

export function detectSvara(token: string): SvaraType {
  if (!token) return 'udatta';
  if (token.includes('\u1CDA') || token.includes('\u0954') || token.includes('⇑')) {
    return 'dirgha_svarita';
  }
  const hasSvarita = token.includes('\u0951') || token.includes('↑') || token.includes('ˈ');
  const hasAnudatta = token.includes('\u0952') || token.includes('↓') || token.includes('॒');
  if (hasSvarita) return 'svarita';
  if (hasAnudatta) return 'anudatta';
  return 'udatta';
}

export function stripSvaraMarksForSpeech(text: string): string {
  return text
    .replace(/[\u0951-\u0954\u1CDA\u1CD0-\u1CFF]/g, '')
    .replace(/[↑↓⇑ˈ]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseVedicText(rawText: string): VedicChantLine[] {
  const rawLines = rawText
    .split(/\r?\n+/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => line.length > 0);

  return rawLines.map((line, lineIndex) => {
    const tokens = line.split(' ').filter((t) => t.trim().length > 0);
    const words: VedicChantWord[] = tokens.map((token, wordIndex) => ({
      id: `l${lineIndex}-w${wordIndex}`,
      text: token,
      cleanText: stripSvaraMarksForSpeech(token) || token,
      svara: detectSvara(token),
    }));

    const dominantSvara = (() => {
      if (words.some((w) => w.svara === 'dirgha_svarita')) return 'dirgha_svarita';
      if (words.some((w) => w.svara === 'svarita')) return 'svarita';
      if (words.some((w) => w.svara === 'anudatta')) return 'anudatta';
      return 'udatta';
    })();

    return {
      id: `line-${lineIndex}`,
      text: line,
      cleanText: stripSvaraMarksForSpeech(line) || line,
      words,
      dominantSvara,
    };
  });
}

export function detectScriptLanguage(text: string): 'te-IN' | 'hi-IN' {
  if (/[\u0C00-\u0C7F]/.test(text)) return 'te-IN';
  if (/[\u0900-\u097F]/.test(text)) return 'hi-IN';
  return 'te-IN';
}

export const REPEAT_LOOP_OPTIONS = [5, 10, 20, 30, 40, 50, 108, 1008] as const;

export type RepeatLoopCount = (typeof REPEAT_LOOP_OPTIONS)[number];

export const WORD_LOOP_COUNTS = [10, 20, 30, 108] as const;

export type WordLoopCount = (typeof WORD_LOOP_COUNTS)[number];

export interface FlattenedVedicWord {
  id: string;
  lineIndex: number;
  wordIndex: number;
  totalWordsInLine: number;
  text: string;
  cleanText: string;
  svara: SvaraType;
  lineText: string;
}

export function flattenVedicWords(lines: readonly VedicChantLine[]): FlattenedVedicWord[] {
  const out: FlattenedVedicWord[] = [];
  lines.forEach((line, lineIndex) => {
    line.words.forEach((word, wordIndex) => {
      out.push({
        id: word.id,
        lineIndex,
        wordIndex,
        totalWordsInLine: line.words.length,
        text: word.text,
        cleanText: word.cleanText,
        svara: word.svara,
        lineText: line.text,
      });
    });
  });
  return out;
}

export type PronunciationModel = 'telugu' | 'sanskrit';

export interface PronunciationModelConfig {
  id: PronunciationModel;
  label: string;
  shortLabel: string;
  language: 'te-IN' | 'hi-IN';
  browserLangPrefix: string;
  description: string;
  style: string;
  sampleText: string;
}

export const PRONUNCIATION_MODELS: Record<PronunciationModel, PronunciationModelConfig> = {
  telugu: {
    id: 'telugu',
    label: 'Telugu Pronunciation',
    shortLabel: 'Telugu',
    language: 'te-IN',
    browserLangPrefix: 'te',
    description: 'Natural Telugu Vedic accent, clear vowel cadence, and traditional pause rhythm',
    style:
      'Calm, reverent, traditional Telugu Vedic guru chanting cadence with crisp Telugu pronunciation, clear vowel length, steady meter, and single-voice clarity',
    sampleText: 'ఓం శ్రీ గురుభ్యో నమః. శాంతిః శాంతిః శాంతిః.',
  },
  sanskrit: {
    id: 'sanskrit',
    label: 'Sanskrit',
    shortLabel: 'Sanskrit',
    language: 'hi-IN',
    browserLangPrefix: 'sa',
    description: 'Classical Sanskrit Vedic diction with clear anusvāra, visarga, and aspirates',
    style:
      'Calm, reverent, classical Sanskrit Vedic guru chanting cadence with pure anusvara, clear visarga, accurate aspirated consonants, steady meter, and single-voice clarity',
    sampleText: 'ॐ भूर्भुवः स्वः. तत्सवितुर्वरेण्यम्.',
  },
};

export interface VedicStepItem {
  id: string;
  round: number;
  totalRounds: number;
  lineIndex: number;
  totalLines: number;
  wordIndex: number | null;
  totalWordsInLine: number;
  displayText: string;
  speechText: string;
  svara: SvaraType;
  statusLabel: string;
}

export interface VedicRoundUnit {
  lineIndex: number;
  totalLines: number;
  wordIndex: number | null;
  totalWordsInLine: number;
  displayText: string;
  speechText: string;
  svara: SvaraType;
}

export function buildVedicSingleRound(
  lines: VedicChantLine[],
  mode: VedicMode
): VedicRoundUnit[] {
  const units: VedicRoundUnit[] = [];
  if (lines.length === 0) return units;

  if (mode === 'word') {
    lines.forEach((line, lineIdx) => {
      line.words.forEach((word, wordIdx) => {
        units.push({
          lineIndex: lineIdx,
          totalLines: lines.length,
          wordIndex: wordIdx,
          totalWordsInLine: line.words.length,
          displayText: word.text,
          speechText: word.cleanText,
          svara: word.svara,
        });
      });
    });
    return units;
  }

  lines.forEach((line, lineIdx) => {
    units.push({
      lineIndex: lineIdx,
      totalLines: lines.length,
      wordIndex: null,
      totalWordsInLine: line.words.length,
      displayText: line.text,
      speechText: line.cleanText,
      svara: line.dominantSvara,
    });
  });
  return units;
}

export function normalizeRepeatRounds(rounds: number): number {
  if (!Number.isFinite(rounds)) return 5;
  return Math.max(1, Math.min(1008, Math.round(rounds)));
}

export function getVedicTotalSteps(singleRoundLength: number, rounds: number): number {
  if (singleRoundLength <= 0) return 0;
  return singleRoundLength * normalizeRepeatRounds(rounds);
}

export function getVedicStepAt(
  singleRound: readonly VedicRoundUnit[],
  rounds: number,
  stepIndex: number,
  mode: VedicMode
): VedicStepItem | null {
  if (singleRound.length === 0) return null;
  const safeRounds = normalizeRepeatRounds(rounds);
  const totalSteps = singleRound.length * safeRounds;
  const clampedIdx = Math.max(0, Math.min(totalSteps - 1, Math.floor(stepIndex)));
  const round = Math.floor(clampedIdx / singleRound.length) + 1;
  const unitIdx = clampedIdx % singleRound.length;
  const unit = singleRound[unitIdx];
  if (!unit) return null;

  const statusLabel =
    mode === 'word'
      ? `Round ${round}/${safeRounds} · Line ${unit.lineIndex + 1}/${unit.totalLines} · Word ${(unit.wordIndex ?? 0) + 1}/${unit.totalWordsInLine}`
      : mode === 'line'
      ? `Round ${round}/${safeRounds} · Repeating Line ${unit.lineIndex + 1} of ${unit.totalLines}`
      : `Round ${round}/${safeRounds} · Reciting Line ${unit.lineIndex + 1} of ${unit.totalLines}`;

  return {
    id: `${mode}-r${round}-u${unitIdx}`,
    round,
    totalRounds: safeRounds,
    lineIndex: unit.lineIndex,
    totalLines: unit.totalLines,
    wordIndex: unit.wordIndex,
    totalWordsInLine: unit.totalWordsInLine,
    displayText: unit.displayText,
    speechText: unit.speechText,
    svara: unit.svara,
    statusLabel,
  };
}

export function findStepIndexForLine(
  singleRound: readonly VedicRoundUnit[],
  rounds: number,
  roundNumber: number,
  lineIndex: number
): number {
  if (singleRound.length === 0) return 0;
  const safeRounds = normalizeRepeatRounds(rounds);
  const safeRound = Math.max(1, Math.min(safeRounds, Math.floor(roundNumber)));
  const unitIdx = singleRound.findIndex((u) => u.lineIndex === lineIndex);
  const safeUnitIdx = unitIdx >= 0 ? unitIdx : 0;
  return (safeRound - 1) * singleRound.length + safeUnitIdx;
}

export function buildVedicSteps(
  lines: VedicChantLine[],
  mode: VedicMode,
  rounds = 5
): VedicStepItem[] {
  const safeRounds = normalizeRepeatRounds(rounds);
  const singleRound = buildVedicSingleRound(lines, mode);
  const total = getVedicTotalSteps(singleRound.length, safeRounds);
  const steps: VedicStepItem[] = [];
  for (let i = 0; i < total; i++) {
    const step = getVedicStepAt(singleRound, safeRounds, i, mode);
    if (step) steps.push(step);
  }
  return steps;
}

export interface BrowserVoiceItem {
  key: string;
  label: string;
  lang: string;
  voiceURI: string;
}

export function buildUniqueBrowserVoiceOptions(
  voices: ReadonlyArray<{ name: string; lang: string; voiceURI?: string }>
): BrowserVoiceItem[] {
  const seen = new Map<string, number>();
  return voices.map((v, idx) => {
    const base = `${v.voiceURI || v.name || 'voice'}::${v.lang || 'und'}`;
    const count = (seen.get(base) ?? 0) + 1;
    seen.set(base, count);
    const uniqueKey = count === 1 ? base : `${base}::${count}-${idx}`;
    const displayLabel = count === 1 ? `${v.name} (${v.lang})` : `${v.name} (${v.lang}) #${count}`;
    return {
      key: uniqueKey,
      label: displayLabel,
      lang: v.lang,
      voiceURI: v.voiceURI || v.name,
    };
  });
}
