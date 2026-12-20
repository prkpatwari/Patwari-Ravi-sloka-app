export type DeityAnimationKey =
  | 'diwali'
  | 'devi'
  | 'shiva'
  | 'vishnu'
  | 'ganesha'
  | 'surya';

export type ParticleKind =
  | 'lotus-petal'
  | 'marigold-petal'
  | 'bilva-leaf'
  | 'peacock-feather'
  | 'diya'
  | 'sparkle'
  | 'moon-star';

export interface DeityAnimationSpec {
  key: DeityAnimationKey;
  label: string;
  festivalName: string;
  greeting: string;
  subGreeting: string;
  accentColor: string;
  secondaryColor: string;
  glowBgLight: string;
  glowBgDark: string;
  durationMs: number;
  particleKinds: ParticleKind[];
  particleDirection: 'fall' | 'float-up';
}

export interface BlessingParticle {
  id: number;
  kind: ParticleKind;
  leftPct: number;
  delayMs: number;
  durationMs: number;
  scale: number;
  driftPx: number;
  rotationDeg: number;
}

export const DEITY_ANIMATION_LIST: DeityAnimationSpec[] = [
  {
    key: 'devi',
    label: 'Devi',
    festivalName: 'Navaratri · Shakti',
    greeting: 'Om Sri Matre Namaha',
    subGreeting: 'Lotus petals & kumkum blessings',
    accentColor: '#C93B63',
    secondaryColor: '#E59F24',
    glowBgLight: 'rgba(252, 238, 242, 0.96)',
    glowBgDark: 'rgba(51, 29, 36, 0.94)',
    durationMs: 4200,
    particleKinds: ['lotus-petal', 'lotus-petal', 'sparkle', 'diya'],
    particleDirection: 'fall',
  },
  {
    key: 'shiva',
    label: 'Shiva',
    festivalName: 'Maha Shivaratri',
    greeting: 'Om Namah Shivaya',
    subGreeting: 'Bilva leaves & tranquil moonlight',
    accentColor: '#2F667C',
    secondaryColor: '#A9D6E5',
    glowBgLight: 'rgba(234, 243, 247, 0.96)',
    glowBgDark: 'rgba(26, 43, 51, 0.94)',
    durationMs: 4200,
    particleKinds: ['bilva-leaf', 'bilva-leaf', 'moon-star', 'sparkle'],
    particleDirection: 'fall',
  },
  {
    key: 'vishnu',
    label: 'Vishnu',
    festivalName: 'Vaikuntha · Krishna',
    greeting: 'Om Namo Narayanaya',
    subGreeting: 'Peacock feathers & golden aura',
    accentColor: '#2E5B9A',
    secondaryColor: '#288C74',
    glowBgLight: 'rgba(235, 241, 249, 0.96)',
    glowBgDark: 'rgba(27, 39, 56, 0.94)',
    durationMs: 4200,
    particleKinds: ['peacock-feather', 'sparkle', 'marigold-petal', 'peacock-feather'],
    particleDirection: 'fall',
  },
  {
    key: 'ganesha',
    label: 'Ganesha',
    festivalName: 'Ganesh Chaturthi',
    greeting: 'Vakratunda Mahakaya',
    subGreeting: 'Marigold shower & auspicious bells',
    accentColor: '#C2591A',
    secondaryColor: '#E3A42B',
    glowBgLight: 'rgba(253, 238, 225, 0.96)',
    glowBgDark: 'rgba(51, 34, 21, 0.94)',
    durationMs: 4200,
    particleKinds: ['marigold-petal', 'marigold-petal', 'sparkle', 'diya'],
    particleDirection: 'fall',
  },
  {
    key: 'surya',
    label: 'Surya · Daily',
    festivalName: 'Shubh Prabhat',
    greeting: 'Om Suryaya Namaha',
    subGreeting: 'Warm morning rays & temple bells',
    accentColor: '#B86E14',
    secondaryColor: '#E8A838',
    glowBgLight: 'rgba(252, 244, 223, 0.96)',
    glowBgDark: 'rgba(49, 38, 20, 0.94)',
    durationMs: 4200,
    particleKinds: ['marigold-petal', 'sparkle', 'lotus-petal', 'sparkle'],
    particleDirection: 'float-up',
  },
  {
    key: 'diwali',
    label: 'Deepavali',
    festivalName: 'Festival of Lights',
    greeting: 'Shubh Deepavali',
    subGreeting: 'Floating diyas & flower shower',
    accentColor: '#C2591A',
    secondaryColor: '#F0B43E',
    glowBgLight: 'rgba(253, 244, 222, 0.96)',
    glowBgDark: 'rgba(50, 38, 19, 0.94)',
    durationMs: 4400,
    particleKinds: ['diya', 'sparkle', 'marigold-petal', 'lotus-petal'],
    particleDirection: 'float-up',
  },
];

