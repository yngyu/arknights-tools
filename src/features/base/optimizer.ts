import {
  LAYOUT_CONFIG,
  SCHEDULE_CONFIG,
  SEARCH_DEPTH_CONFIG,
} from './constants.ts';
import {
  buildFastCatalog,
  cloneFastPlan,
  copyFastPlan,
  FastBaseEvaluator,
  type FastCatalog,
  type FastEvalResult,
  type FastPlan,
  fromFastPlan,
  MAX_MANU_ROOMS,
  OFF_CONTROL,
  OFF_DORM,
  OFF_HIRE,
  OFF_MANU,
  OFF_MEETING,
  OFF_POWER,
  OFF_TRADING,
  OFF_TRAINING,
  OFF_WORKSHOP,
  SHIFT_STRIDE,
  toFastPlan,
} from './fastEngine.ts';
import { simulateBasePlan } from './simulator.ts';
import {
  type CompiledOperator,
  filterOwnedBaseOperators,
  type OperatorCatalog,
} from './skillCatalog.ts';
import type {
  BaseLayoutId,
  BaseOptimizerOptions,
  BaseSchedulePlan,
  FacilityAssignment,
  PatternOptimizationResult,
  ShiftScheduleId,
  SimulationResult,
} from './types.ts';

/** Fast deterministic PRNG (xorshift32) for reproducible optimization */
class Rng {
  private state: number;

  constructor(seed: number) {
    this.state = seed >>> 0 || 0x12345678;
  }

  next(): number {
    let x = this.state;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.state = x >>> 0;
    return this.state / 0x100000000;
  }

  int(maxExclusive: number): number {
    if (maxExclusive <= 1) return 0;
    return Math.floor(this.next() * maxExclusive);
  }

  pick<T>(arr: readonly T[]): T | undefined {
    if (arr.length === 0) return undefined;
    return arr[this.int(arr.length)];
  }
}

function cloneAssignment(a: FacilityAssignment): FacilityAssignment {
  return {
    control: [...a.control],
    trading: a.trading.map((r) => [...r]),
    manufacture: a.manufacture.map((r) => [...r]),
    manufactureItems: [...a.manufactureItems],
    power: [...a.power],
    hire: a.hire,
    dormBuffs: [...a.dormBuffs],
    meeting: [...a.meeting],
    workshop: a.workshop,
    training: [...a.training],
  };
}

function clonePlan(p: BaseSchedulePlan): BaseSchedulePlan {
  return {
    layout: p.layout,
    schedule: p.schedule,
    shiftCount: p.shiftCount,
    shifts: p.shifts.map(cloneAssignment),
    fiammettaTargetId: p.fiammettaTargetId,
    lancetZeroMorale: p.lancetZeroMorale,
  };
}

function getUsedIdsInShift(a: FacilityAssignment): Set<string> {
  const used = new Set<string>();
  for (const id of a.control) used.add(id);
  for (const room of a.trading) {
    for (const id of room) used.add(id);
  }
  for (const room of a.manufacture) {
    for (const id of room) used.add(id);
  }
  for (const id of a.power) {
    if (id) used.add(id);
  }
  if (a.hire) used.add(a.hire);
  for (const id of a.dormBuffs) used.add(id);
  for (const id of a.meeting) used.add(id);
  if (a.workshop) used.add(a.workshop);
  for (const id of a.training) used.add(id);
  return used;
}

interface CandidatePools {
  owned: CompiledOperator[];
  ownedById: Map<string, CompiledOperator>;
  ownedByName: Map<string, CompiledOperator>;
  control: CompiledOperator[];
  trading: CompiledOperator[];
  gold: CompiledOperator[];
  exp: CompiledOperator[];
  power: CompiledOperator[];
  hire: CompiledOperator[];
  dormBuff: CompiledOperator[];
  synergySupport: CompiledOperator[];
  hasFiammetta: boolean;
  fiammettaId: string | null;
}

function buildCandidatePools(
  catalog: OperatorCatalog,
  ownedIds: ReadonlySet<string>,
): CandidatePools {
  const owned = filterOwnedBaseOperators(catalog, ownedIds);
  const ownedById = new Map<string, CompiledOperator>();
  const ownedByName = new Map<string, CompiledOperator>();
  for (const op of owned) {
    ownedById.set(op.id, op);
    ownedByName.set(op.name, op);
  }

  const fiammetta = ownedByName.get('フィアメッタ') ?? null;
  // Never assign Fiammetta to normal work shifts when she might be used for morale swaps;
  // she has no production skills anyway.
  const workers = owned.filter((o) => !o.isFiammetta);

  const control = workers
    .filter((o) => o.canControl || o.tags.has('rainbow'))
    .sort((a, b) => b.soloControlScore - a.soloControlScore);

  const trading = workers
    .filter((o) => o.canTrading)
    .sort((a, b) => b.soloTradingScore - a.soloTradingScore);

  const hasGladiia = ownedByName.has('グレイディーア');

  const gold = workers
    .filter(
      (o) =>
        o.canManufactureGold ||
        o.soloGoldScore > 0 ||
        (hasGladiia && o.tags.has('abyssal') && o.name !== 'グレイディーア'),
    )
    .sort((a, b) => b.soloGoldScore - a.soloGoldScore);

  const exp = workers
    .filter(
      (o) =>
        o.canManufactureExp ||
        o.soloExpScore > 0 ||
        (hasGladiia && o.tags.has('abyssal') && o.name !== 'グレイディーア'),
    )
    .sort((a, b) => b.soloExpScore - a.soloExpScore);

  const power = workers
    .filter((o) => o.canPower)
    .sort((a, b) => b.soloPowerScore - a.soloPowerScore);

  const hirePriority = new Set([
    'ウィスパーレイン',
    'マルベリー',
    'ベースライン',
  ]);
  const hire = workers
    .filter(
      (o) =>
        hirePriority.has(o.name) ||
        o.tags.has('rhine') ||
        o.tags.has('sui') ||
        o.tags.has('durin') ||
        o.tags.has('bsw') ||
        o.tags.has('elite_op'),
    )
    .sort(
      (a, b) =>
        Number(hirePriority.has(b.name)) - Number(hirePriority.has(a.name)),
    )
    .slice(0, 35);

  const dormBuff = workers.filter(
    (o) =>
      o.canDormBuff ||
      (hasGladiia && o.tags.has('abyssal') && o.name !== 'グレイディーア'),
  );

  const synergySupport = workers.filter(
    (o) =>
      o.tags.has('sui') ||
      o.tags.has('rhine') ||
      o.tags.has('durin') ||
      o.tags.has('bsw') ||
      o.tags.has('elite_op') ||
      o.name === 'イネス' ||
      o.name === 'W' ||
      o.name === 'ウルピアヌス' ||
      o.name === 'ロゴス',
  );

  return {
    owned,
    ownedById,
    ownedByName,
    control,
    trading,
    gold,
    exp,
    power,
    hire,
    dormBuff,
    synergySupport,
    hasFiammetta: fiammetta !== null,
    fiammettaId: fiammetta?.id ?? null,
  };
}

/** Well-known high-efficiency 3-operator room templates used to seed strong initial states */
const TRADING_COMBO_TEMPLATES: readonly (readonly string[])[] = [
  ['クロージャ', 'ウユウ', 'テラ大陸調査団'],
  ['クロージャ', 'アルケット', 'エクシア'],
  ['クロージャ', 'エクシア', 'ハイディ'],
  ['プロヴァイゾ', 'ウユウ', 'テラ大陸調査団'],
  ['プロヴァイゾ', 'アルケット', 'ヴィジェル'],
  ['プロヴァイゾ', 'エクシア', 'ハイディ'],
  ['プロヴァイゾ', 'エーベンホルツ', 'ハイディ'],
  ['シャマレ', 'テキーラ', 'バイビーク'],
  ['シャマレ', 'テキーラ', 'カフカ'],
  ['シャマレ', 'テキーラ', 'ディアマンテ'],
  ['シャマレ', 'テキーラ', 'パプリカ'],
  ['テキサス', 'ラップランド', 'エクシア'],
  ['レミュアン', 'エクシア', '新約エクシア'],
  ['デーゲンブレヒャー', 'シルバーアッシュ', 'クリフハート'],
  ['デーゲンブレヒャー', 'シルバーアッシュ', 'テンニンカ'],
  ['パゼオンカ', 'キララ', 'トゥイエ'],
  ['モーガン', 'シージ', 'ヴィーナ・ヴィクトリア'],
  ['ヴィジェル', 'ベッローネ', 'キチセイ'],
  ['琳琅スワイヤー', 'テンニンカ', 'スチュワード'],
  ['チルチャック', 'ハイディ', 'ジンオウSカタパルト'],
  ['焰狐竜オーキッド', 'ジンオウSカタパルト', 'ロドス隠密隊'],
];

const GOLD_COMBO_TEMPLATES: readonly (readonly string[])[] = [
  ['ウィーディ', 'スネグーラチカ', 'セイリュウ'],
  ['ウィーディ', 'スネグーラチカ', 'ユーネクテス'],
  ['ウィーディ', 'スネグーラチカ', 'パッセンジャー'],
  ['ウィーディ', 'セイリュウ', 'パッセンジャー'],
  ['ドロシー', '淬羽サイレンス', 'ナスティ'],
  ['ドロシー', '淬羽サイレンス', 'フィリオプシス'],
  ['ドロシー', 'サイレンス', 'フィリオプシス'],
  ['ロスモンティス', 'シュウ', 'ジエユン'],
  ['ロスモンティス', 'マルシル', 'ミニマリスト'],
  ['バブル', 'ヴァルカン', 'ベナ'],
  ['ヴァーミル', 'アスベストス', 'ウルフェナイト'],
  ['ヴァーミル', 'ナラントゥヤ', 'パラス'],
  ['ブライオファイタ', 'グラベル', '引星ソーンズ'],
  ['ブライオファイタ', 'グラベル', 'スポット'],
  ['ウォーミー', 'アランナ', 'グラベル'],
  ['ミヅキ', 'ハイモア', 'サイレンス'],
  ['ワイフー', 'メイヤー', 'マルシル'],
  ['スカジ', 'スペクター', 'アンドレアナ'],
  ['スカジ', 'スペクター', 'ウルピアヌス'],
];

const EXP_COMBO_TEMPLATES: readonly (readonly string[])[] = [
  ['ウィーディ', 'スネグーラチカ', 'パッセンジャー'],
  ['ウィーディ', 'スネグーラチカ', 'ウインドフリット'],
  ['ロスモンティス', 'シュウ', 'ジエユン'],
  ['ロスモンティス', 'マルシル', 'ミニマリスト'],
  ['トラゴーディア', 'ミス・クリスティーン', 'エフイーター'],
  ['トラゴーディア', 'ミス・クリスティーン', 'クラウンスレイヤー'],
  ['ヴァーミル', 'カシャ', 'シーン'],
  ['バブル', 'ヴァルカン', 'ベナ'],
  ['ファートゥース', 'アッシュロック', 'ワイルドメイン'],
  ['ドロシー', '淬羽サイレンス', 'フィリオプシス'],
  ['ミヅキ', 'ハイモア', 'メイヤー'],
  ['怒潮ズィマー', 'リェータ', 'クラウンスレイヤー'],
  ['聖約イグゼキュター', 'エフイーター', 'コンビクション'],
  ['ヴィイ', 'マルシル', 'メイヤー'],
  ['ワイフー', 'エフイーター', 'シラユキ'],
  ['スカジ', 'スペクター', 'アンドレアナ'],
  ['スカジ', 'スペクター', 'ウルピアヌス'],
];

interface ArchetypeSpec {
  name: string;
  controlNames: string[];
  hireName: string | null;
  dormBuffNames: string[];
  powerPriorityNames: string[];
  lancetZeroMorale: boolean;
}

const ARCHETYPES: readonly ArchetypeSpec[] = [
  {
    name: 'automation_lancet0_sui',
    controlNames: ['ユーネクテス', 'シー', 'リィン', 'チョンユエ', 'ウァン'],
    hireName: 'ウィスパーレイン',
    dormBuffNames: ['アイリス', 'ツェルニー'],
    powerPriorityNames: ['承曦グレイ', 'Lancet-2', 'ミュルジス'],
    lancetZeroMorale: true,
  },
  {
    name: 'perception_sui_hybrid',
    controlNames: ['シー', 'リィン', 'チョンユエ', 'ウァン', 'ケルシー'],
    hireName: 'ウィスパーレイン',
    dormBuffNames: ['アイリス', 'ツェルニー', 'ヴィルトゥオーサ'],
    powerPriorityNames: ['ミュルジス', '承曦グレイ', 'ゴールデングロー'],
    lancetZeroMorale: false,
  },
  {
    name: 'worldly_plight_sui',
    controlNames: ['チョンユエ', 'リィン', 'シー', 'ウァン', 'アーミヤ'],
    hireName: 'マルベリー',
    dormBuffNames: ['センシ'],
    powerPriorityNames: ['承曦グレイ', 'ミュルジス', 'リスカム'],
    lancetZeroMorale: false,
  },
  {
    name: 'passion_mujica',
    controlNames: [
      '豊川祥子',
      '若葉睦',
      '三角初華',
      '八幡海鈴',
      '祐天寺にゃむ',
    ],
    hireName: 'ウィスパーレイン',
    dormBuffNames: ['アイリス', 'センシ'],
    powerPriorityNames: ['ミュルジス', '承曦グレイ', 'フィラエ'],
    lancetZeroMorale: false,
  },
  {
    name: 'automation_lancet0_general',
    controlNames: [
      'ユーネクテス',
      'アーミヤ',
      'ケルシー',
      'ウィシャデル',
      'シヴィライト・エテルナ',
    ],
    hireName: 'ベースライン',
    dormBuffNames: ['ヴィルトゥオーサ', 'センシ'],
    powerPriorityNames: ['承曦グレイ', 'Lancet-2', 'ミュルジス'],
    lancetZeroMorale: true,
  },
  {
    name: 'general_morale_control',
    controlNames: [
      'アーミヤ',
      'ケルシー',
      'ウィシャデル',
      'シヴィライト・エテルナ',
      'フレイムテイル',
    ],
    hireName: 'ウィスパーレイン',
    dormBuffNames: ['アイリス', 'ツェルニー'],
    powerPriorityNames: ['ミュルジス', '承曦グレイ', 'ゴールデングロー'],
    lancetZeroMorale: false,
  },
  {
    name: 'rainbow_lgd_sustained',
    controlNames: [
      '斬業ホシグマ',
      'チェン',
      'スワイヤー',
      'ムリナール',
      'レイディアン',
    ],
    hireName: 'マルベリー',
    dormBuffNames: ['センシ'],
    powerPriorityNames: ['ゴールデングロー', 'リスカム', 'グレイ'],
    lancetZeroMorale: false,
  },
  {
    name: 'gladiia_abyssal_hybrid',
    controlNames: ['グレイディーア', 'Ash', 'Blitz', 'Frost', 'Tachanka'],
    hireName: 'ウィスパーレイン',
    dormBuffNames: ['アンドレアナ', 'アイリス', 'ツェルニー'],
    powerPriorityNames: ['ミュルジス', '承曦グレイ', 'ゴールデングロー'],
    lancetZeroMorale: false,
  },
];

