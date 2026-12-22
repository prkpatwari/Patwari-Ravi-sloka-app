export type VedicScript = 'telugu' | 'devanagari' | 'english' | 'tamil' | 'kannada';

export type VedicMode = 'word2word' | 'line2line' | 'recitation';

export type SvaraMark = 'udatta' | 'anudatta' | 'svarita' | 'dirgha-svarita';

export interface SvaraSegment {
  text: string;
  svara: SvaraMark;
}

export interface VedicWord {
  index: number;
  raw: string;
  displayText: string;
  speakText: string;
  dominantSvara: SvaraMark;
  svaras: SvaraMark[];
  segments: SvaraSegment[];
  isPunctuation: boolean;
}

export interface VedicLine {
  index: number;
  raw: string;
  words: VedicWord[];
  speakableWords: VedicWord[];
  isHeader: boolean;
}

export type VedicVoiceModel = 'telugu' | 'sanskrit' | 'english' | 'tamil' | 'kannada';

export type VedicVoiceEngine = 'studio' | 'device';

export type VedicGuruVoiceName = 'Charon' | 'Fenrir' | 'Puck' | 'Kore' | 'Zephyr';

export interface VedicLesson {
  id: string;
  title: string;
  subtitle: string;
  sourceType: 'builtin' | 'pdf' | 'txt' | 'pasted' | 'photo';
  sourceScript: VedicScript;
  rawText: string;
  fileName?: string;
  createdAt: number;
}

export interface VedicStep {
  stepIndex: number;
  lineIndex: number;
  kind: 'word' | 'combine' | 'line' | 'recite';
  wordStart: number; // inclusive index into line.speakableWords
  wordEnd: number; // inclusive index into line.speakableWords
  rep: number; // 1-based repetition number
  repTotal: number;
  displayPhrase: string;
  speakPhrase: string;
  dominantSvara: SvaraMark;
  wordSvaras: SvaraMark[];
  label: string;
}

export const VEDIC_LANGUAGE_OPTIONS: Array<{
  id: VedicScript;
  label: string;
  nativeLabel: string;
  bcp47: string;
}> = [
  { id: 'telugu', label: 'Telugu', nativeLabel: 'తెలుగు', bcp47: 'te-IN' },
  { id: 'devanagari', label: 'Hindi', nativeLabel: 'देवनागरी', bcp47: 'hi-IN' },
  { id: 'english', label: 'English', nativeLabel: 'English', bcp47: 'en-IN' },
  { id: 'tamil', label: 'Tamil', nativeLabel: 'தமிழ்', bcp47: 'ta-IN' },
  { id: 'kannada', label: 'Kannada', nativeLabel: 'ಕನ್ನಡ', bcp47: 'kn-IN' },
];

export const VEDIC_VOICE_MODEL_OPTIONS: Array<{
  id: VedicVoiceModel;
  label: string;
  shortLabel: string;
  bcp47: string;
  scriptTarget: VedicScript;
  hint: string;
}> = [
  {
    id: 'telugu',
    label: 'Telugu Pronunciation',
    shortLabel: 'Telugu Voice',
    bcp47: 'te-IN',
    scriptTarget: 'telugu',
    hint: 'Natural Telugu Vedic chanting cadence',
  },
  {
    id: 'sanskrit',
    label: 'Sanskrit Pronunciation',
    shortLabel: 'Sanskrit Voice',
    bcp47: 'hi-IN',
    scriptTarget: 'devanagari',
    hint: 'Classical Devanagari visarga & anusvāra clarity',
  },
  {
    id: 'english',
    label: 'English (IAST)',
    shortLabel: 'English Voice',
    bcp47: 'en-IN',
    scriptTarget: 'english',
    hint: 'Indian English scholarly transliteration',
  },
  {
    id: 'tamil',
    label: 'Tamil Pronunciation',
    shortLabel: 'Tamil Voice',
    bcp47: 'ta-IN',
    scriptTarget: 'tamil',
    hint: 'Tamil Vedic recitation articulation',
  },
  {
    id: 'kannada',
    label: 'Kannada Pronunciation',
    shortLabel: 'Kannada Voice',
    bcp47: 'kn-IN',
    scriptTarget: 'kannada',
    hint: 'Kannada Vedic recitation articulation',
  },
];

export const VEDIC_GURU_VOICE_OPTIONS: Array<{
  id: VedicGuruVoiceName;
  label: string;
  tone: string;
}> = [
  { id: 'Charon', label: 'Charon', tone: 'Deep calm Guru' },
  { id: 'Fenrir', label: 'Fenrir', tone: 'Resonant bold' },
  { id: 'Puck', label: 'Puck', tone: 'Clear bright' },
  { id: 'Kore', label: 'Kore', tone: 'Warm serene' },
  { id: 'Zephyr', label: 'Zephyr', tone: 'Gentle soft' },
];

