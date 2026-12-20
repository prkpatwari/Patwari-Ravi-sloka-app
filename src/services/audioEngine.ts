import type { DroneKey, SoundSettings } from '../types/sloka';
import { clampNumber, DRONE_FREQUENCIES, EQ_BANDS } from '../utils/audioUtils';

/**
 * Single safe Web Audio API graph:
 * HTMLAudioElement -> MediaElementAudioSourceNode -> 5-band BiquadFilterNode EQ
 * -> StereoPannerNode -> Mono/Stereo Router -> GainNode (Master Volume/Boost + Fade)
 * -> DynamicsCompressorNode (Soft Limiter) -> AnalyserNode -> AudioContext.destination
 */
class SlokaAudioEngine {
  private audioEl: HTMLAudioElement;
  private ctx: AudioContext | null = null;
  private sourceNode: MediaElementAudioSourceNode | null = null;
  private eqFilters: BiquadFilterNode[] = [];
  private panner: StereoPannerNode | null = null;
  private stereoPassGain: GainNode | null = null;
  private monoPassGain: GainNode | null = null;
  private masterGain: GainNode | null = null;
  private fadeGain: GainNode | null = null;
  private limiter: DynamicsCompressorNode | null = null;
  private analyser: AnalyserNode | null = null;

  private currentUrl: string | null = null;
  private currentAudioId: string | null = null;
  private graphReady = false;
  private fadeTimer: number | null = null;
  private currentFadeSec = 0.5;

  // Tanpura drone
  private droneMasterGain: GainNode | null = null;
  private droneOscs: OscillatorNode[] = [];
  private droneLfo: OscillatorNode | null = null;
  private activeDroneKey: DroneKey = 'off';

  constructor() {
    this.audioEl = new Audio();
    this.audioEl.preload = 'auto';
    this.audioEl.crossOrigin = 'anonymous';
    (this.audioEl as HTMLAudioElement & { playsInline?: boolean }).playsInline = true;
    this.audioEl.setAttribute('playsinline', '');
    this.audioEl.setAttribute('webkit-playsinline', '');
    this.setPreservesPitch(true);
  }

  public get element(): HTMLAudioElement {
    return this.audioEl;
  }

  public get loadedAudioId(): string | null {
    return this.currentAudioId;
  }

  private setPreservesPitch(enabled: boolean): void {
    const el = this.audioEl as HTMLAudioElement & {
      preservesPitch?: boolean;
      mozPreservesPitch?: boolean;
      webkitPreservesPitch?: boolean;
    };
    if ('preservesPitch' in el) el.preservesPitch = enabled;
    if ('mozPreservesPitch' in el) el.mozPreservesPitch = enabled;
    if ('webkitPreservesPitch' in el) el.webkitPreservesPitch = enabled;
  }

  public ensureGraph(): void {
    if (this.graphReady) {
      if (this.ctx?.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
      return;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      this.ctx = new AudioCtx();
      this.sourceNode = this.ctx.createMediaElementSource(this.audioEl);

      // 5-Band Graphic EQ
      this.eqFilters = EQ_BANDS.map((band, index) => {
        const filter = this.ctx!.createBiquadFilter();
        filter.type =
          index === 0 ? 'lowshelf' : index === EQ_BANDS.length - 1 ? 'highshelf' : 'peaking';
        filter.frequency.value = band.freq;
        filter.Q.value = 1.0;
        filter.gain.value = 0;
        return filter;
      });

      // Stereo Balance
      this.panner = this.ctx.createStereoPanner();
      this.panner.pan.value = 0;

      // Stereo / Mono Router (ChannelSplitter -> equal sum -> ChannelMerger)
      this.stereoPassGain = this.ctx.createGain();
      this.stereoPassGain.gain.value = 1;

      this.monoPassGain = this.ctx.createGain();
      this.monoPassGain.gain.value = 0;

      const splitter = this.ctx.createChannelSplitter(2);
      const merger = this.ctx.createChannelMerger(2);
      const monoSum = this.ctx.createGain();
      monoSum.gain.value = 0.5;

      // Master Volume / Boost (0 to 1.5) & Fade envelope
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.9;

      this.fadeGain = this.ctx.createGain();
      this.fadeGain.gain.value = 1;

      // Soft Limiter / Loudness Normalizer
      this.limiter = this.ctx.createDynamicsCompressor();
      this.limiter.threshold.value = -14;
      this.limiter.knee.value = 18;
      this.limiter.ratio.value = 6;
      this.limiter.attack.value = 0.008;
      this.limiter.release.value = 0.16;

      // Spectrum Analyser
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 128;
      this.analyser.smoothingTimeConstant = 0.82;

      // Wire signal chain
      let node: AudioNode = this.sourceNode;
      for (const filter of this.eqFilters) {
        node.connect(filter);
        node = filter;
      }
      node.connect(this.panner);

      // Stereo branch
      this.panner.connect(this.stereoPassGain);
      this.stereoPassGain.connect(this.masterGain);

      // Mono branch
      this.panner.connect(splitter);
      splitter.connect(monoSum, 0);
      splitter.connect(monoSum, 1);
      monoSum.connect(merger, 0, 0);
      monoSum.connect(merger, 0, 1);
      merger.connect(this.monoPassGain);
      this.monoPassGain.connect(this.masterGain);

      this.masterGain.connect(this.fadeGain);
      this.fadeGain.connect(this.limiter);
      this.limiter.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);

      this.graphReady = true;
    } catch {
      this.graphReady = false;
    }
  }