function buildArchetypePlan(
  layout: BaseLayoutId,
  schedule: ShiftScheduleId,
  shiftCount: 2 | 3,
  primaryArchetype: ArchetypeSpec,
  goldFactoryCount: number,
  fiammettaTargetId: string | null,
  pools: CandidatePools,
  options: BaseOptimizerOptions,
  rng: Rng,
): BaseSchedulePlan {
  const cfg = LAYOUT_CONFIG[layout];
  const shifts: FacilityAssignment[] = [];
  const usedAcrossShifts = new Set<string>();

  const tryAcquire = (
    name: string,
    usedInShift: Set<string>,
    allowReuse: boolean,
  ): string | null => {
    const op = pools.ownedByName.get(name);
    if (!op || op.isFiammetta) return null;
    if (usedInShift.has(op.id)) return null;
    if (
      !allowReuse &&
      usedAcrossShifts.has(op.id) &&
      op.id !== fiammettaTargetId
    ) {
      return null;
    }
    return op.id;
  };

  const canUseLancetZero =
    primaryArchetype.lancetZeroMorale &&
    pools.ownedByName.has('ユーネクテス') &&
    pools.ownedByName.has('Lancet-2');

  // Choose distinct archetypes for shifts 0, 1, 2
  const shiftArchetypes: ArchetypeSpec[] = [primaryArchetype];
  for (const arch of ARCHETYPES) {
    if (shiftArchetypes.length >= shiftCount) break;
    if (arch.name !== primaryArchetype.name) shiftArchetypes.push(arch);
  }
  while (shiftArchetypes.length < shiftCount) {
    shiftArchetypes.push(primaryArchetype);
  }

  for (let s = 0; s < shiftCount; s += 1) {
    const arch = shiftArchetypes[s] ?? primaryArchetype;
    const usedInShift = new Set<string>();
    const assignment: FacilityAssignment = {
      control: [],
      trading: Array.from({ length: cfg.tradingCount }, () => []),
      manufacture: Array.from({ length: cfg.manufactureCount }, () => []),
      manufactureItems: Array.from({ length: cfg.manufactureCount }, (_, i) =>
        i < goldFactoryCount ? 'GOLD' : 'EXP',
      ),
      power: [null, null, null],
      hire: null,
      dormBuffs: [],
      meeting: [],
      workshop: null,
      training: [],
    };

    const claim = (id: string, recordGlobal = true) => {
      usedInShift.add(id);
      if (recordGlobal && id !== fiammettaTargetId) {
        usedAcrossShifts.add(id);
      }
    };

    // If Lancet-2 is operating at 0 morale in shift 0 (or all shifts where Eunectes is in control)
    const lancetOp = pools.ownedByName.get('Lancet-2');
    const eunectesOp = pools.ownedByName.get('ユーネクテス');
    const useLancetInThisShift =
      canUseLancetZero &&
      Boolean(lancetOp && eunectesOp) &&
      (s === 0 || fiammettaTargetId === eunectesOp?.id);

    // 1) Control Center
    for (const name of arch.controlNames) {
      if (assignment.control.length >= 5) break;
      const id = tryAcquire(name, usedInShift, false);
      if (id) {
        assignment.control.push(id);
        claim(id);
      }
    }
    if (
      useLancetInThisShift &&
      eunectesOp &&
      !assignment.control.includes(eunectesOp.id) &&
      !usedInShift.has(eunectesOp.id)
    ) {
      if (assignment.control.length >= 5) assignment.control.pop();
      assignment.control.push(eunectesOp.id);
      claim(eunectesOp.id);
    }

    // Fill remaining control slots with strong control ops
    for (const op of pools.control) {
      if (assignment.control.length >= 5) break;
      if (usedInShift.has(op.id) || usedAcrossShifts.has(op.id)) continue;
      assignment.control.push(op.id);
      claim(op.id);
    }

    // 2) Dormitory buff operators (keep <= 3 so plenty of dorm slots remain for recovery)
    for (const name of arch.dormBuffNames) {
      if (assignment.dormBuffs.length >= 3) break;
      const op = pools.ownedByName.get(name);
      if (!op || usedInShift.has(op.id)) continue;
      // Dorm buff ops don't drain morale, so they CAN stay in dorm across shifts!
      assignment.dormBuffs.push(op.id);
      usedInShift.add(op.id);
    }

    // 3) HR Office (Hire)
    if (arch.hireName) {
      const id = tryAcquire(arch.hireName, usedInShift, false);
      if (id) {
        assignment.hire = id;
        claim(id);
      }
    }

    // 4) Power Plants
    let powerIdx = 0;
    if (useLancetInThisShift && lancetOp && !usedInShift.has(lancetOp.id)) {
      assignment.power[powerIdx++] = lancetOp.id;
      usedInShift.add(lancetOp.id); // 0-morale Lancet-2 can stay across shifts
    }
    for (const name of arch.powerPriorityNames) {
      if (powerIdx >= 3) break;
      if (name === 'Lancet-2' && !useLancetInThisShift) continue;
      const id = tryAcquire(name, usedInShift, false);
      if (id) {
        assignment.power[powerIdx++] = id;
        claim(id);
      }
    }
    for (const op of pools.power) {
      if (powerIdx >= 3) break;
      if (op.isLancet2 && canUseLancetZero) continue;
      if (usedInShift.has(op.id) || usedAcrossShifts.has(op.id)) continue;
      assignment.power[powerIdx++] = op.id;
      claim(op.id);
    }

    // 5) Trading Posts: try Fiammetta target first if it's a trader, then combo templates, then greedy
    const fiammettaOp = fiammettaTargetId
      ? (pools.ownedById.get(fiammettaTargetId) ?? null)
      : null;

    for (let r = 0; r < cfg.tradingCount; r += 1) {
      const room = assignment.trading[r];
      if (!room) continue;
      if (
        r === 0 &&
        fiammettaOp &&
        fiammettaOp.canTrading &&
        !usedInShift.has(fiammettaOp.id)
      ) {
        room.push(fiammettaOp.id);
        claim(fiammettaOp.id, false);
      }

      // Try combo template
      const shuffledTemplates =
        rng.next() < 0.35
          ? [...TRADING_COMBO_TEMPLATES].sort(() => rng.next() - 0.5)
          : TRADING_COMBO_TEMPLATES;
      for (const tpl of shuffledTemplates) {
        if (room.length >= 3) break;
        const availableIds: string[] = [];
        let matchesExisting = room.length === 0;
        for (const name of tpl) {
          const op = pools.ownedByName.get(name);
          if (!op) continue;
          if (room.includes(op.id)) {
            matchesExisting = true;
            continue;
          }
          if (usedInShift.has(op.id)) continue;
          if (usedAcrossShifts.has(op.id) && op.id !== fiammettaTargetId)
            continue;
          availableIds.push(op.id);
        }
        if (matchesExisting && room.length + availableIds.length >= 3) {
          for (const id of availableIds) {
            if (room.length >= 3) break;
            room.push(id);
            claim(id);
          }
          break;
        }
      }

      // Greedy fill remaining trading slots (avoid pairing Shamare with non-synergy high-eff ops,
      // and avoid pairing Pepe / U-Official with Proviso / Closure)
      const hasClosureOrProviso = room.some((id) => {
        const name = pools.ownedById.get(id)?.name;
        return name === 'クロージャ' || name === 'プロヴァイゾ';
      });
      const hasTequila = room.some(
        (id) => pools.ownedById.get(id)?.name === 'テキーラ',
      );
      for (const op of pools.trading) {
        if (room.length >= 3) break;
        if (usedInShift.has(op.id)) continue;
        if (usedAcrossShifts.has(op.id) && op.id !== fiammettaTargetId)
          continue;
        if (op.name === 'シャマレ' && room.length > 0 && !hasTequila) {
          continue;
        }
        if (
          hasClosureOrProviso &&
          (op.name === 'ペペ' ||
            op.name === 'U-Official' ||
            op.name === 'クロージャ' ||
            op.name === 'プロヴァイゾ')
        ) {
          continue;
        }
        room.push(op.id);
        claim(op.id);
      }
    }

    // 6) Factories (GOLD & EXP)
    for (let r = 0; r < cfg.manufactureCount; r += 1) {
      const room = assignment.manufacture[r];
      const item = assignment.manufactureItems[r] ?? 'EXP';
      if (!room) continue;
      const templates =
        item === 'GOLD' ? GOLD_COMBO_TEMPLATES : EXP_COMBO_TEMPLATES;
      const pool = item === 'GOLD' ? pools.gold : pools.exp;

      if (
        r === 0 &&
        fiammettaOp &&
        fiammettaOp.canManufacture &&
        !usedInShift.has(fiammettaOp.id) &&
        ((item === 'GOLD' && fiammettaOp.canManufactureGold) ||
          (item === 'EXP' && fiammettaOp.canManufactureExp))
      ) {
        room.push(fiammettaOp.id);
        claim(fiammettaOp.id, false);
      }

      for (const tpl of templates) {
        if (room.length >= 3) break;
        const availableIds: string[] = [];
        let matchesExisting = room.length === 0;
        for (const name of tpl) {
          const op = pools.ownedByName.get(name);
          if (!op) continue;
          if (room.includes(op.id)) {
            matchesExisting = true;
            continue;
          }
          if (usedInShift.has(op.id)) continue;
          if (usedAcrossShifts.has(op.id) && op.id !== fiammettaTargetId)
            continue;
          availableIds.push(op.id);
        }
        if (matchesExisting && room.length + availableIds.length >= 3) {
          for (const id of availableIds) {
            if (room.length >= 3) break;
            room.push(id);
            claim(id);
          }
          break;
        }
      }

      for (const op of pool) {
        if (room.length >= 3) break;
        if (usedInShift.has(op.id)) continue;
        if (usedAcrossShifts.has(op.id) && op.id !== fiammettaTargetId)
          continue;
        room.push(op.id);
        claim(op.id);
      }
    }

    // 7) Optional synergy support rooms (Workshop & Training consume 0 morale!)
    if (options.useSynergySupportRooms) {
      // Place unused Sui / Rhine / Durin / BSW / Elite ops into zero-morale workshop & training
      const preferSupport = pools.synergySupport.filter(
        (o) => !usedInShift.has(o.id),
      );
      for (const op of preferSupport) {
        if (!assignment.workshop) {
          assignment.workshop = op.id;
          usedInShift.add(op.id);
          continue;
        }
        if (assignment.training.length < 2) {
          assignment.training.push(op.id);
          usedInShift.add(op.id);
          continue;
        }
        break;
      }
    }

    shifts.push(assignment);
  }

  return {
    layout,
    schedule,
    shiftCount,
    shifts,
    fiammettaTargetId,
    lancetZeroMorale: canUseLancetZero,
  };
}

/**
 * Build a "Staggered 2-on / 1-off" 3-shift plan for daily2 (12h) schedules.
 * Each facility's A-team works 2 consecutive 12h shifts (24h total) and rests for 1 shift (12h),
 * while rest shifts are staggered across {0, 1, 2} so nightly dorm demand stays well below 20 slots!
 * This keeps A-team uptime at 66.7% (vs 50% in daily1 2-shift) with zero C-team dilution.
 */
function buildStaggeredDaily2Plan(
  layout: BaseLayoutId,
  primaryArchetype: ArchetypeSpec,
  goldFactoryCount: number,
  fiammettaTargetId: string | null,
  pools: CandidatePools,
  options: BaseOptimizerOptions,
  rng: Rng,
  syncSynergyRestShift: 0 | 1 | 2,
): BaseSchedulePlan {
  const cfg = LAYOUT_CONFIG[layout];
  const shiftCount = 3 as const;
  const secondaryArch =
    ARCHETYPES.find((a) => a.name !== primaryArchetype.name) ??
    primaryArchetype;

  const shifts: FacilityAssignment[] = Array.from(
    { length: shiftCount },
    () => ({
      control: [],
      trading: Array.from({ length: cfg.tradingCount }, () => []),
      manufacture: Array.from({ length: cfg.manufactureCount }, () => []),
      manufactureItems: Array.from({ length: cfg.manufactureCount }, (_, i) =>
        i < goldFactoryCount ? 'GOLD' : 'EXP',
      ),
      power: [null, null, null],
      hire: null,
      dormBuffs: [],
      meeting: [],
      workshop: null,
      training: [],
    }),
  );

  const usedInShift: Array<Set<string>> = [new Set(), new Set(), new Set()];
  const usedGlobally = new Set<string>();

  const canUseInShifts = (
    id: string,
    targetShifts: number[],
    allowGlobalReuse = false,
  ): boolean => {
    for (const s of targetShifts) {
      if (usedInShift[s]?.has(id)) return false;
    }
    if (!allowGlobalReuse && usedGlobally.has(id) && id !== fiammettaTargetId) {
      return false;
    }
    return true;
  };

  const claimInShifts = (
    id: string,
    targetShifts: number[],
    recordGlobal = true,
  ) => {
    for (const s of targetShifts) {
      usedInShift[s]?.add(id);
    }
    if (recordGlobal && id !== fiammettaTargetId) {
      usedGlobally.add(id);
    }
  };

  const canUseLancetZero =
    primaryArchetype.lancetZeroMorale &&
    pools.ownedByName.has('ユーネクテス') &&
    pools.ownedByName.has('Lancet-2');

  const workShiftsFor = (restShift: number): [number, number] => {
    const out: number[] = [];
    for (let s = 0; s < 3; s += 1) {
      if (s !== restShift) out.push(s);
    }
    return [out[0] ?? 0, out[1] ?? 1];
  };

  const restA = syncSynergyRestShift;
  const restB = ((syncSynergyRestShift + 1) % 3) as 0 | 1 | 2;
  const restC = ((syncSynergyRestShift + 2) % 3) as 0 | 1 | 2;
  const coreWork = workShiftsFor(restA);

  // 1) Dormitory buff operators (0 morale drain -> active in all 3 shifts!)
  for (const name of primaryArchetype.dormBuffNames) {
    const op = pools.ownedByName.get(name);
    if (!op || !canUseInShifts(op.id, [0, 1, 2], true)) continue;
    for (const sh of shifts) {
      if (sh.dormBuffs.length < 3) sh.dormBuffs.push(op.id);
    }
    claimInShifts(op.id, [0, 1, 2], true);
  }

  // 2) Control Center: A-team works coreWork (24h), B-team works restA (12h)
  const assignControl = (targetShifts: number[], arch: ArchetypeSpec) => {
    const chosen: string[] = [];
    for (const name of arch.controlNames) {
      if (chosen.length >= 5) break;
      const op = pools.ownedByName.get(name);
      if (op && !op.isFiammetta && canUseInShifts(op.id, targetShifts)) {
        chosen.push(op.id);
        claimInShifts(op.id, targetShifts);
      }
    }
    for (const op of pools.control) {
      if (chosen.length >= 5) break;
      if (canUseInShifts(op.id, targetShifts)) {
        chosen.push(op.id);
        claimInShifts(op.id, targetShifts);
      }
    }
    for (const s of targetShifts) {
      const sh = shifts[s];
      if (sh) sh.control = [...chosen];
    }
  };
  assignControl(coreWork, primaryArchetype);
  assignControl([restA], secondaryArch);

  // 3) HR Office
  if (primaryArchetype.hireName) {
    const op = pools.ownedByName.get(primaryArchetype.hireName);
    if (op && canUseInShifts(op.id, coreWork)) {
      for (const s of coreWork) {
        const sh = shifts[s];
        if (sh) sh.hire = op.id;
      }
      claimInShifts(op.id, coreWork);
    }
  }
  if (secondaryArch.hireName) {
    const op = pools.ownedByName.get(secondaryArch.hireName);
    if (op && canUseInShifts(op.id, [restA])) {
      const sh = shifts[restA];
      if (sh) sh.hire = op.id;
      claimInShifts(op.id, [restA]);
    }
  }

  // 4) Power Plants
  const powerRests = [restA, restA, restB] as const;
  const lancetOp = pools.ownedByName.get('Lancet-2');
  for (let p = 0; p < 3; p += 1) {
    const pRest = powerRests[p] ?? restB;
    const pWork = workShiftsFor(pRest);
    let aTeamId: string | null = null;
    if (
      p === 1 &&
      canUseLancetZero &&
      lancetOp &&
      canUseInShifts(lancetOp.id, pWork, true)
    ) {
      aTeamId = lancetOp.id;
      claimInShifts(lancetOp.id, pWork, false);
    } else {
      for (const name of primaryArchetype.powerPriorityNames) {
        if (name === 'Lancet-2' && !canUseLancetZero) continue;
        const op = pools.ownedByName.get(name);
        if (op && canUseInShifts(op.id, pWork)) {
          aTeamId = op.id;
          claimInShifts(op.id, pWork);
          break;
        }
      }
      if (!aTeamId) {
        for (const op of pools.power) {
          if (op.isLancet2 && canUseLancetZero) continue;
          if (canUseInShifts(op.id, pWork)) {
            aTeamId = op.id;
            claimInShifts(op.id, pWork);
            break;
          }
        }
      }
    }
    for (const s of pWork) {
      const sh = shifts[s];
      if (sh) sh.power[p] = aTeamId;
    }

    let bTeamId: string | null = null;
    for (const op of pools.power) {
      if (op.isLancet2 && canUseLancetZero) continue;
      if (canUseInShifts(op.id, [pRest])) {
        bTeamId = op.id;
        claimInShifts(op.id, [pRest]);
        break;
      }
    }
    const restSh = shifts[pRest];
    if (restSh) restSh.power[p] = bTeamId;
  }

  const fiammettaOp = fiammettaTargetId
    ? (pools.ownedById.get(fiammettaTargetId) ?? null)
    : null;

  const fillRoomTeam = (
    targetShifts: number[],
    templates: readonly (readonly string[])[],
    fallbackPool: CompiledOperator[],
    includeFiammetta: boolean,
    isTrading: boolean,
  ): string[] => {
    const team: string[] = [];
    if (
      includeFiammetta &&
      fiammettaOp &&
      canUseInShifts(fiammettaOp.id, targetShifts, true)
    ) {
      team.push(fiammettaOp.id);
      claimInShifts(fiammettaOp.id, targetShifts, false);
    }

    const orderedTemplates =
      rng.next() < 0.35
        ? [...templates].sort(() => rng.next() - 0.5)
        : templates;
    for (const tpl of orderedTemplates) {
      if (team.length >= 3) break;
      const avail: string[] = [];
      let matches = team.length === 0;
      for (const name of tpl) {
        const op = pools.ownedByName.get(name);
        if (!op || op.isFiammetta) continue;
        if (team.includes(op.id)) {
          matches = true;
          continue;
        }
        if (canUseInShifts(op.id, targetShifts)) {
          avail.push(op.id);
        }
      }
      if (matches && team.length + avail.length >= 3) {
        for (const id of avail) {
          if (team.length >= 3) break;
          team.push(id);
          claimInShifts(id, targetShifts);
        }
        break;
      }
    }

    const hasClosureOrProviso =
      isTrading &&
      team.some((id) => {
        const nm = pools.ownedById.get(id)?.name;
        return nm === 'クロージャ' || nm === 'プロヴァイゾ';
      });
    const hasTequila =
      isTrading &&
      team.some((id) => pools.ownedById.get(id)?.name === 'テキーラ');
    for (const op of fallbackPool) {
      if (team.length >= 3) break;
      if (!canUseInShifts(op.id, targetShifts)) continue;
      if (
        isTrading &&
        op.name === 'シャマレ' &&
        team.length > 0 &&
        !hasTequila
      ) {
        continue;
      }
      if (
        isTrading &&
        hasClosureOrProviso &&
        (op.name === 'ペペ' ||
          op.name === 'U-Official' ||
          op.name === 'クロージャ' ||
          op.name === 'プロヴァイゾ')
      ) {
        continue;
      }
      team.push(op.id);
      claimInShifts(op.id, targetShifts);
    }
    return team;
  };

  // 5) Trading Posts
  const tradingRests = [restA, restB] as const;
  for (let r = 0; r < cfg.tradingCount; r += 1) {
    const tRest = tradingRests[r] ?? restC;
    const tWork = workShiftsFor(tRest);
    const useFiam = Boolean(r === 0 && fiammettaOp?.canTrading);
    const aTeam = fillRoomTeam(
      tWork,
      TRADING_COMBO_TEMPLATES,
      pools.trading,
      useFiam,
      true,
    );
    const bTeam = fillRoomTeam(
      [tRest],
      TRADING_COMBO_TEMPLATES,
      pools.trading,
      useFiam,
      true,
    );
    for (const s of tWork) {
      const sh = shifts[s];
      if (sh) sh.trading[r] = [...aTeam];
    }
    const restSh = shifts[tRest];
    if (restSh) restSh.trading[r] = [...bTeam];
  }

  // 6) Factories (staggered across restA, restB, restC)
  const manuRestPattern: Array<0 | 1 | 2> =
    cfg.manufactureCount === 5
      ? [restA, restB, restB, restC, restC]
      : [restA, restB, restC, restC];

  for (let r = 0; r < cfg.manufactureCount; r += 1) {
    const mRest = manuRestPattern[r] ?? restC;
    const mWork = workShiftsFor(mRest);
    const item = shifts[0]?.manufactureItems[r] ?? 'EXP';
    const templates =
      item === 'GOLD' ? GOLD_COMBO_TEMPLATES : EXP_COMBO_TEMPLATES;
    const pool = item === 'GOLD' ? pools.gold : pools.exp;
    const useFiam = Boolean(
      r === 0 &&
        fiammettaOp?.canManufacture &&
        ((item === 'GOLD' && fiammettaOp.canManufactureGold) ||
          (item === 'EXP' && fiammettaOp.canManufactureExp)),
    );

    const aTeam = fillRoomTeam(mWork, templates, pool, useFiam, false);
    const bTeam = fillRoomTeam([mRest], templates, pool, useFiam, false);
    for (const s of mWork) {
      const sh = shifts[s];
      if (sh) sh.manufacture[r] = [...aTeam];
    }
    const restSh = shifts[mRest];
    if (restSh) restSh.manufacture[r] = [...bTeam];
  }

  // 7) Synergy support rooms (Workshop & Training consume 0 morale -> stay all 3 shifts)
  if (options.useSynergySupportRooms) {
    for (const s of [0, 1, 2]) {
      const sh = shifts[s];
      const u = usedInShift[s];
      if (!sh || !u) continue;
      for (const op of pools.synergySupport) {
        if (u.has(op.id)) continue;
        if (!sh.workshop) {
          sh.workshop = op.id;
          u.add(op.id);
          continue;
        }
        if (sh.training.length < 2) {
          sh.training.push(op.id);
          u.add(op.id);
          continue;
        }
        break;
      }
    }
  }

  return {
    layout,
    schedule: 'daily2',
    shiftCount,
    shifts,
    fiammettaTargetId,
    lancetZeroMorale: canUseLancetZero,
  };
}