export const VEDIC_MODE_OPTIONS: Array<{
  id: VedicMode;
  label: string;
  shortDesc: string;
}> = [
  {
    id: 'word2word',
    label: 'Word2Word',
    shortDesc: 'Each word repeated N×, then combined cumulatively through the line',
  },
  {
    id: 'line2line',
    label: 'Line2Line',
    shortDesc: 'Full line repeated N× with svara pitch before moving on',
  },
  {
    id: 'recitation',
    label: 'Recitation',
    shortDesc: 'Full verse, sloka, or stotram chanted continuously for N rounds',
  },
];

export const VEDIC_REPEAT_OPTIONS = [5, 10, 20, 30, 40, 50, 108, 1008] as const;

export const ALLOWED_IMAGE_EXTENSIONS = [
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.gif',
  '.heic',
  '.heif',
] as const;

export function isSupportedImageFile(file: { name: string; type?: string }): boolean {
  const lowerType = (file.type || '').trim().toLowerCase();
  const lowerName = (file.name || '').trim().toLowerCase();
  if (lowerType === 'image/svg+xml') return false;
  if (
    lowerType === 'image/jpeg' ||
    lowerType === 'image/jpg' ||
    lowerType === 'image/png' ||
    lowerType === 'image/webp' ||
    lowerType === 'image/gif' ||
    lowerType === 'image/heic' ||
    lowerType === 'image/heif'
  ) {
    return true;
  }
  return ALLOWED_IMAGE_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
}

export const SVARA_META: Record<
  SvaraMark,
  {
    label: string;
    symbol: string;
    pitchDesc: string;
    pitchValue: number;
    rateFactor: number;
    toneHzOffset: number;
    textClass: string;
    badgeClass: string;
  }
> = {
  udatta: {
    label: 'Udātta',
    symbol: '—',
    pitchDesc: 'Base neutral tone',
    pitchValue: 1.0,
    rateFactor: 1.0,
    toneHzOffset: 0,
    textClass: 'text-ink',
    badgeClass: 'bg-subtle text-ink border-line',
  },
  anudatta: {
    label: 'Anudātta',
    symbol: '_',
    pitchDesc: 'Lower pitch (underline below)',
    pitchValue: 0.78,
    rateFactor: 0.96,
    toneHzOffset: -28,
    textClass: 'text-sky-700 dark:text-sky-300',
    badgeClass: 'bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-950/60 dark:text-sky-200 dark:border-sky-800',
  },
  svarita: {
    label: 'Svarita',
    symbol: 'ˈ',
    pitchDesc: 'Raised pitch (mark above)',
    pitchValue: 1.24,
    rateFactor: 0.95,
    toneHzOffset: 34,
    textClass: 'text-saffron',
    badgeClass: 'bg-saffron-soft text-saffron border-line',
  },
  'dirgha-svarita': {
    label: 'Dīrgha Svarita',
    symbol: '‖',
    pitchDesc: 'Extended high tone (double mark)',
    pitchValue: 1.36,
    rateFactor: 0.82,
    toneHzOffset: 52,
    textClass: 'text-rose-700 dark:text-rose-300',
    badgeClass: 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/60 dark:text-rose-200 dark:border-rose-800',
  },
};

const COMBINING_SVARITA = '\u0951';
const COMBINING_ANUDATTA = '\u0952';
const COMBINING_DIRGHA_SVARITA = '\u1CDA';
const COMBINING_GRAVE = '\u0953';
const COMBINING_ACUTE = '\u0954';

const SVARA_CHAR_REGEX = /[\u0951\u0952\u0953\u0954\u1CDA\u1CDB\u1CD0\u1CD1\u1CD2]/g;
const DANDA_ONLY_REGEX = /^[|।॥\-–—.,:;!?()\[\]]+$/;

export function detectScript(text: string): VedicScript {
  let te = 0;
  let de = 0;
  let ta = 0;
  let kn = 0;
  for (let i = 0; i < text.length; i++) {
    const cp = text.codePointAt(i) ?? 0;
    if (cp >= 0x0c00 && cp <= 0x0c7f) te++;
    else if (cp >= 0x0900 && cp <= 0x097f) de++;
    else if (cp >= 0x0b80 && cp <= 0x0bff) ta++;
    else if (cp >= 0x0c80 && cp <= 0x0cff) kn++;
  }
  const max = Math.max(te, de, ta, kn);
  if (max === 0) return 'english';
  if (te === max) return 'telugu';
  if (de === max) return 'devanagari';
  if (kn === max) return 'kannada';
  return 'tamil';
}

