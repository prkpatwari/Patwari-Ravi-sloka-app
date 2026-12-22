import {
  convertVedicScript,
  SVARA_META,
  VEDIC_VOICE_MODEL_OPTIONS,
  type SvaraMark,
  type VedicGuruVoiceName,
  type VedicScript,
  type VedicVoiceEngine,
  type VedicVoiceModel,
} from '../utils/vedicUtils';

export type GuruAudioStatus = 'idle' | 'loading' | 'playing' | 'fallback';

export interface GuruSpeakOptions {
  text: string;
  script: VedicScript;
  voiceModel: VedicVoiceModel;
  voiceEngine: VedicVoiceEngine;
  voiceName: VedicGuruVoiceName;
  svara: SvaraMark;
  rate: number; // 0.6 to 1.4
  useToneCue: boolean;
  isCombined?: boolean;
  deviceVoiceURI?: string;
  onFallback?: (reason: string) => void;
  onStatusChange?: (status: GuruAudioStatus, detail?: string) => void;
}

export interface PhotoOcrResult {
  title: string;
  script: VedicScript;
  text: string;
}

const MAX_PHOTO_BYTES = 8 * 1024 * 1024;
const MAX_TTS_CACHE_ENTRIES = 64;
const TTS_FETCH_TIMEOUT_MS = 10_000;
const STUDIO_RATE_LIMIT_COOLDOWN_MS = 60_000;

function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      const base64 = commaIdx >= 0 ? result.slice(commaIdx + 1) : result;
      if (!base64) {
        reject(new Error('Could not read image data from that file.'));
        return;
      }
      resolve(base64);
    };
    reader.onerror = () => reject(new Error('Could not read the selected image file.'));
    reader.readAsDataURL(file);
  });
}

function resolveImageMime(file: File): string {
  const rawType = (file.type || '').trim().toLowerCase();
  if (rawType === 'image/jpg') return 'image/jpeg';
  if (rawType.startsWith('image/')) return rawType;
  const lowerName = file.name.toLowerCase();
  if (lowerName.endsWith('.png')) return 'image/png';
  if (lowerName.endsWith('.webp')) return 'image/webp';
  if (lowerName.endsWith('.gif')) return 'image/gif';
  if (lowerName.endsWith('.heic')) return 'image/heic';
  if (lowerName.endsWith('.heif')) return 'image/heif';
  return 'image/jpeg';
}

export async function checkVoiceServerHealth(): Promise<{ hasGeminiKey: boolean }> {
  try {
    const res = await fetch('/api/health', { method: 'GET' });
    if (!res.ok) return { hasGeminiKey: false };
    const data = (await res.json()) as { hasGeminiKey?: boolean };
    return { hasGeminiKey: Boolean(data?.hasGeminiKey) };
  } catch {
    return { hasGeminiKey: false };
  }
}

export async function extractChantFromPhoto(file: File): Promise<PhotoOcrResult> {
  if (file.size > MAX_PHOTO_BYTES) {
    throw new Error('Photo is larger than 8 MB. Please choose a smaller photo or screenshot.');
  }

  const mimeType = resolveImageMime(file);
  if (mimeType === 'image/svg+xml') {
    throw new Error('SVG files are not supported. Upload a JPG, PNG, WebP, or HEIC photo.');
  }

  const imageBase64 = await readFileAsBase64(file);
  const res = await fetch('/api/vedic/ocr', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      imageBase64,
      mimeType,
      fileName: file.name,
    }),
  });

  let payload: { title?: string; script?: string; text?: string; error?: string } = {};
  try {
    payload = (await res.json()) as typeof payload;
  } catch {
    payload = {};
  }

  if (!res.ok) {
    throw new Error(
      payload.error || 'Could not read Vedic chant text from this photo. Please try again.'
    );
  }

  const allowedScripts: VedicScript[] = ['telugu', 'devanagari', 'english', 'tamil', 'kannada'];
  const script: VedicScript = allowedScripts.includes(payload.script as VedicScript)
    ? (payload.script as VedicScript)
    : 'telugu';

  const text = typeof payload.text === 'string' ? payload.text.trim() : '';
  if (!text) {
    throw new Error('No readable Vedic chant text was detected in this photo.');
  }

  return {
    title:
      (typeof payload.title === 'string' && payload.title.trim()) ||
      file.name.replace(/\.(jpg|jpeg|png|webp|gif|heic|heif)$/i, '').replace(/[_-]+/g, ' ').trim() ||
      'Photo Vedic Chant',
    script,
    text,
  };
}