/**
 * Score a FastEvalResult for Simulated Annealing.
 * Strongly rewards feasible plans while smoothly guiding infeasible plans toward feasibility.
 */
function scoreFastResult(
  res: FastEvalResult,
  moralePenaltyWeight: number,
): number {
  let score = res.totalSanityPerDay;
  if (!res.feasible) {
    score -= moralePenaltyWeight * (1 + res.totalDeficit);
  }
  if (res.goldStarved) {
    score -= 3.5;
  }
  return score;
}

interface FastPools {
  control: Int16Array;
  trading: Int16Array;
  gold: Int16Array;
  exp: Int16Array;
  power: Int16Array;
  hire: Int16Array;
  dormBuff: Int16Array;
  synergySupport: Int16Array;
  controlCombos: Int16Array[];
  tradeCombos: Int16Array[];
  goldCombos: Int16Array[];
  expCombos: Int16Array[];
  idxEunectes: number;
  hasLancet2: boolean;
  isAutoPowerFactoryOp: Uint8Array;
  idxMuelsyse: number;
  rhineSupport: Int16Array;
  fiamTargets: Int16Array;
}

const EXTRA_CONTROL_COMBO_TEMPLATES: readonly (readonly string[])[] = [
  ['アスカロン', 'ヴィヴィアナ', 'ケルシー', '豊川祥子', 'フレイムテイル'],
  ['アーミヤ', 'ケルシー', 'ウァン', 'シー', 'リィン'],
  ['ユーネクテス', 'アスカロン', 'ケルシー', '豊川祥子', 'フレイムテイル'],
];

function buildFastPools(pools: CandidatePools, fc: FastCatalog): FastPools {
  const toArr = (ops: CompiledOperator[]): Int16Array => {
    const out: number[] = [];
    for (const op of ops) {
      const idx = fc.idToIdx.get(op.id);
      if (idx !== undefined) out.push(idx);
    }
    return Int16Array.from(out);
  };
  const compileCombos = (
    templates: readonly (readonly string[])[],
  ): Int16Array[] => {
    const result: Int16Array[] = [];
    for (const tpl of templates) {
      const ids: number[] = [];
      for (const name of tpl) {
        const op = pools.ownedByName.get(name);
        if (!op || op.isFiammetta) continue;
        const idx = fc.idToIdx.get(op.id);
        if (idx !== undefined) ids.push(idx);
      }
      if (ids.length >= 2) result.push(Int16Array.from(ids));
    }
    return result;
  };

  const eunectesOp = pools.ownedByName.get('ユーネクテス');
  const idxEunectes = eunectesOp ? (fc.idToIdx.get(eunectesOp.id) ?? -1) : -1;
  const isAutoPowerFactoryOp = new Uint8Array(fc.count);
  for (const op of pools.owned) {
    if (
      op.skillIds.has('manu_prod_spd&power[020]') ||
      op.skillIds.has('manu_prod_spd&power[000]')
    ) {
      const idx = fc.idToIdx.get(op.id);
      if (idx !== undefined) isAutoPowerFactoryOp[idx] = 1;
    }
  }
  const muelsyseOp = pools.ownedByName.get('ミュルジス');
  const idxMuelsyse = muelsyseOp ? (fc.idToIdx.get(muelsyseOp.id) ?? -1) : -1;
  // Owned Rhine Lab operators (excluding Muelsyse) ordered with non-factory support ops first (Saria, Ifrit, Magallan...)
  const rhineSupportOps = pools.owned
    .filter(
      (o) => !o.isFiammetta && o.tags.has('rhine') && o.name !== 'ミュルジス',
    )
    .sort((a, b) => Number(a.canManufacture) - Number(b.canManufacture));
  const fiamCandidateNames = [
    'クロージャ',
    'プロヴァイゾ',
    'ロスモンティス',
    'ウユウ',
    'ウィーディ',
    'シャマレ',
    'グレイディーア',
    'スネグーラチカ',
  ];
  const fiamTargetList: number[] = [-1];
  for (const nm of fiamCandidateNames) {
    const op = pools.ownedByName.get(nm);
    if (!op) continue;
    const idx = fc.idToIdx.get(op.id);
    if (idx !== undefined) fiamTargetList.push(idx);
  }

  return {
    control: toArr(pools.control),
    trading: toArr(pools.trading),
    gold: toArr(pools.gold),
    exp: toArr(pools.exp),
    power: toArr(pools.power),
    hire: toArr(pools.hire),
    dormBuff: toArr(pools.dormBuff),
    synergySupport: toArr(pools.synergySupport),
    controlCombos: compileCombos([
      ...ARCHETYPES.map((a) => a.controlNames),
      ...EXTRA_CONTROL_COMBO_TEMPLATES,
    ]),
    tradeCombos: compileCombos(TRADING_COMBO_TEMPLATES),
    goldCombos: compileCombos(GOLD_COMBO_TEMPLATES),
    expCombos: compileCombos(EXP_COMBO_TEMPLATES),
    idxEunectes,
    hasLancet2: pools.ownedByName.has('Lancet-2'),
    isAutoPowerFactoryOp,
    idxMuelsyse,
    rhineSupport: toArr(rhineSupportOps),
    fiamTargets: Int16Array.from(fiamTargetList),
  };
}

function hasEunectesInShiftControl(
  plan: FastPlan,
  shiftIdx: number,
  idxEunectes: number,
): boolean {
  if (idxEunectes < 0) return false;
  const base = shiftIdx * SHIFT_STRIDE + OFF_CONTROL;
  for (let i = 0; i < 5; i += 1) {
    if (plan.slots[base + i] === idxEunectes) return true;
  }
  return false;
}

/**
 * Reusable zero-allocation mutation + O(1) rollback controller for FastPlan.
 */
class FastMutator {
  private readonly usedStamp: Int32Array;
  private stamp = 1;

  private slotUndoLen = 0;
  private readonly slotUndoIdx = new Int32Array(48);
  private readonly slotUndoVal = new Int16Array(48);
  private itemUndoLen = 0;
  private readonly itemUndoIdx = new Int32Array(16);
  private readonly itemUndoVal = new Uint8Array(16);
  private fiamUndoChanged = false;
  private fiamUndoVal = -1;
  private lancetUndoChanged = false;
  private lancetUndoVal = false;
  private readonly nextRoomBuf = new Int16Array(5);

  constructor(opCount: number) {
    this.usedStamp = new Int32Array(opCount);
  }

  private pickBiased(pool: Int16Array, topK: number, rng: Rng): number {
    const len = pool.length;
    if (len === 0) return -1;
    const limit = len > topK && rng.next() < 0.65 ? topK : len;
    return pool[rng.int(limit)] ?? -1;
  }

  private markShiftUsed(plan: FastPlan, shiftIdx: number): number {
    this.stamp += 1;
    if (this.stamp >= 0x70000000) {
      this.stamp = 1;
      this.usedStamp.fill(0);
    }
    const st = this.stamp;
    const base = shiftIdx * SHIFT_STRIDE;
    const slots = plan.slots;
    for (let i = 0; i < SHIFT_STRIDE; i += 1) {
      const id = slots[base + i] ?? -1;
      if (id >= 0) this.usedStamp[id] = st;
    }
    return st;
  }

  private writeSlot(plan: FastPlan, absIdx: number, val: number): void {
    const prev = plan.slots[absIdx] ?? -1;
    if (prev === val) return;
    this.slotUndoIdx[this.slotUndoLen] = absIdx;
    this.slotUndoVal[this.slotUndoLen] = prev;
    this.slotUndoLen += 1;
    plan.slots[absIdx] = val;
  }

  private writeItem(plan: FastPlan, absIdx: number, val: number): void {
    const prev = plan.manuItems[absIdx] ?? 0;
    if (prev === val) return;
    this.itemUndoIdx[this.itemUndoLen] = absIdx;
    this.itemUndoVal[this.itemUndoLen] = prev;
    this.itemUndoLen += 1;
    plan.manuItems[absIdx] = val;
  }

  undo(plan: FastPlan): void {
    for (let i = this.slotUndoLen - 1; i >= 0; i -= 1) {
      plan.slots[this.slotUndoIdx[i] ?? 0] = this.slotUndoVal[i] ?? -1;
    }
    for (let i = this.itemUndoLen - 1; i >= 0; i -= 1) {
      plan.manuItems[this.itemUndoIdx[i] ?? 0] = this.itemUndoVal[i] ?? 0;
    }
    if (this.fiamUndoChanged) {
      plan.fiammettaTargetIdx = this.fiamUndoVal;
      this.fiamUndoChanged = false;
    }
    if (this.lancetUndoChanged) {
      plan.lancetZeroMorale = this.lancetUndoVal;
      this.lancetUndoChanged = false;
    }
    this.slotUndoLen = 0;
    this.itemUndoLen = 0;
  }

