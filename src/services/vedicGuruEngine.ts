import { SVARA_META, type GuruVoiceId, type SvaraType } from '../utils/vedicUtils';

export interface SpeakOptions {
  text: string;
  language: 'te-IN' | 'hi-IN' | 'sa-IN';
  voice: GuruVoiceId;
  rate: number;
  svara: SvaraType;
  playSvaraCue: boolean;
  engineMode: 'gemini' | 'browser';
  browserVoiceURI?: string;
  style?: string;
  pronunciationTag?: string;
  allowFallbackToDevice?: boolean;
  onStatus?: (status: 'loading' | 'speaking' | 'idle', detail?: string) => void;
}

class VedicGuruEngine {
  private audio: HTMLAudioElement | null = null;
  private audioCtx: AudioContext | null = null;
  private abortController: AbortController | null = null;
  private playToken = 0;
  private wavUrlCache = new Map<string, string>();
  private delayTimer: number | null = null;

  private getAudioElement(): HTMLAudioElement {
    if (!this.audio) {
      this.audio = new Audio();
      this.audio.preload = 'auto';
      this.audio.setAttribute('playsinline', 'true');
    }
    return this.audio;
  }

  private getAudioContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.audioCtx) {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (Ctx) this.audioCtx = new Ctx();
    }
    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      void this.audioCtx.resume().catch(() => {});
    }
    return this.audioCtx;
  }

  public stopAll(): void {
    this.playToken += 1;

    if (this.delayTimer !== null) {
      window.clearTimeout(this.delayTimer);
      this.delayTimer = null;
    }

    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }

    if (this.audio) {
      this.audio.onended = null;
      this.audio.onerror = null;
      this.audio.pause();
      try {
        this.audio.currentTime = 0;
      } catch {
        // ignore
      }
      this.audio.removeAttribute('src');
      this.audio.load();
    }

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
  }

  public dispose(): void {
    this.stopAll();
    this.wavUrlCache.forEach((url) => URL.revokeObjectURL(url));
    this.wavUrlCache.clear();
  }

  private async playGentleSvaraCue(svara: SvaraType, token: number): Promise<void> {
    const ctx = this.getAudioContext();
    if (!ctx) return;
    if (token !== this.playToken) return;

    const freq = SVARA_META[svara]?.freqHz ?? 261.63;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.06, now + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.18);

    await new Promise<void>((resolve) => {
      this.delayTimer = window.setTimeout(() => {
        this.delayTimer = null;
        resolve();
      }, 190);
    });
  }

  private async fetchGeminiWavUrl(
    options: SpeakOptions,
    signal: AbortSignal
  ): Promise<string> {
    const apiLang = options.language === 'sa-IN' ? 'hi-IN' : options.language;
    const style =
      options.style ||
      'Calm, reverent, clear single-voice Vedic guru chanting cadence with crisp pronunciation';
    const cacheKey = `${options.voice}::${apiLang}::${options.pronunciationTag || 'default'}::${options.text}`;
    const cached = this.wavUrlCache.get(cacheKey);
    if (cached) return cached;

    const res = await fetch('/api/vedic/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: options.text,
        voice: options.voice,
        language: apiLang,
        style,
      }),
      signal,
    });

    if (!res.ok) {
      let msg = `Voice service unavailable (${res.status})`;
      try {
        const json = (await res.json()) as { error?: string };
        if (json?.error) msg = json.error;
      } catch {
        // ignore
      }
      throw new Error(msg);
    }

    const blob = await res.blob();
    if (!blob || blob.size === 0) {
      throw new Error('Voice service returned empty audio.');
    }

    const objectUrl = URL.createObjectURL(blob);
    if (this.wavUrlCache.size >= 60) {
      const oldestKey = this.wavUrlCache.keys().next().value;
      if (oldestKey) {
        const oldUrl = this.wavUrlCache.get(oldestKey);
        if (oldUrl) URL.revokeObjectURL(oldUrl);
        this.wavUrlCache.delete(oldestKey);
      }
    }
    this.wavUrlCache.set(cacheKey, objectUrl);
    return objectUrl;
  }

  private playAudioUrl(
    url: string,
    rate: number,
    token: number
  ): Promise<'completed' | 'cancelled'> {
    return new Promise((resolve, reject) => {
      if (token !== this.playToken) {
        resolve('cancelled');
        return;
      }
      const el = this.getAudioElement();
      el.onended = () => {
        el.onended = null;
        el.onerror = null;
        resolve(token === this.playToken ? 'completed' : 'cancelled');
      };
      el.onerror = () => {
        el.onended = null;
        el.onerror = null;
        if (token !== this.playToken) {
          resolve('cancelled');
        } else {
          reject(new Error('Could not play generated chanting audio.'));
        }
      };
      el.src = url;
      el.playbackRate = Math.min(2, Math.max(0.5, rate || 1));
      void el.play().catch((err) => {
        if (token !== this.playToken) {
          resolve('cancelled');
        } else {
          reject(err instanceof Error ? err : new Error('Playback blocked. Tap Play Guru again.'));
        }
      });
    });
  }

  private speakWithBrowserVoice(
    options: SpeakOptions,
    token: number
  ): Promise<'completed' | 'cancelled'> {
    return new Promise((resolve, reject) => {
      if (token !== this.playToken) {
        resolve('cancelled');
        return;
      }
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        reject(new Error('Device speech synthesis is not supported in this browser.'));
        return;
      }
      window.speechSynthesis.cancel();

      const utterance = new SpeechSynthesisUtterance(options.text);
      const voices = window.speechSynthesis.getVoices();
      const chosen =
        (options.browserVoiceURI &&
          voices.find((v) => v.voiceURI === options.browserVoiceURI || v.name === options.browserVoiceURI)) ||
        voices.find((v) => v.lang.toLowerCase() === options.language.toLowerCase()) ||
        voices.find((v) => v.lang.toLowerCase().startsWith(options.language.slice(0, 2).toLowerCase())) ||
        (options.language === 'sa-IN'
          ? voices.find((v) => v.lang.toLowerCase().startsWith('hi'))
          : null) ||
        voices.find((v) => v.lang.toLowerCase().includes('-in')) ||
        voices.find((v) => v.lang.toLowerCase().includes('in')) ||
        null;

      if (chosen) {
        utterance.voice = chosen;
        utterance.lang = chosen.lang;
      } else {
        utterance.lang = options.language;
      }

      utterance.rate = Math.min(1.6, Math.max(0.55, options.rate || 0.92));
      utterance.pitch =
        options.svara === 'dirgha_svarita'
          ? 1.1
          : options.svara === 'svarita'
          ? 1.05
          : options.svara === 'anudatta'
          ? 0.92
          : 1.0;

      utterance.onend = () => resolve(token === this.playToken ? 'completed' : 'cancelled');
      utterance.onerror = (ev) => {
        if (token !== this.playToken || ev.error === 'canceled' || ev.error === 'interrupted') {
          resolve('cancelled');
        } else {
          reject(new Error(`Browser voice error: ${ev.error}`));
        }
      };

      window.speechSynthesis.speak(utterance);
    });
  }

  public async speakSingleStep(options: SpeakOptions): Promise<'completed' | 'cancelled'> {
    this.stopAll();
    const token = this.playToken;

    if (!options.text.trim()) {
      return 'completed';
    }

    if (options.playSvaraCue) {
      await this.playGentleSvaraCue(options.svara, token);
      if (token !== this.playToken) return 'cancelled';
    }

    if (options.engineMode === 'gemini') {
      options.onStatus?.('loading', 'Loading voice...');
      const controller = new AbortController();
      this.abortController = controller;
      try {
        const url = await this.fetchGeminiWavUrl(options, controller.signal);
        if (token !== this.playToken) return 'cancelled';
        this.abortController = null;
        options.onStatus?.('speaking', options.voice);
        return await this.playAudioUrl(url, options.rate, token);
      } catch (err) {
        if (token !== this.playToken) return 'cancelled';
        this.abortController = null;
        if (options.allowFallbackToDevice === false) {
          throw err instanceof Error ? err : new Error('Studio Voice unavailable.');
        }
        options.onStatus?.('speaking', 'Using device voice');
        return await this.speakWithBrowserVoice(options, token);
      }
    }

    options.onStatus?.('speaking', 'Device voice');
    return await this.speakWithBrowserVoice(options, token);
  }
}

export const vedicGuruEngine = new VedicGuruEngine();
