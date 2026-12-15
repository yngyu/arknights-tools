import {
  AlertTriangle,
  BatteryCharging,
  Building2,
  CheckCircle2,
  Coins,
  Cpu,
  Factory,
  Flame,
  LayoutGrid,
  Sparkles,
  Store,
  Zap,
  ZapOff,
} from 'lucide-react';
import { LAYOUT_CONFIG, SCHEDULE_CONFIG } from '../constants.ts';
import type {
  BaseOperator,
  PatternOptimizationResult,
  ShiftEvaluation,
} from '../types.ts';
import { BaseOperatorIcon } from './BaseOperatorIcon.tsx';

interface ShiftDetailViewProps {
  result: PatternOptimizationResult;
  operatorById: ReadonlyMap<string, BaseOperator>;
  selectedShift: number | 'all';
  onSelectShift: (shift: number | 'all') => void;
}

const SHIFT_LABELS = ['シフト A', 'シフト B', 'シフト C'] as const;
const CONTROL_SLOTS = [0, 1, 2, 3, 4] as const;
const ROOM_SLOTS = [0, 1, 2] as const;

export function ShiftDetailView({
  result,
  operatorById,
  selectedShift,
  onSelectShift,
}: ShiftDetailViewProps) {
  const { best } = result;
  const { plan } = best;

  const activeShiftIndex =
    selectedShift !== 'all' && selectedShift >= plan.shiftCount
      ? 0
      : selectedShift;

  const fiammettaTargetOp = plan.fiammettaTargetId
    ? (operatorById.get(plan.fiammettaTargetId) ?? null)
    : null;

  const shiftIndicesToRender =
    activeShiftIndex === 'all'
      ? Array.from({ length: plan.shiftCount }, (_, i) => i)
      : [activeShiftIndex];

  const renderShiftCard = (shiftIdx: number) => {
    const assignment = plan.shifts[shiftIdx];
    const ev: ShiftEvaluation | undefined = best.shifts[shiftIdx];
    if (!assignment || !ev) return null;
    const p = ev.params;

    const paramChips: Array<{ label: string; value: string; tone: string }> =
      [];
    if (p.perception > 0) {
      paramChips.push({
        label: '知覚情報',
        value: `${Math.round(p.perception)}`,
        tone: 'border-violet-500/40 bg-violet-500/15 text-violet-200',
      });
    }
    if (p.worldlyPlight > 0) {
      paramChips.push({
        label: '俗世之憂',
        value: `${Math.round(p.worldlyPlight)}`,
        tone: 'border-teal-500/40 bg-teal-500/15 text-teal-200',
      });
    }
    if (p.passion > 0) {
      paramChips.push({
        label: 'パッション',
        value: `${p.passion}`,
        tone: 'border-pink-500/40 bg-pink-500/15 text-pink-200',
      });
    }
    if (p.monsterCuisine > 0) {
      paramChips.push({
        label: '魔物料理',
        value: `${p.monsterCuisine}`,
        tone: 'border-orange-500/40 bg-orange-500/15 text-orange-200',
      });
    }
    if (p.felvine > 0) {
      paramChips.push({
        label: 'マタタビ',
        value: `${p.felvine}`,
        tone: 'border-lime-500/40 bg-lime-500/15 text-lime-200',
      });
    }
    if (p.effectivePowerPlants > 3) {
      paramChips.push({
        label: '実効発電所数',
        value: `${p.effectivePowerPlants}`,
        tone: 'border-cyan-500/40 bg-cyan-500/15 text-cyan-200',
      });
    }
    if (p.rhineCount >= 2) {
      paramChips.push({
        label: 'ライン生命(基地)',
        value: `${p.rhineCount}人`,
        tone: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200',
      });
    }

    const renderOp = (
      id: string | null,
      roomType: Parameters<typeof BaseOperatorIcon>[0]['roomType'],
      zeroMorale = false,
      size: 'sm' | 'md' = 'md',
    ) => {
      if (!id) {
        return (
          <div
            className={`${size === 'sm' ? 'h-11 w-11' : 'h-12 w-12'} flex items-center justify-center rounded-lg border border-dashed border-zinc-800 bg-zinc-950/40 text-[10px] text-zinc-600`}
          >
            空き
          </div>
        );
      }
      const op = operatorById.get(id);
      if (!op) return null;
      return (
        <BaseOperatorIcon
          key={`${roomType}-${id}`}
          operator={op}
          roomType={roomType}
          moraleDrainPerHour={ev.moraleDrainPerHour[id]}
          isFiammettaTarget={
            best.morale.fiammettaActive && plan.fiammettaTargetId === id
          }
          isZeroMorale={zeroMorale}
          size={size}
        />
      );
    };

    const hasSupportRooms =
      assignment.hire !== null ||
      assignment.dormBuffs.length > 0 ||
      assignment.meeting.length > 0 ||
      assignment.workshop !== null ||
      assignment.training.length > 0;

    return (
      <div
        key={shiftIdx}
        className="space-y-4 rounded-xl border border-zinc-800 bg-zinc-900/45 p-4"
      >
        {/* Shift header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 pb-3">
          <div className="flex items-center gap-2">
            <span className="rounded-md bg-amber-400/15 px-2.5 py-1 text-xs font-bold text-amber-200">
              {SHIFT_LABELS[shiftIdx] ?? `シフト ${shiftIdx + 1}`}
            </span>
            <span className="text-xs text-zinc-400">
              ドローン回復{' '}
              <strong className="font-mono text-emerald-300">
                {Math.round(ev.dronesPerHour * 24)}
              </strong>{' '}
              機/日換算
            </span>
          </div>

          {paramChips.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {paramChips.map((chip) => (
                <span
                  key={chip.label}
                  className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${chip.tone}`}
                >
                  {chip.label}: <span className="font-mono">{chip.value}</span>
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Control Center & Power Plants */}
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          <div className="rounded-lg border border-zinc-800/80 bg-zinc-950/50 p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
                <Cpu className="h-3.5 w-3.5 text-amber-300" />
                制御中枢 ({assignment.control.length}/5)
              </span>
              {ev.globalDormRecoveryBonus > 0 && (
                <span className="text-[11px] text-emerald-300">
                  全宿舎 +{ev.globalDormRecoveryBonus.toFixed(2)}/h
                </span>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              {CONTROL_SLOTS.map((slot) => {
                const opId = assignment.control[slot] ?? null;
                return (
                  <div key={`ctrl-${opId ?? `empty-${slot}`}`}>
                    {renderOp(opId, 'CONTROL')}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="rounded-lg border border-zinc-800/80 bg-zinc-950/50 p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
                <BatteryCharging className="h-3.5 w-3.5 text-emerald-300" />
                発電所 (3室)
              </span>
              <span className="font-mono text-[11px] text-emerald-300">
                {ev.powerRooms
                  .map((pw) =>
                    pw.zeroMoraleAllowed
                      ? '0%(体力0)'
                      : `+${Math.round(pw.droneSpeedBonusPct)}%`,
                  )
                  .join(' / ')}
              </span>
            </div>
            <div className="flex flex-wrap gap-3">
              {ev.powerRooms.map((pw) => (
                <div
                  key={`pow-${pw.roomIndex}`}
                  className="flex items-center gap-1.5"
                >
                  {renderOp(pw.operator, 'POWER', pw.zeroMoraleAllowed)}
                  <div className="text-[11px] text-zinc-400">
                    <div>発電{pw.roomIndex + 1}</div>
                    <div
                      className={`font-mono font-semibold ${
                        pw.zeroMoraleAllowed
                          ? 'text-cyan-300'
                          : 'text-emerald-300'
                      }`}
                    >
                      {pw.zeroMoraleAllowed
                        ? '体力0常駐'
                        : `+${Math.round(pw.droneSpeedBonusPct)}%`}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Trading Posts */}
        <div>
          <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
            <Store className="h-3.5 w-3.5 text-sky-300" />
            貿易所 ({ev.tradingRooms.length}室)
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {ev.tradingRooms.map((tr) => {
              const isDroneTarget =
                best.drones.tradingTarget?.shiftIndex === shiftIdx &&
                best.drones.tradingTarget?.roomIndex === tr.roomIndex;
              return (
                <div
                  key={`tr-${tr.roomIndex}`}
                  className="rounded-lg border border-sky-500/25 bg-sky-950/20 p-3"
                >
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-1">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-semibold text-sky-200">
                        貿易所 {tr.roomIndex + 1}
                      </span>
                      <span className="rounded bg-sky-500/20 px-1.5 py-0.5 font-mono text-[11px] font-bold text-sky-200">
                        +{Math.round(tr.efficiencyBonusPct)}%
                      </span>
                      {tr.specialMode && (
                        <span className="rounded bg-amber-400/15 px-1.5 py-0.5 text-[10px] text-amber-200">
                          {tr.specialMode}
                        </span>
                      )}
                      {isDroneTarget && (
                        <span className="inline-flex items-center gap-0.5 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-200">
                          <Zap className="h-2.5 w-2.5" />
                          ドローン加速先
                        </span>
                      )}
                    </div>
                    <span className="font-mono text-[11px] text-zinc-400">
                      {Math.round(tr.lmdPerHour * 24).toLocaleString()}幣 / 純金
                      {(tr.goldPerHour * 24).toFixed(1)}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {ROOM_SLOTS.map((slot) => {
                      const opId = tr.operators[slot] ?? null;
                      return (
                        <div
                          key={`tr-${tr.roomIndex}-${opId ?? `empty-${slot}`}`}
                        >
                          {renderOp(opId, 'TRADING')}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Factories */}
        <div>
          <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
            <Factory className="h-3.5 w-3.5 text-amber-300" />
            製造所 ({ev.manufactureRooms.length}室)
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {ev.manufactureRooms.map((mf) => {
              const isGold = mf.item === 'GOLD';
              const isDroneTarget =
                (isGold &&
                  best.drones.goldTarget?.shiftIndex === shiftIdx &&
                  best.drones.goldTarget?.roomIndex === mf.roomIndex) ||
                (!isGold &&
                  best.drones.expTarget?.shiftIndex === shiftIdx &&
                  best.drones.expTarget?.roomIndex === mf.roomIndex);

              return (
                <div
                  key={`mf-${mf.roomIndex}`}
                  className={`rounded-lg border p-3 ${
                    isGold
                      ? 'border-amber-500/30 bg-amber-950/15'
                      : 'border-indigo-500/30 bg-indigo-950/15'
                  }`}
                >
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-1">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                          isGold
                            ? 'bg-amber-400/20 text-amber-200'
                            : 'bg-indigo-400/20 text-indigo-200'
                        }`}
                      >
                        {isGold ? '純金' : '作戦記録'}
                      </span>
                      <span className="text-xs font-semibold text-zinc-200">
                        製造所 {mf.roomIndex + 1}
                      </span>
                      <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[11px] font-bold text-zinc-100">
                        +{Math.round(mf.efficiencyBonusPct)}%
                      </span>
                      {isDroneTarget && (
                        <span className="inline-flex items-center gap-0.5 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-200">
                          <Zap className="h-2.5 w-2.5" />
                          加速
                        </span>
                      )}
                    </div>
                    <span className="font-mono text-[11px] text-zinc-400">
                      {isGold
                        ? `${(mf.goldPerHour * 24).toFixed(1)}個/日`
                        : `${Math.round(mf.expPerHour * 24).toLocaleString()}EXP/日`}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {ROOM_SLOTS.map((slot) => {
                      const opId = mf.operators[slot] ?? null;
                      return (
                        <div
                          key={`mf-${mf.roomIndex}-${opId ?? `empty-${slot}`}`}
                        >
                          {renderOp(opId, 'MANUFACTURE')}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Support / Synergy Rooms (HR Office, Dorm Buffs, Meeting, Workshop, Training) */}
        {hasSupportRooms && (
          <div className="rounded-lg border border-zinc-800/80 bg-zinc-950/40 p-3">
            <div className="mb-2 text-xs font-semibold text-zinc-300">
              事務室・宿舎バフ・シナジー支援枠
            </div>
            <div className="flex flex-wrap items-start gap-4">
              {assignment.hire && (
                <div>
                  <div className="mb-1 text-[10px] text-zinc-400">事務室</div>
                  {renderOp(assignment.hire, 'HIRE', false, 'sm')}
                </div>
              )}
              {assignment.dormBuffs.length > 0 && (
                <div>
                  <div className="mb-1 text-[10px] text-zinc-400">
                    宿舎常駐バフ ({assignment.dormBuffs.length}枠占有)
                  </div>
                  <div className="flex gap-1.5">
                    {assignment.dormBuffs.map((id) =>
                      renderOp(id, 'DORMITORY', false, 'sm'),
                    )}
                  </div>
                </div>
              )}
              {assignment.workshop && (
                <div>
                  <div className="mb-1 text-[10px] text-zinc-400">
                    加工所 (シナジー)
                  </div>
                  {renderOp(assignment.workshop, 'WORKSHOP', false, 'sm')}
                </div>
              )}
              {assignment.training.length > 0 && (
                <div>
                  <div className="mb-1 text-[10px] text-zinc-400">
                    訓練室 (シナジー)
                  </div>
                  <div className="flex gap-1.5">
                    {assignment.training.map((id) =>
                      renderOp(id, 'TRAINING', false, 'sm'),
                    )}
                  </div>
                </div>
              )}
              {assignment.meeting.length > 0 && (
                <div>
                  <div className="mb-1 text-[10px] text-zinc-400">
                    応接室 (シナジー)
                  </div>
                  <div className="flex gap-1.5">
                    {assignment.meeting.map((id) =>
                      renderOp(id, 'MEETING', false, 'sm'),
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <section className="space-y-4">
      {/* Detail header & metrics */}
      <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Building2 className="h-4 w-4 text-amber-300" />
              <h3 className="text-base font-bold text-zinc-100">
                {LAYOUT_CONFIG[result.layout].label} ×{' '}
                {SCHEDULE_CONFIG[result.schedule].label}
              </h3>
              <span className="rounded-md bg-zinc-800 px-2 py-0.5 text-xs font-semibold text-zinc-200">
                {plan.shiftCount}セット交代
              </span>
              {best.morale.feasible ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-0.5 text-xs font-semibold text-emerald-200">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  体力・宿舎ローテ正常
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full border border-rose-500/40 bg-rose-500/15 px-2.5 py-0.5 text-xs font-semibold text-rose-200">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  体力不足あり（所持キャラ不足）
                </span>
              )}
            </div>
            <p className="mt-1 text-xs text-zinc-400">
              {SCHEDULE_CONFIG[result.schedule].description} ・ 計算時間{' '}
              {result.elapsedMs}ms（{result.iterations.toLocaleString()}回評価）
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {best.morale.fiammettaActive && fiammettaTargetOp && (
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-orange-500/40 bg-orange-500/15 px-2.5 py-1 text-xs font-medium text-orange-200">
                <Flame className="h-3.5 w-3.5" />
                フィアメッタ交換先: <strong>{fiammettaTargetOp.name}</strong>
              </span>
            )}
            {best.shifts.some((s) =>
              s.powerRooms.some((pw) => pw.zeroMoraleAllowed),
            ) && (
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-2.5 py-1 text-xs font-medium text-cyan-200">
                <ZapOff className="h-3.5 w-3.5" />
                Lancet-2 体力0常駐運用
              </span>
            )}
          </div>
        </div>

        {/* Economics & Drone Breakdown */}
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg border border-amber-400/25 bg-amber-400/10 p-3">
            <div className="text-[11px] text-amber-200/80">
              1日あたり獲得理性合計
            </div>
            <div className="mt-1 font-mono text-2xl font-bold text-amber-200">
              {best.totalSanityPerDay.toFixed(1)}
              <span className="ml-1 text-xs font-normal text-amber-200/80">
                理性
              </span>
            </div>
            <div className="mt-1 text-[11px] text-zinc-300">
              幣 {best.lmdSanityPerDay.toFixed(1)} + EXP{' '}
              {best.expSanityPerDay.toFixed(1)}
            </div>
          </div>

          <div className="rounded-lg border border-zinc-800 bg-zinc-950/60 p-3">
            <div className="flex items-center gap-1 text-[11px] text-zinc-400">
              <Coins className="h-3.5 w-3.5 text-amber-300" />
              純金収支 & 龍門幣 / 日
            </div>
            <div className="mt-1 font-mono text-lg font-bold text-zinc-100">
              {Math.round(best.lmdPerDay).toLocaleString()}{' '}
              <span className="text-xs font-normal text-zinc-400">幣</span>
            </div>
            <div className="mt-1 text-[11px] text-zinc-400">
              純金 生産 {best.goldProducedPerDay.toFixed(1)} / 消費{' '}
              {best.goldConsumedPerDay.toFixed(1)} 個
              {best.goldStarved && (
                <span className="ml-1 text-rose-300">(純金不足で頭打ち)</span>
              )}
            </div>
          </div>

          <div className="rounded-lg border border-zinc-800 bg-zinc-950/60 p-3">
            <div className="flex items-center gap-1 text-[11px] text-zinc-400">
              <Sparkles className="h-3.5 w-3.5 text-sky-300" />
              作戦記録 EXP / 日
            </div>
            <div className="mt-1 font-mono text-lg font-bold text-zinc-100">
              {Math.round(best.expPerDay).toLocaleString()}{' '}
              <span className="text-xs font-normal text-zinc-400">EXP</span>
            </div>
            <div className="mt-1 text-[11px] text-zinc-400">
              中級作戦記録 約 {(best.expPerDay / 1000).toFixed(1)} 枚相当
            </div>
          </div>

          <div className="rounded-lg border border-zinc-800 bg-zinc-950/60 p-3">
            <div className="flex items-center gap-1 text-[11px] text-zinc-400">
              <Zap className="h-3.5 w-3.5 text-emerald-300" />
              ドローン最適配分 ({Math.round(best.drones.totalDronesPerDay)}
              機/日)
            </div>
            <div className="mt-1.5 space-y-0.5 font-mono text-xs text-zinc-200">
              <div>
                純金加速:{' '}
                <strong className="text-amber-200">
                  {Math.round(best.drones.dronesToGold)}
                </strong>{' '}
                機
              </div>
              <div>
                貿易加速:{' '}
                <strong className="text-sky-200">
                  {Math.round(best.drones.dronesToTrading)}
                </strong>{' '}
                機
              </div>
              <div>
                記録加速:{' '}
                <strong className="text-indigo-200">
                  {Math.round(best.drones.dronesToExp)}
                </strong>{' '}
                機
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Shift selector tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {Array.from({ length: plan.shiftCount }, (_, i) => {
            const active = activeShiftIndex === i;
            return (
              <button
                key={SHIFT_LABELS[i]}
                type="button"
                onClick={() => onSelectShift(i)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'border-amber-400/60 bg-amber-400/15 text-amber-200'
                    : 'border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                }`}
              >
                {SHIFT_LABELS[i]}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => onSelectShift('all')}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
              activeShiftIndex === 'all'
                ? 'border-amber-400/60 bg-amber-400/15 text-amber-200'
                : 'border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
            }`}
          >
            <LayoutGrid className="h-3.5 w-3.5" />
            全シフト表示
          </button>
        </div>

        <p className="text-[11px] text-zinc-400">
          アイコンにカーソルを合わせるとオペレーター名・基地スキル・体力消費を確認できます
        </p>
      </div>

      {/* Shift Cards */}
      <div className="space-y-4">
        {shiftIndicesToRender.map((idx) => renderShiftCard(idx))}
      </div>
    </section>
  );
}