  public loadBlob(audioId: string, blob: Blob, initialSeekSec = 0): void {
    if (this.currentAudioId === audioId && this.currentUrl) return;
    this.unload();
    const url = URL.createObjectURL(blob);
    this.currentUrl = url;
    this.currentAudioId = audioId;
    this.audioEl.src = url;
    this.audioEl.load();

    if (initialSeekSec > 0) {
      const onMeta = () => {
        if (Number.isFinite(this.audioEl.duration) && initialSeekSec < this.audioEl.duration - 1) {
          this.audioEl.currentTime = initialSeekSec;
        }
        this.audioEl.removeEventListener('loadedmetadata', onMeta);
      };
      this.audioEl.addEventListener('loadedmetadata', onMeta);
    }
  }

  public unload(): void {
    if (this.fadeTimer) {
      window.clearTimeout(this.fadeTimer);
      this.fadeTimer = null;
    }
    this.audioEl.pause();
    this.audioEl.removeAttribute('src');
    this.audioEl.load();
    if (this.currentUrl) {
      URL.revokeObjectURL(this.currentUrl);
      this.currentUrl = null;
    }
    this.currentAudioId = null;
  }

  public async play(): Promise<void> {
    if (this.fadeTimer) {
      window.clearTimeout(this.fadeTimer);
      this.fadeTimer = null;
    }

    this.ensureGraph();
    if (this.ctx?.state === 'suspended') {
      await this.ctx.resume().catch(() => {});
    }

    if (this.graphReady && this.ctx && this.fadeGain) {
      const now = this.ctx.currentTime;
      this.fadeGain.gain.cancelScheduledValues(now);
      if (this.currentFadeSec > 0) {
        this.fadeGain.gain.setValueAtTime(0.001, now);
        this.fadeGain.gain.linearRampToValueAtTime(1, now + this.currentFadeSec);
      } else {
        this.fadeGain.gain.setValueAtTime(1, now);
      }
    }

    await this.audioEl.play();
  }

  public pause(): void {
    if (this.fadeTimer) {
      window.clearTimeout(this.fadeTimer);
      this.fadeTimer = null;
    }

    if (this.graphReady && this.ctx && this.fadeGain && !this.audioEl.paused && this.currentFadeSec > 0) {
      const now = this.ctx.currentTime;
      this.fadeGain.gain.cancelScheduledValues(now);
      this.fadeGain.gain.setValueAtTime(this.fadeGain.gain.value, now);
      this.fadeGain.gain.linearRampToValueAtTime(0.001, now + this.currentFadeSec);
      this.fadeTimer = window.setTimeout(() => {
        this.audioEl.pause();
        if (this.fadeGain && this.ctx) {
          this.fadeGain.gain.setValueAtTime(1, this.ctx.currentTime);
        }
        this.fadeTimer = null;
      }, this.currentFadeSec * 1000);
      return;
    }

    this.audioEl.pause();
  }

  public ensureResumed(): void {
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
  }

  public stopImmediately(): void {
    if (this.fadeTimer) {
      window.clearTimeout(this.fadeTimer);
      this.fadeTimer = null;
    }
    if (this.fadeGain && this.ctx) {
      try {
        this.fadeGain.gain.cancelScheduledValues(this.ctx.currentTime);
        this.fadeGain.gain.setValueAtTime(1, this.ctx.currentTime);
      } catch {
        // ignore
      }
    }
    this.audioEl.pause();
    this.stopDrone();
  }

  public seek(timeSec: number): void {
    const dur = Number.isFinite(this.audioEl.duration) ? this.audioEl.duration : 0;
    this.audioEl.currentTime = dur > 0 ? clampNumber(timeSec, 0, dur) : Math.max(0, timeSec);
  }

