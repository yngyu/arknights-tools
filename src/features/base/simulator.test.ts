import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { evaluateShift, simulateBasePlan } from './simulator.ts';
import { buildOperatorCatalog } from './skillCatalog.ts';
import type {
  BaseDataset,
  BaseSchedulePlan,
  FacilityAssignment,
} from './types.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const datasetPath = path.resolve(
  __dirname,
  '../../../public/data/base-operators.json',
);
const dataset = JSON.parse(readFileSync(datasetPath, 'utf-8')) as BaseDataset;
const catalog = buildOperatorCatalog(dataset.operators);

function idOf(name: string): string {
  const op = catalog.byName.get(name);
  assert.ok(op, `Operator not found in base dataset: ${name}`);
  return op.id;
}

function emptyAssignment(layout: '153' | '243'): FacilityAssignment {
  const tradingCount = layout === '153' ? 1 : 2;
  const manuCount = layout === '153' ? 5 : 4;
  return {
    control: [],
    trading: Array.from({ length: tradingCount }, () => []),
    manufacture: Array.from({ length: manuCount }, () => []),
    manufactureItems: Array.from({ length: manuCount }, (_, i) =>
      i < tradingCount ? 'GOLD' : 'EXP',
    ),
    power: [null, null, null],
    hire: null,
    dormBuffs: [],
    meeting: [],
    workshop: null,
    training: [],
  };
}

