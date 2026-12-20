import type { LearningStatus, SlokaBookmark, SlokaCategory } from '../types/sloka';

export interface SeedSlokaSpec {
  id: string;
  audioId: string;
  fileName: string;
  title: string;
  category: SlokaCategory;
  tags: string[];
  source: string;
  telugu: string;
  sanskrit: string;
  transliteration: string;
  meaning: string;
  notes: string;
  learningStatus: LearningStatus;
  favorite: boolean;
  playCount: number;
  rootFreq: number;
  durationSec: number;
  pattern: number[];
  bookmarks: Omit<SlokaBookmark, 'createdAt'>[];
}

export const SEED_SLOKAS: SeedSlokaSpec[] = [
  {
    id: 'demo-vakratunda',
    audioId: 'audio-demo-vakratunda',
    fileName: 'vakratunda_mahakaya_demo.wav',
    title: 'Vakratunda Mahakaya (Demo Tone)',
    category: 'Daily Chants',
    tags: ['ganesha', 'invocation', 'demo'],
    source: 'Mudgala Purana · Synthesized tone guide',
    telugu:
      'వక్రతుండ మహాకాయ సూర్యకోటి సమప్రభ |\nనిర్విఘ్నం కురు మే దేవ సర్వకార్యేషు సర్వదా ||',
    sanskrit:
      'वक्रतुण्ड महाकाय सूर्यकोटिसमप्रभ ।\nनिर्विघ्नं कुरु मे देव सर्वकार्येषु सर्वदा ॥',
    transliteration:
      'Vakratuṇḍa mahākāya sūryakoṭisamaprabha |\nNirvighnaṁ kuru me deva sarvakāryeṣu sarvadā ||',
    meaning:
      'O Lord with the curved trunk and radiant form like a crore of suns, please bless every endeavor to proceed free of obstacles, always.',
    notes:
      'Built-in synthesized bell and drone guide so you can test EQ, A–B loop, and chant counter before uploading your recordings.',
    learningStatus: 'Practicing',
    favorite: true,
    playCount: 3,
    rootFreq: 146.83,
    durationSec: 12,
    pattern: [1, 1.125, 1.25, 1.5, 1.25, 1],
    bookmarks: [
      { id: 'bm-d1', label: 'Line 1 · Vakratunda', timeSec: 0.3 },
      { id: 'bm-d2', label: 'Line 2 · Nirvighnam Kuru Me', timeSec: 6.0 },
    ],
  },
  {
    id: 'demo-om-shanti',
    audioId: 'audio-demo-om-shanti',
    fileName: 'om_shanti_chime_demo.wav',
    title: 'Om Shanti Chime (Demo Tone)',
    category: 'Mantras',
    tags: ['peace', 'closing', 'demo'],
    source: 'Upanishadic Peace Chant · Synthesized chime',
    telugu: 'ఓం శాంతిః శాంతిః శాంతిః ||',
    sanskrit: 'ॐ शान्तिः शान्तिः शान्तिः ॥',
    transliteration: 'Oṁ śāntiḥ śāntiḥ śāntiḥ ||',
    meaning:
      'Om — may there be peace in the mind, peace in the body, and peace across the universe.',
    notes:
      'Try enabling 3× or 11× Japa loop and Soft Night Mode when winding down after evening chanting.',
    learningStatus: 'New',
    favorite: false,
    playCount: 1,
    rootFreq: 130.81,
    durationSec: 10,
    pattern: [1, 1.25, 1.5, 1.25, 1],
    bookmarks: [
      { id: 'bm-d3', label: 'Opening Om', timeSec: 0.2 },
      { id: 'bm-d4', label: 'Threefold Shanti', timeSec: 4.5 },
    ],
  },
];