  public applySettings(settings: SoundSettings): void {
    this.currentFadeSec = settings.fadeSec;
    this.audioEl.playbackRate = clampNumber(settings.playbackRate, 0.5, 2.0);
    this.setPreservesPitch(true);

    const effectiveVolume = settings.muted ? 0 : clampNumber(settings.volume, 0, 1.5);

    if (this.graphReady && this.ctx) {
      const now = this.ctx.currentTime;
      this.audioEl.volume = 1;
      this.masterGain?.gain.setTargetAtTime(effectiveVolume, now, 0.03);
      this.panner?.pan.setTargetAtTime(clampNumber(settings.balance, -1, 1), now, 0.03);

      // Mono toggle via wet/dry gains
      this.stereoPassGain?.gain.setTargetAtTime(settings.mono ? 0 : 1, now, 0.03);
      this.monoPassGain?.gain.setTargetAtTime(settings.mono ? 1 : 0, now, 0.03);

      // 5-band EQ
      this.eqFilters.forEach((filter, idx) => {
        filter.gain.setTargetAtTime(clampNumber(settings.eqGains[idx] ?? 0, -12, 12), now, 0.04);
      });

      // Soft Limiter / Loudness Normalizer
      if (this.limiter) {
        this.limiter.threshold.setTargetAtTime(settings.normalizer ? -16 : 0, now, 0.05);
        this.limiter.ratio.setTargetAtTime(settings.normalizer ? 6 : 1, now, 0.05);
      }
    } else {
      this.audioEl.volume = clampNumber(effectiveVolume, 0, 1);
    }

    this.updateDrone(settings.droneKey, settings.droneVolume, settings.muted);
  }

  public getFrequencyData(target: Uint8Array<ArrayBuffer>): boolean {
    if (!this.analyser || !this.graphReady) return false;
    this.analyser.getByteFrequencyData(target);
    return true;
  }

  public playCompletionBell(): void {
    this.ensureGraph();
    if (!this.ctx) return;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }

    const now = this.ctx.currentTime;
    const freqs = [528, 1056, 1584];
    const amps = [0.16, 0.06, 0.03];

    freqs.forEach((f, i) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = f;
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(amps[i], now + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 2.4 - i * 0.4);
      osc.connect(g);
      g.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 2.5);
    });
  }

  public updateDrone(key: DroneKey, volume: number, muted: boolean): void {
    if (key === 'off') {
      this.stopDrone();
      return;
    }

    this.ensureGraph();
    if (!this.ctx) return;

    const targetGain = muted ? 0 : clampNumber(volume, 0, 0.6) * 0.25;
    if (this.activeDroneKey === key && this.droneMasterGain) {
      this.droneMasterGain.gain.setTargetAtTime(targetGain, this.ctx.currentTime, 0.12);
      return;
    }

    this.stopDrone();
    const root = DRONE_FREQUENCIES[key];
    if (!root) return;

    const now = this.ctx.currentTime;
    const master = this.ctx.createGain();
    master.gain.setValueAtTime(0.0001, now);
    master.gain.linearRampToValueAtTime(targetGain, now + 0.35);

    const lowpass = this.ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = 1050;
    master.connect(lowpass);
    lowpass.connect(this.ctx.destination);

    const lfo = this.ctx.createOscillator();
    const lfoDepth = this.ctx.createGain();
    lfo.frequency.value = 0.2;
    lfoDepth.gain.value = 0.15;
    lfo.connect(lfoDepth);
    lfoDepth.connect(lowpass.frequency);
    lfo.start();

    const ratios = [
      { mult: 0.5, type: 'sine' as OscillatorType, gain: 0.35 },
      { mult: 1.0, type: 'triangle' as OscillatorType, gain: 0.3 },
      { mult: 1.5, type: 'sine' as OscillatorType, gain: 0.22 },
      { mult: 2.0, type: 'sine' as OscillatorType, gain: 0.12 },
    ];

    const oscs: OscillatorNode[] = [];
    for (const r of ratios) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = r.type;
      osc.frequency.value = root * r.mult;
      g.gain.value = r.gain;
      osc.connect(g);
      g.connect(master);
      osc.start();
      oscs.push(osc);
    }

    this.droneMasterGain = master;
    this.droneOscs = oscs;
    this.droneLfo = lfo;
    this.activeDroneKey = key;
  }

  public stopDrone(): void {
    const oscs = this.droneOscs;
    const lfo = this.droneLfo;
    const gain = this.droneMasterGain;
    this.droneOscs = [];
    this.droneLfo = null;
    this.droneMasterGain = null;
    this.activeDroneKey = 'off';

    if (gain && this.ctx) {
      try {
        gain.gain.cancelScheduledValues(this.ctx.currentTime);
        gain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.05);
      } catch {
        // ignore
      }
    }

    window.setTimeout(() => {
      oscs.forEach((o) => {
        try {
          o.stop();
          o.disconnect();
        } catch {
          // ignore
        }
      });
      if (lfo) {
        try {
          lfo.stop();
          lfo.disconnect();
        } catch {
          // ignore
        }
      }
      if (gain) {
        try {
          gain.disconnect();
        } catch {
          // ignore
        }
      }
    }, 180);
  }
}

export const audioEngine = new SlokaAudioEngine();
