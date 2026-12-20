import type { SlokaCategory, SlokaEntry } from '../types/sloka';

export const RESERVED_CATEGORY_NAMES = ['all', 'favorites'] as const;
export const MAX_CATEGORY_NAME_LENGTH = 40;

export function getEffectiveCategoryOrder(sloka: Pick<SlokaEntry, 'categoryOrder' | 'queueOrder'>): number {
  return typeof sloka.categoryOrder === 'number' && Number.isFinite(sloka.categoryOrder)
    ? sloka.categoryOrder
    : sloka.queueOrder;
}

export function validateCategoryName(
  rawName: string,
  existingCategories: string[]
): { valid: boolean; cleaned: string; error?: string } {
  const cleaned = rawName.replace(/\s+/g, ' ').trim();
  if (!cleaned) {
    return { valid: false, cleaned: '', error: 'Category name cannot be empty.' };
  }
  if (cleaned.length > MAX_CATEGORY_NAME_LENGTH) {
    return {
      valid: false,
      cleaned,
      error: `Category name must be ${MAX_CATEGORY_NAME_LENGTH} characters or fewer.`,
    };
  }
  const lower = cleaned.toLowerCase();
  if ((RESERVED_CATEGORY_NAMES as readonly string[]).includes(lower)) {
    return {
      valid: false,
      cleaned,
      error: `"${cleaned}" is reserved. Choose a different section name.`,
    };
  }
  const duplicate = existingCategories.find((c) => c.trim().toLowerCase() === lower);
  if (duplicate) {
    return {
      valid: false,
      cleaned,
      error: `Category "${duplicate}" already exists.`,
    };
  }
  return { valid: true, cleaned };
}

export function mergeCustomCategories(
  defaultCategories: string[],
  savedCustomCategories: string[],
  slokas: Array<Pick<SlokaEntry, 'category'>>
): string[] {
  const seen = new Set(defaultCategories.map((c) => c.trim().toLowerCase()));
  for (const r of RESERVED_CATEGORY_NAMES) seen.add(r);

  const result: string[] = [];
  for (const cat of savedCustomCategories) {
    const cleaned = typeof cat === 'string' ? cat.replace(/\s+/g, ' ').trim() : '';
    const key = cleaned.toLowerCase();
    if (!cleaned || seen.has(key)) continue;
    seen.add(key);
    result.push(cleaned);
  }
  for (const s of slokas) {
    const cleaned = typeof s.category === 'string' ? s.category.replace(/\s+/g, ' ').trim() : '';
    const key = cleaned.toLowerCase();
    if (!cleaned || seen.has(key)) continue;
    seen.add(key);
    result.push(cleaned);
  }
  return result;
}

export function getNextCategoryOrder(slokas: SlokaEntry[], category: SlokaCategory): number {
  const inCategory = slokas.filter((s) => s.category === category);
  if (inCategory.length === 0) return 0;
  return (
    inCategory.reduce((max, s) => Math.max(max, getEffectiveCategoryOrder(s)), -1) + 1
  );
}

export function isSpecificCategoryTab(selectedCategory: string): boolean {
  return selectedCategory !== 'All' && selectedCategory !== 'Favorites';
}

export function computeSectionReorder(
  allSlokas: SlokaEntry[],
  visibleSlokas: SlokaEntry[],
  fromIdx: number,
  toIdx: number,
  selectedCategory: string
): {
  nextSlokas: SlokaEntry[];
  mode: 'category' | 'queue';
  categoryUpdates: Array<{ id: string; categoryOrder: number }>;
  queueOrderedIds: string[];
} {
  if (
    fromIdx === toIdx ||
    fromIdx < 0 ||
    toIdx < 0 ||
    fromIdx >= visibleSlokas.length ||
    toIdx >= visibleSlokas.length
  ) {
    return {
      nextSlokas: allSlokas,
      mode: isSpecificCategoryTab(selectedCategory) ? 'category' : 'queue',
      categoryUpdates: [],
      queueOrderedIds: [],
    };
  }

  const reorderedVisible = [...visibleSlokas];
  const [moved] = reorderedVisible.splice(fromIdx, 1);
  reorderedVisible.splice(toIdx, 0, moved);

  if (isSpecificCategoryTab(selectedCategory)) {
    const visibleIdSet = new Set(reorderedVisible.map((s) => s.id));
    // Keep any items in this category hidden by search after the visible reordered subset
    const hiddenInSameCategory = allSlokas
      .filter((s) => s.category === selectedCategory && !visibleIdSet.has(s.id))
      .sort(
        (a, b) =>
          getEffectiveCategoryOrder(a) - getEffectiveCategoryOrder(b) ||
          a.createdAt - b.createdAt
      );

    const finalCategoryList = [...reorderedVisible, ...hiddenInSameCategory];
    const orderById = new Map<string, number>();
    const categoryUpdates: Array<{ id: string; categoryOrder: number }> = [];

    finalCategoryList.forEach((item, idx) => {
      orderById.set(item.id, idx);
      categoryUpdates.push({ id: item.id, categoryOrder: idx });
    });

    // Only update categoryOrder for tracks in this category; leave all other categories untouched
    const nextSlokas = allSlokas.map((s) =>
      orderById.has(s.id) ? { ...s, categoryOrder: orderById.get(s.id)! } : s
    );

    return {
      nextSlokas,
      mode: 'category',
      categoryUpdates,
      queueOrderedIds: [],
    };
  }

  // Global All / Favorites reorder updates queueOrder without altering categoryOrder
  const visibleIdSet = new Set(reorderedVisible.map((s) => s.id));
  const untouched = allSlokas
    .filter((s) => !visibleIdSet.has(s.id))
    .sort((a, b) => a.queueOrder - b.queueOrder || a.createdAt - b.createdAt);

  const merged = [...reorderedVisible, ...untouched];
  const queueOrderById = new Map<string, number>();
  const queueOrderedIds: string[] = [];

  merged.forEach((item, idx) => {
    queueOrderById.set(item.id, idx);
    queueOrderedIds.push(item.id);
  });

  const nextSlokas = allSlokas.map((s) =>
    queueOrderById.has(s.id) ? { ...s, queueOrder: queueOrderById.get(s.id)! } : s
  );

  return {
    nextSlokas,
    mode: 'queue',
    categoryUpdates: [],
    queueOrderedIds,
  };
}

