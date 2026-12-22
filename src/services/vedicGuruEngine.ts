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
}

export interface PhotoOcrResult {
  title: string;
  script: VedicScript;
  text: string;
}

const MAX_PHOTO_BYTES = 8 * 1024 * 1024;
const MAX_TTS_CACHE_ENTRIES = 64;

function base64ToBlob(base64: string, mimeType: string): Blob {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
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

class VedicGuruEngine {
  private audioCtx: AudioContext | null = null;
  private activeTimer: number | null = null;
  private activeAudio: HTMLAudioElement | null = null;
  private abortController: AbortController | null = null;
  private ttsCache = new Map<string, string>();
  private lastFallbackReason = '';
  private runId = 0;

  private ensureAudioContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.audioCtx) {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return null;
      this.audioCtx = new Ctx();
    }
    if (this.audioCtx.state === 'suspended') {
      void this.audioCtx.resume().catch(() => {});
    }
    return this.audioCtx;
  }

  private playSvaraTone(svara: SvaraMark, durationSec = 0.28): void {
    const ctx = this.ensureAudioContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const baseFreq = 220; // warm tanpura Sa (A3)
    const freq = baseFreq + SVARA_META[svara].toneHzOffset;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);

    if (svara === 'dirgha-svarita') {
      osc.frequency.exponentialRampToValueAtTime(freq - 24, now + durationSec);
    } else if (svara === 'svarita') {
      osc.frequency.exponentialRampToValueAtTime(freq - 10, now + durationSec);
    }

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.06, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + durationSec + 0.03);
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

  private cacheTtsUrl(cacheKey: string, objectUrl: string): void {
    if (this.ttsCache.has(cacheKey)) {
      this.ttsCache.delete(cacheKey);
    } else if (this.ttsCache.size >= MAX_TTS_CACHE_ENTRIES) {
      const oldestKey = this.ttsCache.keys().next().value;
      if (oldestKey !== undefined) {
        const oldUrl = this.ttsCache.get(oldestKey);
        if (oldUrl) URL.revokeObjectURL(oldUrl);
        this.ttsCache.delete(oldestKey);
      }
    }
    this.ttsCache.set(cacheKey, objectUrl);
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
    if (this.activeAudio) {
      try {
        this.activeAudio.pause();
        this.activeAudio.currentTime = 0;
        this.activeAudio.src = '';
      } catch {
        // ignore
      }
      this.activeAudio = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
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
      700,
      Math.min(
        4800,
        Math.round(
          (spokenText.length * 95 + (options.isCombined ? 380 : 280)) / Math.max(0.5, options.rate)
        )
      )
    );

    return new Promise<void>((resolve) => {
      const done = () => {
        if (this.activeTimer !== null) {
          window.clearTimeout(this.activeTimer);
          this.activeTimer = null;
        }
        resolve();
      };

      const canSpeak =
        typeof window !== 'undefined' &&
        'speechSynthesis' in window &&
        typeof SpeechSynthesisUtterance !== 'undefined' &&
        spokenText.trim().length > 0;

      if (!canSpeak) {
        this.activeTimer = window.setTimeout(() => {
          if (myRunId === this.runId) done();
        }, fallbackDurationMs);
        return;
      }

      try {
        const utterance = new SpeechSynthesisUtterance(spokenText);
        utterance.lang = modelMeta.bcp47;
        const voice = this.pickDeviceVoice(options.voiceModel, options.deviceVoiceURI);
        if (voice) utterance.voice = voice;

        // Subtle pitch modulation matching Vedic svara annotation
        utterance.pitch = Math.max(0.65, Math.min(1.5, meta.pitchValue));
        utterance.rate = Math.max(0.5, Math.min(1.5, options.rate * meta.rateFactor));

        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          if (this.activeTimer !== null) {
            window.clearTimeout(this.activeTimer);
            this.activeTimer = null;
          }
          // Brief breath pause between repetitions
          this.activeTimer = window.setTimeout(() => {
            if (myRunId === this.runId) resolve();
          }, 220);
        };

        utterance.onend = finish;
        utterance.onerror = finish;

        // Safety timeout in case a mobile WebView never fires onend
        this.activeTimer = window.setTimeout(finish, fallbackDurationMs + 2200);
        window.speechSynthesis.speak(utterance);
      } catch {
        this.activeTimer = window.setTimeout(() => {
          if (myRunId === this.runId) done();
        }, fallbackDurationMs);
      }
    });
  }

  private async fetchStudioAudioUrl(
    spokenText: string,
    options: GuruSpeakOptions,
    myRunId: number
  ): Promise<string> {
    const rateBucket = options.rate <= 0.78 ? 'slow' : options.rate <= 0.95 ? 'teach' : options.rate <= 1.1 ? 'mid' : 'fast';
    const cacheKey = `${options.voiceModel}|${options.voiceName}|${options.svara}|${rateBucket}|${spokenText}`;
    const cached = this.ttsCache.get(cacheKey);
    if (cached) return cached;

    const controller = new AbortController();
    this.abortController = controller;

    const res = await fetch('/api/vedic/tts', {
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

    if (myRunId !== this.runId) {
      throw new DOMException('Cancelled', 'AbortError');
    }

    let payload: { audioBase64?: string; mimeType?: string; error?: string } = {};
    try {
      payload = (await res.json()) as typeof payload;
    } catch {
      payload = {};
    }

    if (!res.ok || !payload.audioBase64) {
      throw new Error(payload.error || 'Studio Voice unavailable.');
    }

    const blob = base64ToBlob(payload.audioBase64, payload.mimeType || 'audio/wav');
    const url = URL.createObjectURL(blob);
    this.cacheTtsUrl(cacheKey, url);
    return url;
  }

  private playAudioUrl(url: string, myRunId: number): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      if (myRunId !== this.runId) {
        resolve();
        return;
      }

      const audio = new Audio(url);
      this.activeAudio = audio;

      let settled = false;
      const finish = (err?: unknown) => {
        if (settled) return;
        settled = true;
        if (this.activeAudio === audio) {
          this.activeAudio = null;
        }
        if (err) {
          reject(err);
          return;
        }
        this.activeTimer = window.setTimeout(() => {
          if (myRunId === this.runId) resolve();
        }, 180);
      };

      audio.onended = () => finish();
      audio.onerror = () => finish(new Error('Could not play Studio Voice audio.'));

      void audio.play().catch((err) => finish(err));
    });
  }

  /**
   * Speaks one Vedic step in Telugu or Sanskrit pronunciation.
   * Uses cached Studio Voice (server-side Gemini TTS) when selected so
   * 5×–1008× repetitions replay instantaneously from memory, and falls
   * back gracefully to offline Device Voice + svara pitch cue on error.
   */
  public async speakStep(options: GuruSpeakOptions): Promise<void> {
    this.stop();
    const myRunId = this.runId;

    if (options.useToneCue) {
      this.playSvaraTone(options.svara, options.svara === 'dirgha-svarita' ? 0.34 : 0.22);
    }

    const spokenText = this.getSpokenTextForVoiceModel(options.text, options.voiceModel);

    if (options.voiceEngine === 'studio' && spokenText.trim().length > 0) {
      try {
        const url = await this.fetchStudioAudioUrl(spokenText, options, myRunId);
        if (myRunId !== this.runId) return;
        await this.playAudioUrl(url, myRunId);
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
      }
    }

    await this.speakViaDevice(spokenText, options, myRunId);
  }
}

export const vedicGuruEngine = new VedicGuruEngine();
