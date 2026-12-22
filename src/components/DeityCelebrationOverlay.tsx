import { useEffect, useMemo, type CSSProperties } from 'react';
import {
  DEITY_ANIMATION_MAP,
  generateBlessingParticles,
  type DeityAnimationKey,
  type ParticleKind,
} from '../utils/deityAnimations';

interface DeityCelebrationOverlayProps {
  animationKey: DeityAnimationKey | null;
  nonce: number;
  darkMode: boolean;
  onComplete: () => void;
}

function ParticleGlyph({
  kind,
  accent,
  secondary,
}: {
  kind: ParticleKind;
  accent: string;
  secondary: string;
}) {
  switch (kind) {
    case 'lotus-petal':
      return (
        <svg viewBox="0 0 28 36" className="h-7 w-6 drop-shadow-sm" aria-hidden="true">
          <path
            d="M14 2C6 12 3 22 14 34C25 22 22 12 14 2Z"
            fill={accent}
            fillOpacity="0.88"
          />
          <path
            d="M14 7C10 15 9 23 14 31C19 23 18 15 14 7Z"
            fill="#FBE4EC"
            fillOpacity="0.55"
          />
        </svg>
      );
    case 'marigold-petal':
      return (
        <svg viewBox="0 0 28 28" className="h-6 w-6 drop-shadow-sm" aria-hidden="true">
          <path
            d="M14 2C20 6 24 14 19 22C16 25 12 25 9 22C4 14 8 6 14 2Z"
            fill="#F08A24"
            fillOpacity="0.92"
          />
          <path
            d="M14 6C17 10 18 16 14 22C10 16 11 10 14 6Z"
            fill="#FFD166"
            fillOpacity="0.7"
          />
        </svg>
      );
    case 'bilva-leaf':
      return (
        <svg viewBox="0 0 36 36" className="h-8 w-8 drop-shadow-sm" aria-hidden="true">
          <path d="M18 3C13 9 13 15 18 20C23 15 23 9 18 3Z" fill="#2F7A63" fillOpacity="0.9" />
          <path d="M5 17C10 14 15 16 18 21C13 24 8 23 5 17Z" fill="#3B8E73" fillOpacity="0.88" />
          <path d="M31 17C26 14 21 16 18 21C23 24 28 23 31 17Z" fill="#3B8E73" fillOpacity="0.88" />
          <path d="M18 20V33" stroke="#245C4B" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );
    case 'peacock-feather':
      return (
        <svg viewBox="0 0 30 42" className="h-10 w-7 drop-shadow-sm" aria-hidden="true">
          <path
            d="M15 2C6 8 4 21 15 30C26 21 24 8 15 2Z"
            fill={secondary}
            fillOpacity="0.86"
          />
          <ellipse cx="15" cy="14" rx="6.5" ry="8" fill="#E3B341" fillOpacity="0.92" />
          <ellipse cx="15" cy="15" rx="4.2" ry="5.5" fill="#1F5696" />
          <circle cx="15" cy="16" r="2.2" fill="#0F2C52" />
          <circle cx="13.8" cy="14.5" r="0.9" fill="#FFF8E7" />
          <path d="M15 30V41" stroke="#3F6E5A" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );
    case 'diya':
      return (
        <svg viewBox="0 0 36 36" className="h-9 w-9 drop-shadow-md" aria-hidden="true">
          <circle cx="18" cy="13" r="8" fill="#FFD166" fillOpacity="0.32" />
          <path
            d="M18 5C21 9 23 12 21 16C19.5 18.2 16.5 18.2 15 16C13 12 15 9 18 5Z"
            fill="#F59E0B"
          />
          <path
            d="M18 9C19.5 11.2 20 13 19 15C18.5 16 17.5 16 17 15C16 13 16.5 11.2 18 9Z"
            fill="#FFF7D6"
          />
          <path
            d="M6 21C6 27 11.5 30 18 30C24.5 30 30 27 30 21C30 19.8 29 19 27.8 19H8.2C7 19 6 19.8 6 21Z"
            fill="#B54918"
          />
          <path
            d="M10 21H26C25 24 22 25.5 18 25.5C14 25.5 11 24 10 21Z"
            fill="#D97724"
            fillOpacity="0.7"
          />
        </svg>
      );
    case 'moon-star':
      return (
        <svg viewBox="0 0 30 30" className="h-7 w-7 drop-shadow-sm" aria-hidden="true">
          <path
            d="M21 18.5A8.5 8.5 0 0 1 11.5 9a8.6 8.6 0 0 1 .7-3.4A9 9 0 1 0 24.4 17.8a8.5 8.5 0 0 1-3.4.7Z"
            fill="#E0F2FE"
          />
        </svg>
      );
    case 'sparkle':
    default:
      return (
        <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden="true">
          <path
            d="M12 2L14.4 9.6L22 12L14.4 14.4L12 22L9.6 14.4L2 12L9.6 9.6L12 2Z"
            fill={secondary}
            fillOpacity="0.92"
          />
        </svg>
      );
  }
}