  mutate(
    plan: FastPlan,
    fp: FastPools,
    fc: FastCatalog,
    options: BaseOptimizerOptions,
    useFiammetta: boolean,
    rng: Rng,
  ): number {
    this.slotUndoLen = 0;
    this.itemUndoLen = 0;
    this.fiamUndoChanged = false;
    this.lancetUndoChanged = false;

    const shiftIdx = rng.int(plan.shiftCount);
    const base = shiftIdx * SHIFT_STRIDE;
    const slots = plan.slots;
    const st = this.markShiftUsed(plan, shiftIdx);
    const used = this.usedStamp;
    const r = rng.next();

    // Move 1 (24%): Replace one operator in a Trading or Manufacture room (biased toward top-tier ops)
    if (r < 0.24) {
      if (rng.next() < 0.35 && plan.tradingCount > 0 && fp.trading.length > 0) {
        const roomIdx = rng.int(plan.tradingCount);
        const cand = this.pickBiased(fp.trading, 36, rng);
        if (cand < 0 || used[cand] === st) return 0;
        const roomOff = base + OFF_TRADING + roomIdx * 3;
        let targetSlot = -1;
        for (let i = 0; i < 3; i += 1) {
          if ((slots[roomOff + i] ?? -1) < 0) {
            targetSlot = i;
            break;
          }
        }
        if (targetSlot < 0) targetSlot = rng.int(3);
        this.writeSlot(plan, roomOff + targetSlot, cand);
        return this.slotUndoLen > 0 ? 1 << shiftIdx : 0;
      }
      const roomIdx = rng.int(plan.manufactureCount);
      const isGold =
        (plan.manuItems[shiftIdx * MAX_MANU_ROOMS + roomIdx] ?? 0) === 1;
      const pool = isGold ? fp.gold : fp.exp;
      if (pool.length === 0) return 0;
      const cand = this.pickBiased(pool, 44, rng);
      if (cand < 0 || used[cand] === st) return 0;
      const roomOff = base + OFF_MANU + roomIdx * 3;
      let targetSlot = -1;
      for (let i = 0; i < 3; i += 1) {
        if ((slots[roomOff + i] ?? -1) < 0) {
          targetSlot = i;
          break;
        }
      }
      if (targetSlot < 0) targetSlot = rng.int(3);
      this.writeSlot(plan, roomOff + targetSlot, cand);
      return this.slotUndoLen > 0 ? 1 << shiftIdx : 0;
    }

    // Move 2 (18%): Swap two operators within same shift or across two shifts
    if (r < 0.42) {
      const otherShiftIdx = rng.int(plan.shiftCount);
      const otherBase = otherShiftIdx * SHIFT_STRIDE;
      const otherSt =
        otherShiftIdx === shiftIdx
          ? st
          : this.markShiftUsed(plan, otherShiftIdx);
      const kind = rng.int(3);

      let abs1 = -1;
      let abs2 = -1;
      if (kind === 0 && plan.tradingCount > 0) {
        abs1 = base + OFF_TRADING + rng.int(plan.tradingCount) * 3 + rng.int(3);
        abs2 =
          otherBase + OFF_TRADING + rng.int(plan.tradingCount) * 3 + rng.int(3);
      } else if (kind === 1 && plan.manufactureCount > 0) {
        abs1 =
          base + OFF_MANU + rng.int(plan.manufactureCount) * 3 + rng.int(3);
        abs2 =
          otherBase +
          OFF_MANU +
          rng.int(plan.manufactureCount) * 3 +
          rng.int(3);
      } else {
        abs1 = base + OFF_CONTROL + rng.int(5);
        abs2 = otherBase + OFF_CONTROL + rng.int(5);
      }

      const id1 = slots[abs1] ?? -1;
      const id2 = slots[abs2] ?? -1;
      if (id1 === id2 || (id1 < 0 && id2 < 0)) return 0;

      if (shiftIdx !== otherShiftIdx) {
        if (id1 >= 0 && used[id1] === otherSt) return 0;
        if (id2 >= 0) {
          for (let i = 0; i < SHIFT_STRIDE; i += 1) {
            if (slots[base + i] === id2) return 0;
          }
        }
      }

      this.writeSlot(plan, abs1, id2);
      this.writeSlot(plan, abs2, id1);
      return this.slotUndoLen > 0 ? (1 << shiftIdx) | (1 << otherShiftIdx) : 0;
    }

    // Move 2b (10%): Whole-room swap or 2-shift continuous copy (daily2 staggered 3-shift)
    if (r < 0.52) {
      const otherShiftIdx =
        (shiftIdx + 1 + rng.int(Math.max(1, plan.shiftCount - 1))) %
        plan.shiftCount;
      if (otherShiftIdx === shiftIdx) return 0;
      const otherBase = otherShiftIdx * SHIFT_STRIDE;
      const doCopy =
        plan.schedule === 'daily2' &&
        plan.shiftCount === 3 &&
        rng.next() < 0.55;
      const targetKind = rng.int(3);

      let off1 = 0;
      let off2 = 0;
      let width = 3;
      let r1 = 0;
      let r2 = 0;
      if (targetKind === 0) {
        r1 = rng.int(plan.manufactureCount);
        r2 = doCopy ? r1 : rng.int(plan.manufactureCount);
        off1 = base + OFF_MANU + r1 * 3;
        off2 = otherBase + OFF_MANU + r2 * 3;
        width = 3;
      } else if (targetKind === 1) {
        r1 = rng.int(plan.tradingCount);
        r2 = doCopy ? r1 : rng.int(plan.tradingCount);
        off1 = base + OFF_TRADING + r1 * 3;
        off2 = otherBase + OFF_TRADING + r2 * 3;
        width = 3;
      } else {
        off1 = base + OFF_CONTROL;
        off2 = otherBase + OFF_CONTROL;
        width = 5;
      }

      for (let i = 0; i < width; i += 1) {
        const id = slots[off1 + i] ?? -1;
        if (id < 0) continue;
        for (let k = 0; k < SHIFT_STRIDE; k += 1) {
          const absK = otherBase + k;
          if (absK >= off2 && absK < off2 + width) continue;
          if (slots[absK] === id) return 0;
        }
      }

      if (doCopy) {
        for (let i = 0; i < width; i += 1) {
          this.writeSlot(plan, off2 + i, slots[off1 + i] ?? -1);
        }
        if (targetKind === 0) {
          this.writeItem(
            plan,
            otherShiftIdx * MAX_MANU_ROOMS + r2,
            plan.manuItems[shiftIdx * MAX_MANU_ROOMS + r1] ?? 0,
          );
        }
        return this.slotUndoLen > 0 || this.itemUndoLen > 0
          ? 1 << otherShiftIdx
          : 0;
      }

      for (let i = 0; i < width; i += 1) {
        const id = slots[off2 + i] ?? -1;
        if (id < 0) continue;
        for (let k = 0; k < SHIFT_STRIDE; k += 1) {
          const absK = base + k;
          if (absK >= off1 && absK < off1 + width) continue;
          if (slots[absK] === id) return 0;
        }
      }
      for (let i = 0; i < width; i += 1) {
        const v1 = slots[off1 + i] ?? -1;
        const v2 = slots[off2 + i] ?? -1;
        this.writeSlot(plan, off1 + i, v2);
        this.writeSlot(plan, off2 + i, v1);
      }
      if (targetKind === 0) {
        const i1 = shiftIdx * MAX_MANU_ROOMS + r1;
        const i2 = otherShiftIdx * MAX_MANU_ROOMS + r2;
        const v1 = plan.manuItems[i1] ?? 0;
        const v2 = plan.manuItems[i2] ?? 0;
        this.writeItem(plan, i1, v2);
        this.writeItem(plan, i2, v1);
      }
      return this.slotUndoLen > 0 || this.itemUndoLen > 0
        ? (1 << shiftIdx) | (1 << otherShiftIdx)
        : 0;
    }

    // Move 3 (10%): Replace a Control Center operator (biased toward top-tier ops)
    if (r < 0.62) {
      if (fp.control.length === 0) return 0;
      const cand = this.pickBiased(fp.control, 32, rng);
      if (cand < 0 || used[cand] === st) return 0;
      let target = -1;
      for (let i = 0; i < 5; i += 1) {
        if ((slots[base + OFF_CONTROL + i] ?? -1) < 0) {
          target = i;
          break;
        }
      }
      if (target < 0) target = rng.int(5);
      this.writeSlot(plan, base + OFF_CONTROL + target, cand);
      return this.slotUndoLen > 0 ? 1 << shiftIdx : 0;
    }

    // Move 4 (10%): Replace a Power Plant operator
    if (r < 0.72) {
      if (fp.power.length === 0) return 0;
      const pIdx = rng.int(3);
      const curId = slots[base + OFF_POWER + pIdx] ?? -1;
      if (
        plan.lancetZeroMorale &&
        curId === fc.idxLancet2 &&
        rng.next() < 0.85
      ) {
        return 0;
      }
      const cand = this.pickBiased(fp.power, 14, rng);
      if (cand < 0 || used[cand] === st) return 0;
      if (
        plan.lancetZeroMorale &&
        cand === fc.idxLancet2 &&
        !hasEunectesInShiftControl(plan, shiftIdx, fp.idxEunectes)
      ) {
        return 0;
      }
      this.writeSlot(plan, base + OFF_POWER + pIdx, cand);
      return this.slotUndoLen > 0 ? 1 << shiftIdx : 0;
    }

    // Move 5 (10%): Toggle factory item (GOLD <-> EXP), optionally refilling room with matching team
    if (r < 0.82) {
      const roomIdx = rng.int(plan.manufactureCount);
      const nextVal =
        (plan.manuItems[shiftIdx * MAX_MANU_ROOMS + roomIdx] ?? 0) === 1
          ? 0
          : 1;
      const refillRoom = rng.next() < 0.55;
      const syncAllShifts = rng.next() < 0.45;
      const cList = nextVal === 1 ? fp.goldCombos : fp.expCombos;
      const fillPool = nextVal === 1 ? fp.gold : fp.exp;

      const applyRefill = (s: number) => {
        const sBase = s * SHIFT_STRIDE;
        const roomOff = sBase + OFF_MANU + roomIdx * 3;
        const sSt = s === shiftIdx ? st : this.markShiftUsed(plan, s);
        for (let i = 0; i < 3; i += 1) {
          const cur = slots[roomOff + i] ?? -1;
          if (cur >= 0) used[cur] = 0;
        }
        let len = 0;
        if (cList.length > 0 && rng.next() < 0.65) {
          const tpl = cList[rng.int(cList.length)];
          if (tpl) {
            for (let i = 0; i < tpl.length && len < 3; i += 1) {
              const id = tpl[i] ?? -1;
              if (id >= 0 && used[id] !== sSt) {
                this.nextRoomBuf[len++] = id;
                used[id] = sSt;
              }
            }
          }
        }
        for (let i = 0; i < fillPool.length && len < 3; i += 1) {
          const id = fillPool[i] ?? -1;
          if (id >= 0 && used[id] !== sSt) {
            this.nextRoomBuf[len++] = id;
            used[id] = sSt;
          }
        }
        for (let i = 0; i < 3; i += 1) {
          this.writeSlot(
            plan,
            roomOff + i,
            i < len ? (this.nextRoomBuf[i] ?? -1) : -1,
          );
        }
      };

      if (syncAllShifts) {
        let mask = 0;
        for (let s = 0; s < plan.shiftCount; s += 1) {
          this.writeItem(plan, s * MAX_MANU_ROOMS + roomIdx, nextVal);
          if (refillRoom) applyRefill(s);
          mask |= 1 << s;
        }
        return this.itemUndoLen > 0 || this.slotUndoLen > 0 ? mask : 0;
      }
      this.writeItem(plan, shiftIdx * MAX_MANU_ROOMS + roomIdx, nextVal);
      if (refillRoom) applyRefill(shiftIdx);
      return this.itemUndoLen > 0 || this.slotUndoLen > 0 ? 1 << shiftIdx : 0;
    }

    // Move 6 (8%): Change Hire / DormBuff / Synergy support room
    if (r < 0.9) {
      const sub = rng.int(3);
      if (sub === 0) {
        if (rng.next() < 0.2) {
          this.writeSlot(plan, base + OFF_HIRE, -1);
          return this.slotUndoLen > 0 ? 1 << shiftIdx : 0;
        }
        if (fp.hire.length === 0) return 0;
        const cand = fp.hire[rng.int(fp.hire.length)] ?? -1;
        if (cand < 0 || used[cand] === st) return 0;
        this.writeSlot(plan, base + OFF_HIRE, cand);
        return this.slotUndoLen > 0 ? 1 << shiftIdx : 0;
      }
      if (sub === 1) {
        if (rng.next() < 0.45) {
          const dSlot = rng.int(4);
          if ((slots[base + OFF_DORM + dSlot] ?? -1) < 0) return 0;
          this.writeSlot(plan, base + OFF_DORM + dSlot, -1);
          return 1 << shiftIdx;
        }
        if (fp.dormBuff.length === 0) return 0;
        const cand = fp.dormBuff[rng.int(fp.dormBuff.length)] ?? -1;
        if (cand < 0 || used[cand] === st) return 0;
        for (let i = 0; i < 4; i += 1) {
          if ((slots[base + OFF_DORM + i] ?? -1) < 0) {
            this.writeSlot(plan, base + OFF_DORM + i, cand);
            return 1 << shiftIdx;
          }
        }
        return 0;
      }
      if (options.useSynergySupportRooms && fp.synergySupport.length > 0) {
        const cand = fp.synergySupport[rng.int(fp.synergySupport.length)] ?? -1;
        if (cand < 0 || used[cand] === st) return 0;
        const rp = rng.int(3);
        if (rp === 0) {
          this.writeSlot(plan, base + OFF_WORKSHOP, cand);
        } else if (rp === 1) {
          this.writeSlot(plan, base + OFF_TRAINING + rng.int(2), cand);
        } else {
          this.writeSlot(plan, base + OFF_MEETING + rng.int(2), cand);
        }
        return this.slotUndoLen > 0 ? 1 << shiftIdx : 0;
      }
      return 0;
    }

    // Move 7 (6%): Insert a known strong combo into Control Center, Trading, or Manufacture room
    if (r < 0.96) {
      const kindRoll = rng.next();
      if (kindRoll < 0.2 && fp.controlCombos.length > 0) {
        const tpl = fp.controlCombos[rng.int(fp.controlCombos.length)];
        if (!tpl) return 0;
        const roomOff = base + OFF_CONTROL;
        for (let i = 0; i < 5; i += 1) {
          const cur = slots[roomOff + i] ?? -1;
          if (cur >= 0) used[cur] = 0;
        }
        let len = 0;
        for (let i = 0; i < tpl.length && len < 5; i += 1) {
          const id = tpl[i] ?? -1;
          if (id >= 0 && used[id] !== st) {
            this.nextRoomBuf[len++] = id;
            used[id] = st;
          }
        }
        if (len < 2) return 0;
        for (let i = 0; i < fp.control.length && len < 5; i += 1) {
          const id = fp.control[i] ?? -1;
          if (id >= 0 && used[id] !== st) {
            this.nextRoomBuf[len++] = id;
            used[id] = st;
          }
        }
        for (let i = 0; i < 5; i += 1) {
          this.writeSlot(
            plan,
            roomOff + i,
            i < len ? (this.nextRoomBuf[i] ?? -1) : -1,
          );
        }
        return this.slotUndoLen > 0 ? 1 << shiftIdx : 0;
      }
      const isTrade = kindRoll < 0.52;
      if (isTrade && plan.tradingCount > 0 && fp.tradeCombos.length > 0) {
        const roomIdx = rng.int(plan.tradingCount);
        const tpl = fp.tradeCombos[rng.int(fp.tradeCombos.length)];
        if (!tpl) return 0;
        const roomOff = base + OFF_TRADING + roomIdx * 3;
        for (let i = 0; i < 3; i += 1) {
          const cur = slots[roomOff + i] ?? -1;
          if (cur >= 0) used[cur] = 0;
        }
        let len = 0;
        for (let i = 0; i < tpl.length && len < 3; i += 1) {
          const id = tpl[i] ?? -1;
          if (id >= 0 && used[id] !== st) {
            this.nextRoomBuf[len++] = id;
            used[id] = st;
          }
        }
        if (len < 2) return 0;
        for (let i = 0; i < fp.trading.length && len < 3; i += 1) {
          const id = fp.trading[i] ?? -1;
          if (id >= 0 && used[id] !== st) {
            this.nextRoomBuf[len++] = id;
            used[id] = st;
          }
        }
        for (let i = 0; i < 3; i += 1) {
          this.writeSlot(
            plan,
            roomOff + i,
            i < len ? (this.nextRoomBuf[i] ?? -1) : -1,
          );
        }
        return this.slotUndoLen > 0 ? 1 << shiftIdx : 0;
      }
      if (!isTrade && plan.manufactureCount > 0) {
        const roomIdx = rng.int(plan.manufactureCount);
        const isGold =
          (plan.manuItems[shiftIdx * MAX_MANU_ROOMS + roomIdx] ?? 0) === 1;
        const cList = isGold ? fp.goldCombos : fp.expCombos;
        if (cList.length === 0) return 0;
        const tpl = cList[rng.int(cList.length)];
        if (!tpl) return 0;
        const roomOff = base + OFF_MANU + roomIdx * 3;
        for (let i = 0; i < 3; i += 1) {
          const cur = slots[roomOff + i] ?? -1;
          if (cur >= 0) used[cur] = 0;
        }
        let len = 0;
        for (let i = 0; i < tpl.length && len < 3; i += 1) {
          const id = tpl[i] ?? -1;
          if (id >= 0 && used[id] !== st) {
            this.nextRoomBuf[len++] = id;
            used[id] = st;
          }
        }
        if (len < 2) return 0;
        const fillPool = isGold ? fp.gold : fp.exp;
        for (let i = 0; i < fillPool.length && len < 3; i += 1) {
          const id = fillPool[i] ?? -1;
          if (id >= 0 && used[id] !== st) {
            this.nextRoomBuf[len++] = id;
            used[id] = st;
          }
        }
        for (let i = 0; i < 3; i += 1) {
          this.writeSlot(
            plan,
            roomOff + i,
            i < len ? (this.nextRoomBuf[i] ?? -1) : -1,
          );
        }
        return this.slotUndoLen > 0 ? 1 << shiftIdx : 0;
      }
      return 0;
    }

    // Move 8 (4%): Switch Fiammetta target, toggle Lancet-2 0-morale mode, OR drop an optional slot
    const move8Roll = rng.next();
    if (useFiammetta && fp.fiamTargets.length > 1 && move8Roll < 0.45) {
      const nextTarget = fp.fiamTargets[rng.int(fp.fiamTargets.length)] ?? -1;
      if (nextTarget === plan.fiammettaTargetIdx) return 0;
      this.fiamUndoChanged = true;
      this.fiamUndoVal = plan.fiammettaTargetIdx;
      plan.fiammettaTargetIdx = nextTarget;
      // Only morale schedule depends on fiammettaTargetIdx; mark bit 3 (no shift recompute needed, non-zero dirtyMask)
      return 1 << 3;
    }
    if (
      move8Roll < 0.65 &&
      fp.idxEunectes >= 0 &&
      fp.hasLancet2 &&
      fc.idxLancet2 >= 0
    ) {
      this.lancetUndoChanged = true;
      this.lancetUndoVal = plan.lancetZeroMorale;
      plan.lancetZeroMorale = !plan.lancetZeroMorale;
      // When enabling Lancet-0 mode, jointly place Eunectes in shiftIdx control and Lancet-2 in power if unused
      if (plan.lancetZeroMorale) {
        if (used[fp.idxEunectes] !== st) {
          this.writeSlot(plan, base + OFF_CONTROL + 4, fp.idxEunectes);
          used[fp.idxEunectes] = st;
        }
        if (
          hasEunectesInShiftControl(plan, shiftIdx, fp.idxEunectes) &&
          used[fc.idxLancet2] !== st
        ) {
          this.writeSlot(plan, base + OFF_POWER + 1, fc.idxLancet2);
          used[fc.idxLancet2] = st;
        }
      }
      return 0b111;
    }
    if ((slots[base + OFF_MEETING + 1] ?? -1) >= 0) {
      this.writeSlot(plan, base + OFF_MEETING + 1, -1);
      return 1 << shiftIdx;
    }
    if ((slots[base + OFF_MEETING] ?? -1) >= 0) {
      this.writeSlot(plan, base + OFF_MEETING, -1);
      return 1 << shiftIdx;
    }
    if ((slots[base + OFF_HIRE] ?? -1) >= 0) {
      this.writeSlot(plan, base + OFF_HIRE, -1);
      return 1 << shiftIdx;
    }
    return 0;
  }
}

/**
 * Repair a plan that has morale deficits by dropping/replacing failing operators
 * until it becomes feasible (especially important for small owned rosters).
 */