const SCRIPT_BASE: Record<Exclude<VedicScript, 'english'>, number> = {
  devanagari: 0x0900,
  tamil: 0x0b80,
  telugu: 0x0c00,
  kannada: 0x0c80,
};

const INDIC_VOWELS: Record<number, string> = {
  0x05: 'a',
  0x06: 'ā',
  0x07: 'i',
  0x08: 'ī',
  0x09: 'u',
  0x0a: 'ū',
  0x0b: 'ṛ',
  0x0c: 'ḷ',
  0x0e: 'e',
  0x0f: 'ē',
  0x10: 'ai',
  0x12: 'o',
  0x13: 'ō',
  0x14: 'au',
};

const INDIC_MATRAS: Record<number, string> = {
  0x3e: 'ā',
  0x3f: 'i',
  0x40: 'ī',
  0x41: 'u',
  0x42: 'ū',
  0x43: 'ṛ',
  0x44: 'ṝ',
  0x46: 'e',
  0x47: 'ē',
  0x48: 'ai',
  0x4a: 'o',
  0x4b: 'ō',
  0x4c: 'au',
};

const INDIC_CONSONANTS: Record<number, string> = {
  0x15: 'k',
  0x16: 'kh',
  0x17: 'g',
  0x18: 'gh',
  0x19: 'ṅ',
  0x1a: 'c',
  0x1b: 'ch',
  0x1c: 'j',
  0x1d: 'jh',
  0x1e: 'ñ',
  0x1f: 'ṭ',
  0x20: 'ṭh',
  0x21: 'ḍ',
  0x22: 'ḍh',
  0x23: 'ṇ',
  0x24: 't',
  0x25: 'th',
  0x26: 'd',
  0x27: 'dh',
  0x28: 'n',
  0x29: 'ṉ',
  0x2a: 'p',
  0x2b: 'ph',
  0x2c: 'b',
  0x2d: 'bh',
  0x2e: 'm',
  0x2f: 'y',
  0x30: 'r',
  0x31: 'ṟ',
  0x32: 'l',
  0x33: 'ḷ',
  0x34: 'ḻ',
  0x35: 'v',
  0x36: 'ś',
  0x37: 'ṣ',
  0x38: 's',
  0x39: 'h',
};

// Tamil lacks aspirated/voiced stop codepoints; map gracefully to closest Tamil letters
function mapIndicOffsetForTarget(offset: number, target: Exclude<VedicScript, 'english'>): number {
  if (target === 'devanagari') {
    if (offset === 0x0e) return 0x0f; // short e -> e
    if (offset === 0x12) return 0x13; // short o -> o
    if (offset === 0x46) return 0x47;
    if (offset === 0x4a) return 0x4b;
    return offset;
  }
  if (target === 'tamil') {
    const tamilFallback: Record<number, number> = {
      0x16: 0x15, // kh -> k
      0x17: 0x15, // g -> k
      0x18: 0x15, // gh -> k
      0x1b: 0x1a, // ch -> c
      0x1d: 0x1c, // jh -> j
      0x20: 0x1f, // th -> t
      0x21: 0x1f, // d -> t
      0x22: 0x1f, // dh -> t
      0x25: 0x24, // th -> t
      0x26: 0x24, // d -> t
      0x27: 0x24, // dh -> t
      0x2b: 0x2a, // ph -> p
      0x2c: 0x2a, // b -> p
      0x2d: 0x2a, // bh -> p
      0x0b: 0x07, // vocalic r -> i
      0x43: 0x3f,
      0x44: 0x40,
      0x36: 0x38, // ś -> s (or ஶ)
    };
    return tamilFallback[offset] ?? offset;
  }
  return offset;
}

function getIndicSourceBlock(cp: number): Exclude<VedicScript, 'english'> | null {
  if (cp >= 0x0c00 && cp <= 0x0c7f) return 'telugu';
  if (cp >= 0x0900 && cp <= 0x097f) return 'devanagari';
  if (cp >= 0x0c80 && cp <= 0x0cff) return 'kannada';
  if (cp >= 0x0b80 && cp <= 0x0bff) return 'tamil';
  return null;
}

