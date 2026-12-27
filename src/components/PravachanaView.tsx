import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FileText,
  Image as ImageIcon,
  Loader2,
  Music,
  Paperclip,
  Sparkles,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import { vedicGuruEngine } from '../services/vedicGuruEngine';
import { formatFileSize } from '../utils/audioUtils';
import { resolvePravachanaAudioMime } from '../utils/pravachanaUtils';
import { resolveVedicPhotoMime } from '../utils/vedicPhotoUtils';

interface PravachanaViewProps {
  stopSignal: number;
  onBeforePlay: () => void;
  onToast: (message: string, tone?: 'info' | 'success' | 'error' | 'warning') => void;
}

type AttachedFileKind = 'image' | 'pdf' | 'audio' | 'text';

interface AttachedFileState {
  file: File;
  kind: AttachedFileKind;
  mimeType: string;
  previewUrl?: string;
}

interface GuruRunResult {
  output: string;
  imageUrl: string;
  imageCaption: string;
  imageSourceUrl?: string;
  provider?: 'gemini' | 'google-search-fallback';
  notice?: string;
}

const FALLBACK_ART_URL = '/src/assets/images/vedic_guru_art_1798205000131.jpg';

const ACCEPTED_FILES =
  'image/*,.jpg,.jpeg,.png,.webp,.gif,.heic,.heif,.pdf,application/pdf,.txt,.md,text/plain,audio/*,.mp3,.wav,.m4a,.ogg,.webm,.aac,.flac,.mp4';

function detectAttachedFile(file: File): { kind: AttachedFileKind; mimeType: string } | null {
  const imageMime = resolveVedicPhotoMime(file);
  if (imageMime) return { kind: 'image', mimeType: imageMime };

  const lower = file.name.toLowerCase();
  if (file.type === 'application/pdf' || lower.endsWith('.pdf')) {
    return { kind: 'pdf', mimeType: 'application/pdf' };
  }

  const audioMime = resolvePravachanaAudioMime(file);
  if (audioMime) return { kind: 'audio', mimeType: audioMime };

  if (
    file.type.startsWith('text/') ||
    lower.endsWith('.txt') ||
    lower.endsWith('.md') ||
    lower.endsWith('.csv')
  ) {
    return { kind: 'text', mimeType: file.type || 'text/plain' };
  }

  return null;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error('Could not read selected file.'));
    reader.readAsDataURL(file);
  });
}