export function listDeviceVoices(): SpeechSynthesisVoice[] {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
  try {
    return window.speechSynthesis.getVoices();
  } catch {
    return [];
  }
}

interface CachedStudioClip {
  buffer: AudioBuffer;
  objectUrl: string;
}

class VedicGuruEngine {
  private audioCtx: AudioContext | null = null;
  private activeTimer: number | null = null;
  private activeSource: AudioBufferSourceNode | null = null;
  private activeAudioEl: HTMLAudioElement | null = null;
  private reusableAudioEl: HTMLAudioElement | null = null;
  private abortController: AbortController | null = null;
  private clipCache = new Map<string, CachedStudioClip>();
  private lastFallbackReason = '';
  private studioCooldownUntil = 0;
  private runId = 0;

  private ensureAudioContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.audioCtx || this.audioCtx.state === 'closed') {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return null;
      this.audioCtx = new Ctx();
    }
    return this.audioCtx;
  }

  /**
   * Synchronously unlocks Web Audio & Speech Synthesis inside a user gesture.
   * Ensures playback starts cleanly on mobile browsers, Android WebView, iOS, and iframes.
   */
  public unlock(): void {
    const ctx = this.ensureAudioContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    if (typeof window !== 'undefined' && typeof Audio !== 'undefined' && !this.reusableAudioEl) {
      try {
        const el = new Audio();
        el.preload = 'auto';
        this.reusableAudioEl = el;
      } catch {
        // ignore
      }
    }

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        if (window.speechSynthesis.paused) {
          window.speechSynthesis.resume();
        }
        // Trigger voice list load on Android Chrome
        window.speechSynthesis.getVoices();
      } catch {
        // ignore
      }
    }
  }

  private playSvaraTone(svara: SvaraMark, durationSec = 0.24): void {
    const ctx = this.ensureAudioContext();
    if (!ctx) return;

    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;
    const baseFreq = 261.63; // gentle C4 chime only when user explicitly turns it on
    const freq = baseFreq + SVARA_META[svara].toneHzOffset;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.045, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + durationSec + 0.02);
  }

  private pickDeviceVoice(
    voiceModel: VedicVoiceModel,
    deviceVoiceURI?: string
  ): SpeechSynthesisVoice | null {
    const voices = listDeviceVoices();
    if (!voices.length) return null;

    if (deviceVoiceURI) {
      const explicit = voices.find((v) => v.voiceURI === deviceVoiceURI);
      if (explicit) return explicit;
    }

    const modelMeta =
      VEDIC_VOICE_MODEL_OPTIONS.find((m) => m.id === voiceModel) ?? VEDIC_VOICE_MODEL_OPTIONS[0];
    const targetBcp47 = modelMeta.bcp47.toLowerCase();
    const langPrefix = targetBcp47.split('-')[0];

    if (voiceModel === 'sanskrit') {
      return (
        voices.find((v) => v.lang.toLowerCase().startsWith('sa')) ||
        voices.find((v) => v.lang.toLowerCase() === 'hi-in') ||
        voices.find((v) => v.lang.toLowerCase().startsWith('hi')) ||
        voices.find((v) => v.lang.toLowerCase() === 'en-in') ||
        null
      );
    }

    return (
      voices.find((v) => v.lang.toLowerCase() === targetBcp47) ||
      voices.find((v) => v.lang.toLowerCase().startsWith(langPrefix)) ||
      voices.find((v) => v.lang.toLowerCase() === 'hi-in') ||
      voices.find((v) => v.lang.toLowerCase() === 'en-in') ||
      null
    );
  }

  private cacheStudioClip(cacheKey: string, clip: CachedStudioClip): void {
    if (this.clipCache.has(cacheKey)) {
      this.clipCache.delete(cacheKey);
    } else if (this.clipCache.size >= MAX_TTS_CACHE_ENTRIES) {
      const oldestKey = this.clipCache.keys().next().value;
      if (oldestKey !== undefined) {
        const old = this.clipCache.get(oldestKey);
        if (old?.objectUrl) URL.revokeObjectURL(old.objectUrl);
        this.clipCache.delete(oldestKey);
      }
    }
    this.clipCache.set(cacheKey, clip);
  }

  private getSpokenTextForVoiceModel(text: string, voiceModel: VedicVoiceModel): string {
    const modelMeta =
      VEDIC_VOICE_MODEL_OPTIONS.find((m) => m.id === voiceModel) ?? VEDIC_VOICE_MODEL_OPTIONS[0];
    return convertVedicScript(text, modelMeta.scriptTarget);
  }

  public stop(): void {
    this.runId += 1;
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }
    if (this.activeTimer !== null) {
      window.clearTimeout(this.activeTimer);
      this.activeTimer = null;
    }
    if (this.activeSource) {
      try {
        this.activeSource.onended = null;
        this.activeSource.stop();
        this.activeSource.disconnect();
      } catch {
        // ignore
      }
      this.activeSource = null;
    }
    if (this.activeAudioEl) {
      try {
        this.activeAudioEl.onended = null;
        this.activeAudioEl.onerror = null;
        this.activeAudioEl.pause();
        this.activeAudioEl.currentTime = 0;
      } catch {
        // ignore
      }
      this.activeAudioEl = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
          window.speechSynthesis.cancel();
        }
      } catch {
        // ignore
      }
    }
  }

  public resetFallbackNotice(): void {
    this.lastFallbackReason = '';
  }

  private speakViaDevice(
    spokenText: string,
    options: GuruSpeakOptions,
    myRunId: number
  ): Promise<void> {
    const meta = SVARA_META[options.svara];
    const modelMeta =
      VEDIC_VOICE_MODEL_OPTIONS.find((m) => m.id === options.voiceModel) ??
      VEDIC_VOICE_MODEL_OPTIONS[0];

    const fallbackDurationMs = Math.max(
      750,
      Math.min(
        6000,
        Math.round(
          (spokenText.length * 105 + (options.isCombined ? 420 : 280)) / Math.max(0.5, options.rate)
        )
      )
    );

    const canSpeak =
      typeof window !== 'undefined' &&
      'speechSynthesis' in window &&
      typeof SpeechSynthesisUtterance !== 'undefined' &&
      spokenText.trim().length > 0;

    if (!canSpeak) {
      const msg = 'Speech voice is not available in this browser.';
      if (options.onFallback && msg !== this.lastFallbackReason) {
        this.lastFallbackReason = msg;
        options.onFallback(msg);
      }
      options.onStatusChange?.('fallback', msg);
      return new Promise<void>((resolve) => {
        this.activeTimer = window.setTimeout(() => {
          if (myRunId === this.runId) resolve();
        }, fallbackDurationMs);
      });
    }

    return new Promise<void>((resolve) => {
      const startUtterance = () => {
        if (myRunId !== this.runId) {
          resolve();
          return;
        }

        try {
          if (window.speechSynthesis.paused) {
            window.speechSynthesis.resume();
          }

          const utterance = new SpeechSynthesisUtterance(spokenText);
          utterance.lang = modelMeta.bcp47;
          const voice = this.pickDeviceVoice(options.voiceModel, options.deviceVoiceURI);
          if (voice) utterance.voice = voice;

          // Subtle single-voice pitch modulation for Vedic svara marks
          utterance.pitch = Math.max(0.75, Math.min(1.35, meta.pitchValue));
          utterance.rate = Math.max(0.55, Math.min(1.4, options.rate * meta.rateFactor));
          utterance.volume = 1.0;

          options.onStatusChange?.(
            'playing',
            voice ? `${modelMeta.shortLabel} · ${voice.name}` : `Speaking (${modelMeta.shortLabel})`
          );

          let settled = false;
          const finish = () => {
            if (settled) return;
            settled = true;
            if (this.activeTimer !== null) {
              window.clearTimeout(this.activeTimer);
              this.activeTimer = null;
            }
            // Brief natural breath pause between repetitions
            this.activeTimer = window.setTimeout(() => {
              if (myRunId === this.runId) resolve();
            }, 260);
          };

          utterance.onend = finish;
          utterance.onerror = () => {
            if (!settled) {
              options.onStatusChange?.('fallback', 'Install Telugu/Hindi speech voice in phone settings if silent.');
            }
            finish();
          };

          // Safety timer in case an embedded WebView never fires onend
          this.activeTimer = window.setTimeout(finish, fallbackDurationMs + 3000);
          window.speechSynthesis.speak(utterance);
        } catch {
          this.activeTimer = window.setTimeout(() => {
            if (myRunId === this.runId) resolve();
          }, fallbackDurationMs);
        }
      };

      // Small delay prevents Chrome Android from silently dropping speak() right after cancel()
      this.activeTimer = window.setTimeout(startUtterance, 50);
    });
  }

  private async fetchStudioClip(
    spokenText: string,
    options: GuruSpeakOptions,
    myRunId: number
  ): Promise<CachedStudioClip> {
    const rateBucket =
      options.rate <= 0.78 ? 'slow' : options.rate <= 0.95 ? 'teach' : options.rate <= 1.1 ? 'mid' : 'fast';
    const cacheKey = `${options.voiceModel}|${options.voiceName}|${options.svara}|${rateBucket}|${spokenText}`;
    const cached = this.clipCache.get(cacheKey);
    if (cached) return cached;

    if (Date.now() < this.studioCooldownUntil) {
      throw new Error('Studio Voice is rate-limited right now. Playing with Device Voice instead.');
    }

    const controller = new AbortController();
    this.abortController = controller;
    const timeoutId = window.setTimeout(() => controller.abort(), TTS_FETCH_TIMEOUT_MS);

    let res: Response;
    try {
      res = await fetch('/api/vedic/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          text: spokenText,
          voiceLang: options.voiceModel,
          voiceName: options.voiceName,
          svara: options.svara,
          rate: options.rate,
        }),
      });
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError' && myRunId === this.runId) {
        this.studioCooldownUntil = Date.now() + 20_000;
        throw new Error('Studio Voice timed out — switched to instant Device Voice.');
      }
      throw err;
    } finally {
      window.clearTimeout(timeoutId);
    }

    if (myRunId !== this.runId) {
      throw new DOMException('Cancelled', 'AbortError');
    }

    let payload: { audioBase64?: string; mimeType?: string; error?: string } = {};
    try {
      payload = (await res.json()) as typeof payload;
    } catch {
      payload = {};
    }

    if (res.status === 429) {
      this.studioCooldownUntil = Date.now() + STUDIO_RATE_LIMIT_COOLDOWN_MS;
    }

    if (!res.ok || !payload.audioBase64) {
      throw new Error(payload.error || 'Studio Voice unavailable — switched to Device Voice.');
    }

    const rawBytes = base64ToArrayBuffer(payload.audioBase64);
    const mimeType = payload.mimeType || 'audio/wav';
    const objectUrl = URL.createObjectURL(new Blob([rawBytes], { type: mimeType }));

    const ctx = this.ensureAudioContext();
    if (!ctx) {
      throw new Error('Web Audio is unavailable in this browser.');
    }
    const decoded = await ctx.decodeAudioData(rawBytes.slice(0));
    const clip: CachedStudioClip = { buffer: decoded, objectUrl };
    this.cacheStudioClip(cacheKey, clip);
    return clip;
  }

  private async playBufferViaWebAudio(buffer: AudioBuffer, myRunId: number): Promise<void> {
    const ctx = this.ensureAudioContext();
    if (!ctx) {
      throw new Error('Web Audio is unavailable.');
    }
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    if (myRunId !== this.runId) return;

    return new Promise<void>((resolve, reject) => {
      try {
        const source = ctx.createBufferSource();
        const gain = ctx.createGain();
        gain.gain.value = 1.0;
        source.buffer = buffer;
        source.connect(gain);
        gain.connect(ctx.destination);
        this.activeSource = source;

        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          if (this.activeSource === source) {
            this.activeSource = null;
          }
          // Brief natural breath pause between repetitions
          this.activeTimer = window.setTimeout(() => {
            if (myRunId === this.runId) resolve();
          }, 220);
        };

        source.onended = finish;
        const maxWaitMs = Math.max(800, Math.ceil(buffer.duration * 1000) + 1200);
        this.activeTimer = window.setTimeout(finish, maxWaitMs);
        source.start(0);
      } catch (err) {
        reject(err);
      }
    });
  }

  private playUrlViaHtmlAudio(url: string, myRunId: number): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      if (myRunId !== this.runId) {
        resolve();
        return;
      }
      const el = this.reusableAudioEl ?? new Audio();
      this.reusableAudioEl = el;
      this.activeAudioEl = el;
      el.src = url;
      el.volume = 1.0;

      let settled = false;
      const finish = (err?: unknown) => {
        if (settled) return;
        settled = true;
        if (this.activeAudioEl === el) this.activeAudioEl = null;
        if (err) {
          reject(err);
          return;
        }
        this.activeTimer = window.setTimeout(() => {
          if (myRunId === this.runId) resolve();
        }, 220);
      };

      el.onended = () => finish();
      el.onerror = () => finish(new Error('Could not play Studio Voice audio.'));
      void el.play().catch((err) => finish(err));
    });
  }

  /**
   * Plays ONLY ONE clean voice per Vedic step (no automatic dub/beep tone).
   * - Device Voice: instant, unlimited, offline Telugu/Sanskrit speech (default).
   * - Studio Voice: cloud Gemini TTS with 10s timeout, cached Web Audio replay,
   *   and automatic 60s cooldown fallback to Device Voice when rate-limited (429).
   */
  public async speakStep(options: GuruSpeakOptions): Promise<void> {
    this.stop();
    const myRunId = this.runId;

    // Only play the soft svara pitch cue if the user explicitly enabled it
    if (options.useToneCue) {
      this.playSvaraTone(options.svara, 0.2);
    }

    const spokenText = this.getSpokenTextForVoiceModel(options.text, options.voiceModel);

    if (options.voiceEngine === 'studio' && spokenText.trim().length > 0) {
      options.onStatusChange?.('loading', 'Loading voice…');
      try {
        const clip = await this.fetchStudioClip(spokenText, options, myRunId);
        if (myRunId !== this.runId) return;

        options.onStatusChange?.(
          'playing',
          `Playing ${options.voiceModel === 'sanskrit' ? 'Sanskrit' : 'Telugu'} · ${options.voiceName}`
        );

        try {
          await this.playBufferViaWebAudio(clip.buffer, myRunId);
        } catch {
          if (myRunId !== this.runId) return;
          await this.playUrlViaHtmlAudio(clip.objectUrl, myRunId);
        }
        return;
      } catch (err) {
        if (myRunId !== this.runId) return;
        if ((err as { name?: string })?.name === 'AbortError') return;
        const reason =
          err instanceof Error && err.message
            ? err.message
            : 'Studio Voice unavailable — switched to Device Voice.';
        if (options.onFallback && reason !== this.lastFallbackReason) {
          this.lastFallbackReason = reason;
          options.onFallback(reason);
        }
        options.onStatusChange?.('fallback', 'Switched to Device Voice');
      }
    }

    await this.speakViaDevice(spokenText, options, myRunId);
  }
}

export const vedicGuruEngine = new VedicGuruEngine();
