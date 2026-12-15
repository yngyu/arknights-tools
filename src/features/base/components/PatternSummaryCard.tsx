import {
  AlertTriangle,
  CheckCircle2,
  Coins,
  Crown,
  Flame,
  Loader2,
  Sparkles,
  Zap,
} from 'lucide-react';
import { LAYOUT_CONFIG, SCHEDULE_CONFIG } from '../constants.ts';
import type {
  BaseLayoutId,
  PatternOptimizationResult,
  ShiftScheduleId,
} from '../types.ts';

interface PatternSummaryCardProps {
  layout: BaseLayoutId;
  schedule: ShiftScheduleId;
  result: PatternOptimizationResult | null;
  progress: number;
  running: boolean;
  selected: boolean;
  isTopPattern: boolean;
  onSelect: () => void;
}

export function PatternSummaryCard({
  layout,
  schedule,
  result,
  progress,
  running,
  selected,
  isTopPattern,
  onSelect,
}: PatternSummaryCardProps) {
  const layoutCfg = LAYOUT_CONFIG[layout];
  const scheduleCfg = SCHEDULE_CONFIG[schedule];
  const best = result?.best ?? null;

  return (
    <button
      type="button"
      onClick={onSelect}
      disabled={!best}
      className={`group relative flex flex-col rounded-xl border p-4 text-left transition-all ${
        selected
          ? 'border-amber-400/70 bg-amber-400/10 shadow-lg shadow-amber-500/10'
          : best
            ? 'border-zinc-800 bg-zinc-900/60 hover:border-zinc-700 hover:bg-zinc-900 cursor-pointer'
            : 'border-zinc-800/70 bg-zinc-900/30 opacity-80'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <span className="rounded bg-zinc-800 px-2 py-0.5 font-mono text-xs font-bold text-amber-300">
              {layoutCfg.label}
            </span>
            <span className="text-sm font-semibold text-zinc-100">
              {scheduleCfg.label}
            </span>
          </div>
          <p className="mt-1 text-[11px] text-zinc-400">
            {layoutCfg.description}
          </p>
        </div>

        {isTopPattern && best && (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-400/50 bg-amber-400/20 px-2 py-0.5 text-[11px] font-semibold text-amber-200">
            <Crown className="h-3 w-3" />
            最高効率
          </span>
        )}
      </div>

      {running && !best ? (
        <div className="mt-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span className="inline-flex items-center gap-1.5">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-300" />
              最適化計算中...
            </span>
            <span className="font-mono">{Math.round(progress * 100)}%</span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
            <div
              className="h-full rounded-full bg-amber-400 transition-all duration-150"
              style={{ width: `${Math.max(5, Math.round(progress * 100))}%` }}
            />
          </div>
        </div>
      ) : best ? (
        <div className="mt-3 space-y-2.5">
          <div className="flex items-baseline justify-between gap-2 border-b border-zinc-800/80 pb-2.5">
            <div>
              <div className="text-[11px] text-zinc-400">
                1日あたり獲得理性 (CE-6 / LS-6換算)
              </div>
              <div className="mt-0.5 flex items-baseline gap-1.5">
                <span className="font-mono text-2xl font-bold tracking-tight text-amber-200">
                  {best.totalSanityPerDay.toFixed(1)}
                </span>
                <span className="text-xs text-zinc-400">理性 / 日</span>
              </div>
            </div>

            <div className="flex flex-col items-end gap-1">
              <span className="rounded-md bg-zinc-800/90 px-2 py-0.5 text-[11px] font-medium text-zinc-200">
                {best.plan.shiftCount}セット交代
              </span>
              {best.morale.feasible ? (
                <span className="inline-flex items-center gap-1 text-[11px] text-emerald-300">
                  <CheckCircle2 className="h-3 w-3" />
                  体力破綻なし
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-[11px] text-rose-300">
                  <AlertTriangle className="h-3 w-3" />
                  体力不足あり
                </span>
              )}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 text-xs">
            <div className="rounded-lg bg-zinc-950/60 px-2 py-1.5">
              <div className="flex items-center gap-1 text-[10px] text-zinc-400">
                <Coins className="h-3 w-3 text-amber-300" />
                龍門幣
              </div>
              <div className="mt-0.5 font-mono font-semibold text-zinc-100">
                {Math.round(best.lmdPerDay).toLocaleString()}
              </div>
            </div>
            <div className="rounded-lg bg-zinc-950/60 px-2 py-1.5">
              <div className="flex items-center gap-1 text-[10px] text-zinc-400">
                <Sparkles className="h-3 w-3 text-sky-300" />
                作戦記録
              </div>
              <div className="mt-0.5 font-mono font-semibold text-zinc-100">
                {Math.round(best.expPerDay).toLocaleString()}
              </div>
            </div>
            <div className="rounded-lg bg-zinc-950/60 px-2 py-1.5">
              <div className="flex items-center gap-1 text-[10px] text-zinc-400">
                <Zap className="h-3 w-3 text-emerald-300" />
                ドローン
              </div>
              <div className="mt-0.5 font-mono font-semibold text-zinc-100">
                {Math.round(best.drones.totalDronesPerDay)}
                <span className="ml-0.5 text-[10px] font-normal text-zinc-400">
                  機
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-zinc-400">
            <span className="truncate">{best.strategySummary}</span>
            {best.morale.fiammettaActive && (
              <span className="inline-flex shrink-0 items-center gap-0.5 text-orange-300">
                <Flame className="h-3 w-3" />
                フィアメッタ
              </span>
            )}
          </div>
        </div>
      ) : (
        <div className="mt-4 text-xs text-zinc-500">
          「最適化を実行」を押すと計算されます
        </div>
      )}
    </button>
  );
}