function repairPlanForFeasibility(
  plan: BaseSchedulePlan,
  catalog: OperatorCatalog,
  pools: CandidatePools,
  useFiammetta: boolean,
): SimulationResult {
  const working = clonePlan(plan);
  let res = simulateBasePlan(working, catalog, useFiammetta);

  for (let attempt = 0; attempt < 25 && !res.morale.feasible; attempt += 1) {
    const failing = new Set(res.morale.failingOperatorIds);
    if (failing.size === 0) {
      // Duplicate inside a shift: deduplicate each shift
      for (const sh of working.shifts) {
        const seen = new Set<string>();
        const dedup = (arr: string[]) =>
          arr.filter((id) => {
            if (seen.has(id)) return false;
            seen.add(id);
            return true;
          });
        sh.control = dedup(sh.control);
        sh.trading = sh.trading.map(dedup);
        sh.manufacture = sh.manufacture.map(dedup);
        sh.power = sh.power.map((id) => {
          if (!id || seen.has(id)) return null;
          seen.add(id);
          return id;
        });
        if (sh.hire && seen.has(sh.hire)) sh.hire = null;
        else if (sh.hire) seen.add(sh.hire);
        sh.dormBuffs = dedup(sh.dormBuffs);
        sh.meeting = dedup(sh.meeting);
        if (sh.workshop && seen.has(sh.workshop)) sh.workshop = null;
        else if (sh.workshop) seen.add(sh.workshop);
        sh.training = dedup(sh.training);
      }
      res = simulateBasePlan(working, catalog, useFiammetta);
      continue;
    }

    // Try trimming dormBuffs first if dorm capacity is tight
    if (
      res.morale.peakDormDemand > res.morale.availableDormSlots &&
      working.shifts.some((s) => s.dormBuffs.length > 0)
    ) {
      for (const sh of working.shifts) {
        if (sh.dormBuffs.length > 0) sh.dormBuffs.pop();
      }
      res = simulateBasePlan(working, catalog, useFiammetta);
      continue;
    }

    // Remove the lowest-impact failing operator from one shift (prefer later shifts)
    let modified = false;
    for (let s = working.shiftCount - 1; s >= 0 && !modified; s -= 1) {
      const sh = working.shifts[s];
      if (!sh) continue;
      const usedAll = new Set<string>();
      for (const other of working.shifts) {
        for (const id of getUsedIdsInShift(other)) usedAll.add(id);
      }

      // First check if a failing operator appears in multiple shifts (except Fiammetta target)
      for (const failId of failing) {
        if (failId === working.fiammettaTargetId) continue;
        // Try replacing in shift s with a completely unused operator, else drop
        const unusedReplacement = pools.owned.find(
          (o) => !o.isFiammetta && !usedAll.has(o.id),
        );

        const replaceOrRemove = (arr: string[]): boolean => {
          const idx = arr.indexOf(failId);
          if (idx < 0) return false;
          if (unusedReplacement) arr[idx] = unusedReplacement.id;
          else arr.splice(idx, 1);
          return true;
        };

        if (sh.meeting.includes(failId)) {
          sh.meeting = sh.meeting.filter((id) => id !== failId);
          modified = true;
          break;
        }
        if (sh.hire === failId) {
          sh.hire = null;
          modified = true;
          break;
        }
        if (replaceOrRemove(sh.control)) {
          modified = true;
          break;
        }
        for (let i = 0; i < sh.power.length; i += 1) {
          if (sh.power[i] === failId) {
            sh.power[i] = unusedReplacement ? unusedReplacement.id : null;
            modified = true;
            break;
          }
        }
        if (modified) break;
        for (const room of sh.manufacture) {
          if (replaceOrRemove(room)) {
            modified = true;
            break;
          }
        }
        if (modified) break;
        for (const room of sh.trading) {
          if (replaceOrRemove(room)) {
            modified = true;
            break;
          }
        }
        if (modified) break;
      }
    }

    if (!modified) break;
    res = simulateBasePlan(working, catalog, useFiammetta);
  }

  return res;
}

function pruneZeroImpactSupportSlots(
  plan: FastPlan,
  evaluator: FastBaseEvaluator,
  useFiammetta: boolean,
): number {
  const shiftCount = plan.shiftCount;
  let evals = 0;
  let baseRes = evaluator.evaluate(plan, useFiammetta, 0b111, false);
  let baseFeasible = baseRes.feasible;
  let baseSanity = baseRes.totalSanityPerDay;
  let baseDeficit = baseRes.totalDeficit;
  evals += 1;

  // Support slot offsets per shift: Meeting (2), Hire (1), DormBuffs (4), Workshop (1), Training (2)
  const supportOffsets = [
    OFF_MEETING + 1,
    OFF_MEETING,
    OFF_HIRE,
    OFF_DORM + 3,
    OFF_DORM + 2,
    OFF_DORM + 1,
    OFF_DORM,
    OFF_WORKSHOP,
    OFF_TRAINING + 1,
    OFF_TRAINING,
  ];

  // Iterate until convergence so capped synergies (e.g. >5 Rhine/Sui) prune down to exact needed count
  let prunedAny = true;
  while (prunedAny) {
    prunedAny = false;
    for (let s = 0; s < shiftCount; s += 1) {
      const base = s * SHIFT_STRIDE;
      const mask = 1 << s;
      for (const relOff of supportOffsets) {
        const absIdx = base + relOff;
        const orig = plan.slots[absIdx] ?? -1;
        if (orig < 0) continue;

        plan.slots[absIdx] = -1;
        const nextRes = evaluator.evaluate(plan, useFiammetta, mask, true);
        evals += 1;

        const keepsFeasibility = baseFeasible
          ? nextRes.feasible
          : nextRes.feasible || nextRes.totalDeficit <= baseDeficit + 1e-6;
        const noSanityLoss = nextRes.totalSanityPerDay >= baseSanity - 1e-6;

        if (keepsFeasibility && noSanityLoss) {
          baseRes = nextRes;
          baseFeasible = nextRes.feasible;
          baseSanity = nextRes.totalSanityPerDay;
          baseDeficit = nextRes.totalDeficit;
          prunedAny = true;
        } else {
          plan.slots[absIdx] = orig;
          evaluator.rollback(shiftCount);
        }
      }
    }
  }

  return evals;
}

/**
 * Migrate pure-synergy operators out of morale-draining Meeting slots or
 * dorm-slot-consuming DormBuffs slots into empty 0-morale Workshop / Training slots
 * whenever feasibility and daily sanity are preserved.
 */
function migrateSupportToZeroMoraleRooms(
  plan: FastPlan,
  evaluator: FastBaseEvaluator,
  fc: FastCatalog,
  useFiammetta: boolean,
  useSynergySupportRooms: boolean,
): number {
  if (!useSynergySupportRooms) return 0;
  const shiftCount = plan.shiftCount;
  let evals = 0;
  const initRes = evaluator.evaluate(plan, useFiammetta, 0b111, false);
  evals += 1;
  if (!initRes.feasible) return evals;
  let baseSanity = initRes.totalSanityPerDay;

  const zeroMoraleOffsets = [OFF_WORKSHOP, OFF_TRAINING, OFF_TRAINING + 1];
  const sourceOffsets = [
    OFF_MEETING,
    OFF_MEETING + 1,
    OFF_DORM,
    OFF_DORM + 1,
    OFF_DORM + 2,
    OFF_DORM + 3,
  ];

  for (let s = 0; s < shiftCount; s += 1) {
    const base = s * SHIFT_STRIDE;
    const mask = 1 << s;

    for (const srcRel of sourceOffsets) {
      const srcAbs = base + srcRel;
      const op = plan.slots[srcAbs] ?? -1;
      if (op < 0) continue;
      // Keep dedicated dorm-buff skill holders (Iris / Czerny / Virtuosa / Senshi) in Dormitory
      const isDormSrc = srcRel >= OFF_DORM && srcRel < OFF_DORM + 4;
      if (isDormSrc && (fc.dormBuffFlags[op] ?? 0) !== 0) continue;

      let emptyDstRel = -1;
      for (const dstRel of zeroMoraleOffsets) {
        if ((plan.slots[base + dstRel] ?? -1) < 0) {
          emptyDstRel = dstRel;
          break;
        }
      }
      if (emptyDstRel < 0) break;

      const dstAbs = base + emptyDstRel;
      plan.slots[srcAbs] = -1;
      plan.slots[dstAbs] = op;
      const nextRes = evaluator.evaluate(plan, useFiammetta, mask, true);
      evals += 1;
      if (nextRes.feasible && nextRes.totalSanityPerDay >= baseSanity - 1e-6) {
        baseSanity = Math.max(baseSanity, nextRes.totalSanityPerDay);
      } else {
        plan.slots[srcAbs] = op;
        plan.slots[dstAbs] = -1;
        evaluator.rollback(shiftCount);
      }
    }
  }

  return evals;
}

/**
 * Post-polish consolidation pass: while keeping exact feasibility and zero sanity loss,
 * reuse the same operators across shifts within each facility group (especially Power +20%
 * and 0-morale Workshop/Training support) to minimize distinct operators & dorm rotation churn.
 * Potential function sum(count[op]^2) strictly increases on every accepted swap -> guaranteed finite convergence.
 */
function consolidateOperatorsAcrossShifts(
  plan: FastPlan,
  evaluator: FastBaseEvaluator,
  useFiammetta: boolean,
): number {
  const shiftCount = plan.shiftCount;
  if (shiftCount < 2) return 0;

  let evals = 0;
  const initRes = evaluator.evaluate(plan, useFiammetta, 0b111, false);
  evals += 1;
  if (!initRes.feasible) return evals;
  let baseSanity = initRes.totalSanityPerDay;

  // Build global shift-appearance counts across all slots
  const counts = new Map<number, number>();
  for (let s = 0; s < shiftCount; s += 1) {
    const base = s * SHIFT_STRIDE;
    for (let k = 0; k < SHIFT_STRIDE; k += 1) {
      const id = plan.slots[base + k] ?? -1;
      if (id >= 0) counts.set(id, (counts.get(id) ?? 0) + 1);
    }
  }

  // Facility slot groups (ordered with Power first so +20% power ops consolidate cleanly)
  const tradingOffsets: number[] = [];
  for (let i = 0; i < plan.tradingCount * 3; i += 1) {
    tradingOffsets.push(OFF_TRADING + i);
  }
  const manuOffsets: number[] = [];
  for (let i = 0; i < plan.manufactureCount * 3; i += 1) {
    manuOffsets.push(OFF_MANU + i);
  }
  const groups: number[][] = [
    [OFF_POWER, OFF_POWER + 1, OFF_POWER + 2],
    [OFF_WORKSHOP, OFF_TRAINING, OFF_TRAINING + 1],
    [
      OFF_CONTROL,
      OFF_CONTROL + 1,
      OFF_CONTROL + 2,
      OFF_CONTROL + 3,
      OFF_CONTROL + 4,
    ],
    tradingOffsets,
    manuOffsets,
    [OFF_HIRE],
    [OFF_MEETING, OFF_MEETING + 1],
    [OFF_DORM, OFF_DORM + 1, OFF_DORM + 2, OFF_DORM + 3],
  ];

  const isInShift = (s: number, opIdx: number): boolean => {
    const base = s * SHIFT_STRIDE;
    for (let k = 0; k < SHIFT_STRIDE; k += 1) {
      if (plan.slots[base + k] === opIdx) return true;
    }
    return false;
  };

  for (const groupOffsets of groups) {
    if (groupOffsets.length === 0) continue;

    for (let pass = 0; pass < 4; pass += 1) {
      let changed = false;

      for (let s = 0; s < shiftCount; s += 1) {
        const base = s * SHIFT_STRIDE;
        const prevS = (s - 1 + shiftCount) % shiftCount;
        const prevBase = prevS * SHIFT_STRIDE;
        const mask = 1 << s;

        for (const relOff of groupOffsets) {
          const absIdx = base + relOff;
          const curOp = plan.slots[absIdx] ?? -1;
          if (curOp < 0 || curOp === plan.fiammettaTargetIdx) continue;
          const curCount = counts.get(curOp) ?? 0;

          // Collect candidate operators already appearing in this facility group in OTHER shifts
          const candSet = new Set<number>();
          for (let os = 0; os < shiftCount; os += 1) {
            if (os === s) continue;
            const oBase = os * SHIFT_STRIDE;
            for (const oRel of groupOffsets) {
              const cand = plan.slots[oBase + oRel] ?? -1;
              if (cand < 0 || cand === curOp) continue;
              if (isInShift(s, cand)) continue;
              const candCount = counts.get(cand) ?? 0;
              // Require candCount >= curCount so sum(count^2) strictly increases (no oscillation!)
              if (candCount < curCount) continue;
              candSet.add(cand);
            }
          }
          if (candSet.size === 0) continue;

          // Prefer higher appearance count, then operators active in the immediately preceding shift
          const cands = [...candSet].sort((a, b) => {
            const cDiff = (counts.get(b) ?? 0) - (counts.get(a) ?? 0);
            if (cDiff !== 0) return cDiff;
            let aPrev = 0;
            let bPrev = 0;
            for (const oRel of groupOffsets) {
              const pid = plan.slots[prevBase + oRel] ?? -1;
              if (pid === a) aPrev = 1;
              if (pid === b) bPrev = 1;
            }
            if (bPrev !== aPrev) return bPrev - aPrev;
            return a - b;
          });

          for (const cand of cands) {
            plan.slots[absIdx] = cand;
            const nextRes = evaluator.evaluate(plan, useFiammetta, mask, true);
            evals += 1;
            if (
              nextRes.feasible &&
              nextRes.totalSanityPerDay >= baseSanity - 1e-6
            ) {
              counts.set(curOp, curCount - 1);
              counts.set(cand, (counts.get(cand) ?? 0) + 1);
              baseSanity = Math.max(baseSanity, nextRes.totalSanityPerDay);
              changed = true;
              break;
            }
            plan.slots[absIdx] = curOp;
            evaluator.rollback(shiftCount);
          }
        }
      }

      if (!changed) break;
    }
  }

  // Align Power plant slot positions across shifts so consecutive-shift operators line up visually
  for (let s = 1; s < shiftCount; s += 1) {
    const prevBase = (s - 1) * SHIFT_STRIDE + OFF_POWER;
    const curBase = s * SHIFT_STRIDE + OFF_POWER;
    const prevOps = [
      plan.slots[prevBase] ?? -1,
      plan.slots[prevBase + 1] ?? -1,
      plan.slots[prevBase + 2] ?? -1,
    ];
    const curOps = [
      plan.slots[curBase] ?? -1,
      plan.slots[curBase + 1] ?? -1,
      plan.slots[curBase + 2] ?? -1,
    ];
    const aligned: number[] = [-1, -1, -1];
    const remaining: number[] = [];
    for (const op of curOps) {
      if (op < 0) continue;
      const prevPos = prevOps.indexOf(op);
      if (prevPos >= 0 && aligned[prevPos] === -1) {
        aligned[prevPos] = op;
      } else {
        remaining.push(op);
      }
    }
    for (let i = 0; i < 3; i += 1) {
      if (aligned[i] === -1 && remaining.length > 0) {
        aligned[i] = remaining.shift() ?? -1;
      }
      plan.slots[curBase + i] = aligned[i] ?? -1;
    }
  }

  return evals;
}

/**
 * Fast deterministic greedy polish using FastBaseEvaluator (single-shift incremental evals).
 * Supports 'quick' mode (1-pass best-improvement + pair swaps + Muelsyse/Rhine for mid-SA ILS)
 * and 'full' mode (multi-pass convergence + swap-aware whole-room combos + joint item flip + Fiammetta sweep).
 */
