export type PravachanaInputMode = 'text' | 'pdf' | 'image' | 'audio';

export type PravachanaOutputMode = 'text' | 'voice';

export interface PravachanaWordMeaning {
  word: string;
  transliteration?: string;
  meaning: string;
  teluguMeaning: string;
  nuance?: string;
}

export interface PravachanaVedicMeta {
  script?: string;
  source?: string;
  deity?: string;
  meter?: string;
  svaraNote?: string;
}

export interface PravachanaSource {
  title: string;
  url: string;
}

export type PravachanaProvider = 'gemini' | 'google-search-fallback';

export interface PravachanaRecord {
  id: string;
  title: string;
  summary: string;
  originalText: string;
  wordMeanings: PravachanaWordMeaning[];
  teluguTranslation: string;
  pravachanaDiscourse: string;
  pronunciationGuide?: string;
  vedicMeta?: PravachanaVedicMeta;
  skill?: 'vedic-guru';
  keyTakeaways: string[];
  sources: PravachanaSource[];
  inputMode: PravachanaInputMode;
  sourceLabel: string;
  provider?: PravachanaProvider;
  notice?: string;
  createdAt: number;
}

export function buildGoogleSearchUrl(query: string): string {
  const cleaned = query.replace(/\s+/g, ' ').trim().slice(0, 180);
  return `https://www.google.com/search?q=${encodeURIComponent(cleaned || 'Telugu sloka meaning')}`;
}

export const SUPPORTED_PRAVACHANA_AUDIO_EXTENSIONS = [
  '.mp3',
  '.wav',
  '.m4a',
  '.ogg',
  '.webm',
  '.aac',
  '.flac',
  '.mp4',
] as const;

export function resolvePravachanaAudioMime(file: { name: string; type?: string }): string {
  const mime = (file.type || '').trim().toLowerCase().split(';')[0];
  if (mime === 'audio/mpeg' || mime === 'audio/mp3') return 'audio/mp3';
  if (mime === 'audio/wav' || mime === 'audio/wave' || mime === 'audio/x-wav') return 'audio/wav';
  if (mime === 'audio/webm') return 'audio/webm';
  if (mime === 'audio/ogg') return 'audio/ogg';
  if (mime === 'audio/mp4' || mime === 'audio/x-m4a' || mime === 'audio/m4a') return 'audio/mp4';
  if (mime === 'audio/aac') return 'audio/aac';
  if (mime === 'audio/flac') return 'audio/flac';

  const lower = file.name.toLowerCase();
  if (lower.endsWith('.mp3')) return 'audio/mp3';
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (lower.endsWith('.webm')) return 'audio/webm';
  if (lower.endsWith('.ogg')) return 'audio/ogg';
  if (lower.endsWith('.m4a') || lower.endsWith('.mp4')) return 'audio/mp4';
  if (lower.endsWith('.aac')) return 'audio/aac';
  if (lower.endsWith('.flac')) return 'audio/flac';
  return '';
}

export function isSupportedPravachanaAudioFile(file: { name: string; type?: string }): boolean {
  return resolvePravachanaAudioMime(file) !== '';
}

export function sanitizePravachanaFileName(title: string, ext: 'txt' | 'wav' | 'pdf'): string {
  const cleaned = title
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '')
    .replace(/\s+/g, '_')
    .slice(0, 60);
  return `${cleaned || 'pravachana'}.${ext}`;
}

function tryParseJsonObject(raw: string): Record<string, unknown> | null {
  const trimmed = raw.trim();
  const candidates: string[] = [trimmed];

  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch?.[1]) candidates.push(fenceMatch[1].trim());

  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    candidates.push(trimmed.slice(firstBrace, lastBrace + 1));
  }

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // try next candidate
    }
  }
  return null;
}

