import type { AppTab } from '../types/sloka';

export const MAX_WALLPAPER_BYTES = 15 * 1024 * 1024; // 15 MB per image

export const ALLOWED_WALLPAPER_EXTENSIONS = ['jpg', 'jpeg', 'png', 'webp', 'gif'] as const;

export const DEFAULT_OVERLAY_OPACITY = 0.58;

export const WORKSPACE_WALLPAPER_TABS: Array<{ id: AppTab; label: string }> = [
  { id: 'library', label: 'Library' },
  { id: 'learn', label: 'Learn & Lyrics' },
  { id: 'vedic', label: 'Vedic Guru' },
  { id: 'sound', label: 'Sound Studio' },
  { id: 'lab', label: 'Audio Lab' },
];

export const FEATURED_CATEGORY_WALLPAPERS = ['Devi', 'Shiva', 'Vishnu'] as const;

export function makeTabWallpaperKey(tab: AppTab): string {
  return `tab:${tab}`;
}

export function makeCategoryWallpaperKey(category: string): string {
  return `category:${category}`;
}

export function isSupportedWallpaperFile(file: { name: string; type?: string }): boolean {
  if (file.type && file.type.startsWith('image/')) {
    return file.type !== 'image/svg+xml';
  }
  const dot = file.name.lastIndexOf('.');
  if (dot === -1 || dot === file.name.length - 1) return false;
  const ext = file.name.slice(dot + 1).toLowerCase();
  return (ALLOWED_WALLPAPER_EXTENSIONS as readonly string[]).includes(ext);
}

export function clampOverlayOpacity(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_OVERLAY_OPACITY;
  return Math.min(0.9, Math.max(0.1, Number(value.toFixed(2))));
}

/**
 * Resolves which wallpaper key should be displayed right now.
 * Inside the Library tab, a category-specific wallpaper (e.g. Devi/Shiva/Vishnu)
 * takes priority over the general Library tab wallpaper.
 */
export function resolveActiveWallpaperKey(
  activeTab: AppTab,
  selectedCategory: string,
  availableKeys: ReadonlySet<string> | Record<string, unknown>
): string | null {
  const hasKey = (key: string) =>
    availableKeys instanceof Set ? availableKeys.has(key) : Object.prototype.hasOwnProperty.call(availableKeys, key);

  if (activeTab === 'library' && selectedCategory && selectedCategory !== 'All') {
    const catKey = makeCategoryWallpaperKey(selectedCategory);
    if (hasKey(catKey)) return catKey;
  }

  const tabKey = makeTabWallpaperKey(activeTab);
  if (hasKey(tabKey)) return tabKey;

  return null;
}

export function getWallpaperDisplayLabel(key: string): string {
  if (key.startsWith('tab:')) {
    const id = key.slice(4) as AppTab;
    const match = WORKSPACE_WALLPAPER_TABS.find((t) => t.id === id);
    return match ? `${match.label} tab` : id;
  }
  if (key.startsWith('category:')) {
    return `${key.slice(9)} category`;
  }
  return key;
}
