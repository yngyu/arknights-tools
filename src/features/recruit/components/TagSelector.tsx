import { RotateCcw, X } from 'lucide-react';
import { MAX_INPUT_TAGS, TAG_GROUPS } from '../constants.ts';
import type { RecruitTag } from '../types.ts';

interface TagSelectorProps {
  selectedTags: RecruitTag[];
  onToggleTag: (tag: RecruitTag) => void;
  onClearAll: () => void;
}

function getSelectedTagButtonClass(tag: RecruitTag): string {
  if (tag === '上級エリート') {
    return 'border-orange-400 bg-orange-500/25 text-orange-100 shadow-sm shadow-orange-500/20';
  }
  if (tag === 'エリート') {
    return 'border-amber-400 bg-amber-400/25 text-amber-100 shadow-sm shadow-amber-400/20';
  }
  if (tag === 'ロボット') {
    return 'border-sky-400 bg-sky-400/20 text-sky-100';
  }
  return 'border-amber-400/80 bg-amber-400/20 text-amber-100';
}

export function TagSelector({
  selectedTags,
  onToggleTag,
  onClearAll,
}: TagSelectorProps) {
  const isMaxReached = selectedTags.length >= MAX_INPUT_TAGS;

  return (
    <section className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold text-zinc-100">募集タグ選択</h2>
          <span
            className={`rounded-full px-2 py-0.5 text-xs font-medium ${
              isMaxReached
                ? 'bg-amber-400/20 text-amber-300'
                : 'bg-zinc-800 text-zinc-400'
            }`}
          >
            {selectedTags.length} / {MAX_INPUT_TAGS}
          </span>
        </div>

        {selectedTags.length > 0 && (
          <button
            type="button"
            onClick={onClearAll}
            className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-800 px-2.5 py-1 text-xs text-zinc-300 transition-colors hover:border-zinc-600 hover:bg-zinc-700 hover:text-zinc-100 cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>リセット</span>
          </button>
        )}
      </div>

      {/* Selected tag chips */}
      <div className="mb-4 flex min-h-10 flex-wrap items-center gap-2 rounded-lg border border-zinc-800/90 bg-zinc-950/60 px-3 py-2">
        {selectedTags.length === 0 ? (
          <span className="text-xs text-zinc-500">
            下のボタンから公開求人のタグを最大 {MAX_INPUT_TAGS}{' '}
            つ選択してください
          </span>
        ) : (
          selectedTags.map((tag) => (
            <button
              key={tag}
              type="button"
              onClick={() => onToggleTag(tag)}
              className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${getSelectedTagButtonClass(tag)}`}
            >
              <span>{tag}</span>
              <X className="h-3.5 w-3.5 opacity-80" />
            </button>
          ))
        )}
      </div>

      {/* Categorized tag grid */}
      <div className="space-y-3">
        {TAG_GROUPS.map((group) => (
          <div
            key={group.id}
            className="grid grid-cols-1 gap-2 sm:grid-cols-[5.5rem_1fr] sm:items-start"
          >
            <div className="pt-1.5 text-xs font-medium text-zinc-400">
              {group.label}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {group.tags.map((tag) => {
                const isSelected = selectedTags.includes(tag);
                const disabled = !isSelected && isMaxReached;

                return (
                  <button
                    key={tag}
                    type="button"
                    disabled={disabled}
                    onClick={() => onToggleTag(tag)}
                    className={`rounded-md border px-2.5 py-1.5 text-xs font-medium transition-all ${
                      isSelected
                        ? `${getSelectedTagButtonClass(tag)} cursor-pointer`
                        : disabled
                          ? 'border-zinc-800/60 bg-zinc-900/40 text-zinc-600 cursor-not-allowed'
                          : 'border-zinc-700/80 bg-zinc-800/70 text-zinc-200 hover:border-zinc-500 hover:bg-zinc-800 cursor-pointer'
                    }`}
                  >
                    {tag}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
