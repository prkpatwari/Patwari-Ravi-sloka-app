import { useEffect, useRef } from 'react';
import { RotateCcw, Volume2, VolumeX } from 'lucide-react';
import type { DroneKey, EqPresetKey, FadeDurationSec, SoundSettings } from '../types/sloka';
import {
  DRONE_KEYS,
  EQ_BANDS,
  EQ_PRESETS,
  FADE_OPTIONS,
} from '../utils/audioUtils';
import { audioEngine } from '../services/audioEngine';

interface SoundStudioViewProps {
  soundSettings: SoundSettings;
  isPlaying: boolean;
  activeTitle: string | null;
  darkMode: boolean;
  onUpdateSettings: (patch: Partial<SoundSettings>) => void;
  onApplyPreset: (preset: EqPresetKey) => void;
  onUpdateEqBand: (index: number, gainDb: number) => void;
  onResetEq: () => void;
}

const PRESET_KEYS = Object.keys(EQ_PRESETS) as EqPresetKey[];

export function SoundStudioView({
  soundSettings,
  isPlaying,
  activeTitle,
  darkMode,
  onUpdateSettings,
  onApplyPreset,
  onUpdateEqBand,
  onResetEq,
}: SoundStudioViewProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const buffer = new Uint8Array(new ArrayBuffer(64));
    let rafId = 0;
    const activeColor = darkMode ? '#E08A3C' : '#B45309';
    const idleColor = darkMode ? '#493F36' : '#D2C5B2';

    const render = () => {
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      const hasSignal = isPlaying && audioEngine.getFrequencyData(buffer);
      const count = 32;
      const gap = 6;
      const barW = (w - gap * (count - 1)) / count;

      for (let i = 0; i < count; i++) {
        const raw = hasSignal ? buffer[i] / 255 : 0.1 + 0.05 * Math.sin(i * 0.48);
        const barH = Math.max(4, raw * (h - 8));
        ctx.fillStyle = hasSignal ? activeColor : idleColor;
        ctx.beginPath();
        ctx.roundRect(i * (barW + gap), h - barH, barW, barH, 3);
        ctx.fill();
      }

      if (isPlaying) {
        rafId = window.requestAnimationFrame(render);
      }
    };

    render();
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [isPlaying, darkMode]);

  const balanceText =
    Math.abs(soundSettings.balance) < 0.03
      ? 'Center'
      : soundSettings.balance < 0
      ? `L ${Math.round(Math.abs(soundSettings.balance) * 100)}%`
      : `R ${Math.round(soundSettings.balance * 100)}%`;

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left: 5-Band EQ & Spectrum */}
        <section
          aria-label="5-band graphic equalizer"
          className="rounded-2xl border border-line bg-surface p-5 lg:col-span-7"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-semibold text-ink">
                5-Band Equalizer
              </h2>
              <p className="text-xs text-muted">
                {activeTitle ? `Live shaping: ${activeTitle}` : 'Adjust frequencies for chanting clarity'}
              </p>
            </div>
            <button
              type="button"
              onClick={onResetEq}
              className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-ink hover:bg-subtle"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Reset EQ
            </button>
          </div>

          <div className="mt-4 rounded-xl bg-subtle px-4 py-3">
            <canvas
              ref={canvasRef}
              width={640}
              height={84}
              data-testid="studio-spectrum-canvas"
              aria-label={isPlaying ? 'Live frequency spectrum' : 'Audio spectrum idle'}
              className="h-20 w-full"
            />
          </div>

          {/* One-tap Sound Presets */}
          <div role="group" aria-label="Sound presets" className="mt-4 flex flex-wrap gap-1.5">
            {PRESET_KEYS.map((key) => {
              const preset = EQ_PRESETS[key];
              const active = soundSettings.eqPreset === key;
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onApplyPreset(key)}
                  title={preset.description}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                    active
                      ? 'bg-saffron text-white'
                      : 'border border-line bg-surface text-muted hover:text-ink'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>

          {/* 5 Vertical EQ Bands */}
          <div className="mt-5 grid grid-cols-5 gap-2 border-t border-line pt-5">
            {EQ_BANDS.map((band, idx) => {
              const val = soundSettings.eqGains[idx];
              return (
                <div key={band.freq} className="flex flex-col items-center gap-2">
                  <span className="font-mono-tabular text-xs font-semibold text-ink">
                    {val > 0 ? `+${val}` : val} dB
                  </span>
                  <input
                    type="range"
                    min={-12}
                    max={12}
                    step={0.5}
                    value={val}
                    onChange={(e) => onUpdateEqBand(idx, Number(e.target.value))}
                    aria-label={`${band.label} ${band.name}`}
                    className="eq-slider"
                  />
                  <div className="text-center">
                    <p className="font-mono-tabular text-[11px] font-medium text-ink">
                      {band.label}
                    </p>
                    <p className="hidden text-[10px] text-muted sm:block">
                      {band.name}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Right: Volume Boost, Limiter, Balance, Mono, Fade & Tanpura */}
        <div className="space-y-5 lg:col-span-5">
          <section className="rounded-2xl border border-line bg-surface p-5">
            <h2 className="font-display text-lg font-semibold text-ink">
              Output & Clarity Controls
            </h2>

            {/* Master Volume 0–150% */}
            <div className="mt-3 space-y-1.5">
              <div className="flex items-center justify-between">
                <label htmlFor="studio-volume-slider" className="text-xs font-medium text-muted">
                  Master Volume (up to 150% boost)
                </label>
                <span className="font-mono-tabular text-xs font-semibold text-ink">
                  {soundSettings.muted ? 'Muted' : `${Math.round(soundSettings.volume * 100)}%`}
                </span>
              </div>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => onUpdateSettings({ muted: !soundSettings.muted })}
                  aria-label={soundSettings.muted ? 'Unmute audio' : 'Mute audio'}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line text-ink hover:bg-subtle"
                >
                  {soundSettings.muted ? (
                    <VolumeX className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Volume2 className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
                <input
                  id="studio-volume-slider"
                  type="range"
                  min={0}
                  max={1.5}
                  step={0.01}
                  value={soundSettings.muted ? 0 : soundSettings.volume}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    onUpdateSettings({ volume: v, muted: v === 0 });
                  }}
                  className="studio-slider flex-1"
                />
              </div>
            </div>

            {/* Stereo Balance */}
            <div className="mt-4 space-y-1.5">
              <div className="flex items-center justify-between">
                <label htmlFor="studio-balance-slider" className="text-xs font-medium text-muted">
                  Stereo Balance
                </label>
                <span className="font-mono-tabular text-xs font-medium text-ink">
                  {balanceText}
                </span>
              </div>
              <input
                id="studio-balance-slider"
                type="range"
                min={-1}
                max={1}
                step={0.05}
                value={soundSettings.balance}
                onChange={(e) => onUpdateSettings({ balance: Number(e.target.value) })}
                className="studio-slider w-full"
              />
              <div className="flex justify-between text-[11px] text-muted">
                <span>Left</span>
                <button type="button" onClick={() => onUpdateSettings({ balance: 0 })} className="hover:text-ink">
                  Center
                </button>
                <span>Right</span>
              </div>
            </div>

            {/* Soft Fade In / Out */}
            <div className="mt-4 flex items-center justify-between gap-3">
              <span className="text-xs font-medium text-muted">Soft Fade In / Out</span>
              <div className="inline-flex rounded-lg bg-subtle p-0.5">
                {FADE_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={soundSettings.fadeSec === opt.value}
                    onClick={() => onUpdateSettings({ fadeSec: opt.value as FadeDurationSec })}
                    className={`font-mono-tabular rounded-md px-2 py-1 text-xs font-medium ${
                      soundSettings.fadeSec === opt.value
                        ? 'bg-saffron text-white'
                        : 'text-muted hover:text-ink'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Toggles */}
            <div className="mt-4 space-y-2.5 border-t border-line pt-4">
              <label className="flex cursor-pointer items-center justify-between gap-4">
                <div>
                  <span className="block text-sm font-medium text-ink">
                    Soft Limiter / Normalizer
                  </span>
                  <span className="block text-xs text-muted">
                    Reduces clipping when boosting quiet voice recordings
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={soundSettings.normalizer}
                  onChange={(e) => onUpdateSettings({ normalizer: e.target.checked })}
                  className="h-4 w-4 accent-[var(--accent-saffron)]"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between gap-4">
                <div>
                  <span className="block text-sm font-medium text-ink">
                    Mono Audio
                  </span>
                  <span className="block text-xs text-muted">
                    Combines L+R channels for single-earbud listening
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={soundSettings.mono}
                  onChange={(e) => onUpdateSettings({ mono: e.target.checked })}
                  className="h-4 w-4 accent-[var(--accent-saffron)]"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between gap-4">
                <div>
                  <span className="block text-sm font-medium text-ink">
                    Bell Chime on Japa Complete
                  </span>
                  <span className="block text-xs text-muted">
                    Gentle bell tone when repeat count finishes
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={soundSettings.bellOnComplete}
                  onChange={(e) => onUpdateSettings({ bellOnComplete: e.target.checked })}
                  className="h-4 w-4 accent-[var(--accent-saffron)]"
                />
              </label>
            </div>
          </section>

          {/* Optional Tanpura Drone */}
          <section className="rounded-2xl border border-line bg-surface p-5">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-display text-lg font-semibold text-ink">
                  Tanpura Drone
                </h2>
                <p className="text-xs text-muted">Soft harmonic pitch guide</p>
              </div>
              <span className="font-mono-tabular text-xs font-semibold text-saffron">
                {soundSettings.droneKey === 'off' ? 'Off' : `Shruti ${soundSettings.droneKey}`}
              </span>
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {DRONE_KEYS.map((key: DroneKey) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={soundSettings.droneKey === key}
                  onClick={() => onUpdateSettings({ droneKey: key })}
                  className={`font-mono-tabular min-w-[36px] rounded-md px-2 py-1 text-xs font-medium ${
                    soundSettings.droneKey === key
                      ? 'bg-saffron text-white'
                      : 'bg-subtle text-muted hover:text-ink'
                  }`}
                >
                  {key === 'off' ? 'Off' : key}
                </button>
              ))}
            </div>
            <div className="mt-3 space-y-1">
              <div className="flex justify-between text-xs text-muted">
                <label htmlFor="drone-level-slider">Drone Volume</label>
                <span className="font-mono-tabular">{Math.round((soundSettings.droneVolume / 0.6) * 100)}%</span>
              </div>
              <input
                id="drone-level-slider"
                type="range"
                min={0.02}
                max={0.6}
                step={0.02}
                value={soundSettings.droneVolume}
                onChange={(e) => onUpdateSettings({ droneVolume: Number(e.target.value) })}
                className="studio-slider w-full"
              />
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