function stripMarkdownForSpeech(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/^#{1,6}\s*/gm, '')
    .replace(/^\s*[-*•]\s+/gm, '')
    .replace(/^\s*>\s*/gm, '')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/\*(.*?)\*/g, '$1')
    .replace(/`(.*?)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function splitOutputIntoSpeechChunks(text: string): string[] {
  const cleaned = stripMarkdownForSpeech(text);
  const rawParagraphs = cleaned
    .split(/\n+/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);

  const chunks: string[] = [];
  for (const para of rawParagraphs) {
    if (para.length <= 650) {
      chunks.push(para);
      continue;
    }
    let cursor = 0;
    while (cursor < para.length) {
      let end = Math.min(para.length, cursor + 600);
      if (end < para.length) {
        const splitIdx = Math.max(
          para.lastIndexOf('.', end),
          para.lastIndexOf('!', end),
          para.lastIndexOf('?', end),
          para.lastIndexOf(' ', end)
        );
        if (splitIdx > cursor + 150) end = splitIdx + 1;
      }
      const part = para.slice(cursor, end).trim();
      if (part) chunks.push(part);
      cursor = end;
    }
  }
  return chunks;
}

function renderInlineBold(line: string) {
  const parts = line.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={i} className="font-semibold text-ink">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return part;
  });
}

function FormattedOutput({ content }: { content: string }) {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const nodes: React.ReactNode[] = [];
  let listItems: string[] = [];
  let quoteLines: string[] = [];

  const flushList = (key: string) => {
    if (listItems.length === 0) return;
    nodes.push(
      <ul key={key} className="font-telugu list-disc space-y-1.5 pl-5 text-[15px] leading-relaxed text-ink sm:text-base">
        {listItems.map((item, idx) => (
          <li key={idx}>{renderInlineBold(item)}</li>
        ))}
      </ul>
    );
    listItems = [];
  };

  const flushQuote = (key: string) => {
    if (quoteLines.length === 0) return;
    nodes.push(
      <blockquote
        key={key}
        className="font-telugu rounded-xl border-l-4 border-[var(--accent-saffron)] bg-saffron-soft/60 px-4 py-3 text-base leading-relaxed text-ink sm:text-lg"
      >
        {quoteLines.map((q, idx) => (
          <p key={idx}>{renderInlineBold(q)}</p>
        ))}
      </blockquote>
    );
    quoteLines = [];
  };

  lines.forEach((rawLine, idx) => {
    const line = rawLine.trim();
    if (!line) {
      flushList(`ul-${idx}`);
      flushQuote(`bq-${idx}`);
      return;
    }

    if (line.startsWith('>')) {
      flushList(`ul-${idx}`);
      quoteLines.push(line.replace(/^>\s*/, ''));
      return;
    }
    flushQuote(`bq-${idx}`);

    if (/^[-*•]\s+/.test(line)) {
      listItems.push(line.replace(/^[-*•]\s+/, ''));
      return;
    }
    flushList(`ul-${idx}`);

    if (/^---+$/.test(line)) {
      nodes.push(<hr key={`hr-${idx}`} className="border-line" />);
      return;
    }

    if (line.startsWith('# ')) {
      nodes.push(
        <h3
          key={`h1-${idx}`}
          className="font-telugu text-xl font-bold leading-snug text-ink sm:text-2xl"
        >
          {line.slice(2).trim()}
        </h3>
      );
      return;
    }

    if (line.startsWith('## ')) {
      nodes.push(
        <h4
          key={`h2-${idx}`}
          className="font-telugu border-b border-line pb-1.5 pt-2 text-base font-bold text-saffron sm:text-lg"
        >
          {line.slice(3).trim()}
        </h4>
      );
      return;
    }

    if (line.startsWith('### ')) {
      nodes.push(
        <h5 key={`h3-${idx}`} className="font-telugu pt-1 text-sm font-bold text-ink sm:text-base">
          {line.slice(4).trim()}
        </h5>
      );
      return;
    }

    nodes.push(
      <p key={`p-${idx}`} className="font-telugu text-[15.5px] leading-[1.8] text-ink sm:text-[16.5px]">
        {renderInlineBold(line)}
      </p>
    );
  });

  flushList('ul-end');
  flushQuote('bq-end');

  return <div className="space-y-4">{nodes}</div>;
}

export function PravachanaView({
  stopSignal,
  onBeforePlay,
  onToast,
}: PravachanaViewProps) {
  const [inputText, setInputText] = useState('');
  const [attached, setAttached] = useState<AttachedFileState | null>(null);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<GuruRunResult | null>(null);
  const [imageSrc, setImageSrc] = useState('');

  const [isReading, setIsReading] = useState(false);
  const [readStatus, setReadStatus] = useState('');

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const runTokenRef = useRef(0);
  const mountedRef = useRef(true);

  const stopReading = useCallback(() => {
    runTokenRef.current += 1;
    vedicGuruEngine.stopAll();
    if (mountedRef.current) {
      setIsReading(false);
      setReadStatus('');
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      runTokenRef.current += 1;
      vedicGuruEngine.stopAll();
    };
  }, []);

  useEffect(() => {
    return () => {
      if (attached?.previewUrl) URL.revokeObjectURL(attached.previewUrl);
    };
  }, [attached]);

  useEffect(() => {
    if (stopSignal > 0) stopReading();
  }, [stopSignal, stopReading]);

  const speechChunks = useMemo(
    () => (result?.output ? splitOutputIntoSpeechChunks(result.output) : []),
    [result?.output]
  );

  const handleSelectFile = (file: File) => {
    const detected = detectAttachedFile(file);
    if (!detected) {
      onToast(
        'Please attach a supported file (image, PDF, audio, or text).',
        'error'
      );
      return;
    }
    if (file.size > 18 * 1024 * 1024) {
      onToast('Please choose a file smaller than 18 MB.', 'warning');
      return;
    }
    const previewUrl =
      detected.kind === 'image' ? URL.createObjectURL(file) : undefined;
    setAttached((prev) => {
      if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
      return { file, kind: detected.kind, mimeType: detected.mimeType, previewUrl };
    });
  };

  const handleRemoveFile = () => {
    setAttached((prev) => {
      if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
      return null;
    });
  };

  const handleRun = async () => {
    const trimmed = inputText.trim();
    if (!trimmed && !attached) {
      onToast('Enter text or add a file first.', 'warning');
      return;
    }

    stopReading();
    setRunning(true);
    try {
      const filePayload = attached
        ? {
            name: attached.file.name,
            mimeType: attached.mimeType,
            kind: attached.kind,
            base64: await fileToBase64(attached.file),
          }
        : undefined;

      const res = await fetch('/api/vedic-guru/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: trimmed,
          file: filePayload,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as Partial<GuruRunResult> & {
        error?: string;
      };
      if (!res.ok || !json.output) {
        throw new Error(json.error || 'Could not generate @vedic-guru output.');
      }

      const nextResult: GuruRunResult = {
        output: json.output,
        imageUrl: json.imageUrl || FALLBACK_ART_URL,
        imageCaption: json.imageCaption || 'Sacred Temple Lamp & Manuscript',
        imageSourceUrl: json.imageSourceUrl,
        provider: json.provider,
        notice: json.notice,
      };
      setResult(nextResult);
      setImageSrc(nextResult.imageUrl);
      if (nextResult.notice) {
        onToast(nextResult.notice, 'info');
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to run @vedic-guru.', 'error');
    } finally {
      setRunning(false);
    }
  };

  const handleToggleRead = async () => {
    if (isReading) {
      stopReading();
      return;
    }
    if (!result?.output || speechChunks.length === 0) return;

    onBeforePlay();
    stopReading();
    const myToken = runTokenRef.current;
    const isTelugu = /[\u0C00-\u0C7F]/.test(result.output);
    const language = isTelugu ? 'te-IN' : 'hi-IN';

    setIsReading(true);
    try {
      for (let i = 0; i < speechChunks.length; i++) {
        if (myToken !== runTokenRef.current || !mountedRef.current) return;
        setReadStatus(`Reading ${i + 1} / ${speechChunks.length}`);
        const status = await vedicGuruEngine.speakSingleStep({
          text: speechChunks[i],
          language,
          voice: 'Charon',
          rate: 0.98,
          svara: 'udatta',
          playSvaraCue: false,
          engineMode: 'gemini',
          style: 'Calm, warm, reverent Vedic guru reading clearly',
          pronunciationTag: 'vedic-guru-read',
          allowFallbackToDevice: true,
        });
        if (status === 'cancelled' || myToken !== runTokenRef.current || !mountedRef.current) {
          return;
        }
      }
      if (myToken === runTokenRef.current && mountedRef.current) {
        setIsReading(false);
        setReadStatus('');
      }
    } catch (err) {
      if (myToken === runTokenRef.current && mountedRef.current) {
        setIsReading(false);
        setReadStatus('');
        onToast(err instanceof Error ? err.message : 'Could not read output aloud.', 'error');
      }
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6 pb-8">
      {/* Input Box + Add File */}
      <section className="space-y-4 rounded-2xl border border-line bg-surface p-4 shadow-sm sm:p-6">
        <div className="space-y-1">
          <h2 className="font-display text-xl font-bold tracking-tight text-ink sm:text-2xl">
            Pravachana <span className="text-base font-semibold text-saffron sm:text-lg">@vedic-guru</span>
          </h2>
          <p className="text-xs text-muted sm:text-sm">
            Enter text or add an image, PDF, audio, or text file to generate a complete <span className="font-semibold text-ink">@vedic-guru</span> response with an illustration.
          </p>
        </div>

        <textarea
          value={inputText}
          onChange={(e) => setInputText(e.target.value)}
          rows={5}
          placeholder="Type or paste a sloka, mantra, verse, or question here..."
          className="font-telugu w-full rounded-xl border border-line bg-subtle/50 p-3.5 text-sm leading-relaxed text-ink placeholder:font-sans placeholder:text-muted focus:border-[var(--accent-saffron)] focus:bg-surface focus:outline-none sm:text-[15.5px]"
        />

        {/* Hidden multi-format file picker */}
        <input
          ref={fileInputRef}
          type="file"
          accept={ACCEPTED_FILES}
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) handleSelectFile(file);
          }}
        />

        {/* Attached file preview chip */}
        {attached && (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-subtle/60 px-3 py-2.5">
            <div className="flex min-w-0 items-center gap-2.5">
              {attached.previewUrl ? (
                <img
                  src={attached.previewUrl}
                  alt={attached.file.name}
                  className="h-10 w-10 shrink-0 rounded-lg border border-line object-cover"
                />
              ) : attached.kind === 'audio' ? (
                <Music className="h-5 w-5 shrink-0 text-saffron" aria-hidden="true" />
              ) : attached.kind === 'image' ? (
                <ImageIcon className="h-5 w-5 shrink-0 text-saffron" aria-hidden="true" />
              ) : (
                <FileText className="h-5 w-5 shrink-0 text-saffron" aria-hidden="true" />
              )}
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-ink sm:text-sm">
                  {attached.file.name}
                </p>
                <p className="text-[11px] uppercase text-muted">
                  {attached.kind} · {formatFileSize(attached.file.size)}
                </p>
              </div>
            </div>
            <button
              type="button"
              aria-label="Remove attached file"
              onClick={handleRemoveFile}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-surface hover:text-ink"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            disabled={running}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-line bg-surface px-4 text-sm font-semibold text-ink transition-colors hover:bg-subtle disabled:opacity-60"
          >
            <Paperclip className="h-4 w-4 text-saffron" aria-hidden="true" />
            Add File
          </button>

          <button
            type="button"
            disabled={running || (!inputText.trim() && !attached)}
            onClick={() => void handleRun()}
            className="inline-flex h-10 items-center gap-2 rounded-xl bg-saffron px-5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-saffron-hover disabled:opacity-55"
          >
            {running ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Generating...
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4" aria-hidden="true" />
                Run @vedic-guru
              </>
            )}
          </button>
        </div>
      </section>

      {/* Output Card + Image at the End + Read Button */}
      {result && (
        <section className="space-y-5 rounded-2xl border border-line bg-surface p-4 shadow-sm sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3.5">
            <div className="space-y-0.5">
              <h3 className="text-sm font-bold text-saffron">@vedic-guru Output</h3>
              {readStatus && (
                <p className="text-xs text-muted">{readStatus}</p>
              )}
            </div>

            <button
              type="button"
              onClick={() => void handleToggleRead()}
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-saffron px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-saffron-hover"
            >
              {isReading ? (
                <>
                  <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                  Stop Reading
                </>
              ) : (
                <>
                  <Volume2 className="h-4 w-4" aria-hidden="true" />
                  Read
                </>
              )}
            </button>
          </div>

          {result.notice && (
            <div className="rounded-xl border border-[var(--accent-saffron)]/35 bg-saffron-soft px-3.5 py-2.5 text-xs text-ink">
              {result.notice}
            </div>
          )}

          <FormattedOutput content={result.output} />

          {/* Image at the end */}
          <figure className="overflow-hidden rounded-2xl border border-line bg-subtle/40">
            <img
              src={imageSrc || result.imageUrl || FALLBACK_ART_URL}
              alt={result.imageCaption}
              onError={() => {
                if (imageSrc !== FALLBACK_ART_URL) {
                  setImageSrc(FALLBACK_ART_URL);
                }
              }}
              className="max-h-[460px] w-full object-cover"
            />
            {result.imageCaption && (
              <figcaption className="flex items-center justify-between gap-2 px-4 py-2.5 text-xs text-muted">
                <span>{result.imageCaption}</span>
                {result.imageSourceUrl && imageSrc !== FALLBACK_ART_URL && (
                  <a
                    href={result.imageSourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-medium text-saffron hover:underline"
                  >
                    Source
                  </a>
                )}
              </figcaption>
            )}
          </figure>
        </section>
      )}
    </div>
  );
}