describe('base simulator', () => {
  it('handles Lancet-2 0-morale + Eunectes + Greyy Alter = 6 effective power plants', () => {
    const a = emptyAssignment('153');
    a.control = [idOf('ユーネクテス')];
    a.power = [idOf('承曦グレイ'), idOf('Lancet-2'), idOf('ミュルジス')];
    a.manufacture[0] = [
      idOf('ウィーディ'),
      idOf('スネグーラチカ'),
      idOf('パッセンジャー'),
    ];
    a.manufactureItems[0] = 'EXP';

    // With Lancet-2 at 0 morale: Eunectes (+2) AND Greyy Alter (+1) both trigger -> 6 power plants!
    const evZero = evaluateShift(0, a, catalog, 12, true);
    assert.equal(evZero.params.effectivePowerPlants, 6);
    // Weedy (+90%) + Snegurochka (+30%) + Passenger (+30%) = +150%
    const mfZero = evZero.manufactureRooms[0];
    assert.ok(mfZero);
    assert.ok(Math.abs(mfZero.efficiencyBonusPct - 150) < 0.01);
    // Lancet-2 at 0 morale contributes 0% drone speed and 0 morale drain
    assert.equal(evZero.powerRooms[1]?.droneSpeedBonusPct, 0);
    assert.equal(evZero.moraleDrainPerHour[idOf('Lancet-2')], undefined);

    // Without 0-morale trick: Lancet-2 blocks Greyy Alter -> only 5 power plants!
    const evActive = evaluateShift(0, a, catalog, 12, false);
    assert.equal(evActive.params.effectivePowerPlants, 5);
    // Weedy (+75%) + Snegurochka (+30%) + Passenger (+25%) = +130%
    const mfActive = evActive.manufactureRooms[0];
    assert.ok(mfActive);
    assert.ok(Math.abs(mfActive.efficiencyBonusPct - 130) < 0.01);

    // Multi-shift check: Lancet-2 stays in power across ALL shifts at 0 morale without ever failing morale check
    const b = emptyAssignment('153');
    b.power = [idOf('ゴールデングロー'), idOf('Lancet-2'), idOf('リスカム')];
    const multiZero = simulateBasePlan(
      {
        layout: '153',
        schedule: 'daily2',
        shiftCount: 2,
        shifts: [a, b],
        fiammettaTargetId: null,
        lancetZeroMorale: true,
      },
      catalog,
      false,
    );
    assert.equal(multiZero.morale.feasible, true);
    assert.ok(!multiZero.morale.failingOperatorIds.includes(idOf('Lancet-2')));
  });

  it('respects RIIC alter faction exclusion while allowing Rhine Tech skill synergy and Alter control skill', () => {
    const a = emptyAssignment('243');
    a.control = [
      idOf('炎獄ラヴァ'),
      idOf('寒芒クルース'),
      idOf('濯塵ハイビスカス'),
      idOf('帰溟スペクター'),
      idOf('耀騎士ニアール'),
    ];
    a.manufacture[0] = [
      idOf('ドロシー'),
      idOf('淬羽サイレンス'),
      idOf('ナスティ'),
    ];
    a.manufactureItems[0] = 'GOLD';
    a.power = [idOf('ミュルジス'), null, null];

    const ev = evaluateShift(0, a, catalog, 12, false);
    // 淬羽サイレンス is an alter -> excluded from Rhine Lab faction count (only Dorothy, Nasti, Muelsyse = 3)
    assert.equal(ev.params.rhineCount, 3);
    // Muelsyse gets +10% + 2 * 3% = +16%
    assert.ok(
      Math.abs((ev.powerRooms[0]?.droneSpeedBonusPct ?? 0) - 16) < 0.01,
    );
    // Dorothy (+25% + 3*5% = 40%) + 淬羽サイレンス (ラインテクγ +30%) + Nasti (+25% + 3*3% = 34%) = +104%
    assert.ok(
      Math.abs((ev.manufactureRooms[0]?.efficiencyBonusPct ?? 0) - 104) < 0.01,
    );
    // All 5 control ops are alters, 3 have 異格者 (-0.05*5 = -0.25 each -> total -0.75, clamped at 0)
    assert.equal(ev.moraleDrainPerHour[idOf('炎獄ラヴァ')], 0);
  });

  it('computes Perception & Worldly Plight intermediate parameters accurately', () => {
    const a = emptyAssignment('243');
    a.control = [
      idOf('シー'),
      idOf('リィン'),
      idOf('チョンユエ'),
      idOf('ウァン'),
      idOf('アーミヤ'),
    ];
    a.hire = idOf('ウィスパーレイン');
    a.dormBuffs = [idOf('アイリス'), idOf('ツェルニー')];
    a.manufacture[0] = [
      idOf('ロスモンティス'),
      idOf('シュウ'),
      idOf('ジエユン'),
    ];
    a.manufactureItems[0] = 'EXP';
    a.trading[0] = [idOf('ウユウ'), idOf('プロヴァイゾ'), idOf('エクシア')];
    a.workshop = idOf('ニェン');

    const ev = evaluateShift(0, a, catalog, 12, false);
    // Ling resets Sui personal morale drain -> Dusk & Ling stay >12 morale entire 12h shift
    // Perception: Whisperain(20) + Iris(5) + Czerny(5) + Dusk(10) + Rosmontis(20) = 60
    assert.ok(Math.abs(ev.params.perception - 60) < 0.01);
    assert.ok(Math.abs(ev.params.chainOfThought - 60) < 0.01);
    // Sui outside dorm: Dusk, Ling, Chongyue, Wang, Shu, Nian = 6 (capped at 5 -> +25)
    // Worldly Plight: Ling(15) + Chongyue(25) + Mr.Nothing(20) = 60
    assert.ok(Math.abs(ev.params.worldlyPlight - 60) < 0.01);
    assert.equal(ev.params.witchcraftCrystal, 12);
    // Rosmontis(+60%) + Shu(+20%) + Jieyun(+24%) = +104%
    assert.ok(
      Math.abs((ev.manufactureRooms[0]?.efficiencyBonusPct ?? 0) - 104) < 0.01,
    );
    // Wang in 243: gaisei(2+3=5) >= jitchi(4) -> +7% trading (same as Amiya, highest-only +7%)
    // Trading[0]: Mr.Nothing(+60%) + Exusiai(+35%) + Global(+7%) = +102%
    assert.ok(
      Math.abs((ev.tradingRooms[0]?.efficiencyBonusPct ?? 0) - 102) < 0.01,
    );
  });

  it('distinguishes Closure, Proviso, and Shamare+Tequila trading economics', () => {
    const a = emptyAssignment('243');
    a.trading[0] = [idOf('クロージャ'), idOf('エクシア'), idOf('ハイディ')];
    a.trading[1] = [idOf('プロヴァイゾ'), idOf('シャマレ'), idOf('テキーラ')];
    const ev = evaluateShift(0, a, catalog, 12, false);

    const closureRoom = ev.tradingRooms[0];
    const provisoShamareRoom = ev.tradingRooms[1];
    assert.ok(closureRoom);
    assert.ok(provisoShamareRoom);

    // Closure: 2 gold -> 1200 LMD = 600 LMD per gold bar
    assert.ok(
      Math.abs(closureRoom.lmdPerHour / closureRoom.goldPerHour - 600) < 0.01,
    );
    assert.equal(closureRoom.efficiencyBonusPct, 80); // 10 + 35 + 35

    // Shamare zeroes others' efficiency -> +90% total, Proviso converts 2->4 & 3->5, Tequila adds +500 on natural 4-bar orders
    assert.equal(provisoShamareRoom.efficiencyBonusPct, 90);
    assert.ok(provisoShamareRoom.lmdPerHour > 900);
    assert.ok(provisoShamareRoom.goldPerHour > 1.8);
  });

  it('allows consecutive Proviso shifts with Fiammetta enabled and rejects without Fiammetta', () => {
    const shiftA = emptyAssignment('153');
    const shiftB = emptyAssignment('153');
    shiftA.trading[0] = [
      idOf('プロヴァイゾ'),
      idOf('エクシア'),
      idOf('ハイディ'),
    ];
    shiftB.trading[0] = [idOf('プロヴァイゾ'), idOf('ソラ'), idOf('ヤトウ')];
    shiftA.manufacture[0] = [
      idOf('グラベル'),
      idOf('スポット'),
      idOf('ヘイズ'),
    ];
    shiftB.manufacture[0] = [
      idOf('ブライオファイタ'),
      idOf('ウォーミー'),
      idOf('アランナ'),
    ];
    shiftA.manufactureItems[0] = 'GOLD';
    shiftB.manufactureItems[0] = 'GOLD';
    shiftA.power = [idOf('リスカム'), idOf('グレイ'), idOf('ゴールデングロー')];
    shiftB.power = [idOf('イフリータ'), idOf('プリン'), idOf('インディゴ')];

    const plan: BaseSchedulePlan = {
      layout: '153',
      schedule: 'daily2',
      shiftCount: 2,
      shifts: [shiftA, shiftB],
      fiammettaTargetId: idOf('プロヴァイゾ'),
      lancetZeroMorale: false,
    };

    const withFiammetta = simulateBasePlan(plan, catalog, true);
    assert.equal(withFiammetta.morale.feasible, true);
    assert.equal(withFiammetta.morale.fiammettaActive, true);

    const withoutFiammetta = simulateBasePlan(plan, catalog, false);
    assert.equal(withoutFiammetta.morale.feasible, false);
    assert.ok(
      withoutFiammetta.morale.failingOperatorIds.includes(idOf('プロヴァイゾ')),
    );
  });

  it('caps trading revenue when gold-starved and prioritizes high-value trading drones when gold has surplus', () => {
    // Case 1: All factories on EXP -> gold starved -> trading LMD becomes 0
    const starvedShift = emptyAssignment('243');
    starvedShift.trading[0] = [
      idOf('プロヴァイゾ'),
      idOf('エクシア'),
      idOf('ハイディ'),
    ];
    starvedShift.manufactureItems = ['EXP', 'EXP', 'EXP', 'EXP'];
    starvedShift.manufacture[0] = [
      idOf('エフイーター'),
      idOf('シラユキ'),
      idOf('フロストリーフ'),
    ];
    const starvedShiftB = emptyAssignment('243');
    starvedShiftB.manufactureItems = ['EXP', 'EXP', 'EXP', 'EXP'];
    const starvedPlan: BaseSchedulePlan = {
      layout: '243',
      schedule: 'daily2',
      shiftCount: 2,
      shifts: [starvedShift, starvedShiftB],
      fiammettaTargetId: null,
      lancetZeroMorale: false,
    };
    const starvedRes = simulateBasePlan(starvedPlan, catalog, false);
    assert.equal(starvedRes.goldStarved, true);
    assert.equal(starvedRes.lmdPerDay, 0);
    assert.ok(starvedRes.drones.dronesToExp > 200);

    // Case 2: Heavy gold surplus + Proviso -> drones accelerate Proviso trading first!
    const surplusShiftA = emptyAssignment('153');
    const surplusShiftB = emptyAssignment('153');
    surplusShiftA.trading[0] = [
      idOf('プロヴァイゾ'),
      idOf('エクシア'),
      idOf('ハイディ'),
    ];
    surplusShiftB.trading[0] = [idOf('ソラ'), idOf('ヤトウ'), idOf('フェン')];
    surplusShiftA.manufactureItems = ['GOLD', 'GOLD', 'GOLD', 'EXP', 'EXP'];
    surplusShiftB.manufactureItems = ['GOLD', 'GOLD', 'GOLD', 'EXP', 'EXP'];
    surplusShiftA.manufacture[0] = [
      idOf('グラベル'),
      idOf('スポット'),
      idOf('ヘイズ'),
    ];
    surplusShiftB.manufacture[0] = [
      idOf('ブライオファイタ'),
      idOf('ウォーミー'),
      idOf('引星ソーンズ'),
    ];

    const surplusPlan: BaseSchedulePlan = {
      layout: '153',
      schedule: 'daily2',
      shiftCount: 2,
      shifts: [surplusShiftA, surplusShiftB],
      fiammettaTargetId: null,
      lancetZeroMorale: false,
    };
    const surplusRes = simulateBasePlan(surplusPlan, catalog, false);
    assert.equal(surplusRes.goldStarved, false);
    assert.ok(surplusRes.drones.dronesToTrading > 100);
    assert.deepEqual(surplusRes.drones.tradingTarget, {
      shiftIndex: 0,
      roomIndex: 0,
    });
  });

  it('allows 2-on / 1-off staggered 24h shifts in 3-shift daily2 and rejects over-draining consecutive shifts', () => {
    const shiftA = emptyAssignment('153');
    const shiftB = emptyAssignment('153');
    const shiftC = emptyAssignment('153');
    // Normal drain 0.90/h -> 24h continuous work uses 21.6 <= 24, then 12h rest recovers 24 -> feasible!
    shiftA.trading[0] = [
      idOf('クロージャ'),
      idOf('エクシア'),
      idOf('ハイディ'),
    ];
    shiftB.trading[0] = [
      idOf('クロージャ'),
      idOf('エクシア'),
      idOf('ハイディ'),
    ];
    shiftC.trading[0] = [idOf('ソラ'), idOf('ヤトウ'), idOf('フェン')];

    const feasiblePlan: BaseSchedulePlan = {
      layout: '153',
      schedule: 'daily2',
      shiftCount: 3,
      shifts: [shiftA, shiftB, shiftC],
      fiammettaTargetId: null,
      lancetZeroMorale: false,
    };
    const okRes = simulateBasePlan(feasiblePlan, catalog, false);
    assert.equal(okRes.morale.feasible, true);

    // Shamare room adds +0.25/h -> Proviso drains 1.15/h * 24h = 27.6 > 24 -> infeasible on 2-on!
    const badA = emptyAssignment('153');
    const badB = emptyAssignment('153');
    const badC = emptyAssignment('153');
    badA.trading[0] = [
      idOf('シャマレ'),
      idOf('プロヴァイゾ'),
      idOf('テキーラ'),
    ];
    badB.trading[0] = [
      idOf('シャマレ'),
      idOf('プロヴァイゾ'),
      idOf('テキーラ'),
    ];
    badC.trading[0] = [idOf('ソラ'), idOf('ヤトウ'), idOf('フェン')];
    const badRes = simulateBasePlan(
      {
        layout: '153',
        schedule: 'daily2',
        shiftCount: 3,
        shifts: [badA, badB, badC],
        fiammettaTargetId: null,
        lancetZeroMorale: false,
      },
      catalog,
      false,
    );
    assert.equal(badRes.morale.feasible, false);
    assert.ok(badRes.morale.failingOperatorIds.includes(idOf('プロヴァイゾ')));
  });

  it('reduces special trading output when an operator runs out of morale mid-24h shift and only flags Fiammetta when actually swapped', () => {
    const a = emptyAssignment('153');
    a.trading[0] = [idOf('シャマレ'), idOf('プロヴァイゾ'), idOf('テキーラ')];
    const ev12 = evaluateShift(0, a, catalog, 12, false);
    const ev24 = evaluateShift(0, a, catalog, 24, false);
    // In 24h shift, Proviso (1.15/h) hits 0 morale at ~20.87h so hourly LMD must drop vs 12h shift
    assert.ok(
      (ev24.tradingRooms[0]?.lmdPerHour ?? 0) <
        (ev12.tradingRooms[0]?.lmdPerHour ?? 0) - 30,
    );

    // If fiammettaTargetId only works 1 of 2 shifts (rests normally), fiammettaActive must be false
    const sA = emptyAssignment('153');
    const sB = emptyAssignment('153');
    sA.trading[0] = [idOf('クロージャ'), idOf('エクシア'), idOf('ハイディ')];
    sB.trading[0] = [idOf('ソラ'), idOf('ヤトウ'), idOf('フェン')];
    const res = simulateBasePlan(
      {
        layout: '153',
        schedule: 'daily1',
        shiftCount: 2,
        shifts: [sA, sB],
        fiammettaTargetId: idOf('クロージャ'),
        lancetZeroMorale: false,
      },
      catalog,
      true,
    );
    assert.equal(res.morale.feasible, true);
    assert.equal(res.morale.fiammettaActive, false);
  });

  it('applies Control Center global -0.05/h per op reduction to all work rooms and Mlynar facility-split recovery', () => {
    const a = emptyAssignment('153');
    // 5 control ops -> -0.25/h global reduction across ALL facilities (wikiru ?基地 / ?ムリナール)
    a.control = [
      idOf('ムリナール'),
      idOf('ヴィヴィアナ'),
      idOf('ドーベルマン'),
      idOf('ニアール'),
      idOf('クロージャ'),
    ];
    a.trading[0] = [idOf('シャマレ'), idOf('プロヴァイゾ'), idOf('テキーラ')];
    a.power = [idOf('リスカム'), null, null];

    const ev = evaluateShift(0, a, catalog, 24, false);
    // Mlynar + 4 standard -0.05 helpers = 5 helpers -> -0.25/h on Trade/Manu, -0.35/h on Power/Hire/Meeting
    // Proviso in Shamare room: 0.90 (3 ops) - 0.25 (5 ctrl ops) + 0.25 (Shamare) - 0.25 (Mlynar) = 0.65/h
    assert.ok(
      Math.abs((ev.moraleDrainPerHour[idOf('プロヴァイゾ')] ?? 0) - 0.65) <
        1e-6,
    );
    // Liskarm in Power: 1.00 - 0.25 (5 ctrl ops) - 0.35 (Mlynar single-slot) = 0.40/h (60h theoretical!)
    assert.ok(
      Math.abs((ev.moraleDrainPerHour[idOf('リスカム')] ?? 0) - 0.4) < 1e-6,
    );

    // Without Mlynar (5 normal ops in Control): Trading/Manu = 0.65/h, Power = 0.75/h (32h0m), Shamare room = 0.90/h (26h40m > 24h!)
    const b = emptyAssignment('153');
    b.control = [
      idOf('ケルシー'),
      idOf('スワイヤー'),
      idOf('チェン'),
      idOf('ホシグマ'),
      idOf('ウァン'),
    ];
    b.trading[0] = [idOf('シャマレ'), idOf('プロヴァイゾ'), idOf('テキーラ')];
    b.power = [idOf('リスカム'), null, null];
    const evNoMlynar = evaluateShift(0, b, catalog, 24, false);
    assert.ok(
      Math.abs(
        (evNoMlynar.moraleDrainPerHour[idOf('プロヴァイゾ')] ?? 0) - 0.9,
      ) < 1e-6,
    );
    assert.ok(
      Math.abs((evNoMlynar.moraleDrainPerHour[idOf('リスカム')] ?? 0) - 0.75) <
        1e-6,
    );
  });

  it('implements Hung real in-game recovery (-0.05 all / -0.25 Lee) and Gladiia Abyssal factory combo + drain', () => {
    // 1) Hung + Lee + non-Lee in Control Center
    const h = emptyAssignment('153');
    h.control = [
      idOf('ウン'),
      idOf('リー'),
      idOf('ケルシー'),
      idOf('ウァン'),
      idOf('スワイヤー'),
    ];
    const evH = evaluateShift(0, h, catalog, 12, false);
    // 5 ops -> base 0.75. leeCount = 2 -> Hung gives -0.10 to all, plus -0.40 extra to Lee ops!
    // Non-Lee (Kal'tsit): 0.75 - 0.10 = 0.65/h (NOT 0.35/h from JP mistranslation!)
    assert.ok(
      Math.abs((evH.moraleDrainPerHour[idOf('ケルシー')] ?? 0) - 0.65) < 1e-6,
    );
    // Lee ops (Hung / Lee): 0.75 - 0.10 - 0.40 = 0.25/h
    assert.ok(
      Math.abs((evH.moraleDrainPerHour[idOf('ウン')] ?? 0) - 0.25) < 1e-6,
    );

    // 2) Gladiia + 3 Abyssals in Factories + 1 Abyssal in Dorm (wikiru ?グレイディーア: 無し -> 14h7m -> 1.70/h drain)
    const g = emptyAssignment('153');
    g.control = [
      idOf('グレイディーア'),
      idOf('ケルシー'),
      idOf('ウァン'),
      idOf('スワイヤー'),
      idOf('アーミヤ'),
    ];
    g.manufacture[0] = [
      idOf('スカジ'),
      idOf('スペクター'),
      idOf('アンドレアナ'),
    ];
    g.manufactureItems[0] = 'EXP';
    g.dormBuffs = [idOf('ウルピアヌス')];
    const evG = evaluateShift(0, g, catalog, 12, false);
    // Gladiia drain: 0.75 (5 ops) - 0.05 (Gladiia) + 0.5*4 (Gladiia + 3 factory Abyssals) - 1.0*1 (Ulpianus in dorm) = 1.70/h
    assert.ok(
      Math.abs((evG.moraleDrainPerHour[idOf('グレイディーア')] ?? 0) - 1.7) <
        1e-6,
    );
    // Factory[0]: 3 Abyssals * 30% = +90% + 2% (Kal'tsit/Wang) = +92%
    assert.ok(
      Math.abs((evG.manufactureRooms[0]?.efficiencyBonusPct ?? 0) - 92) < 0.01,
    );

    // 4 Abyssals split 3 + 1: 3-Abyssal room is capped at +90% (not +120%!), 1-Abyssal room gets +40%!
    g.dormBuffs = [];
    g.manufacture[1] = [idOf('ウルピアヌス'), idOf('ワイフー')];
    g.manufactureItems[1] = 'EXP';
    const evG4 = evaluateShift(0, g, catalog, 12, false);
    // Room 0: capped at +90% + 2% global = +92%
    assert.ok(
      Math.abs((evG4.manufactureRooms[0]?.efficiencyBonusPct ?? 0) - 92) < 0.01,
    );
    // Room 1: Ulpianus gets +40%, Waai Fu コンビネーション does NOT stack with Abyssal buff -> 40% + 2% = +42%
    assert.ok(
      Math.abs((evG4.manufactureRooms[1]?.efficiencyBonusPct ?? 0) - 42) < 0.01,
    );
  });

  it('matches wikiru exact Jaye+Swire Alter/Degenbrecher combos, Lemuen+Exusiai Alter, and Mantra dorm room count', () => {
    // Jaye E1+ + Swire Alter + SilverAsh with Gnosis in Control -> +129% (wikiru ?ジェイ)
    const a = emptyAssignment('243');
    a.control = [idOf('ノーシス')];
    a.trading[0] = [
      idOf('ジェイ'),
      idOf('琳琅スワイヤー'),
      idOf('シルバーアッシュ'),
    ];
    // Jaye E1+ + Degenbrecher + SilverAsh with Gnosis -> +121%
    a.trading[1] = [
      idOf('ジェイ'),
      idOf('デーゲンブレヒャー'),
      idOf('シルバーアッシュ'),
    ];
    const evA = evaluateShift(0, a, catalog, 12, false);
    assert.equal(evA.tradingRooms[0]?.efficiencyBonusPct, 129);
    assert.equal(evA.tradingRooms[1]?.efficiencyBonusPct, 121);

    // Lemuen + Exusiai Alter -> Lemuen gets 20 + 25 = +45% (plus Exusiai Alter 1 laterano = +15% -> +60%)
    const b = emptyAssignment('153');
    b.trading[0] = [idOf('レミュアン'), idOf('新約エクシア')];
    const evB = evaluateShift(0, b, catalog, 12, false);
    assert.equal(evB.tradingRooms[0]?.efficiencyBonusPct, 60);

    // Mantra counts Dormitory rooms holding Elite Ops (e.g. Logos in dormBuffs)
    const c = emptyAssignment('153');
    c.trading[0] = [idOf('マントラ')];
    c.dormBuffs = [idOf('ロゴス')];
    const evC = evaluateShift(0, c, catalog, 12, false);
    assert.equal(evC.params.eliteRoomCount, 2); // Trading (Mantra) + Dorm (Logos)
  });

  it('rejects infinite-horizon morale drift (24/7 no-rest low-drain workers) and Fiammetta stationed in 0-drain workshop', () => {
    // Low-drain Control Center operators working ALL shifts without resting must be infeasible!
    const s1 = emptyAssignment('153');
    s1.control = [
      idOf('アーミヤ'),
      idOf('シヴィライト・エテルナ'),
      idOf('ドーベルマン'),
      idOf('ニアール'),
      idOf('クロージャ'),
    ];
    const s2 = emptyAssignment('153');
    s2.control = [...s1.control];
    const driftRes = simulateBasePlan(
      {
        layout: '153',
        schedule: 'daily2',
        shiftCount: 2,
        shifts: [s1, s2],
        fiammettaTargetId: null,
        lancetZeroMorale: false,
      },
      catalog,
      false,
    );
    assert.equal(driftRes.morale.feasible, false);
    assert.ok(driftRes.morale.totalDeficit > 1);

    // Fiammetta stationed in 0-drain Workshop cannot simultaneously perform Dorm stamina swaps!
    const f1 = emptyAssignment('153');
    const f2 = emptyAssignment('153');
    f1.trading[0] = [idOf('クロージャ'), idOf('エクシア'), idOf('ハイディ')];
    f2.trading[0] = [idOf('クロージャ'), idOf('ソラ'), idOf('ヤトウ')];
    f1.workshop = idOf('フィアメッタ');
    const fiamBusyRes = simulateBasePlan(
      {
        layout: '153',
        schedule: 'daily2',
        shiftCount: 2,
        shifts: [f1, f2],
        fiammettaTargetId: idOf('クロージャ'),
        lancetZeroMorale: false,
      },
      catalog,
      true,
    );
    assert.equal(fiamBusyRes.morale.fiammettaActive, false);
    assert.equal(fiamBusyRes.morale.feasible, false);
  });

  it('allows a low-drain worker to skip 1 nighttime dorm slot and recover on the next daytime loop in 3-shift daily2', () => {
    // 19 workers work Shift A + Shift B (24h) and rest in Shift C (12h).
    // Shift C occupies 2 dormBuff slots -> 18 dorm slots available (18 at night, 36 at day).
    // 18 workers drain 0.65/h (need night dorm to survive next 24h), while Vulcan drains 0.40/h
    // (24 -> 14.4 -> skips night dorm -> 14.4 -> 4.8 > 0 -> day dorm -> 24.0) => 2-loop periodic & feasible!
    const a = emptyAssignment('153');
    a.control = [
      idOf('ケルシー'),
      idOf('ウァン'),
      idOf('スワイヤー'),
      idOf('チェン'),
      idOf('ホシグマ'),
    ];
    a.trading[0] = [idOf('エクシア'), idOf('ハイディ'), idOf('アルケット')];
    a.manufacture[0] = [idOf('ヴァルカン'), idOf('グラベル'), idOf('スポット')]; // Vulcan has -0.25/h -> 0.40/h!
    a.manufacture[1] = [
      idOf('エフイーター'),
      idOf('シラユキ'),
      idOf('メイヤー'),
    ];
    a.manufacture[2] = [idOf('パラス'), idOf('マルシル'), idOf('ヴィイ')];
    a.manufacture[3] = [
      idOf('ファートゥース'),
      idOf('アッシュロック'),
      idOf('ワイルドメイン'),
    ];
    // 5 ctrl + 3 trade + 12 manu = 20 workers; drop 1 control op? Keep 5 ctrl + 3 trade + 11 manu = 19 workers!
    a.manufacture[3] = [idOf('ファートゥース'), idOf('アッシュロック')];
    const b = structuredClone(a);
    const c = emptyAssignment('153');
    c.dormBuffs = [idOf('アイリス'), idOf('ツェルニー')]; // 20 - 2 = 18 dorm slots at night for 19 resting workers!

    const res = simulateBasePlan(
      {
        layout: '153',
        schedule: 'daily2',
        shiftCount: 3,
        shifts: [a, b, c],
        fiammettaTargetId: null,
        lancetZeroMorale: false,
      },
      catalog,
      false,
    );
    assert.equal(res.morale.peakDormDemand, 19);
    assert.equal(res.morale.availableDormSlots, 18);
    assert.equal(res.morale.feasible, true);
    assert.ok(res.morale.minStartMorale < 24);
  });

  it('recovers morale for operators stationed in dormBuffs so resting Rhine Lab workers can double as synergy fillers', () => {
    // Dorothy works Manufacture in Shift 0 and rests in Shift 1's dormBuffs slot alongside Muelsyse in Power.
    // Because dormBuffs operators ARE in a Dormitory for the full shift, Dorothy must fully recover morale
    // AND contribute +1 Rhine count to Muelsyse in Shift 1 without consuming an extra rest slot.
    const s0 = emptyAssignment('153');
    s0.manufacture[0] = [
      idOf('ドロシー'),
      idOf('サイレンス'),
      idOf('メイヤー'),
    ];
    const s1 = emptyAssignment('153');
    s1.power = [idOf('ミュルジス'), null, null];
    s1.dormBuffs = [idOf('ドロシー'), idOf('サイレンス'), idOf('メイヤー')];

    const res = simulateBasePlan(
      {
        layout: '153',
        schedule: 'daily2',
        shiftCount: 2,
        shifts: [s0, s1],
        fiammettaTargetId: null,
        lancetZeroMorale: false,
      },
      catalog,
      false,
    );
    assert.equal(res.morale.feasible, true);
    // Only Muelsyse needs a regular rest slot in Shift 0 (Dorothy/Silence/Mayer rest via Shift 1 dormBuffs)
    assert.equal(res.morale.peakDormDemand, 1);
    assert.equal(res.shifts[1]?.params.rhineCount, 4);
    assert.equal(res.shifts[1]?.powerRooms[0]?.droneSpeedBonusPct, 19);
  });

  it('prevents Highmore from double-counting Rhine Tech for Dorothy/Astgenne Alter and restricts Bryophyta synergy to GOLD', () => {
    const a = emptyAssignment('153');
    // Room 0 (EXP): Highmore + Mizuki + Dorothy -> Highmore converts Dorothy's rhine_tech to standard!
    // Mizuki gets 3*5 = +15% (25+15=40%), Highmore 25%, Dorothy gets 25% + 0% (NOT +5%) => total 90%
    a.manufactureItems[0] = 'EXP';
    a.manufacture[0] = [idOf('ハイモア'), idOf('ミヅキ'), idOf('ドロシー')];
    // Room 1 (EXP): Bryophyta + Gravel + Spot -> metal_craft does NOT activate on EXP => 0% efficiency!
    a.manufactureItems[1] = 'EXP';
    a.manufacture[1] = [
      idOf('ブライオファイタ'),
      idOf('グラベル'),
      idOf('スポット'),
    ];
    // Room 2 (GOLD): Bryophyta + Gravel + Spot -> 3 activated metal_craft skills => 30+15 + 35 + 30 = +110%!
    a.manufactureItems[2] = 'GOLD';
    a.manufacture[2] = [
      idOf('ブライオファイタ'),
      idOf('グラベル'),
      idOf('スポット'),
    ];

    const ev = evaluateShift(0, a, catalog, 12, false);
    assert.equal(ev.manufactureRooms[0]?.efficiencyBonusPct, 90);
    assert.equal(ev.manufactureRooms[1]?.efficiencyBonusPct, 0);
    assert.equal(ev.manufactureRooms[2]?.efficiencyBonusPct, 110);
  });

  it('counts MH Hunters across all Trading Posts in 243 for Orchid Alter', () => {
    const a = emptyAssignment('243');
    a.trading[0] = [idOf('焔狐竜オーキッド')];
    a.trading[1] = [idOf('ジンオウSカタパルト')];
    const ev = evaluateShift(0, a, catalog, 12, false);
    // Orchid Alter (+20% per MH Hunter across all trading posts: 2 * 20% = +40%)
    assert.equal(ev.tradingRooms[0]?.efficiencyBonusPct, 40);
  });

  it('tracks consecutive-shift starting morale for Dusk/Ling and continuous time-ramp for Aroma', () => {
    // Dusk + 4 standard -0.05/h ops in Control Center:
    // drain = 1.0 - 5*0.05 - 5*0.05 + 0.50 = 1.00/h!
    // Working Shift 0 (12h) and Shift 1 (12h) consecutively, resting Shift 2 (12h):
    // - Shift 0 starts at 24 -> ends at 12: 100% above 12 morale => +10 Perception, +0 Worldly Plight
    // - Shift 1 starts at 12 -> ends at 0: 0% above 12 morale => +0 Perception, +15 Worldly Plight!
    // Meanwhile Aroma in a GOLD factory in both Shift 0 and Shift 1 stays continuously stationed:
    // - Shift 0: fresh ramp (+25% + 12.5% = +37.5%)
    // - Shift 1: continued ramp (+25% + 20.0% = +45.0%)
    const s0 = emptyAssignment('153');
    s0.control = [
      idOf('シー'),
      idOf('Mon3tr'),
      idOf('ヴィヴィアナ'),
      idOf('クロージャ'),
      idOf('フレイムテイル'),
    ];
    s0.manufactureItems[0] = 'GOLD';
    s0.manufacture[0] = [idOf('アロマ')];

    const s1 = structuredClone(s0);
    const s2 = emptyAssignment('153');

    const res = simulateBasePlan(
      {
        layout: '153',
        schedule: 'daily2',
        shiftCount: 3,
        shifts: [s0, s1, s2],
        fiammettaTargetId: null,
        lancetZeroMorale: false,
      },
      catalog,
      false,
    );
    assert.equal(res.morale.feasible, true);
    assert.ok(Math.abs((res.shifts[0]?.params.perception ?? 0) - 10) < 1e-6);
    assert.ok(Math.abs((res.shifts[0]?.params.worldlyPlight ?? 0) - 0) < 1e-6);
    assert.ok(Math.abs((res.shifts[1]?.params.perception ?? 0) - 0) < 1e-6);
    assert.ok(Math.abs((res.shifts[1]?.params.worldlyPlight ?? 0) - 15) < 1e-6);

    // Aroma continuous time-ramp (+37.5% + 2% Kal'tsit = 39.5% in Shift 0, +45% + 2% = 47% in Shift 1)
    assert.ok(
      Math.abs(
        (res.shifts[0]?.manufactureRooms[0]?.efficiencyBonusPct ?? 0) - 39.5,
      ) < 1e-6,
    );
    assert.ok(
      Math.abs(
        (res.shifts[1]?.manufactureRooms[0]?.efficiencyBonusPct ?? 0) - 47.0,
      ) < 1e-6,
    );

    // With Fiammetta swapping Dusk at Shift 1 start, Dusk starts Shift 1 back at 24 morale -> +10 Perception!
    const resFiam = simulateBasePlan(
      {
        layout: '153',
        schedule: 'daily2',
        shiftCount: 3,
        shifts: [s0, s1, s2],
        fiammettaTargetId: idOf('シー'),
        lancetZeroMorale: false,
      },
      catalog,
      true,
    );
    assert.equal(resFiam.morale.fiammettaActive, true);
    assert.ok(
      Math.abs((resFiam.shifts[1]?.params.perception ?? 0) - 10) < 1e-6,
    );
  });

  it('enforces the 200-drone cap when allocating surplus-gold drones to a single Proviso shift', () => {
    // 153 daily2 3-shift (36h cycle = 1.5 days), 3 power plants with +20% each -> 17.5 drones/h = 210 drones/shift!
    // Shift 0 has Proviso (33.19 LMD/drone), Shifts 1 & 2 have empty/standard trading (21.39 LMD/drone).
    // All 5 factories produce GOLD so massive surplus gold exists (> 50 bars/day).
    // Physically, during Shift 0 (12h) you can spend at most:
    //   210 (generated in Shift 0) + 200 (max banked entering Shift 0) = 410 drones / 1.5 days = 273.33 drones/day!
    // The remaining 220 drones / 1.5 days = 146.67 drones/day MUST be spent in Shift 1/2 (lower lmdPerDrone).
    const makeShift = (
      withProviso: boolean,
      powerNames: [string, string, string],
    ) => {
      const a = emptyAssignment('153');
      a.manufactureItems = ['GOLD', 'GOLD', 'GOLD', 'GOLD', 'GOLD'];
      a.power = powerNames.map((n) => idOf(n));
      if (withProviso) a.trading[0] = [idOf('プロヴァイゾ')];
      return a;
    };
    const s0 = makeShift(true, ['ゴールデングロー', 'リスカム', 'グレイ']);
    const s1 = makeShift(false, ['フィラエ', 'スカイボックス', 'ルシーラ']);
    const s2 = makeShift(false, ['炎獄ラヴァ', '熾炎ブレイズ', 'イフリータ']);

    const res = simulateBasePlan(
      {
        layout: '153',
        schedule: 'daily2',
        shiftCount: 3,
        shifts: [s0, s1, s2],
        fiammettaTargetId: null,
        lancetZeroMorale: false,
      },
      catalog,
      false,
    );
    // Max spendable in Shift 0 alone = (210 + 200) / 1.5 = 273.333... drones/day.
    // Total drones/day = (210 + 210 + 204) / 1.5 = 416 drones/day.
    // All 416 drones go to trading across shifts (273.33 in Proviso Shift 0 + 142.67 in Standard Shift 1/2),
    // so total LMD must be STRICTLY LESS than pretending all 416 drones went to Proviso!
    const allProvisoLmd =
      (res.shifts.reduce((acc, e) => acc + e.rawLmdPerHour, 0) / 3) * 24 +
      res.drones.totalDronesPerDay *
        (res.shifts[0]?.tradingRooms[0]?.lmdPerDrone ?? 0);
    assert.ok(
      res.lmdPerDay < allProvisoLmd - 500,
      `Expected DRONE_CAP banking limit to curb single-shift Proviso LMD (${res.lmdPerDay} vs unbounded ${allProvisoLmd})`,
    );
  });
});
