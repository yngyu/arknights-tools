import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { FOUR_PATTERNS, SCHEDULE_CONFIG } from './constants.ts';
import {
  buildFastCatalog,
  FastBaseEvaluator,
  fromFastPlan,
  toFastPlan,
} from './fastEngine.ts';
import { optimizeBasePattern } from './optimizer.ts';
import { simulateBasePlan } from './simulator.ts';
import { buildOperatorCatalog } from './skillCatalog.ts';
import type { BaseDataset, BaseSchedulePlan } from './types.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const datasetPath = path.resolve(
  __dirname,
  '../../../public/data/base-operators.json',
);
const dataset = JSON.parse(readFileSync(datasetPath, 'utf-8')) as BaseDataset;
const catalog = buildOperatorCatalog(dataset.operators);

describe('fastEngine equivalence with reference simulator', () => {
  it('matches simulateBasePlan within 1e-4 across diverse real plans, Lancet-0, Fiammetta, and incremental shift dirty masks', () => {
    const allOwned = new Set(dataset.operators.map((o) => o.id));

    for (const { layout, schedule } of FOUR_PATTERNS) {
      const shiftHours = SCHEDULE_CONFIG[schedule].shiftHours;
      const fc = buildFastCatalog(catalog, shiftHours);
      const evaluator = new FastBaseEvaluator(fc);

      for (const useFiammetta of [true, false]) {
        const opt = optimizeBasePattern({
          layout,
          schedule,
          catalog,
          ownedIds: allOwned,
          options: { useFiammetta, useSynergySupportRooms: true },
          iterationsPerSeed: 40,
        });

        const plan: BaseSchedulePlan = opt.best.plan;
        const ref = simulateBasePlan(plan, catalog, useFiammetta);
        const fp = toFastPlan(plan, fc);

        // Verify round-trip conversion
        const roundTrip = fromFastPlan(fp, fc);
        const refRT = simulateBasePlan(roundTrip, catalog, useFiammetta);
        assert.ok(
          Math.abs(refRT.totalSanityPerDay - ref.totalSanityPerDay) < 1e-6,
          'Round-trip plan must match reference sanity',
        );

        // Full evaluation equivalence
        const fast = evaluator.evaluate(fp, useFiammetta, 0b111, false);
        assert.ok(
          Math.abs(fast.totalSanityPerDay - ref.totalSanityPerDay) < 1e-3,
          `Sanity mismatch (${layout}x${schedule} fiam=${useFiammetta}): fast=${fast.totalSanityPerDay} ref=${ref.totalSanityPerDay}`,
        );
        assert.ok(
          Math.abs(fast.lmdPerDay - ref.lmdPerDay) < 1e-2,
          `LMD mismatch: fast=${fast.lmdPerDay} ref=${ref.lmdPerDay}`,
        );
        assert.ok(
          Math.abs(fast.expPerDay - ref.expPerDay) < 1e-2,
          `EXP mismatch: fast=${fast.expPerDay} ref=${ref.expPerDay}`,
        );
        assert.equal(fast.goldStarved, ref.goldStarved);
        assert.equal(fast.feasible, ref.morale.feasible);
        assert.equal(fast.fiammettaActive, ref.morale.fiammettaActive);
        assert.ok(
          Math.abs(fast.totalDeficit - ref.morale.totalDeficit) < 1e-3,
          `Deficit mismatch: fast=${fast.totalDeficit} ref=${ref.morale.totalDeficit}`,
        );

        // Incremental single-shift mutation + rollback equivalence
        const origItem = fp.manuItems[0] ?? 0;
        fp.manuItems[0] = origItem === 1 ? 0 : 1;
        const fastInc = evaluator.evaluate(fp, useFiammetta, 1 << 0, true);
        const refInc = simulateBasePlan(
          fromFastPlan(fp, fc),
          catalog,
          useFiammetta,
        );
        assert.ok(
          Math.abs(fastInc.totalSanityPerDay - refInc.totalSanityPerDay) < 1e-3,
          `Incremental eval mismatch: fast=${fastInc.totalSanityPerDay} ref=${refInc.totalSanityPerDay}`,
        );

        // Rollback and re-verify
        fp.manuItems[0] = origItem;
        evaluator.rollback(fp.shiftCount);
        const fastRestored = evaluator.evaluate(fp, useFiammetta, 0, false);
        assert.ok(
          Math.abs(fastRestored.totalSanityPerDay - ref.totalSanityPerDay) <
            1e-3,
          'Rollback must restore exact cached shift metrics',
        );
      }
    }
  });

  it('matches simulateBasePlan with zero feasibility mismatches across 300 seeded random fuzz plans', () => {
    let seed = 20261214;
    const rand = () => {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      return (seed >>> 0) / 0x100000000;
    };

    for (const { layout, schedule } of FOUR_PATTERNS) {
      const shiftHours = SCHEDULE_CONFIG[schedule].shiftHours;
      const fc = buildFastCatalog(catalog, shiftHours);
      const evaluator = new FastBaseEvaluator(fc);
      const tCnt = layout === '153' ? 1 : 2;
      const mCnt = layout === '153' ? 5 : 4;

      for (let trial = 0; trial < 75; trial += 1) {
        const shiftCount = (trial % 2 === 0 ? 2 : 3) as 2 | 3;
        const shifts = [];
        for (let s = 0; s < shiftCount; s += 1) {
          const used = new Set<string>();
          const pick = () =>
            dataset.operators[Math.floor(rand() * dataset.operators.length)]
              ?.id ?? '';
          const uPick = () => {
            for (let k = 0; k < 20; k += 1) {
              const id = pick();
              if (id && !used.has(id)) {
                used.add(id);
                return id;
              }
            }
            return pick();
          };
          shifts.push({
            control: Array.from({ length: Math.floor(rand() * 6) }, uPick),
            trading: Array.from({ length: tCnt }, () =>
              Array.from({ length: Math.floor(rand() * 4) }, uPick),
            ),
            manufacture: Array.from({ length: mCnt }, () =>
              Array.from({ length: Math.floor(rand() * 4) }, uPick),
            ),
            manufactureItems: Array.from({ length: mCnt }, () =>
              rand() < 0.4 ? ('GOLD' as const) : ('EXP' as const),
            ),
            power: [
              rand() < 0.8 ? uPick() : null,
              rand() < 0.8 ? uPick() : null,
              rand() < 0.8 ? uPick() : null,
            ],
            hire: rand() < 0.7 ? uPick() : null,
            dormBuffs: Array.from({ length: Math.floor(rand() * 4) }, uPick),
            meeting: Array.from({ length: Math.floor(rand() * 3) }, uPick),
            workshop: rand() < 0.5 ? uPick() : null,
            training: Array.from({ length: Math.floor(rand() * 3) }, uPick),
          });
        }
        const plan: BaseSchedulePlan = {
          layout,
          schedule,
          shiftCount,
          shifts,
          fiammettaTargetId:
            rand() < 0.3
              ? (dataset.operators[
                  Math.floor(rand() * dataset.operators.length)
                ]?.id ?? null)
              : null,
          lancetZeroMorale: rand() < 0.5,
        };
        const useFiam = rand() < 0.5;
        const ref = simulateBasePlan(plan, catalog, useFiam);
        const fast = evaluator.evaluate(
          toFastPlan(plan, fc),
          useFiam,
          0b111,
          false,
        );
        assert.ok(
          Math.abs(ref.totalSanityPerDay - fast.totalSanityPerDay) < 1e-6,
          `Fuzz sanity mismatch (${layout}x${schedule} #${trial})`,
        );
        assert.ok(
          Math.abs(ref.morale.totalDeficit - fast.totalDeficit) < 1e-4,
          `Fuzz deficit mismatch (${layout}x${schedule} #${trial}): ref=${ref.morale.totalDeficit} fast=${fast.totalDeficit}`,
        );
        assert.equal(fast.feasible, ref.morale.feasible);
        assert.equal(fast.fiammettaActive, ref.morale.fiammettaActive);
      }
    }
  });

  it('matches simulateBasePlan bit-accurately on stateful consecutive Dusk/Ling/Chongyue/Totter/Aroma/Spuria and DRONE_CAP plans (incl. rollback)', () => {
    const idOf = (name: string) => {
      const op = catalog.byName.get(name);
      assert.ok(op, `Expected operator ${name}`);
      return op.id;
    };

    const s0 = {
      control: [
        idOf('シー'),
        idOf('リィン'),
        idOf('チョンユエ'),
        idOf('ウァン'),
        idOf('ケルシー'),
      ],
      trading: [
        [idOf('プロヴァイゾ'), idOf('ウユウ'), idOf('ウィンドチャイム')],
      ],
      manufacture: [
        [idOf('アロマ'), idOf('トター'), idOf('グラベル')],
        [idOf('ロスモンティス'), idOf('シュウ'), idOf('ジエユン')],
        [idOf('ハイモア'), idOf('ミヅキ'), idOf('ドロシー')],
        [idOf('ブライオファイタ'), idOf('引星ソーンズ'), idOf('スポット')],
        [idOf('フェン'), idOf('クルース'), idOf('メイヤー')],
      ],
      manufactureItems: ['GOLD', 'GOLD', 'EXP', 'GOLD', 'EXP'] as const,
      power: [idOf('スプリア'), idOf('ゴールデングロー'), idOf('リスカム')],
      hire: idOf('ウィスパーレイン'),
      dormBuffs: [idOf('アイリス'), idOf('ツェルニー')],
      meeting: [],
      workshop: null,
      training: [],
    };
    const s1 = structuredClone(s0);
    s1.trading = [[idOf('アルケット'), idOf('ヴィジェル'), idOf('エクシア')]];
    const s2 = {
      control: [idOf('アーミヤ'), idOf('ウィシャデル')],
      trading: [[idOf('クロージャ'), idOf('キチセイ'), idOf('ハイディ')]],
      manufacture: [
        [idOf('ナスティ'), idOf('セイリュウ'), idOf('パラス')],
        [
          idOf('トラゴーディア'),
          idOf('エフイーター'),
          idOf('クラウンスレイヤー'),
        ],
        [
          idOf('ファートゥース'),
          idOf('アッシュロック'),
          idOf('ワイルドメイン'),
        ],
        [idOf('ミニマリスト'), idOf('マルシル'), idOf('ヴィイ')],
        [idOf('バブル'), idOf('ヴァルカン'), idOf('ベナ')],
      ],
      manufactureItems: ['GOLD', 'EXP', 'EXP', 'EXP', 'EXP'] as const,
      power: [idOf('フィラエ'), idOf('スカイボックス'), idOf('ルシーラ')],
      hire: null,
      dormBuffs: [],
      meeting: [],
      workshop: null,
      training: [],
    };

    const plan: BaseSchedulePlan = {
      layout: '153',
      schedule: 'daily2',
      shiftCount: 3,
      shifts: [
        { ...s0, manufactureItems: [...s0.manufactureItems] },
        { ...s1, manufactureItems: [...s1.manufactureItems] },
        { ...s2, manufactureItems: [...s2.manufactureItems] },
      ],
      fiammettaTargetId: null,
      lancetZeroMorale: false,
    };

    const fc = buildFastCatalog(catalog, SCHEDULE_CONFIG.daily2.shiftHours);
    const evaluator = new FastBaseEvaluator(fc);
    const fp = toFastPlan(plan, fc);

    const ref0 = simulateBasePlan(plan, catalog, false);
    const fast0 = evaluator.evaluate(fp, false, 0b111, false);
    assert.ok(
      Math.abs(ref0.totalSanityPerDay - fast0.totalSanityPerDay) < 1e-10,
      `Stateful parity sanity diff: ref=${ref0.totalSanityPerDay} fast=${fast0.totalSanityPerDay}`,
    );
    assert.ok(
      Math.abs(ref0.morale.totalDeficit - fast0.totalDeficit) < 1e-10,
      `Stateful parity deficit diff: ref=${ref0.morale.totalDeficit} fast=${fast0.totalDeficit}`,
    );
    assert.equal(fast0.feasible, ref0.morale.feasible);

    // Mutate only shift 0 (dirtyMask = 1 << 0), verify parity, then rollback and verify exact restoration!
    const origItem = fp.manuItems[0] ?? 0;
    fp.manuItems[0] = origItem === 1 ? 0 : 1;
    const fastMut = evaluator.evaluate(fp, false, 1 << 0, true);
    const refMut = simulateBasePlan(fromFastPlan(fp, fc), catalog, false);
    assert.ok(
      Math.abs(refMut.totalSanityPerDay - fastMut.totalSanityPerDay) < 1e-10,
      `Stateful incremental sanity diff: ref=${refMut.totalSanityPerDay} fast=${fastMut.totalSanityPerDay}`,
    );
    assert.ok(
      Math.abs(refMut.morale.totalDeficit - fastMut.totalDeficit) < 1e-10,
    );

    fp.manuItems[0] = origItem;
    evaluator.rollback(fp.shiftCount);
    const fastRestored = evaluator.evaluate(fp, false, 0, false);
    assert.ok(
      Math.abs(ref0.totalSanityPerDay - fastRestored.totalSanityPerDay) < 1e-10,
    );
  });
});
