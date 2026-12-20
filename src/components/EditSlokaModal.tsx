import { useEffect, useState } from 'react';
import { Plus, X } from 'lucide-react';
import type { LearningStatus, SlokaCategory, SlokaEntry } from '../types/sloka';
import {
  DEFAULT_CATEGORIES,
  LEARNING_STATUSES,
  validateTitle,
} from '../utils/audioUtils';

interface EditSlokaModalProps {
  open: boolean;
  sloka: SlokaEntry | null;
  customCategories: string[];
  availableCategories?: string[];
  onClose: () => void;
  onAddCustomCategory: (cat: string) => void;
  onSave: (
    slokaId: string,
    updates: {
      title: string;
      category: SlokaCategory;
      tags: string[];
      telugu: string;
      sanskrit: string;
      transliteration: string;
      meaning: string;
      notes: string;
      learningStatus: LearningStatus;
    }
  ) => Promise<void>;
}

export function EditSlokaModal({
  open,
  sloka,
  customCategories,
  availableCategories,
  onClose,
  onAddCustomCategory,
  onSave,
}: EditSlokaModalProps) {
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<SlokaCategory>('Daily Chants');
  const [newCategoryDraft, setNewCategoryDraft] = useState('');
  const [showAddCat, setShowAddCat] = useState(false);
  const [tagsText, setTagsText] = useState('');
  const [telugu, setTelugu] = useState('');
  const [sanskrit, setSanskrit] = useState('');
  const [transliteration, setTransliteration] = useState('');
  const [meaning, setMeaning] = useState('');
  const [notes, setNotes] = useState('');
  const [learningStatus, setLearningStatus] = useState<LearningStatus>('New');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const baseCategories =
    availableCategories && availableCategories.length > 0
      ? availableCategories
      : [...DEFAULT_CATEGORIES, ...customCategories];
  const allCategories =
    sloka && !baseCategories.includes(sloka.category)
      ? [sloka.category, ...baseCategories]
      : baseCategories;

  useEffect(() => {
    if (!open || !sloka) return;
    setTitle(sloka.title);
    setCategory(sloka.category);
    setTagsText(sloka.tags.join(', '));
    setTelugu(sloka.telugu);
    setSanskrit(sloka.sanskrit);
    setTransliteration(sloka.transliteration);
    setMeaning(sloka.meaning);
    setNotes(sloka.notes);
    setLearningStatus(sloka.learningStatus);
    setNewCategoryDraft('');
    setShowAddCat(false);
    setError(null);
    setSaving(false);
    // Only reset draft when opening or switching to a different sloka
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, sloka?.id]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose, saving]);

  if (!open || !sloka) return null;

  const handleAddCategory = () => {
    const cleaned = newCategoryDraft.replace(/\s+/g, ' ').trim();
    if (!cleaned) return;
    if (!allCategories.includes(cleaned)) {
      onAddCustomCategory(cleaned);
    }
    setCategory(cleaned);
    setNewCategoryDraft('');
    setShowAddCat(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const check = validateTitle(title);
    if (!check.valid) {
      setError(check.error ?? 'Title is required.');
      return;
    }

    const tags = tagsText
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

    setSaving(true);
    try {
      await onSave(sloka.id, {
        title: check.cleaned,
        category,
        tags,
        telugu: telugu.trim(),
        sanskrit: sanskrit.trim(),
        transliteration: transliteration.trim(),
        meaning: meaning.trim(),
        notes: notes.trim(),
        learningStatus,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save changes.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-sloka-heading"
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-xl">
        <div className="flex items-center justify-between border-b border-line px-6 py-4">
          <h2 id="edit-sloka-heading" className="font-display text-xl font-semibold text-ink">
            Edit Sloka Details
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close edit modal"
            className="rounded-lg p-1.5 text-muted hover:bg-subtle hover:text-ink"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 space-y-4 overflow-y-auto p-6">
          {error && (
            <p
              role="alert"
              className="rounded-lg bg-red-50 px-3.5 py-2 text-xs font-medium text-red-700 dark:bg-red-950/60 dark:text-red-300"
            >
              {error}
            </p>
          )}

          <div>
            <label htmlFor="edit-title-input" className="block text-xs font-medium text-muted">
              Title (required)
            </label>
            <input
              id="edit-title-input"
              type="text"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                setError(null);
              }}
              className="mt-1 w-full rounded-lg border border-line bg-subtle px-3 py-2 text-sm font-medium text-ink focus:bg-surface"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <div className="flex items-center justify-between">
                <label htmlFor="edit-category-select" className="text-xs font-medium text-muted">
                  Category / Collection
                </label>
                <button
                  type="button"
                  onClick={() => setShowAddCat((p) => !p)}
                  className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-saffron hover:underline"
                >
                  <Plus className="h-3 w-3" aria-hidden="true" />
                  Custom
                </button>
              </div>
              {showAddCat ? (
                <div className="mt-1 flex gap-1.5">
                  <input
                    type="text"
                    value={newCategoryDraft}
                    onChange={(e) => setNewCategoryDraft(e.target.value)}
                    placeholder="New collection name"
                    className="min-w-0 flex-1 rounded-lg border border-line bg-subtle px-2.5 py-1.5 text-sm text-ink focus:bg-surface"
                  />
                  <button
                    type="button"
                    onClick={handleAddCategory}
                    className="rounded-lg bg-saffron px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    Add
                  </button>
                </div>
              ) : (
                <select
                  id="edit-category-select"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-line bg-subtle px-3 py-2 text-sm text-ink"
                >
                  {allCategories.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div>
              <label htmlFor="edit-status-select" className="block text-xs font-medium text-muted">
                Learning Status
              </label>
              <select
                id="edit-status-select"
                value={learningStatus}
                onChange={(e) => setLearningStatus(e.target.value as LearningStatus)}
                className="mt-1 w-full rounded-lg border border-line bg-subtle px-3 py-2 text-sm text-ink"
              >
                {LEARNING_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="edit-tags-input" className="block text-xs font-medium text-muted">
              Tags (comma separated)
            </label>
            <input
              id="edit-tags-input"
              type="text"
              value={tagsText}
              onChange={(e) => setTagsText(e.target.value)}
              placeholder="morning, shiva, peaceful"
              className="mt-1 w-full rounded-lg border border-line bg-subtle px-3 py-2 text-sm text-ink focus:bg-surface"
            />
          </div>

          <div>
            <label htmlFor="edit-telugu-input" className="block text-xs font-medium text-muted">
              Sloka Text — Telugu (తెలుగు)
            </label>
            <textarea
              id="edit-telugu-input"
              rows={2}
              value={telugu}
              onChange={(e) => setTelugu(e.target.value)}
              className="font-telugu mt-1 w-full rounded-lg border border-line bg-subtle px-3 py-2 text-sm text-ink focus:bg-surface"
            />
          </div>

          <div>
            <label htmlFor="edit-sanskrit-input" className="block text-xs font-medium text-muted">
              Sloka Text — Devanagari (देवनागरी)
            </label>
            <textarea
              id="edit-sanskrit-input"
              rows={2}
              value={sanskrit}
              onChange={(e) => setSanskrit(e.target.value)}
              className="font-devanagari mt-1 w-full rounded-lg border border-line bg-subtle px-3 py-2 text-sm text-ink focus:bg-surface"
            />
          </div>

          <div>
            <label htmlFor="edit-translit-input" className="block text-xs font-medium text-muted">
              English Transliteration
            </label>
            <textarea
              id="edit-translit-input"
              rows={2}
              value={transliteration}
              onChange={(e) => setTransliteration(e.target.value)}
              className="mt-1 w-full rounded-lg border border-line bg-subtle px-3 py-2 text-sm text-ink focus:bg-surface"
            />
          </div>

          <div>
            <label htmlFor="edit-meaning-input" className="block text-xs font-medium text-muted">
              Short Meaning
            </label>
            <textarea
              id="edit-meaning-input"
              rows={2}
              value={meaning}
              onChange={(e) => setMeaning(e.target.value)}
              className="mt-1 w-full rounded-lg border border-line bg-subtle px-3 py-2 text-sm text-ink focus:bg-surface"
            />
          </div>

          <div>
            <label htmlFor="edit-notes-input" className="block text-xs font-medium text-muted">
              Personal Notes
            </label>
            <textarea
              id="edit-notes-input"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="mt-1 w-full rounded-lg border border-line bg-subtle px-3 py-2 text-sm text-ink focus:bg-surface"
            />
          </div>

          <div className="flex items-center justify-end gap-3 border-t border-line pt-4">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="rounded-lg border border-line bg-surface px-4 py-2 text-sm font-medium text-ink hover:bg-subtle"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-saffron px-5 py-2 text-sm font-semibold text-white hover:bg-saffron-hover disabled:opacity-45"
            >
              {saving ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