export const DEITY_ANIMATION_MAP: Record<DeityAnimationKey, DeityAnimationSpec> =
  DEITY_ANIMATION_LIST.reduce((acc, item) => {
    acc[item.key] = item;
    return acc;
  }, {} as Record<DeityAnimationKey, DeityAnimationSpec>);

/**
 * Maps a library category tab name to its corresponding Hindu deity celebration animation.
 * Returns null for generic/unmatched categories so auto-celebrations stay tasteful and relevant.
 */
export function resolveDeityAnimationForCategory(categoryName: string): DeityAnimationKey | null {
  const lower = categoryName.trim().toLowerCase();
  if (!lower || lower === 'all' || lower === 'favorites') return null;

  if (/(devi|durga|lakshmi|saraswati|lalitha|amman|kali|shakti|bhavani|navaratri)/.test(lower)) {
    return 'devi';
  }
  if (/(shiva|siva|shankar|rudra|mahadev|lingam|nataraj|shivaratri|om namah)/.test(lower)) {
    return 'shiva';
  }
  if (/(vishnu|krishna|rama|ram|venkateswara|narayana|govinda|balaji|suprabhatam|gita|hari)/.test(lower)) {
    return 'vishnu';
  }
  if (/(ganesh|ganapathi|ganapati|vinayaka|vignesh)/.test(lower)) {
    return 'ganesha';
  }
  if (/(hanuman|surya|daily|morning|gayatri|aditya)/.test(lower)) {
    return 'surya';
  }
  if (/(diwali|deepavali|lamp|diya|festival)/.test(lower)) {
    return 'diwali';
  }
  return null;
}

/**
 * Deterministically generates smooth floating/falling celebration particles.
 */
export function generateBlessingParticles(
  key: DeityAnimationKey,
  count = 26,
  seed = 1
): BlessingParticle[] {
  const spec = DEITY_ANIMATION_MAP[key];
  const total = Math.max(8, Math.min(40, count));
  const out: BlessingParticle[] = [];

  // Simple deterministic LCG so output stays balanced and testable
  let state = (seed * 1664525 + 1013904223) >>> 0;
  const nextRand = () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0xffffffff;
  };

  for (let i = 0; i < total; i++) {
    const lane = ((i + 0.5) / total) * 92 + 4;
    const jitter = (nextRand() - 0.5) * 6;
    const leftPct = Math.min(96, Math.max(3, Number((lane + jitter).toFixed(2))));
    const kind = spec.particleKinds[i % spec.particleKinds.length];
    const delayMs = Math.round(nextRand() * 1450);
    const durationMs = Math.round(2300 + nextRand() * 1450);
    const scale = Number((0.72 + nextRand() * 0.65).toFixed(2));
    const driftPx = Math.round((nextRand() - 0.5) * 96);
    const rotationDeg = Math.round((nextRand() - 0.5) * 260);

    out.push({
      id: i,
      kind,
      leftPct,
      delayMs,
      durationMs,
      scale,
      driftPx,
      rotationDeg,
    });
  }

  return out;
}