export function parsePravachanaResponse(
  rawOutput: string,
  meta: {
    fallbackOriginalText: string;
    sources: PravachanaSource[];
    inputMode: PravachanaInputMode;
    sourceLabel: string;
    provider?: PravachanaProvider;
    notice?: string;
  }
): PravachanaRecord {
  const obj = tryParseJsonObject(rawOutput);
  const id = `prav-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  if (!obj) {
    return {
      id,
      title: 'ప్రవచన వివరణ (Pravachana)',
      summary: 'Telugu spiritual explanation composed from your provided content.',
      originalText: meta.fallbackOriginalText.trim(),
      wordMeanings: [],
      teluguTranslation: '',
      pravachanaDiscourse: rawOutput.replace(/^```[\w-]*\s*/i, '').replace(/\s*```$/i, '').trim(),
      keyTakeaways: [],
      sources: meta.sources,
      inputMode: meta.inputMode,
      sourceLabel: meta.sourceLabel,
      provider: meta.provider,
      notice: meta.notice,
      createdAt: Date.now(),
    };
  }

  const wordMeanings: PravachanaWordMeaning[] = Array.isArray(obj.wordMeanings)
    ? obj.wordMeanings
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .map((item) => ({
          word: typeof item.word === 'string' ? item.word.trim() : '',
          transliteration:
            typeof item.transliteration === 'string' && item.transliteration.trim()
              ? item.transliteration.trim()
              : undefined,
          meaning: typeof item.meaning === 'string' ? item.meaning.trim() : '',
          teluguMeaning: typeof item.teluguMeaning === 'string' ? item.teluguMeaning.trim() : '',
          nuance: typeof item.nuance === 'string' && item.nuance.trim() ? item.nuance.trim() : undefined,
        }))
        .filter((w) => w.word || w.teluguMeaning || w.meaning)
    : [];

  const rawMeta =
    obj.vedicMeta && typeof obj.vedicMeta === 'object' && !Array.isArray(obj.vedicMeta)
      ? (obj.vedicMeta as Record<string, unknown>)
      : null;
  const vedicMeta: PravachanaVedicMeta | undefined = rawMeta
    ? {
        script: typeof rawMeta.script === 'string' && rawMeta.script.trim() ? rawMeta.script.trim() : undefined,
        source: typeof rawMeta.source === 'string' && rawMeta.source.trim() ? rawMeta.source.trim() : undefined,
        deity: typeof rawMeta.deity === 'string' && rawMeta.deity.trim() ? rawMeta.deity.trim() : undefined,
        meter: typeof rawMeta.meter === 'string' && rawMeta.meter.trim() ? rawMeta.meter.trim() : undefined,
        svaraNote:
          typeof rawMeta.svaraNote === 'string' && rawMeta.svaraNote.trim()
            ? rawMeta.svaraNote.trim()
            : undefined,
      }
    : undefined;
  const hasVedicMeta =
    vedicMeta && Object.values(vedicMeta).some((v) => typeof v === 'string' && v.length > 0);

  const pronunciationGuide =
    typeof obj.pronunciationGuide === 'string' && obj.pronunciationGuide.trim()
      ? obj.pronunciationGuide.trim()
      : undefined;

  const keyTakeaways: string[] = Array.isArray(obj.keyTakeaways)
    ? obj.keyTakeaways
        .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
        .map((t) => t.trim())
    : [];

  return {
    id,
    title:
      typeof obj.title === 'string' && obj.title.trim()
        ? obj.title.trim()
        : 'ప్రవచన వివరణ (Pravachana)',
    summary: typeof obj.summary === 'string' ? obj.summary.trim() : '',
    originalText:
      typeof obj.originalText === 'string' && obj.originalText.trim()
        ? obj.originalText.trim()
        : meta.fallbackOriginalText.trim(),
    wordMeanings,
    teluguTranslation: typeof obj.teluguTranslation === 'string' ? obj.teluguTranslation.trim() : '',
    pravachanaDiscourse:
      typeof obj.pravachanaDiscourse === 'string' && obj.pravachanaDiscourse.trim()
        ? obj.pravachanaDiscourse.trim()
        : rawOutput.trim(),
    pronunciationGuide,
    vedicMeta: hasVedicMeta ? vedicMeta : undefined,
    skill: 'vedic-guru',
    keyTakeaways,
    sources: meta.sources,
    inputMode: meta.inputMode,
    sourceLabel: meta.sourceLabel,
    provider: meta.provider,
    notice: meta.notice,
    createdAt: Date.now(),
  };
}

export function formatPravachanaAsText(record: PravachanaRecord): string {
  const sections: string[] = [];
  sections.push(record.title);
  sections.push('='.repeat(Math.min(60, Math.max(12, record.title.length))));
  sections.push(`Skill: @${record.skill || 'vedic-guru'}`);
  sections.push(`Source: ${record.sourceLabel}`);
  if (record.provider === 'google-search-fallback') {
    sections.push('Generated via: Google Online Search & Translation (Fallback)');
  }
  sections.push(`Created: ${new Date(record.createdAt).toLocaleString()}`);

  if (record.vedicMeta) {
    const metaLines: string[] = [];
    if (record.vedicMeta.source) metaLines.push(`గ్రంథం / మూలం (Source): ${record.vedicMeta.source}`);
    if (record.vedicMeta.deity) metaLines.push(`దేవత (Deity): ${record.vedicMeta.deity}`);
    if (record.vedicMeta.meter) metaLines.push(`ఛందస్సు (Meter): ${record.vedicMeta.meter}`);
    if (record.vedicMeta.script) metaLines.push(`లిపి (Script): ${record.vedicMeta.script}`);
    if (record.vedicMeta.svaraNote) metaLines.push(`స్వర విశేషం (Svara): ${record.vedicMeta.svaraNote}`);
    if (metaLines.length > 0) {
      sections.push('', 'వేద వివరాలు (@vedic-guru Context)', '-'.repeat(24), ...metaLines);
    }
  }

  if (record.summary) {
    sections.push('', 'పరిచయం (Introduction)', '-'.repeat(24), record.summary);
  }

  if (record.originalText) {
    sections.push('', 'మూల పాఠ్యం (Original Text)', '-'.repeat(24), record.originalText);
  }

  if (record.pronunciationGuide) {
    sections.push(
      '',
      'స్వర & ఉచ్చారణ మార్గదర్శకం (@vedic-guru Chanting Guide)',
      '-'.repeat(24),
      record.pronunciationGuide
    );
  }

  if (record.wordMeanings.length > 0) {
    sections.push('', 'పదార్థం (Word-by-Word Meaning)', '-'.repeat(24));
    record.wordMeanings.forEach((w, idx) => {
      const parts = [`${idx + 1}. ${w.word}`];
      if (w.transliteration) parts.push(`(${w.transliteration})`);
      if (w.teluguMeaning) parts.push(`తెలుగు: ${w.teluguMeaning}`);
      if (w.meaning) parts.push(`English: ${w.meaning}`);
      if (w.nuance) parts.push(`విశేషం: ${w.nuance}`);
      sections.push(parts.join('  |  '));
    });
  }

  if (record.teluguTranslation) {
    sections.push('', 'తెలుగు భావం (Telugu Translation)', '-'.repeat(24), record.teluguTranslation);
  }

  if (record.pravachanaDiscourse) {
    sections.push('', 'ప్రవచన కర్త వివరణ (Pravachana Discourse)', '-'.repeat(24), record.pravachanaDiscourse);
  }

  if (record.keyTakeaways.length > 0) {
    sections.push('', 'ముఖ్య సందేశం (Key Takeaways)', '-'.repeat(24));
    record.keyTakeaways.forEach((t, idx) => {
      sections.push(`${idx + 1}. ${t}`);
    });
  }

  if (record.sources.length > 0) {
    sections.push('', 'References (Google Search)', '-'.repeat(24));
    record.sources.forEach((s, idx) => {
      sections.push(`${idx + 1}. ${s.title} — ${s.url}`);
    });
  }

  return sections.join('\n').trim() + '\n';
}

export function buildPravachanaSpeechText(record: PravachanaRecord): string {
  const blocks: string[] = [];
  if (record.title) blocks.push(record.title);
  if (record.summary) blocks.push(record.summary);
  if (record.originalText) blocks.push(record.originalText);
  if (record.pronunciationGuide) blocks.push(`ఉచ్చారణ మార్గదర్శకం. ${record.pronunciationGuide}`);
  if (record.teluguTranslation) blocks.push(`తెలుగు భావం. ${record.teluguTranslation}`);
  if (record.pravachanaDiscourse) blocks.push(record.pravachanaDiscourse);
  if (record.keyTakeaways.length > 0) {
    blocks.push(`ముఖ్య సందేశం. ${record.keyTakeaways.join('. ')}`);
  }
  return blocks.join('\n\n').trim();
}

export function buildPravachanaSpeechChunks(record: PravachanaRecord): string[] {
  const rawBlocks: string[] = [];
  if (record.title) rawBlocks.push(record.title);
  if (record.summary) rawBlocks.push(record.summary);
  if (record.originalText) rawBlocks.push(`మూల పాఠ్యం: ${record.originalText}`);
  if (record.pronunciationGuide) rawBlocks.push(`స్వర మరియు ఉచ్చారణ మార్గదర్శకం: ${record.pronunciationGuide}`);
  if (record.teluguTranslation) rawBlocks.push(`తెలుగు భావం: ${record.teluguTranslation}`);
  if (record.pravachanaDiscourse) {
    record.pravachanaDiscourse
      .split(/\n+/)
      .map((p) => p.trim())
      .filter((p) => p.length > 0)
      .forEach((p) => rawBlocks.push(p));
  }
  if (record.keyTakeaways.length > 0) {
    rawBlocks.push(`ముఖ్య సందేశం: ${record.keyTakeaways.join('. ')}`);
  }

  // Split any very long paragraph so both Studio TTS and Device Voice play cleanly
  const chunks: string[] = [];
  for (const block of rawBlocks) {
    if (block.length <= 700) {
      chunks.push(block);
      continue;
    }
    let cursor = 0;
    while (cursor < block.length) {
      let end = Math.min(block.length, cursor + 650);
      if (end < block.length) {
        const splitIdx = Math.max(
          block.lastIndexOf('.', end),
          block.lastIndexOf('!', end),
          block.lastIndexOf('?', end),
          block.lastIndexOf(' ', end)
        );
        if (splitIdx > cursor + 150) end = splitIdx + 1;
      }
      const slice = block.slice(cursor, end).trim();
      if (slice) chunks.push(slice);
      cursor = end;
    }
  }
  return chunks;
}