function convertIndicToEnglish(text: string): string {
  const chars = Array.from(text);
  let out = '';

  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const cp = ch.codePointAt(0) ?? 0;

    // Special om signs
    if (cp === 0x0950 || cp === 0x0bd0) {
      out += 'Om';
      continue;
    }
    if (cp === 0x0964) {
      out += '|';
      continue;
    }
    if (cp === 0x0965) {
      out += '||';
      continue;
    }

    const block = getIndicSourceBlock(cp);
    if (!block) {
      out += ch;
      continue;
    }

    // Keep Vedic combining svara marks on output so pronunciation cues remain visible
    if (block === 'devanagari' && cp >= 0x0951 && cp <= 0x0954) {
      out += ch;
      continue;
    }

    const offset = cp - SCRIPT_BASE[block];
    if (offset === 0x02) {
      out += 'ṁ';
      continue;
    }
    if (offset === 0x03) {
      out += 'ḥ';
      continue;
    }
    if (offset === 0x01) {
      out += 'm̐';
      continue;
    }
    if (INDIC_VOWELS[offset]) {
      out += INDIC_VOWELS[offset];
      continue;
    }
    if (INDIC_CONSONANTS[offset]) {
      const cons = INDIC_CONSONANTS[offset];
      // Look ahead skipping any Vedic combining svara mark
      let nextIdx = i + 1;
      let svaraBetween = '';
      while (nextIdx < chars.length) {
        const ncp = chars[nextIdx].codePointAt(0) ?? 0;
        if (
          ncp === 0x0951 ||
          ncp === 0x0952 ||
          ncp === 0x0953 ||
          ncp === 0x0954 ||
          ncp === 0x1cda ||
          ncp === 0x1cdb
        ) {
          svaraBetween += chars[nextIdx];
          nextIdx++;
        } else {
          break;
        }
      }

      const nextCh = chars[nextIdx];
      const nextCp = nextCh ? nextCh.codePointAt(0) ?? 0 : 0;
      const nextBlock = getIndicSourceBlock(nextCp);
      const nextOffset = nextBlock ? nextCp - SCRIPT_BASE[nextBlock] : -1;

      if (nextOffset === 0x4d) {
        // Virama / halant suppresses inherent 'a'
        out += cons + svaraBetween;
        i = nextIdx;
      } else if (nextOffset >= 0 && INDIC_MATRAS[nextOffset]) {
        out += cons + INDIC_MATRAS[nextOffset] + svaraBetween;
        i = nextIdx;
      } else {
        out += cons + 'a' + svaraBetween;
        i = nextIdx - 1;
      }
      continue;
    }
    if (INDIC_MATRAS[offset]) {
      out += INDIC_MATRAS[offset];
      continue;
    }
    if (offset === 0x4d || offset === 0x3d) {
      continue;
    }
    if (offset >= 0x66 && offset <= 0x6f) {
      out += String(offset - 0x66);
      continue;
    }
    out += ch;
  }

  // Handle common Telugu "ఓం" / Devanagari "ॐ" word elegance
  return out
    .replace(/\bōṁ\b/gi, 'Om')
    .replace(/\boṁ\b/gi, 'Om')
    .replace(/\s{2,}/g, ' ');
}

export function convertVedicScript(
  text: string,
  targetScript: VedicScript
): string {
  if (!text) return '';
  const sourceScript = detectScript(text);
  if (targetScript === sourceScript) return text;
  if (targetScript === 'english') {
    return convertIndicToEnglish(text);
  }
  if (sourceScript === 'english') {
    return text;
  }

  const targetBase = SCRIPT_BASE[targetScript];
  let out = '';

  for (const ch of Array.from(text)) {
    const cp = ch.codePointAt(0) ?? 0;

    // Always preserve Vedic svara combining marks across all Indic scripts
    if (
      cp === 0x0951 ||
      cp === 0x0952 ||
      cp === 0x0953 ||
      cp === 0x0954 ||
      cp === 0x1cda ||
      cp === 0x1cdb
    ) {
      out += ch;
      continue;
    }

    // Dandas normalized nicely per script
    if (cp === 0x0964) {
      out += targetScript === 'devanagari' ? '।' : '|';
      continue;
    }
    if (cp === 0x0965) {
      out += targetScript === 'devanagari' ? '॥' : '||';
      continue;
    }
    if (cp === 0x0950) {
      // Om symbol -> script native Om
      if (targetScript === 'telugu') out += 'ఓం';
      else if (targetScript === 'kannada') out += 'ಓಂ';
      else if (targetScript === 'tamil') out += 'ஓம்';
      else out += ch;
      continue;
    }

    const srcBlock = getIndicSourceBlock(cp);
    if (!srcBlock) {
      out += ch;
      continue;
    }

    const offset = cp - SCRIPT_BASE[srcBlock];
    // Keep valid transliterable Indic range (signs, vowels, consonants, matras, virama, digits)
    const isTransliterable =
      (offset >= 0x01 && offset <= 0x03) ||
      (offset >= 0x05 && offset <= 0x14) ||
      (offset >= 0x15 && offset <= 0x39) ||
      offset === 0x3d ||
      (offset >= 0x3e && offset <= 0x4d) ||
      (offset >= 0x66 && offset <= 0x6f);

    if (!isTransliterable) {
      out += ch;
      continue;
    }

    const mappedOffset = mapIndicOffsetForTarget(offset, targetScript);
    out += String.fromCodePoint(targetBase + mappedOffset);
  }

  return out;
}