export function buildMoveCategoryPatch(
  allSlokas: SlokaEntry[],
  slokaId: string,
  targetCategory: SlokaCategory
): { category: SlokaCategory; categoryOrder: number } | null {
  const existing = allSlokas.find((s) => s.id === slokaId);
  if (!existing || existing.category === targetCategory) return null;
  return {
    category: targetCategory,
    categoryOrder: getNextCategoryOrder(allSlokas, targetCategory),
  };
}

/**
 * Computes the visible ordered list of manageable categories, excluding hidden defaults
 * while ensuring any category that still contains stored tracks remains visible.
 */
export function getVisibleCategories(
  defaultCategories: string[],
  customCategories: string[],
  hiddenDefaultCategories: string[],
  slokas: Array<Pick<SlokaEntry, 'category'>>
): string[] {
  const hiddenSet = new Set(hiddenDefaultCategories.map((c) => c.trim().toLowerCase()));
  const usedSet = new Set(slokas.map((s) => s.category.trim().toLowerCase()));
  const seen = new Set<string>();
  const result: string[] = [];

  for (const cat of defaultCategories) {
    const key = cat.trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    if (hiddenSet.has(key) && !usedSet.has(key)) continue;
    seen.add(key);
    result.push(cat);
  }

  for (const cat of customCategories) {
    const cleaned = cat.trim();
    const key = cleaned.toLowerCase();
    if (!cleaned || seen.has(key)) continue;
    seen.add(key);
    result.push(cleaned);
  }

  // Ensure any category still referenced by an existing track is never silently orphaned
  for (const s of slokas) {
    const cleaned = s.category.trim();
    const key = cleaned.toLowerCase();
    if (!cleaned || seen.has(key)) continue;
    seen.add(key);
    result.push(cleaned);
  }

  return result;
}

/**
 * Plans a safe non-destructive category deletion: computes which tracks must be moved
 * to the fallback category and updates custom/hidden category lists.
 */
export function computeCategoryDeletePlan(input: {
  targetCategory: string;
  destinationCategory?: string;
  defaultCategories: string[];
  customCategories: string[];
  hiddenDefaultCategories: string[];
  allSlokas: SlokaEntry[];
}): {
  ok: boolean;
  error?: string;
  nextCustomCategories: string[];
  nextHiddenDefaultCategories: string[];
  slokaUpdates: Array<{ id: string; category: string; categoryOrder: number }>;
  nextSelectedCategory: string;
} {
  const {
    targetCategory,
    destinationCategory,
    defaultCategories,
    customCategories,
    hiddenDefaultCategories,
    allSlokas,
  } = input;

  const visible = getVisibleCategories(
    defaultCategories,
    customCategories,
    hiddenDefaultCategories,
    allSlokas
  );
  if (visible.length <= 1) {
    return {
      ok: false,
      error: 'Keep at least one category section in your library.',
      nextCustomCategories: customCategories,
      nextHiddenDefaultCategories: hiddenDefaultCategories,
      slokaUpdates: [],
      nextSelectedCategory: targetCategory,
    };
  }

  const targetLower = targetCategory.trim().toLowerCase();
  const affected = allSlokas
    .filter((s) => s.category.trim().toLowerCase() === targetLower)
    .sort(
      (a, b) =>
        getEffectiveCategoryOrder(a) - getEffectiveCategoryOrder(b) ||
        a.createdAt - b.createdAt
    );

  const remaining = visible.filter((c) => c.trim().toLowerCase() !== targetLower);
  const resolvedDest =
    destinationCategory && remaining.includes(destinationCategory)
      ? destinationCategory
      : remaining[0];

  const slokaUpdates: Array<{ id: string; category: string; categoryOrder: number }> = [];
  if (affected.length > 0) {
    const startOrder = getNextCategoryOrder(allSlokas, resolvedDest);
    affected.forEach((s, idx) => {
      slokaUpdates.push({
        id: s.id,
        category: resolvedDest,
        categoryOrder: startOrder + idx,
      });
    });
  }

  const isDefault = defaultCategories.some((d) => d.trim().toLowerCase() === targetLower);
  const nextCustomCategories = customCategories.filter(
    (c) => c.trim().toLowerCase() !== targetLower
  );
  const nextHiddenDefaultCategories = isDefault
    ? Array.from(new Set([...hiddenDefaultCategories, targetCategory]))
    : hiddenDefaultCategories;

  return {
    ok: true,
    nextCustomCategories,
    nextHiddenDefaultCategories,
    slokaUpdates,
    nextSelectedCategory: 'All',
  };
}