function polishFastPlan(
  bestPlan: FastPlan,
  evaluator: FastBaseEvaluator,
  fp: FastPools,
  fc: FastCatalog,
  useFiammetta: boolean,
  useSynergySupportRooms: boolean,
  mode: 'quick' | 'full' = 'full',
): { plan: FastPlan; evals: number } {
  const plan = cloneFastPlan(bestPlan);
  let evals = 0;
  let curRes = evaluator.evaluate(plan, useFiammetta, 0b111, false);
  if (!curRes.feasible) {
    return { plan, evals: 1 };
  }
  let bestSanity = curRes.totalSanityPerDay;
  evals += 1;

  const shiftCount = plan.shiftCount;
  const usedStamp = new Int32Array(fc.count);
  let st = 1;

  const markUsed = (s: number) => {
    st += 1;
    if (st >= 0x70000000) {
      st = 1;
      usedStamp.fill(0);
    }
    const base = s * SHIFT_STRIDE;
    for (let i = 0; i < SHIFT_STRIDE; i += 1) {
      const id = plan.slots[base + i] ?? -1;
      if (id >= 0) usedStamp[id] = st;
    }
  };

  const isFull = mode === 'full';
  const maxPasses = isFull ? 4 : 1;
  const topPowerLen = isFull ? fp.power.length : Math.min(24, fp.power.length);
  const topCtrlLen = isFull
    ? fp.control.length
    : Math.min(44, fp.control.length);
  const topTradeLen = isFull
    ? fp.trading.length
    : Math.min(48, fp.trading.length);
  const topGoldLen = isFull ? fp.gold.length : Math.min(50, fp.gold.length);
  const topExpLen = isFull ? fp.exp.length : Math.min(50, fp.exp.length);

  const savedShiftBuf = new Int16Array(SHIFT_STRIDE);
  const origRoomBuf = new Int16Array(5);
  const displacedBuf = new Int16Array(5);
  const assignedBuf = new Int16Array(5);

  /**
   * Swap-aware whole-room combo placement for a room in shift `s`.
   * If a combo member currently sits in another room of the same facility range
   * [facilityStartOff, facilityEndOff), swaps it with a displaced operator from this room.
   */
  const tryComboForRoom = (
    s: number,
    roomRelOff: number,
    width: number,
    facilityStartOff: number,
    facilityEndOff: number,
    combos: Int16Array[],
    fillPool: Int16Array,
  ): boolean => {
    if (combos.length === 0) return false;
    const base = s * SHIFT_STRIDE;
    const mask = 1 << s;
    savedShiftBuf.set(plan.slots.subarray(base, base + SHIFT_STRIDE));
    let anyImproved = false;

    for (let ci = 0; ci < combos.length; ci += 1) {
      const tpl = combos[ci];
      if (!tpl || tpl.length < 2) continue;

      // Check if all operators in tpl are already in this exact room
      let alreadyInRoom = 0;
      for (let t = 0; t < tpl.length; t += 1) {
        const tid = tpl[t] ?? -1;
        for (let k = 0; k < width; k += 1) {
          if (savedShiftBuf[roomRelOff + k] === tid) {
            alreadyInRoom += 1;
            break;
          }
        }
      }
      if (alreadyInRoom >= Math.min(tpl.length, width)) continue;

      // Start from savedShiftBuf
      plan.slots.set(savedShiftBuf, base);
      for (let k = 0; k < width; k += 1) {
        origRoomBuf[k] = savedShiftBuf[roomRelOff + k] ?? -1;
      }

      // Build displaced list: orig ops NOT in tpl
      let dispLen = 0;
      for (let k = 0; k < width; k += 1) {
        const oid = origRoomBuf[k] ?? -1;
        if (oid < 0) continue;
        let inTpl = false;
        for (let t = 0; t < tpl.length; t += 1) {
          if (tpl[t] === oid) {
            inTpl = true;
            break;
          }
        }
        if (!inTpl) displacedBuf[dispLen++] = oid;
      }

      // Assemble target room: allow taking unused ops OR stealing from sibling rooms in [facilityStartOff, facilityEndOff)
      let assignedLen = 0;
      let dispCursor = 0;
      let validComboOps = 0;
      for (let t = 0; t < tpl.length && assignedLen < width; t += 1) {
        const tid = tpl[t] ?? -1;
        if (tid < 0) continue;

        // Locate tid in current shift
        let foundRel = -1;
        for (let k = 0; k < SHIFT_STRIDE; k += 1) {
          if (plan.slots[base + k] === tid) {
            foundRel = k;
            break;
          }
        }

        if (foundRel >= roomRelOff && foundRel < roomRelOff + width) {
          assignedBuf[assignedLen++] = tid;
          validComboOps += 1;
        } else if (foundRel < 0) {
          assignedBuf[assignedLen++] = tid;
          validComboOps += 1;
        } else if (foundRel >= facilityStartOff && foundRel < facilityEndOff) {
          // Steal from sibling room of the same facility type, placing a displaced op there
          const replacement =
            dispCursor < dispLen ? (displacedBuf[dispCursor++] ?? -1) : -1;
          plan.slots[base + foundRel] = replacement;
          assignedBuf[assignedLen++] = tid;
          validComboOps += 1;
        }
      }

      if (validComboOps < 2) continue;

      // Fill remaining room slots with unused displaced ops first, then top unused pool ops
      while (assignedLen < width && dispCursor < dispLen) {
        assignedBuf[assignedLen++] = displacedBuf[dispCursor++] ?? -1;
      }
      if (assignedLen < width) {
        for (let i = 0; i < fillPool.length && assignedLen < width; i += 1) {
          const cid = fillPool[i] ?? -1;
          if (cid < 0) continue;
          let dup = false;
          for (let a = 0; a < assignedLen; a += 1) {
            if (assignedBuf[a] === cid) {
              dup = true;
              break;
            }
          }
          if (dup) continue;
          for (let k = 0; k < SHIFT_STRIDE; k += 1) {
            if (k >= roomRelOff && k < roomRelOff + width) continue;
            if (plan.slots[base + k] === cid) {
              dup = true;
              break;
            }
          }
          if (!dup) assignedBuf[assignedLen++] = cid;
        }
      }

      for (let k = 0; k < width; k += 1) {
        plan.slots[base + roomRelOff + k] =
          k < assignedLen ? (assignedBuf[k] ?? -1) : -1;
      }

      curRes = evaluator.evaluate(plan, useFiammetta, mask, false);
      evals += 1;
      if (curRes.feasible && curRes.totalSanityPerDay > bestSanity + 1e-6) {
        bestSanity = curRes.totalSanityPerDay;
        savedShiftBuf.set(plan.slots.subarray(base, base + SHIFT_STRIDE));
        anyImproved = true;
      }
    }

    plan.slots.set(savedShiftBuf, base);
    evaluator.evaluate(plan, useFiammetta, mask, false);
    evals += 1;
    return anyImproved;
  };

  for (let pass = 0; pass < maxPasses; pass += 1) {
    let improved = false;

    // 1) Fiammetta target sweep (full mode)
    if (isFull && useFiammetta && fp.fiamTargets.length > 1) {
      const origTarget = plan.fiammettaTargetIdx;
      let bestTarget = origTarget;
      let bestTargetSanity = bestSanity;
      for (let i = 0; i < fp.fiamTargets.length; i += 1) {
        const cand = fp.fiamTargets[i] ?? -1;
        if (cand === origTarget) continue;
        plan.fiammettaTargetIdx = cand;
        curRes = evaluator.evaluate(plan, useFiammetta, 1 << 3, true);
        evals += 1;
        if (
          curRes.feasible &&
          curRes.totalSanityPerDay > bestTargetSanity + 1e-6
        ) {
          bestTargetSanity = curRes.totalSanityPerDay;
          bestTarget = cand;
        }
        plan.fiammettaTargetIdx = origTarget;
        evaluator.rollback(shiftCount);
      }
      if (bestTarget !== origTarget) {
        plan.fiammettaTargetIdx = bestTarget;
        evaluator.evaluate(plan, useFiammetta, 1 << 3, false);
        evals += 1;
        bestSanity = bestTargetSanity;
        improved = true;
      }
    }

    // 2) Sweep factory item flips (standalone + joint with matching top combo/ops in full mode)
    for (let s = 0; s < shiftCount; s += 1) {
      const base = s * SHIFT_STRIDE;
      const mask = 1 << s;
      for (let r = 0; r < plan.manufactureCount; r += 1) {
        const idx = s * MAX_MANU_ROOMS + r;
        const orig = plan.manuItems[idx] ?? 0;
        const flipped = orig === 1 ? 0 : 1;
        plan.manuItems[idx] = flipped;
        curRes = evaluator.evaluate(plan, useFiammetta, mask, true);
        evals += 1;
        if (curRes.feasible && curRes.totalSanityPerDay > bestSanity + 1e-6) {
          bestSanity = curRes.totalSanityPerDay;
          improved = true;
          continue;
        }
        plan.manuItems[idx] = orig;
        evaluator.rollback(shiftCount);

        // In full mode, also test flipping item jointly with a fresh matching team for this room
        if (isFull) {
          savedShiftBuf.set(plan.slots.subarray(base, base + SHIFT_STRIDE));
          plan.manuItems[idx] = flipped;
          const combos = flipped === 1 ? fp.goldCombos : fp.expCombos;
          const fillPool = flipped === 1 ? fp.gold : fp.exp;
          const roomRelOff = OFF_MANU + r * 3;
          let jointImproved = false;

          // First try greedy top-3 unused ops for the flipped item
          let len = 0;
          for (let i = 0; i < fillPool.length && len < 3; i += 1) {
            const cid = fillPool[i] ?? -1;
            if (cid < 0) continue;
            let usedElsewhere = false;
            for (let k = 0; k < SHIFT_STRIDE; k += 1) {
              if (k >= roomRelOff && k < roomRelOff + 3) continue;
              if (savedShiftBuf[k] === cid) {
                usedElsewhere = true;
                break;
              }
            }
            if (!usedElsewhere) assignedBuf[len++] = cid;
          }
          for (let k = 0; k < 3; k += 1) {
            plan.slots[base + roomRelOff + k] =
              k < len ? (assignedBuf[k] ?? -1) : -1;
          }
          curRes = evaluator.evaluate(plan, useFiammetta, mask, false);
          evals += 1;
          if (curRes.feasible && curRes.totalSanityPerDay > bestSanity + 1e-6) {
            bestSanity = curRes.totalSanityPerDay;
            savedShiftBuf.set(plan.slots.subarray(base, base + SHIFT_STRIDE));
            jointImproved = true;
          } else {
            // Try top combos for the flipped item
            for (let ci = 0; ci < Math.min(8, combos.length); ci += 1) {
              const tpl = combos[ci];
              if (!tpl) continue;
              let clen = 0;
              for (let t = 0; t < tpl.length && clen < 3; t += 1) {
                const cid = tpl[t] ?? -1;
                if (cid < 0) continue;
                let usedElsewhere = false;
                for (let k = 0; k < SHIFT_STRIDE; k += 1) {
                  if (k >= roomRelOff && k < roomRelOff + 3) continue;
                  if (savedShiftBuf[k] === cid) {
                    usedElsewhere = true;
                    break;
                  }
                }
                if (!usedElsewhere) assignedBuf[clen++] = cid;
              }
              if (clen < 2) continue;
              for (let i = 0; i < fillPool.length && clen < 3; i += 1) {
                const cid = fillPool[i] ?? -1;
                if (cid < 0) continue;
                let dup = false;
                for (let a = 0; a < clen; a += 1) {
                  if (assignedBuf[a] === cid) {
                    dup = true;
                    break;
                  }
                }
                if (dup) continue;
                for (let k = 0; k < SHIFT_STRIDE; k += 1) {
                  if (k >= roomRelOff && k < roomRelOff + 3) continue;
                  if (savedShiftBuf[k] === cid) {
                    dup = true;
                    break;
                  }
                }
                if (!dup) assignedBuf[clen++] = cid;
              }
              for (let k = 0; k < 3; k += 1) {
                plan.slots[base + roomRelOff + k] =
                  k < clen ? (assignedBuf[k] ?? -1) : -1;
              }
              curRes = evaluator.evaluate(plan, useFiammetta, mask, false);
              evals += 1;
              if (
                curRes.feasible &&
                curRes.totalSanityPerDay > bestSanity + 1e-6
              ) {
                bestSanity = curRes.totalSanityPerDay;
                savedShiftBuf.set(
                  plan.slots.subarray(base, base + SHIFT_STRIDE),
                );
                jointImproved = true;
              }
            }
          }

          if (jointImproved) {
            plan.slots.set(savedShiftBuf, base);
            evaluator.evaluate(plan, useFiammetta, mask, false);
            evals += 1;
            improved = true;
          } else {
            plan.manuItems[idx] = orig;
            plan.slots.set(savedShiftBuf, base);
            evaluator.evaluate(plan, useFiammetta, mask, false);
            evals += 1;
          }
        }
      }
    }

    // 3) Per-shift sweeps: whole-room combos, pairwise swaps, best-improvement slot sweep, Muelsyse/Rhine
    for (let s = 0; s < shiftCount; s += 1) {
      const base = s * SHIFT_STRIDE;
      const mask = 1 << s;

      // 3a) Swap-aware whole-room combo sweep (full mode)
      if (isFull) {
        if (
          tryComboForRoom(
            s,
            OFF_CONTROL,
            5,
            OFF_CONTROL,
            OFF_CONTROL + 5,
            fp.controlCombos,
            fp.control,
          )
        ) {
          improved = true;
        }
        const tradeEnd = OFF_TRADING + plan.tradingCount * 3;
        for (let r = 0; r < plan.tradingCount; r += 1) {
          if (
            tryComboForRoom(
              s,
              OFF_TRADING + r * 3,
              3,
              OFF_TRADING,
              tradeEnd,
              fp.tradeCombos,
              fp.trading,
            )
          ) {
            improved = true;
          }
        }
        const manuEnd = OFF_MANU + plan.manufactureCount * 3;
        for (let r = 0; r < plan.manufactureCount; r += 1) {
          const isGold = (plan.manuItems[s * MAX_MANU_ROOMS + r] ?? 0) === 1;
          if (
            tryComboForRoom(
              s,
              OFF_MANU + r * 3,
              3,
              OFF_MANU,
              manuEnd,
              isGold ? fp.goldCombos : fp.expCombos,
              isGold ? fp.gold : fp.exp,
            )
          ) {
            improved = true;
          }
        }
      }

      // 3b) Within-shift pairwise swaps across Manufacture rooms (and Trading rooms for 243)
      if (plan.tradingCount > 1) {
        const totalTradeSlots = plan.tradingCount * 3;
        for (let a = 0; a < totalTradeSlots; a += 1) {
          const roomA = Math.floor(a / 3);
          const absA = base + OFF_TRADING + a;
          for (let b = (roomA + 1) * 3; b < totalTradeSlots; b += 1) {
            const absB = base + OFF_TRADING + b;
            const va = plan.slots[absA] ?? -1;
            const vb = plan.slots[absB] ?? -1;
            if (va === vb) continue;
            plan.slots[absA] = vb;
            plan.slots[absB] = va;
            curRes = evaluator.evaluate(plan, useFiammetta, mask, true);
            evals += 1;
            if (
              curRes.feasible &&
              curRes.totalSanityPerDay > bestSanity + 1e-6
            ) {
              bestSanity = curRes.totalSanityPerDay;
              improved = true;
            } else {
              plan.slots[absA] = va;
              plan.slots[absB] = vb;
              evaluator.rollback(shiftCount);
            }
          }
        }
      }

      const totalManuSlots = plan.manufactureCount * 3;
      for (let a = 0; a < totalManuSlots; a += 1) {
        const roomA = Math.floor(a / 3);
        const absA = base + OFF_MANU + a;
        for (let b = (roomA + 1) * 3; b < totalManuSlots; b += 1) {
          const absB = base + OFF_MANU + b;
          const va = plan.slots[absA] ?? -1;
          const vb = plan.slots[absB] ?? -1;
          if (va === vb) continue;
          plan.slots[absA] = vb;
          plan.slots[absB] = va;
          curRes = evaluator.evaluate(plan, useFiammetta, mask, true);
          evals += 1;
          if (curRes.feasible && curRes.totalSanityPerDay > bestSanity + 1e-6) {
            bestSanity = curRes.totalSanityPerDay;
            improved = true;
          } else {
            plan.slots[absA] = va;
            plan.slots[absB] = vb;
            evaluator.rollback(shiftCount);
          }
        }
      }

      // 3c) Best-improvement single-slot sweep (eliminates pool-ordering preemption!)
      markUsed(s);

      const trySlotBest = (
        absIdx: number,
        pool: Int16Array,
        poolLen: number,
      ) => {
        const orig = plan.slots[absIdx] ?? -1;
        if (orig === plan.fiammettaTargetIdx && orig >= 0) return;
        let bestCand = -1;
        let bestCandSanity = bestSanity;
        for (let i = 0; i < poolLen; i += 1) {
          const cand = pool[i] ?? -1;
          if (cand < 0 || usedStamp[cand] === st) continue;
          plan.slots[absIdx] = cand;
          curRes = evaluator.evaluate(plan, useFiammetta, mask, true);
          evals += 1;
          if (
            curRes.feasible &&
            curRes.totalSanityPerDay > bestCandSanity + 1e-6
          ) {
            bestCandSanity = curRes.totalSanityPerDay;
            bestCand = cand;
          }
          plan.slots[absIdx] = orig;
          evaluator.rollback(shiftCount);
        }
        if (bestCand >= 0) {
          plan.slots[absIdx] = bestCand;
          evaluator.evaluate(plan, useFiammetta, mask, false);
          evals += 1;
          if (orig >= 0) usedStamp[orig] = 0;
          usedStamp[bestCand] = st;
          bestSanity = bestCandSanity;
          improved = true;
        }
      };

      for (let p = 0; p < 3; p += 1) {
        trySlotBest(base + OFF_POWER + p, fp.power, topPowerLen);
      }

      for (let c = 0; c < 5; c += 1) {
        trySlotBest(base + OFF_CONTROL + c, fp.control, topCtrlLen);
      }

      for (let r = 0; r < plan.tradingCount; r += 1) {
        for (let slot = 0; slot < 3; slot += 1) {
          trySlotBest(
            base + OFF_TRADING + r * 3 + slot,
            fp.trading,
            topTradeLen,
          );
        }
      }

      for (let i = 0; i < fp.dormBuff.length; i += 1) {
        const cand = fp.dormBuff[i] ?? -1;
        if (cand < 0 || usedStamp[cand] === st) continue;
        let emptySlot = -1;
        for (let d = 0; d < 4; d += 1) {
          if ((plan.slots[base + OFF_DORM + d] ?? -1) < 0) {
            emptySlot = d;
            break;
          }
        }
        if (emptySlot < 0) break;
        const absIdx = base + OFF_DORM + emptySlot;
        plan.slots[absIdx] = cand;
        curRes = evaluator.evaluate(plan, useFiammetta, mask, true);
        evals += 1;
        if (curRes.feasible && curRes.totalSanityPerDay > bestSanity + 1e-6) {
          usedStamp[cand] = st;
          bestSanity = curRes.totalSanityPerDay;
          improved = true;
        } else {
          plan.slots[absIdx] = -1;
          evaluator.rollback(shiftCount);
        }
      }

      for (let r = 0; r < plan.manufactureCount; r += 1) {
        const isGold = (plan.manuItems[s * MAX_MANU_ROOMS + r] ?? 0) === 1;
        const pool = isGold ? fp.gold : fp.exp;
        const poolLen = isGold ? topGoldLen : topExpLen;
        for (let slot = 0; slot < 3; slot += 1) {
          trySlotBest(base + OFF_MANU + r * 3 + slot, pool, poolLen);
        }
      }

      if (useSynergySupportRooms && fp.synergySupport.length > 0) {
        const supLen = fp.synergySupport.length;
        trySlotBest(base + OFF_WORKSHOP, fp.synergySupport, supLen);
        trySlotBest(base + OFF_TRAINING, fp.synergySupport, supLen);
        trySlotBest(base + OFF_TRAINING + 1, fp.synergySupport, supLen);
      }

      // 3d) Joint Muelsyse + Rhine Lab support upgrade (breaks chicken-and-egg local optimum:
      //    Muelsyse alone is +10% < +20%, while Rhine support without Muelsyse is +0%!)
      if (fp.idxMuelsyse >= 0 && fp.rhineSupport.length > 0) {
        let muelPowerSlot = -1;
        for (let p = 0; p < 3; p += 1) {
          if (plan.slots[base + OFF_POWER + p] === fp.idxMuelsyse) {
            muelPowerSlot = p;
            break;
          }
        }
        const muelUsedElsewhere =
          muelPowerSlot < 0 && usedStamp[fp.idxMuelsyse] === st;

        if (!muelUsedElsewhere) {
          const powerSlotsToTry =
            muelPowerSlot >= 0 ? [muelPowerSlot] : [0, 1, 2];
          const savedShift = new Int16Array(SHIFT_STRIDE);
          savedShift.set(plan.slots.subarray(base, base + SHIFT_STRIDE));

          let bestJointSlots: Int16Array | null = null;
          let bestJointSanity = bestSanity;

          // Candidate empty support slots in priority order: Workshop -> Training (0 morale) -> DormBuffs
          const emptySupportRelOffsets: number[] = [];
          if (useSynergySupportRooms) {
            if ((savedShift[OFF_WORKSHOP] ?? -1) < 0) {
              emptySupportRelOffsets.push(OFF_WORKSHOP);
            }
            for (let i = 0; i < 2; i += 1) {
              if ((savedShift[OFF_TRAINING + i] ?? -1) < 0) {
                emptySupportRelOffsets.push(OFF_TRAINING + i);
              }
            }
          }
          for (let i = 0; i < 4; i += 1) {
            if ((savedShift[OFF_DORM + i] ?? -1) < 0) {
              emptySupportRelOffsets.push(OFF_DORM + i);
            }
          }

          for (const p of powerSlotsToTry) {
            const origPowerOp = savedShift[OFF_POWER + p] ?? -1;
            if (origPowerOp === plan.fiammettaTargetIdx && origPowerOp >= 0) {
              continue;
            }
            if (
              origPowerOp === fc.idxLancet2 &&
              plan.lancetZeroMorale &&
              hasEunectesInShiftControl(plan, s, fp.idxEunectes)
            ) {
              continue;
            }

            // Restore baseline for this power-slot trial
            plan.slots.set(savedShift, base);
            plan.slots[base + OFF_POWER + p] = fp.idxMuelsyse;

            // Collect unused Rhine Lab ops for this shift, split into:
            // - restingRhine: working in another shift (prioritize previous shift!) -> ideal for DormBuffs (rest + buff in 1 slot!)
            // - idleRhine: not working in any shift -> ideal for 0-morale Workshop/Training (doesn't block dorm rest!)
            const prevS = (s - 1 + shiftCount) % shiftCount;
            const prevShiftRhine: number[] = [];
            const otherShiftRhine: number[] = [];
            const idleRhine: number[] = [];

            for (let i = 0; i < fp.rhineSupport.length; i += 1) {
              const rid = fp.rhineSupport[i] ?? -1;
              if (rid < 0) continue;
              let inShift = false;
              for (let k = 0; k < SHIFT_STRIDE; k += 1) {
                if (plan.slots[base + k] === rid) {
                  inShift = true;
                  break;
                }
              }
              if (inShift) continue;

              let workedPrev = false;
              let workedOther = false;
              for (let os = 0; os < shiftCount; os += 1) {
                if (os === s) continue;
                const oBase = os * SHIFT_STRIDE;
                for (let k = 0; k < OFF_DORM; k += 1) {
                  if (plan.slots[oBase + k] === rid) {
                    if (os === prevS) workedPrev = true;
                    else workedOther = true;
                    break;
                  }
                }
                if (
                  !workedPrev &&
                  !workedOther &&
                  (plan.slots[oBase + OFF_MEETING] === rid ||
                    plan.slots[oBase + OFF_MEETING + 1] === rid)
                ) {
                  if (os === prevS) workedPrev = true;
                  else workedOther = true;
                }
              }
              if (workedPrev) prevShiftRhine.push(rid);
              else if (workedOther) otherShiftRhine.push(rid);
              else idleRhine.push(rid);
            }

            const restingRhine = [...prevShiftRhine, ...otherShiftRhine];
            const usedRhine = new Set<number>();
            const pickRhineForSlot = (relOff: number): number | undefined => {
              const isDormSlot = relOff >= OFF_DORM && relOff < OFF_DORM + 4;
              const primary = isDormSlot ? restingRhine : idleRhine;
              const fallback = isDormSlot ? idleRhine : restingRhine;
              for (const rid of primary) {
                if (!usedRhine.has(rid)) {
                  usedRhine.add(rid);
                  return rid;
                }
              }
              for (const rid of fallback) {
                if (!usedRhine.has(rid)) {
                  usedRhine.add(rid);
                  return rid;
                }
              }
              return undefined;
            };

            // Test adding 0, 1, 2, ... up to 5 Rhine ops incrementally (Workshop/Training first, then DormBuffs)
            const maxAdd = Math.min(
              5,
              restingRhine.length + idleRhine.length,
              emptySupportRelOffsets.length,
            );
            for (let add = 0; add <= maxAdd; add += 1) {
              if (add > 0) {
                const relOff = emptySupportRelOffsets[add - 1];
                if (relOff !== undefined) {
                  const rid = pickRhineForSlot(relOff);
                  if (rid !== undefined) {
                    plan.slots[base + relOff] = rid;
                  }
                }
              }
              curRes = evaluator.evaluate(plan, useFiammetta, mask, false);
              evals += 1;
              if (
                curRes.feasible &&
                curRes.totalSanityPerDay > bestJointSanity + 1e-6
              ) {
                bestJointSanity = curRes.totalSanityPerDay;
                bestJointSlots = new Int16Array(SHIFT_STRIDE);
                bestJointSlots.set(
                  plan.slots.subarray(base, base + SHIFT_STRIDE),
                );
              }
            }
          }

          if (bestJointSlots) {
            plan.slots.set(bestJointSlots, base);
            bestSanity = bestJointSanity;
            improved = true;
          } else {
            plan.slots.set(savedShift, base);
          }
          evaluator.evaluate(plan, useFiammetta, mask, false);
          evals += 1;
          markUsed(s);
        }

        // 4) Prefer resting Rhine workers in DormBuffs over idle pure-tag Rhine ops:
        //    Resting a tired Rhine worker from another shift in a DormBuff slot fulfills
        //    both morale recovery AND Rhine count in a single dorm slot (freeing a rest slot!).
        const prevS = (s - 1 + shiftCount) % shiftCount;
        const isWorkingInOther = (opIdx: number): number => {
          let score = 0;
          for (let os = 0; os < shiftCount; os += 1) {
            if (os === s) continue;
            const oBase = os * SHIFT_STRIDE;
            for (let k = 0; k < OFF_DORM; k += 1) {
              if (plan.slots[oBase + k] === opIdx) {
                score = Math.max(score, os === prevS ? 2 : 1);
                break;
              }
            }
            if (
              plan.slots[oBase + OFF_MEETING] === opIdx ||
              plan.slots[oBase + OFF_MEETING + 1] === opIdx
            ) {
              score = Math.max(score, os === prevS ? 2 : 1);
            }
          }
          return score;
        };

        for (let d = 0; d < 4; d += 1) {
          const absIdx = base + OFF_DORM + d;
          const curOp = plan.slots[absIdx] ?? -1;
          if (curOp < 0) continue;
          // Only swap pure-tag Rhine fillers (no dedicated dorm buff skill) that aren't already resting workers
          if (
            ((fc.tagMask[curOp] ?? 0) & 1) === 0 ||
            (fc.dormBuffFlags[curOp] ?? 0) !== 0 ||
            isWorkingInOther(curOp) > 0
          ) {
            continue;
          }
          let bestSwap = -1;
          let bestSwapScore = 0;
          for (let i = 0; i < fp.rhineSupport.length; i += 1) {
            const rid = fp.rhineSupport[i] ?? -1;
            if (rid < 0 || usedStamp[rid] === st) continue;
            const wScore = isWorkingInOther(rid);
            if (wScore > bestSwapScore) {
              bestSwapScore = wScore;
              bestSwap = rid;
            }
          }
          if (bestSwap >= 0) {
            plan.slots[absIdx] = bestSwap;
            curRes = evaluator.evaluate(plan, useFiammetta, mask, true);
            evals += 1;
            if (
              curRes.feasible &&
              curRes.totalSanityPerDay >= bestSanity - 1e-6
            ) {
              usedStamp[curOp] = 0;
              usedStamp[bestSwap] = st;
              bestSanity = curRes.totalSanityPerDay;
            } else {
              plan.slots[absIdx] = curOp;
              evaluator.rollback(shiftCount);
            }
          }
        }
      }

      // 3e) Joint Eunectes (Control) + Lancet-2 0-morale (Power) upgrade in full mode
      //     (breaks the chicken-and-egg valley when an automation factory like Weedy is present)
      if (
        isFull &&
        fp.idxEunectes >= 0 &&
        fp.hasLancet2 &&
        fc.idxLancet2 >= 0
      ) {
        let hasAutoPowerFactory = false;
        for (let i = 0; i < plan.manufactureCount * 3; i += 1) {
          const mid = plan.slots[base + OFF_MANU + i] ?? -1;
          if (mid >= 0 && (fp.isAutoPowerFactoryOp[mid] ?? 0) === 1) {
            hasAutoPowerFactory = true;
            break;
          }
        }
        if (hasAutoPowerFactory) {
          let eunCtrlPos = -1;
          for (let c = 0; c < 5; c += 1) {
            if (plan.slots[base + OFF_CONTROL + c] === fp.idxEunectes) {
              eunCtrlPos = c;
              break;
            }
          }
          let lanPowPos = -1;
          for (let p = 0; p < 3; p += 1) {
            if (plan.slots[base + OFF_POWER + p] === fc.idxLancet2) {
              lanPowPos = p;
              break;
            }
          }
          const eunUsedElsewhere =
            eunCtrlPos < 0 && usedStamp[fp.idxEunectes] === st;
          const lanUsedElsewhere =
            lanPowPos < 0 && usedStamp[fc.idxLancet2] === st;
          const alreadyActive =
            plan.lancetZeroMorale && eunCtrlPos >= 0 && lanPowPos >= 0;

          if (!alreadyActive && !eunUsedElsewhere && !lanUsedElsewhere) {
            const origLancetZero = plan.lancetZeroMorale;
            const evalMask = origLancetZero ? mask : 0b111;
            savedShiftBuf.set(plan.slots.subarray(base, base + SHIFT_STRIDE));
            const ctrlSlots = eunCtrlPos >= 0 ? [eunCtrlPos] : [0, 1, 2, 3, 4];
            const powSlots = lanPowPos >= 0 ? [lanPowPos] : [0, 1, 2];

            let bestPairSanity = bestSanity;
            let bestPairC = -1;
            let bestPairP = -1;
            plan.lancetZeroMorale = true;

            for (const c of ctrlSlots) {
              const origC = savedShiftBuf[OFF_CONTROL + c] ?? -1;
              if (origC === plan.fiammettaTargetIdx && origC >= 0) continue;
              for (const p of powSlots) {
                const origP = savedShiftBuf[OFF_POWER + p] ?? -1;
                if (origP === plan.fiammettaTargetIdx && origP >= 0) continue;
                plan.slots.set(savedShiftBuf, base);
                plan.slots[base + OFF_CONTROL + c] = fp.idxEunectes;
                plan.slots[base + OFF_POWER + p] = fc.idxLancet2;
                curRes = evaluator.evaluate(
                  plan,
                  useFiammetta,
                  evalMask,
                  false,
                );
                evals += 1;
                if (
                  curRes.feasible &&
                  curRes.totalSanityPerDay > bestPairSanity + 1e-6
                ) {
                  bestPairSanity = curRes.totalSanityPerDay;
                  bestPairC = c;
                  bestPairP = p;
                }
              }
            }

            plan.slots.set(savedShiftBuf, base);
            if (bestPairC >= 0 && bestPairP >= 0) {
              plan.lancetZeroMorale = true;
              plan.slots[base + OFF_CONTROL + bestPairC] = fp.idxEunectes;
              plan.slots[base + OFF_POWER + bestPairP] = fc.idxLancet2;
              evaluator.evaluate(plan, useFiammetta, evalMask, false);
              evals += 1;
              bestSanity = bestPairSanity;
              improved = true;
              markUsed(s);
            } else {
              plan.lancetZeroMorale = origLancetZero;
              evaluator.evaluate(plan, useFiammetta, evalMask, false);
              evals += 1;
            }
          }
        }
      }
    }

    // 4) Cross-shift pairwise swaps in full mode (Trading, Manufacture, Control)
    if (isFull && shiftCount >= 2) {
      const hasOpInShift = (sIdx: number, opIdx: number): boolean => {
        if (opIdx < 0) return false;
        const sBase = sIdx * SHIFT_STRIDE;
        for (let k = 0; k < SHIFT_STRIDE; k += 1) {
          if (plan.slots[sBase + k] === opIdx) return true;
        }
        return false;
      };

      const tryCrossSwapRange = (
        s1: number,
        s2: number,
        relStart: number,
        count: number,
      ) => {
        const b1 = s1 * SHIFT_STRIDE + relStart;
        const b2 = s2 * SHIFT_STRIDE + relStart;
        const dirty = (1 << s1) | (1 << s2);
        for (let i = 0; i < count; i += 1) {
          const abs1 = b1 + i;
          const v1 = plan.slots[abs1] ?? -1;
          if (v1 === plan.fiammettaTargetIdx && v1 >= 0) continue;
          for (let j = 0; j < count; j += 1) {
            const abs2 = b2 + j;
            const v2 = plan.slots[abs2] ?? -1;
            if (v1 === v2) continue;
            if (v2 === plan.fiammettaTargetIdx && v2 >= 0) continue;
            if (hasOpInShift(s2, v1) || hasOpInShift(s1, v2)) continue;

            plan.slots[abs1] = v2;
            plan.slots[abs2] = v1;
            curRes = evaluator.evaluate(plan, useFiammetta, dirty, true);
            evals += 1;
            if (
              curRes.feasible &&
              curRes.totalSanityPerDay > bestSanity + 1e-6
            ) {
              bestSanity = curRes.totalSanityPerDay;
              improved = true;
              break;
            }
            plan.slots[abs1] = v1;
            plan.slots[abs2] = v2;
            evaluator.rollback(shiftCount);
          }
        }
      };

      for (let s1 = 0; s1 < shiftCount; s1 += 1) {
        for (let s2 = s1 + 1; s2 < shiftCount; s2 += 1) {
          tryCrossSwapRange(s1, s2, OFF_TRADING, plan.tradingCount * 3);
          tryCrossSwapRange(s1, s2, OFF_MANU, plan.manufactureCount * 3);
          tryCrossSwapRange(s1, s2, OFF_CONTROL, 5);
        }
      }
    }

    if (!improved) break;
  }

  return { plan, evals };
}