export function stripSvaraMarks(text: string): string {
  return text
    .replace(SVARA_CHAR_REGEX, '')
    .replace(/[_^ˈ]/g, '')
    .replace(/[|।॥]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function classifySvaraFromCluster(cluster: string): SvaraMark {
  if (cluster.includes(COMBINING_DIRGHA_SVARITA) || cluster.includes('\u1CDB')) {
    return 'dirgha-svarita';
  }
  if (
    cluster.includes(COMBINING_SVARITA) ||
    cluster.includes(COMBINING_ACUTE) ||
    cluster.includes('^') ||
    cluster.includes('ˈ')
  ) {
    return 'svarita';
  }
  if (
    cluster.includes(COMBINING_ANUDATTA) ||
    cluster.includes(COMBINING_GRAVE) ||
    cluster.includes('_')
  ) {
    return 'anudatta';
  }
  return 'udatta';
}

export function pickDominantSvara(svaras: SvaraMark[]): SvaraMark {
  if (svaras.includes('dirgha-svarita')) return 'dirgha-svarita';
  if (svaras.includes('svarita')) return 'svarita';
  if (svaras.includes('anudatta')) return 'anudatta';
  return 'udatta';
}

export function parseVedicWord(raw: string, index: number): VedicWord {
  const isPunctuation = DANDA_ONLY_REGEX.test(raw.trim());
  if (isPunctuation) {
    return {
      index,
      raw,
      displayText: raw,
      speakText: '',
      dominantSvara: 'udatta',
      svaras: [],
      segments: [{ text: raw, svara: 'udatta' }],
      isPunctuation: true,
    };
  }

  const chars = Array.from(raw);
  const segments: SvaraSegment[] = [];
  const svaras: SvaraMark[] = [];

  let buffer = '';
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const isSvaraMarker =
      ch === COMBINING_SVARITA ||
      ch === COMBINING_ANUDATTA ||
      ch === COMBINING_DIRGHA_SVARITA ||
      ch === '\u1CDB' ||
      ch === COMBINING_GRAVE ||
      ch === COMBINING_ACUTE ||
      ch === '_' ||
      ch === '^' ||
      ch === 'ˈ';

    if (isSvaraMarker) {
      buffer += ch;
      const svara = classifySvaraFromCluster(ch);
      svaras.push(svara);
      segments.push({ text: buffer, svara });
      buffer = '';
    } else {
      buffer += ch;
    }
  }
  if (buffer) {
    segments.push({ text: buffer, svara: 'udatta' });
  }

  const dominantSvara = pickDominantSvara(svaras);
  const speakText = stripSvaraMarks(raw);

  return {
    index,
    raw,
    displayText: raw,
    speakText,
    dominantSvara,
    svaras: svaras.length > 0 ? svaras : ['udatta'],
    segments,
    isPunctuation: false,
  };
}

export function parseVedicLines(text: string): VedicLine[] {
  const rawLines = text
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  return rawLines.map((lineText, lineIndex) => {
    const tokens = lineText.split(/\s+/).filter(Boolean);
    const words = tokens.map((tok, i) => parseVedicWord(tok, i));
    const speakableWords = words
      .filter((w) => !w.isPunctuation && w.speakText.length > 0)
      .map((w, idx) => ({ ...w, index: idx }));
    const isHeader =
      speakableWords.length === 0 ||
      (lineText.startsWith('||') && lineText.endsWith('||') && !lineText.match(SVARA_CHAR_REGEX));

    return {
      index: lineIndex,
      raw: lineText,
      words,
      speakableWords,
      isHeader,
    };
  });
}

/**
 * Mode 1: Word-by-Word Cumulative Repetition Mode (Vedic Guru Method).
 *
 * Starting from (startLineIdx, startWordIdx):
 *   - Repeat word 1 `repeatCount` times
 *   - Repeat word 2 `repeatCount` times
 *   - Combine word 1 + word 2, repeat `repeatCount` times
 *   - Repeat word 3 `repeatCount` times
 *   - Combine word 1 + word 2 + word 3, repeat `repeatCount` times
 *   - ...through the end of the line, then continue line by line.
 */
export function buildWordByWordSteps(
  lines: VedicLine[],
  repeatCount = 10,
  startLineIdx = 0,
  startWordIdx = 0
): VedicStep[] {
  const reps = Math.max(1, Math.floor(repeatCount));
  const steps: VedicStep[] = [];
  let stepIndex = 0;

  for (let lIdx = Math.max(0, startLineIdx); lIdx < lines.length; lIdx++) {
    const line = lines[lIdx];
    const sw = line.speakableWords;
    if (sw.length === 0) continue;

    const anchorWord = lIdx === startLineIdx ? Math.min(Math.max(0, startWordIdx), sw.length - 1) : 0;

    for (let wIdx = anchorWord; wIdx < sw.length; wIdx++) {
      const targetWord = sw[wIdx];
      // Solo word repetition
      for (let r = 1; r <= reps; r++) {
        steps.push({
          stepIndex: stepIndex++,
          lineIndex: lIdx,
          kind: 'word',
          wordStart: wIdx,
          wordEnd: wIdx,
          rep: r,
          repTotal: reps,
          displayPhrase: targetWord.displayText,
          speakPhrase: targetWord.speakText,
          dominantSvara: targetWord.dominantSvara,
          wordSvaras: [targetWord.dominantSvara],
          label: `Line ${lIdx + 1} · Word ${wIdx + 1} of ${sw.length} (${r}/${reps})`,
        });
      }

      // Cumulative join: combine anchorWord .. wIdx
      if (wIdx > anchorWord) {
        const joined = sw.slice(anchorWord, wIdx + 1);
        const joinedDisplay = joined.map((w) => w.displayText).join(' ');
        const joinedSpeak = joined.map((w) => w.speakText).join(' ');
        const wordSvaras = joined.map((w) => w.dominantSvara);
        const dominantSvara = pickDominantSvara(wordSvaras);

        for (let r = 1; r <= reps; r++) {
          steps.push({
            stepIndex: stepIndex++,
            lineIndex: lIdx,
            kind: 'combine',
            wordStart: anchorWord,
            wordEnd: wIdx,
            rep: r,
            repTotal: reps,
            displayPhrase: joinedDisplay,
            speakPhrase: joinedSpeak,
            dominantSvara,
            wordSvaras,
            label: `Line ${lIdx + 1} · Combine words ${anchorWord + 1}–${wIdx + 1} (${r}/${reps})`,
          });
        }
      }
    }
  }

  return steps;
}

/**
 * Mode 2: Line-by-Line Repetition Mode.
 * Repeats each line `repeatCount` times with svara annotation pitch, then advances to the next line.
 */
export function buildLineByLineSteps(
  lines: VedicLine[],
  repeatCount = 10,
  startLineIdx = 0
): VedicStep[] {
  const reps = Math.max(1, Math.floor(repeatCount));
  const steps: VedicStep[] = [];
  let stepIndex = 0;

  for (let lIdx = Math.max(0, startLineIdx); lIdx < lines.length; lIdx++) {
    const line = lines[lIdx];
    const sw = line.speakableWords;
    if (sw.length === 0) continue;

    const displayPhrase = sw.map((w) => w.displayText).join(' ');
    const speakPhrase = sw.map((w) => w.speakText).join(' ');
    const wordSvaras = sw.map((w) => w.dominantSvara);
    const dominantSvara = pickDominantSvara(wordSvaras);

    for (let r = 1; r <= reps; r++) {
      steps.push({
        stepIndex: stepIndex++,
        lineIndex: lIdx,
        kind: 'line',
        wordStart: 0,
        wordEnd: sw.length - 1,
        rep: r,
        repTotal: reps,
        displayPhrase,
        speakPhrase,
        dominantSvara,
        wordSvaras,
        label: `Line ${lIdx + 1} of ${lines.length} · Repeat ${r}/${reps}`,
      });
    }
  }

  return steps;
}

/**
 * Mode 3: Full Recitation Mode.
 * Reads every stanza / line continuously from startLineIdx to the end,
 * repeating the entire chant for `repeatCount` full rounds.
 */
export function buildRecitationSteps(
  lines: VedicLine[],
  startLineIdx = 0,
  repeatCount = 1
): VedicStep[] {
  const reps = Math.max(1, Math.floor(repeatCount));
  const steps: VedicStep[] = [];
  let stepIndex = 0;

  const eligible = lines.filter(
    (line, idx) => idx >= Math.max(0, startLineIdx) && line.speakableWords.length > 0
  );
  if (eligible.length === 0) return steps;

  for (let round = 1; round <= reps; round++) {
    for (const line of eligible) {
      const sw = line.speakableWords;
      const displayPhrase = sw.map((w) => w.displayText).join(' ');
      const speakPhrase = sw.map((w) => w.speakText).join(' ');
      const wordSvaras = sw.map((w) => w.dominantSvara);
      const dominantSvara = pickDominantSvara(wordSvaras);

      steps.push({
        stepIndex: stepIndex++,
        lineIndex: line.index,
        kind: 'recite',
        wordStart: 0,
        wordEnd: sw.length - 1,
        rep: round,
        repTotal: reps,
        displayPhrase,
        speakPhrase,
        dominantSvara,
        wordSvaras,
        label:
          reps > 1
            ? `Round ${round}/${reps} · Reciting Line ${line.index + 1} of ${lines.length}`
            : `Reciting Line ${line.index + 1} of ${lines.length}`,
      });
    }
  }

  return steps;
}

export function buildVedicSteps(
  mode: VedicMode,
  lines: VedicLine[],
  repeatCount = 10,
  startLineIdx = 0,
  startWordIdx = 0
): VedicStep[] {
  switch (mode) {
    case 'word2word':
      return buildWordByWordSteps(lines, repeatCount, startLineIdx, startWordIdx);
    case 'line2line':
      return buildLineByLineSteps(lines, repeatCount, startLineIdx);
    case 'recitation':
      return buildRecitationSteps(lines, startLineIdx, repeatCount);
  }
}

/**
 * Returns total step count in O(lines) without allocating step arrays.
 * Keeps 108× and 1008× repeat loops instant even on mobile devices.
 */
export function getVedicStepCount(
  mode: VedicMode,
  lines: VedicLine[],
  repeatCount = 10,
  startLineIdx = 0,
  startWordIdx = 0
): number {
  const reps = Math.max(1, Math.floor(repeatCount));
  const startLine = Math.max(0, startLineIdx);

  if (mode === 'recitation') {
    let speakableLines = 0;
    for (let lIdx = startLine; lIdx < lines.length; lIdx++) {
      if (lines[lIdx].speakableWords.length > 0) speakableLines += 1;
    }
    return speakableLines * reps;
  }

  if (mode === 'line2line') {
    let speakableLines = 0;
    for (let lIdx = startLine; lIdx < lines.length; lIdx++) {
      if (lines[lIdx].speakableWords.length > 0) speakableLines += 1;
    }
    return speakableLines * reps;
  }

  // word2word
  let total = 0;
  for (let lIdx = startLine; lIdx < lines.length; lIdx++) {
    const swLen = lines[lIdx].speakableWords.length;
    if (swLen === 0) continue;
    const anchorWord = lIdx === startLine ? Math.min(Math.max(0, startWordIdx), swLen - 1) : 0;
    const count = swLen - anchorWord;
    total += (2 * count - 1) * reps;
  }
  return total;
}

/**
 * Computes any step on demand in O(lines) with zero large array allocation.
 * Output matches `buildVedicSteps(...)` identically for all 3 modes.
 */
export function getVedicStepAt(
  mode: VedicMode,
  lines: VedicLine[],
  repeatCount = 10,
  startLineIdx = 0,
  startWordIdx = 0,
  stepIndex = 0
): VedicStep | null {
  if (stepIndex < 0) return null;
  const reps = Math.max(1, Math.floor(repeatCount));
  const startLine = Math.max(0, startLineIdx);

  if (mode === 'recitation') {
    const eligible: VedicLine[] = [];
    for (let lIdx = startLine; lIdx < lines.length; lIdx++) {
      if (lines[lIdx].speakableWords.length > 0) eligible.push(lines[lIdx]);
    }
    const total = eligible.length * reps;
    if (eligible.length === 0 || stepIndex >= total) return null;
    const round = Math.floor(stepIndex / eligible.length) + 1;
    const line = eligible[stepIndex % eligible.length];
    const sw = line.speakableWords;
    const wordSvaras = sw.map((w) => w.dominantSvara);
    return {
      stepIndex,
      lineIndex: line.index,
      kind: 'recite',
      wordStart: 0,
      wordEnd: sw.length - 1,
      rep: round,
      repTotal: reps,
      displayPhrase: sw.map((w) => w.displayText).join(' '),
      speakPhrase: sw.map((w) => w.speakText).join(' '),
      dominantSvara: pickDominantSvara(wordSvaras),
      wordSvaras,
      label:
        reps > 1
          ? `Round ${round}/${reps} · Reciting Line ${line.index + 1} of ${lines.length}`
          : `Reciting Line ${line.index + 1} of ${lines.length}`,
    };
  }

  if (mode === 'line2line') {
    let rem = stepIndex;
    for (let lIdx = startLine; lIdx < lines.length; lIdx++) {
      const sw = lines[lIdx].speakableWords;
      if (sw.length === 0) continue;
      if (rem < reps) {
        const rep = rem + 1;
        const wordSvaras = sw.map((w) => w.dominantSvara);
        return {
          stepIndex,
          lineIndex: lIdx,
          kind: 'line',
          wordStart: 0,
          wordEnd: sw.length - 1,
          rep,
          repTotal: reps,
          displayPhrase: sw.map((w) => w.displayText).join(' '),
          speakPhrase: sw.map((w) => w.speakText).join(' '),
          dominantSvara: pickDominantSvara(wordSvaras),
          wordSvaras,
          label: `Line ${lIdx + 1} of ${lines.length} · Repeat ${rep}/${reps}`,
        };
      }
      rem -= reps;
    }
    return null;
  }

  // word2word
  let rem = stepIndex;
  for (let lIdx = startLine; lIdx < lines.length; lIdx++) {
    const sw = lines[lIdx].speakableWords;
    if (sw.length === 0) continue;
    const anchorWord = lIdx === startLine ? Math.min(Math.max(0, startWordIdx), sw.length - 1) : 0;
    const count = sw.length - anchorWord;
    const lineSteps = (2 * count - 1) * reps;

    if (rem < lineSteps) {
      const groupIdx = Math.floor(rem / reps);
      const rep = (rem % reps) + 1;
      if (groupIdx === 0 || groupIdx % 2 === 1) {
        const offset = groupIdx === 0 ? 0 : Math.floor((groupIdx + 1) / 2);
        const wIdx = anchorWord + offset;
        const targetWord = sw[wIdx];
        return {
          stepIndex,
          lineIndex: lIdx,
          kind: 'word',
          wordStart: wIdx,
          wordEnd: wIdx,
          rep,
          repTotal: reps,
          displayPhrase: targetWord.displayText,
          speakPhrase: targetWord.speakText,
          dominantSvara: targetWord.dominantSvara,
          wordSvaras: [targetWord.dominantSvara],
          label: `Line ${lIdx + 1} · Word ${wIdx + 1} of ${sw.length} (${rep}/${reps})`,
        };
      }
      const offset = Math.floor((groupIdx + 1) / 2);
      const wIdx = anchorWord + offset;
      const joined = sw.slice(anchorWord, wIdx + 1);
      const wordSvaras = joined.map((w) => w.dominantSvara);
      return {
        stepIndex,
        lineIndex: lIdx,
        kind: 'combine',
        wordStart: anchorWord,
        wordEnd: wIdx,
        rep,
        repTotal: reps,
        displayPhrase: joined.map((w) => w.displayText).join(' '),
        speakPhrase: joined.map((w) => w.speakText).join(' '),
        dominantSvara: pickDominantSvara(wordSvaras),
        wordSvaras,
        label: `Line ${lIdx + 1} · Combine words ${anchorWord + 1}–${wIdx + 1} (${rep}/${reps})`,
      };
    }

    rem -= lineSteps;
  }

  return null;
}

export const BUILTIN_VEDIC_LESSONS: VedicLesson[] = [
  {
    id: 'builtin-sri-rudram-mahanyasa',
    title: 'Sri Rudram · Mahanyasa Excerpt',
    subtitle: 'Namaste Rudra Manyava · Telugu with Vedic svara marks',
    sourceType: 'builtin',
    sourceScript: 'telugu',
    createdAt: 1,
    rawText: [
      '|| ఓం నమః శివాయ ||',
      '|| అథ మహాన్యాస ప్రయోగః ||',
      '|| ఓం నమో భగవతే రుద్రాయ ||',
      '|| ఓం భూర్భువ॒స్సువః॑ ||',
      'ఓం నం నమ॑స్తే రుద్ర మ॒న్యవ॑ ఉ॒తోత ఇష॑వే నమః |',
      'నమ॑స్తే అస్తు ధన్వ॑నే బా॒హుభ్యా॑ముత తే నమః |',
      'ఓం కం ఖం గం ఘం జం |',
      'ఓం నమో భగవతే రుద్రాయ | నం ఓం పూర్వాఙ్గ-రుద్రాయ నమః ||',
      'మహాదేవం మహాత్మానం మహాపాతకనాశనమ్ |',
      'మహాపాపహరం వన్దే మకారాయ నమో నమః ||',
    ].join('\n'),
  },
  {
    id: 'builtin-shanti-mantram',
    title: 'Shanti Mantram · Sahana Vavatu',
    subtitle: 'Taittiriya Upanishad invocation with svara marks',
    sourceType: 'builtin',
    sourceScript: 'devanagari',
    createdAt: 2,
    rawText: [
      'ॐ स॒ह ना॑ववतु ।',
      'स॒ह नौ॑ भुनक्तु ।',
      'स॒ह वी॒र्यं॑ करवावहै ।',
      'ते॒ज॒स्विना॒वधी॑तमस्तु॒ मा वि॑द्विषा॒वहै᳚ ।',
      'ॐ शान्तिः॒ शान्तिः॒ शान्तिः॑ ॥',
    ].join('\n'),
  },
];

export function countVedicWords(lines: VedicLine[]): number {
  return lines.reduce((sum, line) => sum + line.speakableWords.length, 0);
}