export function DeityEmblemSvg({
  animationKey,
  className = 'h-16 w-16',
  animate = true,
}: {
  animationKey: DeityAnimationKey;
  className?: string;
  animate?: boolean;
}) {
  const spinClass = animate ? 'blessing-halo-spin' : undefined;
  switch (animationKey) {
    case 'devi':
      return (
        <svg viewBox="0 0 80 80" className={className} aria-hidden="true">
          <circle cx="40" cy="40" r="34" fill="#FDE8EE" stroke="#E5B2C2" strokeWidth="1.5" />
          <g className={spinClass} style={{ transformOrigin: '40px 40px' }}>
            {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => (
              <circle
                key={deg}
                cx={40 + Math.cos((deg * Math.PI) / 180) * 28}
                cy={40 + Math.sin((deg * Math.PI) / 180) * 28}
                r="2"
                fill="#E09A24"
              />
            ))}
          </g>
          {/* Sacred Lotus */}
          <path d="M40 16C31 28 31 44 40 54C49 44 49 28 40 16Z" fill="#D14068" />
          <path d="M23 28C22 41 29 50 40 54C35 42 32 33 23 28Z" fill="#E36D8D" />
          <path d="M57 28C58 41 51 50 40 54C45 42 48 33 57 28Z" fill="#E36D8D" />
          <path d="M16 42C21 51 30 55 40 55C32 49 24 44 16 42Z" fill="#B02C51" />
          <path d="M64 42C59 51 50 55 40 55C48 49 56 44 64 42Z" fill="#B02C51" />
          <circle cx="40" cy="39" r="3.2" fill="#FFF3CC" />
        </svg>
      );
    case 'shiva':
      return (
        <svg viewBox="0 0 80 80" className={className} aria-hidden="true">
          <circle cx="40" cy="40" r="34" fill="#E6F2F6" stroke="#A7C9D6" strokeWidth="1.5" />
          <circle
            cx="40"
            cy="40"
            r="26"
            fill="none"
            stroke="#5EA3BD"
            strokeWidth="1.2"
            strokeDasharray="4 4"
            className={spinClass}
            style={{ transformOrigin: '40px 40px' }}
          />
          {/* Stylized Crescent Moon + Trishul Silhouette */}
          <path
            d="M40 14V58"
            stroke="#24556B"
            strokeWidth="3.2"
            strokeLinecap="round"
          />
          <path
            d="M27 21C25 31 31 37 40 37C49 37 55 31 53 21"
            fill="none"
            stroke="#24556B"
            strokeWidth="3.2"
            strokeLinecap="round"
          />
          <path
            d="M40 13L36 21H44L40 13Z"
            fill="#24556B"
          />
          <path
            d="M57 20A10 10 0 0 1 46 31A8.5 8.5 0 0 0 53 16A10 10 0 0 1 57 20Z"
            fill="#E8F6FB"
            stroke="#5295B0"
            strokeWidth="1"
          />
          <ellipse cx="40" cy="60" rx="14" ry="4" fill="#2F667C" fillOpacity="0.25" />
        </svg>
      );
    case 'vishnu':
      return (
        <svg viewBox="0 0 80 80" className={className} aria-hidden="true">
          <circle cx="40" cy="40" r="34" fill="#E9F0FA" stroke="#B7CAE4" strokeWidth="1.5" />
          <g className={spinClass} style={{ transformOrigin: '40px 40px' }}>
            <circle cx="40" cy="40" r="28" fill="none" stroke="#DAA535" strokeWidth="1.8" strokeDasharray="3 5" />
          </g>
          {/* Iridescent Peacock Feather */}
          <path d="M40 14C24 24 22 44 40 58C58 44 56 24 40 14Z" fill="#2B8E76" />
          <ellipse cx="40" cy="33" rx="11" ry="13.5" fill="#E8B84A" />
          <ellipse cx="40" cy="35" rx="7.2" ry="9" fill="#265A99" />
          <circle cx="40" cy="37" r="3.8" fill="#102C54" />
          <circle cx="38" cy="34.5" r="1.4" fill="#FFF8E7" />
          <path d="M40 56V66" stroke="#245B4D" strokeWidth="2.4" strokeLinecap="round" />
        </svg>
      );
    case 'ganesha':
      return (
        <svg viewBox="0 0 80 80" className={className} aria-hidden="true">
          <circle cx="40" cy="40" r="34" fill="#FDEEE1" stroke="#EBC4A0" strokeWidth="1.5" />
          {/* Tilak Arch & Auspicious Modak / Bell */}
          <path
            d="M40 15C33 25 25 32 25 43C25 51.5 31.7 57 40 57C48.3 57 55 51.5 55 43C55 32 47 25 40 15Z"
            fill="#C95F1C"
          />
          <path
            d="M40 18C36 27 33 35 33 44C33 49 36 53 40 54C44 53 47 49 47 44C47 35 44 27 40 18Z"
            fill="#E38A34"
          />
          <path d="M27 60H53" stroke="#A34812" strokeWidth="3" strokeLinecap="round" />
          <circle cx="40" cy="41" r="3.2" fill="#FFF3D6" />
          <path
            d="M34 31C37 33.5 43 33.5 46 31"
            fill="none"
            stroke="#FFF3D6"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'surya':
      return (
        <svg viewBox="0 0 80 80" className={className} aria-hidden="true">
          <circle cx="40" cy="40" r="34" fill="#FCF4DF" stroke="#E7CE8A" strokeWidth="1.5" />
          <g className={spinClass} style={{ transformOrigin: '40px 40px' }}>
            {[0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330].map((deg) => (
              <line
                key={deg}
                x1={40 + Math.cos((deg * Math.PI) / 180) * 19}
                y1={40 + Math.sin((deg * Math.PI) / 180) * 19}
                x2={40 + Math.cos((deg * Math.PI) / 180) * 28}
                y2={40 + Math.sin((deg * Math.PI) / 180) * 28}
                stroke="#DE9321"
                strokeWidth="2.6"
                strokeLinecap="round"
              />
            ))}
          </g>
          <circle cx="40" cy="40" r="15" fill="#E3971E" />
          <circle cx="40" cy="40" r="10.5" fill="#F8C852" />
        </svg>
      );
    case 'diwali':
    default:
      return (
        <svg viewBox="0 0 80 80" className={className} aria-hidden="true">
          <circle cx="40" cy="40" r="34" fill="#FDF3DC" stroke="#EBD090" strokeWidth="1.5" />
          <circle cx="40" cy="29" r="14" fill="#FFD166" fillOpacity="0.4" />
          <path d="M40 13C46 21 49 27 45.5 34C43 38 37 38 34.5 34C31 27 34 21 40 13Z" fill="#E8871E" />
          <path d="M40 20C43 24.5 44 28 42.2 31.8C41.2 33.6 38.8 33.6 37.8 31.8C36 28 37 24.5 40 20Z" fill="#FFF7D6" />
          <path
            d="M17 44C17 56 27 62 40 62C53 62 63 56 63 44C63 41.8 61.2 40 59 40H21C18.8 40 17 41.8 17 44Z"
            fill="#B84B18"
          />
          <path d="M24 44H56C54 49 48 52 40 52C32 52 26 49 24 44Z" fill="#E0802A" fillOpacity="0.72" />
        </svg>
      );
  }
}