export interface OptimizePatternParams {
  layout: BaseLayoutId;
  schedule: ShiftScheduleId;
  catalog: OperatorCatalog;
  ownedIds: ReadonlySet<string>;
  options: BaseOptimizerOptions;
  /** Explicit wall-clock time budget in ms (overrides searchDepth preset if provided) */
  timeBudgetMs?: number;
  /** Optional cap on SA iterations per seed (used by fast unit tests) */
  iterationsPerSeed?: number;
  onProgress?: (progress: number) => void;
}

/**
 * Run hybrid archetype-seeded Simulated Annealing (with reheat cycles) + greedy polish
 * for one (layout, schedule) pattern within the configured time budget.
 */
export function optimizeBasePattern({
  layout,
  schedule,
  catalog,
  ownedIds,
  options,
  timeBudgetMs,
  iterationsPerSeed,
  onProgress,
}: OptimizePatternParams): PatternOptimizationResult {
  const startTime = performance.now();
  const depthCfg = SEARCH_DEPTH_CONFIG[options.searchDepth ?? 'standard'];
  const effectiveBudgetMs =
    timeBudgetMs ??
    (iterationsPerSeed !== undefined ? 60_000 : depthCfg.timeBudgetMs);
  const pools = buildCandidatePools(catalog, ownedIds);
  const useFiammetta = options.useFiammetta && pools.hasFiammetta;
  const fixedIterMode = iterationsPerSeed !== undefined;
  // Keep PRNG seed independent of owned operator count so adding an unrelated operator
  // does not scramble the entire search trajectory.
  const seedBase =
    (layout === '153' ? 153 : 243) * 1000 +
    (schedule === 'daily1' ? 1 : 2) * 100 +
    42;
  const rng = new Rng(seedBase);

  // Pick candidate Fiammetta targets (operators with biggest single-slot impact)
  const fiammettaTargets: Array<string | null> = [null];
  if (useFiammetta) {
    const priorityNames = [
      'クロージャ',
      'プロヴァイゾ',
      'ロスモンティス',
      'ウユウ',
      'ウィーディ',
      'シャマレ',
    ];
    const maxFiamSeeds = fixedIterMode ? 4 : 7;
    for (const name of priorityNames) {
      const op = pools.ownedByName.get(name);
      if (op) fiammettaTargets.push(op.id);
      if (fiammettaTargets.length >= maxFiamSeeds) break;
    }
  }

  // Build FastCatalog & FastBaseEvaluator up front so Phase 1 seed screening is ~25x faster
  const shiftHours = SCHEDULE_CONFIG[schedule].shiftHours;
  const fc = buildFastCatalog(catalog, shiftHours);
  const fastPools = buildFastPools(pools, fc);
  const evaluator = new FastBaseEvaluator(fc);
  const mutator = new FastMutator(fc.count);

  // Reasonable gold factory counts for each layout
  const goldCounts = layout === '153' ? [1, 2] : [2, 3];
  const shiftCounts: Array<2 | 3> = [2, 3];

  // Phase 1: Generate diverse archetype initial seeds (including staggered 24h A-team 3-shift seeds for daily2!)
  interface FastSeedCandidate {
    rawPlan: BaseSchedulePlan;
    plan: FastPlan;
    feasible: boolean;
    sanity: number;
    score: number;
  }
  const seedCandidates: FastSeedCandidate[] = [];
  let totalEvaluations = 0;

  const evaluateSeedPlan = (rawPlan: BaseSchedulePlan) => {
    const fp = toFastPlan(rawPlan, fc);
    const res = evaluator.evaluate(fp, useFiammetta, 0b111, false);
    totalEvaluations += 1;
    seedCandidates.push({
      rawPlan,
      plan: fp,
      feasible: res.feasible,
      sanity: res.totalSanityPerDay,
      score: scoreFastResult(res, 20),
    });
  };

  for (const shiftCount of shiftCounts) {
    for (const arch of ARCHETYPES) {
      for (const goldCount of goldCounts) {
        for (const fiamTarget of fiammettaTargets) {
          evaluateSeedPlan(
            buildArchetypePlan(
              layout,
              schedule,
              shiftCount,
              arch,
              goldCount,
              fiamTarget,
              pools,
              options,
              rng,
            ),
          );
        }
      }
    }
  }

  // Staggered 2-on / 1-off 3-shift seeds for daily2 (A-team 67% uptime + B-team 33% uptime, zero C-team!)
  if (schedule === 'daily2') {
    for (const arch of ARCHETYPES) {
      for (const goldCount of goldCounts) {
        for (const fiamTarget of fiammettaTargets) {
          for (const restShift of [0, 2] as const) {
            evaluateSeedPlan(
              buildStaggeredDaily2Plan(
                layout,
                arch,
                goldCount,
                fiamTarget,
                pools,
                options,
                rng,
                restShift,
              ),
            );
          }
        }
      }
    }
  }

  // Sort by feasibility first, then composite score
  seedCandidates.sort((a, b) => {
    const fa = a.feasible ? 1 : 0;
    const fb = b.feasible ? 1 : 0;
    if (fa !== fb) return fb - fa;
    return b.score - a.score;
  });

  // Select structurally diverse top seeds across (shiftCount, lancetZeroMorale, fiammettaTargetId)
  const topSeeds: FastSeedCandidate[] = [];
  const pickDiverseSeeds = (targetShiftCount: 2 | 3, limit: number) => {
    const seenBuckets = new Set<string>();
    const picked: FastSeedCandidate[] = [];
    for (const c of seedCandidates) {
      if (c.plan.shiftCount !== targetShiftCount) continue;
      const key = `${c.plan.lancetZeroMorale ? 1 : 0}:${c.plan.fiammettaTargetIdx}`;
      if (seenBuckets.has(key)) continue;
      seenBuckets.add(key);
      picked.push(c);
      if (picked.length >= limit) break;
    }
    if (picked.length < limit) {
      for (const c of seedCandidates) {
        if (c.plan.shiftCount !== targetShiftCount || picked.includes(c)) {
          continue;
        }
        picked.push(c);
        if (picked.length >= limit) break;
      }
    }
    return picked;
  };

  const pickedShift3 = pickDiverseSeeds(3, 5);
  const pickedShift2 = pickDiverseSeeds(2, 3);
  topSeeds.push(...pickedShift3, ...pickedShift2);

  // Ensure both 2-shift and 3-shift feasible Lancet-0 seeds are represented if available
  for (const sc of [2, 3] as const) {
    const bestLancet = seedCandidates.find(
      (c) => c.plan.shiftCount === sc && c.plan.lancetZeroMorale && c.feasible,
    );
    if (bestLancet && !topSeeds.includes(bestLancet)) {
      topSeeds.push(bestLancet);
    }
  }
  if (topSeeds.length === 0 && seedCandidates[0]) {
    topSeeds.push(seedCandidates[0]);
  }

  // Repair only selected topSeeds if any are infeasible (e.g. small owned rosters)
  const fastSeeds: Array<{
    plan: FastPlan;
    feasible: boolean;
    sanity: number;
  }> = topSeeds.map((s) => {
    if (s.feasible) {
      return { plan: s.plan, feasible: true, sanity: s.sanity };
    }
    const repaired = repairPlanForFeasibility(
      s.rawPlan,
      catalog,
      pools,
      useFiammetta,
    );
    totalEvaluations += 5;
    return {
      plan: toFastPlan(repaired.plan, fc),
      feasible: repaired.morale.feasible,
      sanity: repaired.totalSanityPerDay,
    };
  });

  onProgress?.(0.08);

  // Phase 2: Multi-basin Memetic Simulated Annealing (Elite Archive + adaptive reheat + periodic quick polish)
  const initialFast = fastSeeds[0];
  if (!initialFast) {
    throw new Error('Failed to generate any initial base schedule seeds');
  }

  let bestFastPlan = cloneFastPlan(initialFast.plan);
  let bestFeasible = initialFast.feasible;
  let bestSanity = initialFast.sanity;

  interface EliteEntry {
    bucketKey: string;
    plan: FastPlan;
    sanity: number;
  }
  const eliteByBucket = new Map<string, EliteEntry>();
  const eliteBucketKey = (p: FastPlan): string =>
    `${p.shiftCount}:${p.lancetZeroMorale ? 1 : 0}:${p.fiammettaTargetIdx}`;

  const recordElite = (candidatePlan: FastPlan, sanity: number) => {
    if (!bestFeasible || sanity > bestSanity + 1e-9) {
      bestFastPlan = cloneFastPlan(candidatePlan);
      bestFeasible = true;
      bestSanity = sanity;
    }
    const key = eliteBucketKey(candidatePlan);
    const existing = eliteByBucket.get(key);
    if (!existing || sanity > existing.sanity + 1e-6) {
      eliteByBucket.set(key, {
        bucketKey: key,
        plan: cloneFastPlan(candidatePlan),
        sanity,
      });
    }
  };

  const getRankedElites = (maxCount: number): EliteEntry[] => {
    const all = [...eliteByBucket.values()].sort((a, b) => b.sanity - a.sanity);
    if (all.length <= maxCount) return all;
    const selected: EliteEntry[] = all.slice(0, maxCount);
    // Guarantee structural coverage of runner-up shiftCount / lancetZeroMorale when within reach
    const ensureMatch = (pred: (e: EliteEntry) => boolean) => {
      if (selected.some(pred)) return;
      const found = all.find(pred);
      if (found) {
        selected[selected.length - 1] = found;
      }
    };
    ensureMatch((e) => e.plan.shiftCount === 2);
    ensureMatch((e) => e.plan.shiftCount === 3);
    ensureMatch((e) => e.plan.lancetZeroMorale);
    ensureMatch((e) => !e.plan.lancetZeroMorale);
    return selected.sort((a, b) => b.sanity - a.sanity);
  };

  for (const s of fastSeeds) {
    if (s.feasible) {
      recordElite(s.plan, s.sanity);
    } else if (!bestFeasible && s.sanity > bestSanity) {
      bestFastPlan = cloneFastPlan(s.plan);
      bestSanity = s.sanity;
    }
  }

  // Reserve enough budget for multi-elite full polish in Phase 3
  const maxElitesToPolish =
    effectiveBudgetMs <= 5_000 ? 2 : effectiveBudgetMs <= 20_000 ? 3 : 4;
  const polishReserveMs =
    effectiveBudgetMs <= 5_000 ? 350 : effectiveBudgetMs <= 20_000 ? 600 : 900;
  const saDeadline =
    startTime + Math.max(150, effectiveBudgetMs - polishReserveMs);
  const roundIters =
    iterationsPerSeed ??
    (effectiveBudgetMs <= 5_000
      ? 14_000
      : effectiveBudgetMs <= 20_000
        ? 26_000
        : 42_000);

  let round = 0;
  let lastProgressReport = startTime;

  const workPlan2 = cloneFastPlan(
    fastSeeds.find((s) => s.plan.shiftCount === 2)?.plan ?? bestFastPlan,
  );
  const workPlan3 = cloneFastPlan(
    fastSeeds.find((s) => s.plan.shiftCount === 3)?.plan ?? bestFastPlan,
  );
  const chainBest2 = cloneFastPlan(workPlan2);
  const chainBest3 = cloneFastPlan(workPlan3);

  interface ChainSpec {
    plan: FastPlan;
    startTemp: number;
  }

  while (true) {
    let chainsForRound: ChainSpec[];
    if (round === 0) {
      chainsForRound = fastSeeds.map((s) => ({ plan: s.plan, startTemp: 5.0 }));
    } else {
      const elites = getRankedElites(8);
      const top0 = elites[0]?.plan ?? bestFastPlan;
      const escapeBase =
        elites[round % Math.min(2, Math.max(1, elites.length))]?.plan ?? top0;
      const diverseIdx =
        elites.length > 1 ? 1 + ((round - 1) % (elites.length - 1)) : 0;
      const diverseElite = elites[diverseIdx]?.plan ?? top0;
      const freshSeed = fastSeeds[(round - 1) % fastSeeds.length]?.plan ?? top0;
      chainsForRound = [
        { plan: top0, startTemp: 1.6 },
        { plan: escapeBase, startTemp: 4.2 },
        { plan: diverseElite, startTemp: 2.6 },
        { plan: freshSeed, startTemp: 5.0 },
      ];
    }

    for (const chain of chainsForRound) {
      if (!fixedIterMode && performance.now() >= saDeadline) break;

      const isShift2 = chain.plan.shiftCount === 2;
      const curPlan = isShift2 ? workPlan2 : workPlan3;
      const chainBestPlan = isShift2 ? chainBest2 : chainBest3;
      copyFastPlan(curPlan, chain.plan);
      const initRes = evaluator.evaluate(curPlan, useFiammetta, 0b111, false);
      let curSanity = initRes.totalSanityPerDay;
      let curFeasible = initRes.feasible;
      let curDeficit = initRes.totalDeficit;
      let curStarved = initRes.goldStarved;
      let chainBestFeasible = curFeasible;
      let chainBestSanity = curFeasible ? curSanity : -Infinity;
      if (curFeasible) {
        copyFastPlan(chainBestPlan, curPlan);
      }
      const startTemp = chain.startTemp;
      const chainIters =
        round === 0 && !fixedIterMode && effectiveBudgetMs <= 5_000
          ? 7_500
          : roundIters;

      for (let iter = 0; iter < chainIters; iter += 1) {
        if (!fixedIterMode && (iter & 255) === 0) {
          const now = performance.now();
          if (now >= saDeadline) break;
          if (now - lastProgressReport >= 100) {
            const frac = Math.min(
              0.92,
              0.08 +
                0.84 *
                  ((now - startTime) / Math.max(1, saDeadline - startTime)),
            );
            onProgress?.(frac);
            lastProgressReport = now;
          }
        }

        const tRatio = iter / chainIters;
        const temp = startTemp * 0.012 ** tRatio;
        const penaltyW = 4.0 + 40.0 * tRatio;

        const curScore =
          curSanity -
          (curFeasible ? 0 : penaltyW * (1 + curDeficit)) -
          (curStarved ? 3.5 : 0);

        const dirtyMask = mutator.mutate(
          curPlan,
          fastPools,
          fc,
          options,
          useFiammetta,
          rng,
        );
        if (dirtyMask === 0) continue;

        const nextRes = evaluator.evaluate(
          curPlan,
          useFiammetta,
          dirtyMask,
          true,
        );
        totalEvaluations += 1;
        const nextScore = scoreFastResult(nextRes, penaltyW);
        const delta = nextScore - curScore;

        if (
          delta >= 0 ||
          rng.next() < Math.exp(delta / Math.max(0.025, temp))
        ) {
          curSanity = nextRes.totalSanityPerDay;
          curFeasible = nextRes.feasible;
          curDeficit = nextRes.totalDeficit;
          curStarved = nextRes.goldStarved;

          if (curFeasible && curSanity > chainBestSanity + 1e-9) {
            copyFastPlan(chainBestPlan, curPlan);
            chainBestFeasible = true;
            chainBestSanity = curSanity;
            recordElite(curPlan, curSanity);
          }
        } else {
          mutator.undo(curPlan);
          evaluator.rollback(curPlan.shiftCount);
        }
      }

      // Periodic Iterated Local Search: quick-polish promising chain results into the Elite Archive
      if (
        !fixedIterMode &&
        chainBestFeasible &&
        chainBestSanity >= bestSanity - 8.0 &&
        performance.now() + 30 < saDeadline
      ) {
        totalEvaluations += pruneZeroImpactSupportSlots(
          chainBestPlan,
          evaluator,
          useFiammetta,
        );
        const qp = polishFastPlan(
          chainBestPlan,
          evaluator,
          fastPools,
          fc,
          useFiammetta,
          options.useSynergySupportRooms,
          'quick',
        );
        totalEvaluations += qp.evals;
        const qpRes = evaluator.evaluate(qp.plan, useFiammetta, 0b111, false);
        totalEvaluations += 1;
        if (qpRes.feasible) {
          recordElite(qp.plan, qpRes.totalSanityPerDay);
        }
      }
    }

    round += 1;
    if (fixedIterMode || performance.now() >= saDeadline) {
      break;
    }
  }

  onProgress?.(0.93);

  // Phase 3: Full multi-pass deterministic polish on top diverse elites, then pick the best winner,
  // followed by operator consolidation across shifts and final zero-impact pruning.
  if (bestFeasible) {
    const elitesToPolish = fixedIterMode
      ? [{ bucketKey: 'best', plan: bestFastPlan, sanity: bestSanity }]
      : getRankedElites(maxElitesToPolish);
    if (elitesToPolish.length === 0) {
      elitesToPolish.push({
        bucketKey: 'best',
        plan: bestFastPlan,
        sanity: bestSanity,
      });
    }

    let finalBestPlan = cloneFastPlan(bestFastPlan);
    let finalBestSanity = -Infinity;

    for (const elite of elitesToPolish) {
      const candidate = cloneFastPlan(elite.plan);
      totalEvaluations += pruneZeroImpactSupportSlots(
        candidate,
        evaluator,
        useFiammetta,
      );
      const polished = polishFastPlan(
        candidate,
        evaluator,
        fastPools,
        fc,
        useFiammetta,
        options.useSynergySupportRooms,
        'full',
      );
      totalEvaluations += polished.evals;
      const evalRes = evaluator.evaluate(
        polished.plan,
        useFiammetta,
        0b111,
        false,
      );
      totalEvaluations += 1;
      if (
        evalRes.feasible &&
        evalRes.totalSanityPerDay > finalBestSanity + 1e-9
      ) {
        finalBestPlan = polished.plan;
        finalBestSanity = evalRes.totalSanityPerDay;
      }
    }

    bestFastPlan = finalBestPlan;

    totalEvaluations += pruneZeroImpactSupportSlots(
      bestFastPlan,
      evaluator,
      useFiammetta,
    );

    totalEvaluations += migrateSupportToZeroMoraleRooms(
      bestFastPlan,
      evaluator,
      fc,
      useFiammetta,
      options.useSynergySupportRooms,
    );

    totalEvaluations += consolidateOperatorsAcrossShifts(
      bestFastPlan,
      evaluator,
      useFiammetta,
    );

    totalEvaluations += pruneZeroImpactSupportSlots(
      bestFastPlan,
      evaluator,
      useFiammetta,
    );

    totalEvaluations += migrateSupportToZeroMoraleRooms(
      bestFastPlan,
      evaluator,
      fc,
      useFiammetta,
      options.useSynergySupportRooms,
    );
  } else {
    totalEvaluations += pruneZeroImpactSupportSlots(
      bestFastPlan,
      evaluator,
      useFiammetta,
    );
  }

  let globalBest = simulateBasePlan(
    fromFastPlan(bestFastPlan, fc),
    catalog,
    useFiammetta,
  );
  if (!globalBest.morale.feasible) {
    globalBest = repairPlanForFeasibility(
      globalBest.plan,
      catalog,
      pools,
      useFiammetta,
    );
  }

  onProgress?.(1);

  return {
    layout,
    schedule,
    best: globalBest,
    elapsedMs: Math.round(performance.now() - startTime),
    iterations: totalEvaluations,
  };
}
