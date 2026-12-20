export interface CategoryColorTheme {
  id: string;
  dotLight: string;
  textLight: string;
  softLight: string;
  borderLight: string;
  dotDark: string;
  textDark: string;
  softDark: string;
  borderDark: string;
}

const PRESET_THEMES: Record<string, CategoryColorTheme> = {
  all: {
    id: 'all',
    dotLight: '#C2591A',
    textLight: '#9A4310',
    softLight: '#FDEEE1',
    borderLight: '#F1CFAF',
    dotDark: '#EB9447',
    textDark: '#F6B87A',
    softDark: '#332215',
    borderDark: '#5C3B22',
  },
  devi: {
    id: 'devi',
    dotLight: '#B0415E',
    textLight: '#8E314A',
    softLight: '#FCEEF2',
    borderLight: '#EAC3CE',
    dotDark: '#EC93AA',
    textDark: '#F4AEBF',
    softDark: '#331D24',
    borderDark: '#5E3441',
  },
  shiva: {
    id: 'shiva',
    dotLight: '#2F667C',
    textLight: '#244F61',
    softLight: '#EAF3F7',
    borderLight: '#BFD7E2',
    dotDark: '#7EC2DC',
    textDark: '#A0D4E8',
    softDark: '#1A2B33',
    borderDark: '#2F4D5C',
  },
  vishnu: {
    id: 'vishnu',
    dotLight: '#365E8E',
    textLight: '#294970',
    softLight: '#EBF1F9',
    borderLight: '#C3D5EB',
    dotDark: '#8AB4E6',
    textDark: '#AACAEF',
    softDark: '#1B2738',
    borderDark: '#314661',
  },
  'daily chants': {
    id: 'daily-chants',
    dotLight: '#C2591A',
    textLight: '#9A4310',
    softLight: '#FDEEE1',
    borderLight: '#F1CFAF',
    dotDark: '#EB9447',
    textDark: '#F6B87A',
    softDark: '#332215',
    borderDark: '#5C3B22',
  },
  stotram: {
    id: 'stotram',
    dotLight: '#3A7355',
    textLight: '#2B5941',
    softLight: '#ECF5F0',
    borderLight: '#C0DCCB',
    dotDark: '#82C7A2',
    textDark: '#A2D9BB',
    softDark: '#1A2E24',
    borderDark: '#2F5441',
  },
  ashtakam: {
    id: 'ashtakam',
    dotLight: '#A84E3C',
    textLight: '#873B2C',
    softLight: '#FBEEEC',
    borderLight: '#E9C6BE',
    dotDark: '#E69887',
    textDark: '#F0B3A6',
    softDark: '#331F1B',
    borderDark: '#5E3831',
  },
  suprabhatam: {
    id: 'suprabhatam',
    dotLight: '#9E6812',
    textLight: '#7D510B',
    softLight: '#FCF4DF',
    borderLight: '#EAD49B',
    dotDark: '#E6B75A',
    textDark: '#F0CA7D',
    softDark: '#312614',
    borderDark: '#594524',
  },
  'bhagavad gita': {
    id: 'bhagavad-gita',
    dotLight: '#6F4E8A',
    textLight: '#563B6C',
    softLight: '#F3EEF7',
    borderLight: '#D5C5E3',
    dotDark: '#C29EDB',
    textDark: '#D4B8E8',
    softDark: '#281E30',
    borderDark: '#4A3659',
  },
  mantras: {
    id: 'mantras',
    dotLight: '#2D6E68',
    textLight: '#21544F',
    softLight: '#E9F4F3',
    borderLight: '#BAD9D6',
    dotDark: '#7AC4BD',
    textDark: '#9FD8D3',
    softDark: '#192E2C',
    borderDark: '#2E524E',
  },
  favorites: {
    id: 'favorites',
    dotLight: '#A86E0D',
    textLight: '#855507',
    softLight: '#FDF4DE',
    borderLight: '#EDD599',
    dotDark: '#EABC5C',
    textDark: '#F2CE82',
    softDark: '#322613',
    borderDark: '#5B4523',
  },
};

const CUSTOM_FALLBACK_THEMES: CategoryColorTheme[] = [
  PRESET_THEMES['stotram'],
  PRESET_THEMES['shiva'],
  PRESET_THEMES['bhagavad gita'],
  PRESET_THEMES['devi'],
  PRESET_THEMES['mantras'],
  PRESET_THEMES['suprabhatam'],
  PRESET_THEMES['vishnu'],
  PRESET_THEMES['ashtakam'],
];

/**
 * Returns a pleasant, accessible color theme for any built-in or custom category.
 */
export function getCategoryColorTheme(categoryName: string): CategoryColorTheme {
  const key = categoryName.trim().toLowerCase();
  if (PRESET_THEMES[key]) return PRESET_THEMES[key];

  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return CUSTOM_FALLBACK_THEMES[hash % CUSTOM_FALLBACK_THEMES.length];
}