function TempleBellSvg({ color }: { color: string }) {
  return (
    <svg
      viewBox="0 0 36 44"
      className="blessing-bell-swing h-9 w-8 shrink-0 drop-shadow-sm"
      aria-hidden="true"
    >
      <path d="M18 2V8" stroke={color} strokeWidth="2.5" strokeLinecap="round" />
      <circle cx="18" cy="9" r="3" fill={color} />
      <path
        d="M18 11C11 11 8 18 7 28L4 32H32L29 28C28 18 25 11 18 11Z"
        fill="#E3A42B"
        stroke="#B87A14"
        strokeWidth="1.2"
      />
      <path d="M11 28H25" stroke="#FFF4CC" strokeWidth="1.6" strokeLinecap="round" opacity="0.7" />
      <circle cx="18" cy="35" r="3.2" fill="#B87A14" />
    </svg>
  );
}

function FestiveToranBanner({ accent, secondary }: { accent: string; secondary: string }) {
  const swatches = [0, 1, 2, 3, 4, 5, 6, 7];
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute top-[104px] right-0 left-0 flex justify-center overflow-hidden opacity-95 sm:top-[110px]"
    >
      <svg
        viewBox="0 0 960 64"
        className="h-12 w-full max-w-[1200px] sm:h-16"
        preserveAspectRatio="xMidYMin slice"
      >
        <path
          d="M0 6 Q60 44 120 6 Q180 44 240 6 Q300 44 360 6 Q420 44 480 6 Q540 44 600 6 Q660 44 720 6 Q780 44 840 6 Q900 44 960 6"
          fill="none"
          stroke={secondary}
          strokeWidth="3.2"
        />
        {swatches.map((i) => {
          const cx = i * 120 + 60;
          return (
            <g key={i}>
              <path
                d={`M${cx - 10} 20 Q${cx} 42 ${cx + 10} 20`}
                fill="#3B8E73"
                fillOpacity="0.82"
              />
              <circle cx={cx} cy="22" r="7.5" fill={accent} />
              <circle cx={cx} cy="22" r="3.5" fill="#FFE082" />
              <circle cx={cx} cy="34" r="4" fill={secondary} />
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function DeityCelebrationOverlay({
  animationKey,
  nonce,
  darkMode,
  onComplete,
}: DeityCelebrationOverlayProps) {
  const spec = animationKey ? DEITY_ANIMATION_MAP[animationKey] : null;

  const particles = useMemo(
    () => (animationKey ? generateBlessingParticles(animationKey, 28, nonce + 1) : []),
    [animationKey, nonce]
  );

  useEffect(() => {
    if (!spec) return;
    const timer = window.setTimeout(onComplete, spec.durationMs);
    return () => window.clearTimeout(timer);
  }, [spec, nonce, onComplete]);

  if (!spec || !animationKey) return null;

  return (
    <div
      key={`${animationKey}-${nonce}`}
      aria-live="polite"
      data-testid="deity-celebration-overlay"
      data-deity-key={animationKey}
      className="pointer-events-none fixed inset-0 z-40 overflow-hidden"
    >
      {/* Festive Toran Garland Arch */}
      <FestiveToranBanner accent={spec.accentColor} secondary={spec.secondaryColor} />

      {/* Floating / Falling Sacred Particles */}
      {particles.map((p) => {
        const style = {
          left: `${p.leftPct}%`,
          top: spec.particleDirection === 'fall' ? '-2rem' : undefined,
          bottom: spec.particleDirection === 'float-up' ? '-2rem' : undefined,
          animationDelay: `${p.delayMs}ms`,
          animationDuration: `${p.durationMs}ms`,
          ['--p-scale' as string]: String(p.scale),
          ['--p-drift' as string]: `${p.driftPx}px`,
          ['--p-rot' as string]: `${p.rotationDeg}deg`,
        } as CSSProperties;

        return (
          <div
            key={p.id}
            style={style}
            className={`absolute ${
              spec.particleDirection === 'fall'
                ? 'blessing-particle-fall'
                : 'blessing-particle-float-up'
            }`}
          >
            <ParticleGlyph
              kind={p.kind}
              accent={spec.accentColor}
              secondary={spec.secondaryColor}
            />
          </div>
        );
      })}

      {/* Center Google-Holiday-Style Sacred Greeting Card */}
      <div className="flex h-full w-full items-center justify-center px-4 pb-24">
        <div
          style={{
            backgroundColor: darkMode ? spec.glowBgDark : spec.glowBgLight,
            borderColor: spec.accentColor + '55',
            animationDuration: `${spec.durationMs - 150}ms`,
          }}
          className="blessing-emblem-pop relative flex flex-col items-center rounded-3xl border px-7 py-6 text-center shadow-2xl backdrop-blur-md sm:px-9"
        >
          {/* Soft expanding sacred ripple ring */}
          <span
            aria-hidden="true"
            style={{ borderColor: spec.accentColor }}
            className="blessing-ripple absolute top-6 h-16 w-16 rounded-full border-2 opacity-40"
          />
          <div className="relative flex items-center gap-4">
            <TempleBellSvg color={spec.accentColor} />
            <DeityEmblemSvg animationKey={animationKey} className="relative h-20 w-20 drop-shadow-sm sm:h-24 sm:w-24" />
            <TempleBellSvg color={spec.accentColor} />
          </div>
          <p
            style={{ color: spec.accentColor }}
            className="mt-3 text-[11px] font-semibold tracking-[0.16em] uppercase"
          >
            {spec.festivalName}
          </p>
          <p className="font-display mt-1 text-xl font-semibold text-ink sm:text-2xl">
            {spec.greeting}
          </p>
          <p className="mt-1 text-xs text-muted">{spec.subGreeting}</p>
        </div>
      </div>
    </div>
  );
}

