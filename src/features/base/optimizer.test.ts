import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { FOUR_PATTERNS } from './constants.ts';
import { optimizeBasePattern } from './optimizer.ts';
import { simulateBasePlan } from './simulator.ts';
import { buildOperatorCatalog } from './skillCatalog.ts';
import type { BaseDataset } from './types.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const datasetPath = path.resolve(
  __dirname,
  '../../../public/data/base-operators.json',
);
const dataset = JSON.parse(readFileSync(datasetPath, 'utf-8')) as BaseDataset;
const catalog = buildOperatorCatalog(dataset.operators);

describe('base optimizer', () => {
  it('produces feasible high-sanity plans for all 4 patterns on a full roster', () => {
    const allOwned = new Set(dataset.operators.map((o) => o.id));
    for (const { layout, schedule } of FOUR_PATTERNS) {
      const res = optimizeBasePattern({
        layout,
        schedule,
        catalog,
        ownedIds: allOwned,
        options: { useFiammetta: true, useSynergySupportRooms: true },
        iterationsPerSeed: 120,
      });
      assert.equal(
        res.best.morale.feasible,
        true,
        `${layout}x${schedule} must be feasible`,
      );
      assert.ok(
        res.best.totalSanityPerDay > 290,
        `${layout}x${schedule} sanity should be high, got ${res.best.totalSanityPerDay}`,
      );
      // Verify every assigned operator is owned
      for (const sh of res.best.plan.shifts) {
        const ids = [
          ...sh.control,
          ...sh.trading.flat(),
          ...sh.manufacture.flat(),
          ...sh.power.filter((x): x is string => x !== null),
          ...(sh.hire ? [sh.hire] : []),
          ...sh.dormBuffs,
          ...sh.meeting,
          ...(sh.workshop ? [sh.workshop] : []),
          ...sh.training,
        ];
        for (const id of ids) {
          assert.ok(allOwned.has(id), `Assigned unowned operator ${id}`);
        }
      }
    }
  });

  it('respects useFiammetta=false and produces feasible plans on a small roster', () => {
    const smallOwned = new Set(
      dataset.operators
        .filter((o) => o.rarity <= 4)
        .slice(0, 45)
        .map((o) => o.id),
    );
    const res = optimizeBasePattern({
      layout: '243',
      schedule: 'daily2',
      catalog,
      ownedIds: smallOwned,
      options: { useFiammetta: false, useSynergySupportRooms: false },
      iterationsPerSeed: 120,
    });
    assert.equal(res.best.morale.feasible, true);
    assert.equal(res.best.morale.fiammettaActive, false);
    assert.ok(res.best.totalSanityPerDay > 150);
  });

  it('prunes zero-impact support slots so every remaining workshop/training/meeting/hire/dormBuff op strictly contributes', () => {
    const allOwned = new Set(dataset.operators.map((o) => o.id));
    const res = optimizeBasePattern({
      layout: '153',
      schedule: 'daily2',
      catalog,
      ownedIds: allOwned,
      options: { useFiammetta: true, useSynergySupportRooms: true },
      iterationsPerSeed: 80,
    });
    const basePlan = res.best.plan;
    const baseSanity = res.best.totalSanityPerDay;
    assert.equal(res.best.morale.feasible, true);

    const checkEssential = (
      mutate: (p: typeof basePlan) => void,
      label: string,
    ) => {
      const cloned = structuredClone(basePlan);
      mutate(cloned);
      const next = simulateBasePlan(cloned, catalog, true);
      const strictlyContributes =
        !next.morale.feasible || next.totalSanityPerDay < baseSanity - 1e-6;
      assert.equal(
        strictlyContributes,
        true,
        `Support slot ${label} had zero impact (sanity ${next.totalSanityPerDay} vs ${baseSanity})`,
      );
    };

    for (let s = 0; s < basePlan.shiftCount; s += 1) {
      const sh = basePlan.shifts[s];
      if (!sh) continue;
      if (sh.workshop) {
        checkEssential((p) => {
          const t = p.shifts[s];
          if (t) t.workshop = null;
        }, `shift${s}.workshop`);
      }
      for (let i = 0; i < sh.training.length; i += 1) {
        checkEssential((p) => {
          p.shifts[s]?.training.splice(i, 1);
        }, `shift${s}.training[${i}]`);
      }
      for (let i = 0; i < sh.meeting.length; i += 1) {
        checkEssential((p) => {
          p.shifts[s]?.meeting.splice(i, 1);
        }, `shift${s}.meeting[${i}]`);
      }
      if (sh.hire) {
        checkEssential((p) => {
          const t = p.shifts[s];
          if (t) t.hire = null;
        }, `shift${s}.hire`);
      }
      for (let i = 0; i < sh.dormBuffs.length; i += 1) {
        checkEssential((p) => {
          p.shifts[s]?.dormBuffs.splice(i, 1);
        }, `shift${s}.dormBuffs[${i}]`);
      }
    }
  });

  it('jointly places Muelsyse in Power with Rhine Lab support (using 0-morale workshop/training first)', () => {
    const allOwned = new Set(dataset.operators.map((o) => o.id));
    const muelsyse = dataset.operators.find((o) => o.name === 'ミュルジス');
    assert.ok(muelsyse, 'Expected ミュルジス in dataset');

    const res = optimizeBasePattern({
      layout: '153',
      schedule: 'daily2',
      catalog,
      ownedIds: allOwned,
      options: { useFiammetta: true, useSynergySupportRooms: true },
      iterationsPerSeed: 80,
    });
    assert.equal(res.best.morale.feasible, true);

    const muelsyseShiftIndices = res.best.plan.shifts
      .map((sh, idx) => (sh.power.includes(muelsyse.id) ? idx : -1))
      .filter((idx) => idx >= 0);
    assert.ok(
      muelsyseShiftIndices.length > 0,
      'Expected Muelsyse to be placed in at least one Power plant shift',
    );

    const hasBoostedMuelsyse = muelsyseShiftIndices.some((idx) => {
      const sh = res.best.plan.shifts[idx];
      const evalSh = res.best.shifts[idx];
      if (!sh || !evalSh) return false;
      const muRoom = evalSh.powerRooms.find((r) => r.operator === muelsyse.id);
      const usesZeroMoraleRhine =
        (sh.workshop !== null &&
          catalog.byId.get(sh.workshop)?.tags.has('rhine')) ||
        sh.training.some((id) => catalog.byId.get(id)?.tags.has('rhine'));
      return (muRoom?.droneSpeedBonusPct ?? 0) >= 22 && usesZeroMoraleRhine;
    });
    assert.equal(
      hasBoostedMuelsyse,
      true,
      'Expected Muelsyse to exceed 20% drone bonus using Rhine Lab support in workshop/training',
    );

    // Post-polish consolidation should reuse power operators across shifts (<= 6 distinct ops for 9 slots)
    const distinctPowerOps = new Set<string>();
    for (const sh of res.best.plan.shifts) {
      for (const id of sh.power) {
        if (id) distinctPowerOps.add(id);
      }
    }
    assert.ok(
      distinctPowerOps.size <= 6,
      `Expected consolidated Power operators (<= 6 distinct for 9 slots), got ${distinctPowerOps.size}`,
    );
  });

  it('scores operator solo efficiencies without regex double-counting and scores all synergy control ops positively', () => {
    const vii = catalog.byName.get('ヴィイ');
    assert.ok(vii, 'Expected ヴィイ in catalog');
    assert.equal(vii.soloGoldScore, 30);
    assert.equal(vii.soloExpScore, 30);

    // Power: Spuria (~18.75%) must rank below +20% power ops
    assert.equal(catalog.byName.get('スプリア')?.soloPowerScore, 19);
    assert.equal(catalog.byName.get('ゴールデングロー')?.soloPowerScore, 20);

    // Manufacture: time-ramp and conditional ops must not double-count above +35% ops
    assert.equal(catalog.byName.get('フェン')?.soloGoldScore, 24);
    assert.equal(catalog.byName.get('ケオベ')?.soloGoldScore, 32); // 24 ramp + 8 cap skill
    assert.equal(catalog.byName.get('クルース')?.soloGoldScore, 23);
    assert.equal(catalog.byName.get('リェータ')?.soloExpScore, 28);

    // Trading: Vigil / Degenbrecher / Texas must not double-count above Closure/Proviso
    assert.equal(catalog.byName.get('ヴィジェル')?.soloTradingScore, 40);
    assert.ok(
      (catalog.byName.get('デーゲンブレヒャー')?.soloTradingScore ?? 999) <= 50,
    );
    assert.ok(
      (catalog.byName.get('シャマレ')?.soloTradingScore ?? 999) <
        (catalog.byName.get('プロヴァイゾ')?.soloTradingScore ?? 0),
    );

    // Control: Ave Mujica & synergy control ops must all have positive soloControlScore
    for (const name of [
      '三角初華',
      '八幡海鈴',
      '祐天寺にゃむ',
      'デルフィーン',
      '滌火ジェシカ',
      '凛御シルバーアッシュ',
      'キリンRヤトウ',
      'レウスSノイルホーン',
      'シヴィライト・エテルナ',
    ]) {
      const op = catalog.byName.get(name);
      assert.ok(op, `Expected ${name} in catalog`);
      assert.ok(
        op.soloControlScore > 0,
        `Expected positive soloControlScore for ${name}, got ${op.soloControlScore}`,
      );
    }
  });

  it('migrates pure-synergy Meeting ops into empty 0-morale Workshop/Training and avoids non-control ops in Control Center', () => {
    const allOwned = new Set(dataset.operators.map((o) => o.id));
    const res = optimizeBasePattern({
      layout: '243',
      schedule: 'daily1',
      catalog,
      ownedIds: allOwned,
      options: { useFiammetta: true, useSynergySupportRooms: true },
      iterationsPerSeed: 100,
    });
    assert.equal(res.best.morale.feasible, true);

    for (const sh of res.best.plan.shifts) {
      // Every operator placed in Control Center must have a Control skill or R6S tag
      for (const id of sh.control) {
        const op = catalog.byId.get(id);
        assert.ok(op);
        assert.ok(
          op.canControl || op.tags.has('rainbow'),
          `Non-control operator ${op.name} was placed in Control Center`,
        );
      }
      // If Meeting room is used for synergy, all 3 zero-morale slots (workshop + 2 training) must already be full
      if (sh.meeting.length > 0) {
        assert.ok(
          sh.workshop !== null && sh.training.length === 2,
          `Meeting room used (${sh.meeting.length} ops) while 0-morale workshop/training had empty slots`,
        );
      }
    }
  });
});
