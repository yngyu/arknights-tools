import { Crown, Filter, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { RARITY_STYLE } from '../constants.ts';
import type { Rarity, RecruitCombinationResult } from '../types.ts';
import { OperatorBadge } from './OperatorBadge.tsx';

interface CombinationResultsProps {
  results: RecruitCombinationResult[];
}

const RARITY_LEGEND: readonly Rarity[] = [1, 2, 3, 4, 5, 6];

function getGuaranteeLabel(result: RecruitCombinationResult): {
  label: string;
  className: string;
  highlightCard: boolean;
} {
  const effectiveMin = result.minNonRobotRarity;

  if (effectiveMin === 6) {
    return {
      label: '★6 確定',
      className:
        'border-orange-400/70 bg-orange-500/25 text-orange-200 font-bold',
      highlightCard: true,
    };
  }
  if (effectiveMin === 5) {
    return {
      label: result.hasRobot ? '★5確定 / ★1' : '★5 確定',
      className: 'border-amber-400/70 bg-amber-400/25 text-amber-200 font-bold',
      highlightCard: true,
    };
  }
  if (effectiveMin === 4) {
    return {
      label: result.hasRobot ? '★4以上 / ★1' : '★4以上 確定',
      className:
        'border-violet-400/70 bg-violet-500/25 text-violet-200 font-bold',
      highlightCard: true,
    };
  }
  if (result.isGuaranteedRobot) {
    return {
      label: '★1 ロボット確定',
      className: 'border-sky-400/70 bg-sky-500/20 text-sky-200 font-bold',
      highlightCard: true,
    };
  }
  return {
    label:
      result.minRarity === result.maxRarity
        ? RARITY_STYLE[result.minRarity].label
        : `${RARITY_STYLE[result.minRarity].label}〜${RARITY_STYLE[result.maxRarity].label}`,
    className: 'border-zinc-700 bg-zinc-800 text-zinc-300',
    highlightCard: false,
  };
}

export function CombinationResults({ results }: CombinationResultsProps) {
  const [guaranteedOnly, setGuaranteedOnly] = useState(false);

  const guaranteedCount = results.filter(
    (r) => r.isGuaranteedHighRarity || r.isGuaranteedRobot,
  ).length;

  const visibleResults = guaranteedOnly
    ? results.filter((r) => r.isGuaranteedHighRarity || r.isGuaranteedRobot)
    : results;

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-semibold text-zinc-100">
            組み合わせ結果
          </h2>
          <span className="rounded-full bg-zinc-800 px-2 py-0.5 text-xs text-zinc-400">
            {results.length} 通り
          </span>
          {guaranteedCount > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/40 bg-amber-400/15 px-2 py-0.5 text-xs font-semibold text-amber-200">
              <Sparkles className="h-3 w-3" />
              確定枠 {guaranteedCount} 件
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Compact rarity border color legend */}
          <div
            className="flex items-center gap-2 rounded-md border border-zinc-800 bg-zinc-900/70 px-2 py-1 text-[11px] text-zinc-400"
            title="枠色の凡例"
          >
            {RARITY_LEGEND.map((r) => (
              <span key={r} className="inline-flex items-center gap-1">
                <span
                  className={`h-2.5 w-2.5 rounded-sm ${RARITY_STYLE[r].swatch}`}
                />
                <span className={RARITY_STYLE[r].text}>{r}</span>
              </span>
            ))}
          </div>

          {results.length > 0 && (
            <button
              type="button"
              onClick={() => setGuaranteedOnly((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                guaranteedOnly
                  ? 'border-amber-400/60 bg-amber-400/20 text-amber-200'
                  : 'border-zinc-700 bg-zinc-800/80 text-zinc-300 hover:border-zinc-600'
              }`}
            >
              <Filter className="h-3.5 w-3.5" />
              <span>★4以上・ロボット確定のみ</span>
            </button>
          )}
        </div>
      </div>

      {visibleResults.length === 0 ? (
        <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-8 text-center text-sm text-zinc-400">
          {guaranteedOnly && results.length > 0
            ? '★4以上確定または★1ロボット確定の組み合わせはありません。フィルタを解除すると全組み合わせを確認できます。'
            : '該当するオペレーターの組み合わせが見つかりませんでした。'}
        </div>
      ) : (
        <div className="space-y-3">
          {visibleResults.map((result) => {
            const guarantee = getGuaranteeLabel(result);

            return (
              <article
                key={result.tags.join('+')}
                className={`rounded-xl border p-3.5 transition-colors ${
                  guarantee.highlightCard
                    ? 'border-amber-400/35 bg-zinc-900/90 shadow-sm shadow-amber-500/5'
                    : 'border-zinc-800/90 bg-zinc-900/50'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 pb-2.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {result.tags.map((tag) => (
                      <span
                        key={tag}
                        className="rounded-md border border-zinc-700 bg-zinc-800 px-2.5 py-0.5 text-xs font-semibold text-zinc-100"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="text-xs text-zinc-500">
                      {result.operators.length} 名
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs ${guarantee.className}`}
                    >
                      {(result.minNonRobotRarity ?? 0) >= 5 && (
                        <Crown className="h-3.5 w-3.5" />
                      )}
                      {guarantee.label}
                    </span>
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap gap-2">
                  {result.operators.map((op) => (
                    <OperatorBadge key={op.id} operator={op} iconOnly />
                  ))}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
