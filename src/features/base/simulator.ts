import {
  BASE_DRONES_PER_HOUR,
  BATTLE_RECORD_BASE_HOURS,
  BATTLE_RECORD_EXP_VALUE,
  CONTROL_BASE_DRAIN,
  CONTROL_DRAIN_REDUCTION_PER_OP,
  DORM_BASE_RECOVERY_PER_HOUR,
  DORM_LEVEL,
  DRONE_CAP,
  DRONE_TIME_REDUCTION_HOURS,
  EXP_PER_SANITY,
  FIAMMETTA_RECOVERY_PER_HOUR,
  GOLD_BAR_BASE_HOURS,
  HIRE_BASE_DRAIN,
  LMD_PER_SANITY,
  MANUFACTURE_STATION_BONUS_PER_OP,
  MAX_MORALE,
  MEETING_BASE_DRAIN,
  MEETING_ROOM_LEVEL,
  POWER_BASE_DRAIN,
  POWER_STATION_BONUS_PER_OP,
  RECRUIT_SLOT_COUNT,
  ROOM_BASE_DRAIN_BY_COUNT,
  SCHEDULE_CONFIG,
  STANDARD_GOLD_ORDERS,
  TOTAL_BASE_FACILITY_LEVEL,
  TOTAL_DORM_LEVEL,
  TOTAL_DORM_SLOTS,
  TRADING_ROOM_LEVEL,
  TRADING_STATION_BONUS_PER_OP,
  TRAINING_ROOM_LEVEL,
} from './constants.ts';
import {
  type CompiledOperator,
  computeTimeRampAverage,
  type OperatorCatalog,
  type SkillCategory,
} from './skillCatalog.ts';
import type {
  BaseSchedulePlan,
  DroneAllocationSummary,
  FacilityAssignment,
  IntermediateParams,
  ManufactureItemType,
  ManufactureRoomEval,
  MoraleCheckResult,
  PowerRoomEval,
  ShiftEvaluation,
  SimulationResult,
  TradingRoomEval,
} from './types.ts';

const RECRUIT_EXTRA_SLOTS = Math.max(0, RECRUIT_SLOT_COUNT - 2); // 2

function clampDrain(drain: number): number {
  return Math.max(0, drain);
}

/** Fraction of shift duration where an operator starting at 24 morale remains > 0 morale */
function activeShiftFraction(drainPerHour: number, shiftHours: number): number {
  if (drainPerHour <= 0 || shiftHours <= 0) return 1;
  const zeroAt = MAX_MORALE / drainPerHour;
  return Math.min(1, zeroAt / shiftHours);
}

/**
 * Average fraction of a shift spent above morale = 12 (used by Dusk & Ling),
 * given exact Cycle-2 starting morale samples (1 or 2 occurrences per shift).
 */
function computeMoraleAbove12Fraction(
  startMorales: readonly number[] | undefined,
  drainPerHour: number,
  shiftHours: number,
): number {
  if (!startMorales || startMorales.length === 0) {
    return drainPerHour <= 0
      ? 1
      : Math.min(1, 12 / (drainPerHour * shiftHours));
  }
  let sum = 0;
  for (const m of startMorales) {
    if (m <= 12) continue;
    sum +=
      drainPerHour <= 0
        ? 1
        : Math.min(1, (m - 12) / (drainPerHour * shiftHours));
  }
  return sum / startMorales.length;
}

/**
 * Average Totter manufacture efficiency bonus (%) over a shift, accounting for
 * initial morale already lost when working consecutive shifts.
 */
function computeTotterAverageBonus(
  startMorales: readonly number[] | undefined,
  estDrain: number,
  shiftHours: number,
): number {
  const samples =
    startMorales && startMorales.length > 0 ? startMorales : [MAX_MORALE];
  const steps = Math.max(1, Math.round(shiftHours));
  let total = 0;
  for (const m of samples) {
    const initLost = Math.max(0, MAX_MORALE - m);
    let sum = 0;
    for (let h = 0; h < steps; h += 1) {
      const lost = initLost + (h + 0.5) * estDrain;
      let stepEff = 30 - Math.floor(lost / 4) * 5;
      if (lost > 12) stepEff += 10;
      sum += stepEff;
    }
    total += sum / steps;
  }
  return total / samples.length;
}

export interface ShiftRuntimeContext {
  /** Exact Cycle-2 starting morale samples per operator ID (for Dusk / Ling / Totter) */
  startMoralesByOpId?: ReadonlyMap<string, number[]>;
  /** Operators staying continuously in a GOLD factory from prevShift (without Fiammetta swap) */
  continuedGoldOps?: ReadonlySet<string>;
  /** Operators staying continuously in an EXP factory from prevShift (without Fiammetta swap) */
  continuedExpOps?: ReadonlySet<string>;
  /** Operators staying continuously in a Power plant from prevShift (without Fiammetta swap) */
  continuedPowerOps?: ReadonlySet<string>;
}

interface ControlCenterResult {
  moraleDrain: Record<string, number>;
  /** Global morale drain reduction from Control Center headcount (0.05 * ops.length, applies to ALL facilities) */
  controlBaseReduction: number;
  /** Other-room morale recovery from Control Center skills for Trading & Manufacture */
  otherRoomRecoveryTradeManu: number;
  /** Other-room morale recovery from Control Center skills for Power, Hire & Meeting */
  otherRoomRecoverySingle: number;
  globalTradeBonusPct: number; // Highest-only +X% to all trading posts
  globalManufactureBonusPct: number; // Highest-only +X% to all factories
  globalDormRecoveryBonus: number;
  hasGladiiaAbyssalBuff: boolean; // Gladiia: +10% per Abyssal Hunter in factories (cap +90%/room)
  bswManufactureBonusPerOp: number; // Jessica Alter: +5% per BSW op in factory
  pinusExpBonusPerOp: number; // Flametail: +10% EXP, -10% Gold per Pinus op in factory
  knightManufactureBonusPerOp: number; // Viviana: +7% per knight op in factory
  sakikoGoldBonusPct: number; // Sakiko: +1% + floor(passion/20)% to gold factories
  kjeragTradeEfficiencyDelta: number; // Gnosis: -15% eff, +6 limit to Kjerag ops in trading
  kjeragTradeLimitDelta: number;
  kjeragTripleTradeBonusPct: number; // SilverAsh Alter: +10% if 3 Kjerag ops in trading
  glasgowTradeBonusPerOp: number; // Delphine: +10% per Glasgow op in trading
  siracusaTradeBonusPerOp: number; // Umiri: +5% per Siracusa op in trading
  hoedererTradeLimitBonus: number; // Wis'adel: +2 limit to Hoederer's trading post
  perceptionFromControl: number;
  worldlyPlightFromControl: number;
  intelReserve: number;
  ursusDrink: number;
  felvine: number;
  passion: number;
  eunectesPowerBonus: number;
}

function evaluateControlCenter(
  assignment: FacilityAssignment,
  catalog: OperatorCatalog,
  shiftHours: number,
  activePowerRobots: number,
  lancetInPower: boolean,
  suiWorkCount: number,
  abyssalWorkCount: number,
  abyssalDormBuffCount: number,
  tradingCount: number,
  manufactureCount: number,
  powerCount: number,
  runtime?: ShiftRuntimeContext,
): ControlCenterResult {
  const ops: CompiledOperator[] = [];
  for (const id of assignment.control) {
    const op = catalog.byId.get(id);
    if (op) ops.push(op);
  }
  const namesInControl = new Set(ops.map((o) => o.name));
  const bySkill = (skillId: string) => ops.some((o) => o.skillIds.has(skillId));

  const countTag = (tag: Parameters<CompiledOperator['tags']['has']>[0]) =>
    ops.filter((o) => o.tags.has(tag)).length;

  const lgdCount = countTag('lgd');
  const ursusStudentCount = countTag('ursus_student');
  const kjeragCount = countTag('kjerag');
  const alterCount = countTag('alter');
  const rainbowCount = countTag('rainbow');
  const leeCount = countTag('lee');
  const mhCatCount = countTag('mh_cat');

  // 1) Passion (needed before Sakiko/Mutsumi morale drain)
  let passion = 0;
  if (bySkill('control_mp_bd&trade[000]')) passion += 20; // Mutsumi
  if (bySkill('control_hire_spd&bd[000]')) passion += 10; // Umiri
  if (bySkill('control_meeting_spd&bd[000]')) passion += 10; // Nyamu
  if (bySkill('control_dorm_bd[000]')) passion += TOTAL_DORM_SLOTS; // Uika (+1 per dorm op = +20)

  // 2) Control center hourly morale drain
  const controlBaseReduction = CONTROL_DRAIN_REDUCTION_PER_OP * ops.length;
  const baseDrain = CONTROL_BASE_DRAIN - controlBaseReduction;
  let globalControlDelta = 0;

  for (const op of ops) {
    for (const s of op.raw.skills) {
      if (s.roomType !== 'CONTROL') continue;
      const id = s.buffId;
      if (
        id.startsWith('control_mp_cost[') ||
        id === 'control_mp_aegir2[010]' ||
        id === 'control_mp_cost&bd1[000]'
      ) {
        globalControlDelta -= 0.05;
      } else if (id === 'control_mp_cost&faction[000]') {
        globalControlDelta -= 0.05 * lgdCount;
      } else if (id === 'control_mp_cost&faction[020]') {
        globalControlDelta -= 0.05 * ursusStudentCount;
      } else if (id === 'control_mp_cost&faction[030]') {
        globalControlDelta -= 0.05 * kjeragCount;
      } else if (id === 'control_mp_cost&faction[900]') {
        // 異格者: -0.05/h per alter operator in control center
        globalControlDelta -= 0.05 * alterCount;
      } else if (id === 'control_mp_cost&faction[990]') {
        globalControlDelta -= 0.05 * rainbowCount;
      } else if (id === 'control_mp_cost&faction2[000]') {
        // Hung (温厚篤実): JP text mistranslates +0.05 as +0.2.
        // Actual in-game effect: -0.05/h * leeCount to all control ops, plus -0.20/h * leeCount extra to Lee ops.
        globalControlDelta -= 0.05 * leeCount;
      } else if (id === 'control_allCost_condChar[000]') {
        if (namesInControl.has('ア')) globalControlDelta -= 0.25;
      } else if (id === 'control_clue_cost[000]') {
        globalControlDelta += 1.5;
      }
    }
  }

  const hasLingReset = bySkill('control_facCostReset[000]');
  const hasElaPenalty = bySkill('control_clue_cost&faction[990]');
  const hasCivilight = namesInControl.has('シヴィライト・エテルナ');
  const hasAmiya = namesInControl.has('アーミヤ');
  const hasSakiko = namesInControl.has('豊川祥子');
  const hasUika = namesInControl.has('三角初華');
  const hasNyamu = namesInControl.has('祐天寺にゃむ');

  const moraleDrain: Record<string, number> = {};
  for (const op of ops) {
    let personalDelta = 0;
    for (const s of op.raw.skills) {
      if (s.roomType !== 'CONTROL') continue;
      const id = s.buffId;
      if (
        id === 'control_mp_cost&bd2[000]' ||
        id === 'control_mp_cost&bd_up[000]' ||
        id === 'control_mp_cost&bd2[010]' ||
        id === 'control_bd_spd[000]' ||
        id === 'control_meeting_bd[000]'
      ) {
        personalDelta += 0.5;
      } else if (id === 'control_mp_cost&bd3[000]') {
        if (passion >= 40) personalDelta += 0.05;
      } else if (id === 'control_mp_bd&trade[000]') {
        personalDelta += Math.floor(passion / 8) * 0.01;
      } else if (id === 'control_mp_aegir1[000]') {
        // Gladiia: +0.5/h per Abyssal Hunter outside Dorm (including self),
        // -1.0/h per full-morale Abyssal Hunter permanently stationed in Dorm
        personalDelta += 0.5 * abyssalWorkCount - 1.0 * abyssalDormBuffCount;
      }
    }

    // Ling cancels personal morale drain modifiers of Sui operators in control center
    if (hasLingReset && op.tags.has('sui')) {
      personalDelta = 0;
    }
    // Mutsumi cancels her own morale drain increase when with Sakiko
    if (op.skillIds.has('control_mp_cost_reset[000]') && hasSakiko) {
      personalDelta = 0;
    }

    let extraDelta = 0;
    if (hasElaPenalty && op.name !== 'Ela') {
      extraDelta += 0.25;
    }
    if (
      hasCivilight &&
      hasAmiya &&
      (op.name === 'シヴィライト・エテルナ' || op.name === 'アーミヤ')
    ) {
      extraDelta -= 0.1;
    }
    if (op.name === '豊川祥子') {
      if (hasUika) extraDelta -= 0.1;
      if (hasNyamu) extraDelta += 0.05;
    }
    if (op.tags.has('lee') && bySkill('control_mp_cost&faction2[000]')) {
      extraDelta -= 0.2 * leeCount;
    }

    moraleDrain[op.id] = clampDrain(
      baseDrain + globalControlDelta + personalDelta + extraDelta,
    );
  }

  // 3) Intermediate parameters from Control Center
  // Dusk & Ling switch between Perception and Worldly Plight at morale = 12
  let perceptionFromControl = 0;
  let worldlyPlightFromControl = 0;

  const duskOp = ops.find((o) => o.skillIds.has('control_mp_cost&bd1[000]'));
  if (duskOp) {
    const drain = moraleDrain[duskOp.id] ?? 0.75;
    const highFrac = computeMoraleAbove12Fraction(
      runtime?.startMoralesByOpId?.get(duskOp.id),
      drain,
      shiftHours,
    );
    const lowFrac = 1 - highFrac;
    perceptionFromControl += 10 * highFrac;
    worldlyPlightFromControl += 15 * lowFrac;
  }

  const lingOp = ops.find((o) => o.skillIds.has('control_costToBD[000]'));
  if (lingOp) {
    const drain = moraleDrain[lingOp.id] ?? 0.75;
    const highFrac = computeMoraleAbove12Fraction(
      runtime?.startMoralesByOpId?.get(lingOp.id),
      drain,
      shiftHours,
    );
    const lowFrac = 1 - highFrac;
    worldlyPlightFromControl += 15 * highFrac;
    perceptionFromControl += 10 * lowFrac;
  }

  if (bySkill('control_mp_cost&bd_up[000]')) {
    // Chongyue: +5 Worldly Plight per Sui operator outside Dorm (max 5)
    worldlyPlightFromControl += Math.min(5, suiWorkCount) * 5;
  }

  const intelReserve = bySkill('control_mp_bd[000]') ? rainbowCount : 0;
  const ursusDrink = bySkill('control_mp_bd[010]') ? ursusStudentCount : 0;
  let felvine = 0;
  if (bySkill('control_mp_cost&bd2[010]')) felvine += 8; // Kirin R Yato
  if (bySkill('control_mp_bd2[000]')) felvine += mhCatCount * 2; // Rathalos S Noir Corne

  // 4) Global Trade / Manufacture bonuses (highest-only rules)
  let globalTradeBonusPct = 0;
  let globalManufactureBonusPct = 0;

  if (
    bySkill('control_tra_spd[000]') ||
    bySkill('control_tra_spd[010]') ||
    bySkill('control_tra_spd[020]') ||
    bySkill('control_tra_spd[030]')
  ) {
    globalTradeBonusPct = Math.max(globalTradeBonusPct, 7);
  }
  if (bySkill('control_token_tra_spd[000]') && mhCatCount >= 2) {
    globalTradeBonusPct = Math.max(globalTradeBonusPct, 7);
  }
  if (bySkill('control_mp_bd&trade[000]')) {
    globalTradeBonusPct = Math.max(
      globalTradeBonusPct,
      Math.floor(passion / 8),
    );
  }

  if (bySkill('control_prod_spd[000]') || bySkill('control_prod_spd[1000]')) {
    globalManufactureBonusPct = Math.max(globalManufactureBonusPct, 2);
  }
  if (bySkill('control_token_prod_spd[000]') && activePowerRobots >= 2) {
    globalManufactureBonusPct = Math.max(globalManufactureBonusPct, 2);
  }
  if (bySkill('control_token_prod_spd2[000]') && mhCatCount >= 2) {
    globalManufactureBonusPct = Math.max(globalManufactureBonusPct, 2);
  }
  if (bySkill('control_token_prod_spd3[000]') && lgdCount >= 1) {
    globalManufactureBonusPct = Math.max(globalManufactureBonusPct, 3);
  }
  if (bySkill('control_prod_tra_spd[000]')) {
    // Wang: 外勢 (trading + power) vs 実地 (manufacture)
    const gaisei = tradingCount + powerCount;
    const jitchi = manufactureCount;
    if (gaisei >= jitchi) {
      globalTradeBonusPct = Math.max(globalTradeBonusPct, 7);
    } else {
      globalManufactureBonusPct = Math.max(globalManufactureBonusPct, 2);
    }
  }

  // 5) Other-room morale recovery from Control Center (highest-only special comparison)
  let otherRoomRecoveryTradeManu = 0;
  let otherRoomRecoverySingle = 0;
  if (bySkill('control_mp_expand_double[000]')) {
    // Wis'adel: +0.1 (+0.1 more with Civilight Eterna) to all 5 work facility types
    const wRec = hasCivilight ? 0.2 : 0.1;
    otherRoomRecoveryTradeManu = Math.max(otherRoomRecoveryTradeManu, wRec);
    otherRoomRecoverySingle = Math.max(otherRoomRecoverySingle, wRec);
  }
  if (bySkill('control_mp_lonely[000]')) {
    // Mlynar: +0.05 per standard -0.05 control skill (incl. Mlynar himself, max 0.25) to all 5 facilities,
    // plus +0.10 extra ONLY to Power / Hire / Meeting (max 0.35).
    const helperCount = ops.filter((o) =>
      o.raw.skills.some((s) => s.buffId.startsWith('control_mp_cost[')),
    ).length;
    const baseMlynar = Math.min(0.25, helperCount * 0.05);
    otherRoomRecoveryTradeManu = Math.max(
      otherRoomRecoveryTradeManu,
      baseMlynar,
    );
    otherRoomRecoverySingle = Math.max(
      otherRoomRecoverySingle,
      Math.min(0.35, 0.1 + baseMlynar),
    );
  }
  // Note: Chongyue's other-room recovery depends on total Worldly Plight (applied after Hire/Trading)

  // 6) Global dorm recovery bonus (highest-only)
  let globalDormRecoveryBonus = 0;
  if (
    bySkill('control_dorm_rec[000]') ||
    bySkill('control_dorm_rec[001]') ||
    bySkill('control_dorm_rec[002]') ||
    bySkill('control_dorm_rec2[000]')
  ) {
    globalDormRecoveryBonus = Math.max(globalDormRecoveryBonus, 0.05);
  }

  const eunectesPowerBonus =
    bySkill('control_pow_bot[000]') && lancetInPower ? 2 : 0;

  return {
    moraleDrain,
    controlBaseReduction,
    otherRoomRecoveryTradeManu,
    otherRoomRecoverySingle,
    globalTradeBonusPct,
    globalManufactureBonusPct,
    globalDormRecoveryBonus,
    hasGladiiaAbyssalBuff: bySkill('control_mp_aegir2[010]'),
    bswManufactureBonusPerOp: bySkill('control_bd_spd[000]') ? 5 : 0,
    pinusExpBonusPerOp: bySkill('control_mp_psk[000]') ? 10 : 0,
    knightManufactureBonusPerOp: bySkill('control_prod_fraction[000]') ? 7 : 0,
    sakikoGoldBonusPct: bySkill('control_prod_bd_spd[010]')
      ? 1 + Math.floor(passion / 20)
      : 0,
    kjeragTradeEfficiencyDelta: bySkill('control_tra_limit&spd[000]') ? -15 : 0,
    kjeragTradeLimitDelta: bySkill('control_tra_limit&spd[000]') ? 6 : 0,
    kjeragTripleTradeBonusPct: bySkill('control_tra_limit&spd3[000]') ? 10 : 0,
    glasgowTradeBonusPerOp: bySkill('control_tra_limit&spd[010]') ? 10 : 0,
    siracusaTradeBonusPerOp: bySkill('control_tra_limit&spd2[000]') ? 5 : 0,
    hoedererTradeLimitBonus: bySkill('control_meeting&ord[001]') ? 2 : 0,
    perceptionFromControl,
    worldlyPlightFromControl,
    intelReserve,
    ursusDrink,
    felvine,
    passion,
    eunectesPowerBonus,
  };
}

/**
 * Evaluate a single Trading Post room given resolved intermediate parameters.
 */
function evaluateTradingRoom(
  roomIndex: number,
  opIds: string[],
  catalog: OperatorCatalog,
  params: IntermediateParams,
  control: ControlCenterResult,
  otherRoomRecovery: number,
  allBaseNames: ReadonlySet<string>,
  allWorkNames: ReadonlySet<string>,
  mhHunterInTrading: number,
  productionTypeCount: number,
  shiftHours: number,
): TradingRoomEval {
  const ops: CompiledOperator[] = [];
  for (const id of opIds) {
    const op = catalog.byId.get(id);
    if (op) ops.push(op);
  }
  const roomNames = new Set(ops.map((o) => o.name));
  const hasSkill = (skillId: string) =>
    ops.some((o) => o.skillIds.has(skillId));

  const glasgowInRoom = ops.filter((o) => o.tags.has('glasgow')).length;
  const lateranoInRoom = ops.filter((o) => o.tags.has('laterano')).length;
  const kjeragInRoom = ops.filter((o) => o.tags.has('kjerag')).length;
  const siracusaInRoom = ops.filter((o) => o.tags.has('siracusa')).length;

  // Room-local Gold Line augmentation (Pozyomka & Kirara)
  let roomGoldLines = params.goldLines;
  if (hasSkill('trade_ord_line_durin[010]')) {
    roomGoldLines += Math.min(4, params.durinCount);
  }
  if (hasSkill('trade_ord_line_gold[010]')) {
    roomGoldLines += Math.floor(roomGoldLines / 2) * 2;
  }

  let limitDelta = 0;
  let roomDrainDelta = 0; // Applies to everyone in room
  const personalEff: number[] = [];
  const personalDrain: number[] = [];

  let hasShamare = false;
  let hasProviso = false;
  let hasClosure = false;
  let hasPepe = false;
  let hasUOfficial = false;
  let hasTequila = false;
  let highValueAlphaCount = 0;
  let highValueBetaCount = 0;

  let swireAlterIdx = -1;
  let degenIdx = -1;
  let snowsantIdx = -1;
  let jayeIdx = -1;

  for (let i = 0; i < ops.length; i += 1) {
    const op = ops[i];
    if (!op) continue;
    let eff = 0;
    let drainDelta = 0;
    // Control-center faction buffs affecting this operator
    if (op.tags.has('kjerag')) {
      eff += control.kjeragTradeEfficiencyDelta;
      limitDelta += control.kjeragTradeLimitDelta;
    }
    if (op.name === 'ヘドリー') {
      limitDelta += control.hoedererTradeLimitBonus;
    }

    for (const s of op.raw.skills) {
      if (s.roomType !== 'TRADING') continue;
      const id = s.buffId;
      switch (id) {
        case 'trade_ord_spd[000]':
          eff += 20;
          break;
        case 'trade_ord_spd[001]':
        case 'trade_ord_spd[011]':
        case 'trade_ord_spd[1001]':
          eff += 30;
          break;
        case 'trade_ord_spd[020]':
        case 'trade_ord_spd[021]':
        case 'trade_ord_spd[022]':
          eff += 35;
          break;
        case 'trade_ord_spd&cost[000]':
          eff += 30;
          drainDelta -= 0.25;
          break;
        case 'trade_ord_spd&limit[000]':
          eff += 10;
          limitDelta += 2;
          break;
        case 'trade_ord_spd&limit[001]':
          eff += 10;
          limitDelta += 4;
          break;
        case 'trade_ord_spd&limit[010]':
          eff += 25;
          limitDelta += 1;
          break;
        case 'trade_ord_spd&limit[020]':
          eff += 15;
          limitDelta += 2;
          break;
        case 'trade_ord_spd&limit[021]':
          eff += 15;
          limitDelta += 4;
          break;
        case 'trade_ord_spd&limit[022]':
          eff += 20;
          limitDelta += 4;
          break;
        case 'trade_ord_spd&limit[031]':
        case 'trade_ord_spd&limit[033]':
        case 'trade_ord_spd&limit[035]':
        case 'trade_ord_spd&limit[036]':
          eff += 30;
          limitDelta += 1;
          break;
        case 'trade_ord_spd&limit[101]':
          eff += 25;
          limitDelta -= 6;
          break;
        case 'trade_ord_limit&cost[000]':
          limitDelta += 5;
          drainDelta -= 0.25;
          break;
        case 'trade_ord_limit&trade&lv[000]':
        case 'trade_ord_limit&trade&lv[001]':
          limitDelta += TRADING_ROOM_LEVEL;
          break;
        case 'trade_cost[000]':
          roomDrainDelta -= 0.1;
          break;
        case 'trade_cost&bd2[001]':
          roomDrainDelta -= 0.1 + Math.floor(params.worldlyPlight / 10) * 0.02;
          break;
        case 'trade_ord_against[010]':
          hasProviso = true;
          break;
        case 'trade_ord_closure[000]':
          hasClosure = true;
          eff += 10;
          break;
        case 'trade_ord_pepe[000]':
          hasPepe = true;
          break;
        case 'trade_ord_spd&wt[000]':
          hasUOfficial = true;
          eff += 10;
          break;
        case 'trade_ord_long[010]':
          hasTequila = true;
          drainDelta -= 0.25;
          break;
        case 'trade_ord_vodfox[000]':
          hasShamare = true;
          roomDrainDelta += 0.25;
          break;
        case 'trade_ord_wt&cost[000]':
        case 'trade_ord_wt&cost[003]':
          highValueAlphaCount += 1;
          drainDelta -= 0.25;
          break;
        case 'trade_ord_wt&cost[010]':
        case 'trade_ord_wt&cost[011]':
        case 'trade_ord_wt&cost[012]':
          highValueBetaCount += 1;
          drainDelta -= 0.25;
          break;
        case 'trade_ord_spd&cost_P[000]': // Texas + Lappland
          if (roomNames.has('ラップランド')) {
            eff += 65;
            drainDelta += 0.3;
          }
          break;
        case 'trade_ord_limit&cost_P[010]': // Texas + Exusiai
          if (roomNames.has('エクシア')) {
            drainDelta -= 0.3;
          }
          break;
        case 'trade_ord_limit&cost_P[001]': // Lappland + Texas
          if (roomNames.has('テキサス')) {
            drainDelta -= 0.1;
            limitDelta += 4;
          }
          break;
        case 'trade_ord_limit&cost_P[020]': // Bellone + Vigil
          if (roomNames.has('ヴィジェル')) {
            drainDelta -= 0.1;
            limitDelta += 2;
          }
          break;
        case 'trade_ord_spd&multiPar[100]': // Lemuen (+25% with Exusiai or Exusiai Alter)
          eff +=
            20 +
            (roomNames.has('エクシア') || roomNames.has('新約エクシア')
              ? 25
              : 0);
          break;
        case 'trade_ord_spd_par[000]': // Morgan
          eff += glasgowInRoom * 20 + (roomNames.has('シージ') ? 35 : 0);
          break;
        case 'trade_ord_spd&par[001]': // Vina Victoria
          eff += 30 + (glasgowInRoom > 0 ? 10 : 0);
          break;
        case 'trade_ord_spd_par[001]': // Exusiai Alter
          eff += lateranoInRoom * 15;
          break;
        case 'trade_ord_spd&limit_tag[000]': // Orchid Alter (counts MH hunters across all trading posts)
          limitDelta += 3;
          eff += mhHunterInTrading * 20;
          break;
        case 'trade_ord_spd_ext[001]': // Underflow
          eff += 30 + (allBaseNames.has('ウルピアヌス') ? 10 : 0);
          break;
        case 'trade_ord_spd_ext[021]': // Bellone
          eff += 30 + (allBaseNames.has('ヴィジェル') ? 10 : 0);
          break;
        case 'trade_ord_par&per[001]': // Hoederer
          eff +=
            30 +
            (allWorkNames.has('イネス') ? 5 : 0) +
            (allWorkNames.has('W') ? 5 : 0);
          break;
        case 'trade_ord_spd&dorm&lv[010]': // Archetto
          eff += TOTAL_DORM_LEVEL * 2;
          break;
        case 'trade_ord_spd&meet[000]': // Vigil
          eff += Math.min(40, 25 + MEETING_ROOM_LEVEL * 5);
          break;
        case 'trade_ord_spd&meet[010]': // Mitm
          eff += Math.min(30, 15 + MEETING_ROOM_LEVEL * 5);
          break;
        case 'trade_ord_spd&formula[000]': // Quartz
          eff += 30 + productionTypeCount * 2;
          break;
        case 'trade_ord_spd&gold[010]': // Tuye
          eff += 5 + Math.floor(roomGoldLines / 2) * 15;
          break;
        case 'trade_ord_spd&gold[100]': // Pozyomka
          eff += roomGoldLines * 5;
          break;
        case 'trade_ord_line_gold[010]': // Kirara
          eff += 5;
          break;
        case 'trade_ord_spd&share[000]': // Firewhistle
          eff += Math.max(0, ops.length - 1) * 15;
          break;
        case 'trade_ord_spd&share[002]': // Kichisei
          eff += Math.max(0, ops.length - 1) * 20;
          break;
        case 'trade_ord_spd&tag[010]': // Mantra
          eff += 25 + Math.min(10, params.eliteRoomCount) * 2;
          break;
        case 'trade_ord_spd&tag[020]': // Taraxacum
          eff += Math.min(5, params.suiRoomCount) * 4;
          break;
        case 'trade_ord_spd_bd_n2[000]': // Mr. Nothing
          eff += Math.floor(params.worldlyPlight);
          break;
        case 'trade_ord_spd_bd[010]': // Ebenholz
          eff += Math.floor(params.quietResonance / 2);
          break;
        case 'trade_ord_spd_bd[100]': // Chilchuck
          eff += params.monsterCuisine;
          break;
        case 'trade_ord_spd&limit&bd[000]': // Terra Research
          eff += 5 + params.felvine * 3;
          limitDelta += 2;
          break;
        case 'trade_ord_spd_variable[000]':
          swireAlterIdx = i;
          break;
        case 'trade_ord_spd_variable3[000]':
          degenIdx = i;
          break;
        case 'trade_ord_spd_variable2[001]':
          snowsantIdx = i;
          break;
        case 'trade_ord_limit_count[000]':
          jayeIdx = i;
          break;
        default:
          break;
      }
    }
    personalEff.push(eff);
    personalDrain.push(drainDelta);
  }

  // Secondary order-limit / variable bonuses
  // Verified in-game order (wikiru ?ジェイ): Degenbrecher -> Jaye (reduces limitDelta) -> Swire Alter -> Snowsant
  if (degenIdx >= 0 && limitDelta > 0) {
    personalEff[degenIdx] =
      (personalEff[degenIdx] ?? 0) +
      Math.min(100, Math.floor(limitDelta / 5) * 25);
  }
  if (jayeIdx >= 0) {
    const otherEff = personalEff.reduce(
      (acc, v, idx) => (idx === jayeIdx ? acc : acc + v),
      0,
    );
    const effectiveLimit = Math.max(
      1,
      10 + limitDelta - Math.floor(otherEff / 10),
    );
    personalEff[jayeIdx] = (personalEff[jayeIdx] ?? 0) + effectiveLimit * 4;
    limitDelta = effectiveLimit - 10;
  }
  if (swireAlterIdx >= 0 && limitDelta > 0) {
    personalEff[swireAlterIdx] =
      (personalEff[swireAlterIdx] ?? 0) + limitDelta * 4;
  }
  if (snowsantIdx >= 0) {
    const otherEff = personalEff.reduce(
      (acc, v, idx) => (idx === snowsantIdx ? acc : acc + Math.max(0, v)),
      0,
    );
    personalEff[snowsantIdx] =
      (personalEff[snowsantIdx] ?? 0) +
      Math.min(35, Math.floor(otherEff / 5) * 5);
  }

  // Compute hourly morale drain per operator & active fraction (for 24h shifts)
  const baseRoomDrain = ROOM_BASE_DRAIN_BY_COUNT[ops.length] ?? 0.9;
  const moraleCostPerHour: Record<string, number> = {};
  const activeFractions: number[] = [];

  for (let i = 0; i < ops.length; i += 1) {
    const op = ops[i];
    if (!op) continue;
    const drain = clampDrain(
      baseRoomDrain -
        control.controlBaseReduction +
        roomDrainDelta +
        (personalDrain[i] ?? 0) -
        otherRoomRecovery,
    );
    moraleCostPerHour[op.id] = drain;
    activeFractions.push(activeShiftFraction(drain, shiftHours));
  }

  // Combine operator efficiencies (accounting for Shamare zeroing others)
  let opsEfficiencyPct = 0;
  if (hasShamare) {
    const shamareIdx = ops.findIndex((o) =>
      o.skillIds.has('trade_ord_vodfox[000]'),
    );
    const shamareActive = activeFractions[shamareIdx] ?? 1;
    opsEfficiencyPct = Math.max(0, ops.length - 1) * 45 * shamareActive;
  } else {
    for (let i = 0; i < ops.length; i += 1) {
      opsEfficiencyPct += (personalEff[i] ?? 0) * (activeFractions[i] ?? 1);
    }
  }

  // Room-wide control center bonuses
  const roomControlBonus =
    control.globalTradeBonusPct +
    glasgowInRoom * control.glasgowTradeBonusPerOp +
    siracusaInRoom * control.siracusaTradeBonusPerOp +
    (kjeragInRoom >= 3 ? control.kjeragTripleTradeBonusPct : 0);

  const totalEfficiencyBonusPct = opsEfficiencyPct + roomControlBonus;
  const avgActiveStation = activeFractions.reduce((a, b) => a + b, 0);
  const speedMultiplier = Math.max(
    1,
    1 +
      TRADING_STATION_BONUS_PER_OP * avgActiveStation +
      totalEfficiencyBonusPct / 100,
  );

  // Track per-operator active fraction for special trading effects (if an op hits 0 morale mid-shift in 24h)
  const activeOfSkill = (skillId: string): number => {
    let best = 0;
    for (let i = 0; i < ops.length; i += 1) {
      if (ops[i]?.skillIds.has(skillId)) {
        best = Math.max(best, activeFractions[i] ?? 0);
      }
    }
    return best;
  };

  // Helper: standard gold order metrics given weights + Proviso/Tequila flags
  const computeStandardOrderMetrics = (
    weights: readonly [number, number, number],
    provisoOn: boolean,
    tequilaOn: boolean,
  ) => {
    let avgHours = 0;
    let avgBars = 0;
    let avgLmd = 0;
    for (let k = 0; k < STANDARD_GOLD_ORDERS.length; k += 1) {
      const ord = STANDARD_GOLD_ORDERS[k];
      const w = weights[k];
      if (!ord || w === undefined) continue;
      let bars: number = ord.bars;
      let lmd: number = ord.lmd;
      let isBreach = false;
      if (provisoOn && bars < 4) {
        isBreach = true;
        bars += 2;
        lmd = bars * 500;
      }
      if (tequilaOn && !isBreach && bars > 3) {
        lmd += 500;
      }
      avgHours += w * ord.baseHours;
      avgBars += w * bars;
      avgLmd += w * lmd;
    }
    const ordersPerHour = speedMultiplier / avgHours;
    const ordersPerDrone = DRONE_TIME_REDUCTION_HOURS / avgHours;
    return {
      lmdPerHour: ordersPerHour * avgLmd,
      goldPerHour: ordersPerHour * avgBars,
      lmdPerDrone: ordersPerDrone * avgLmd,
      goldPerDrone: ordersPerDrone * avgBars,
    };
  };

  const baseWeights: [number, number, number] = [
    STANDARD_GOLD_ORDERS[0].weight,
    STANDARD_GOLD_ORDERS[1].weight,
    STANDARD_GOLD_ORDERS[2].weight,
  ];
  const baseOrder = computeStandardOrderMetrics(baseWeights, false, false);

  // Order distribution & expected LMD / Gold per hour (weighted by active morale fraction)
  let lmdPerHour = 0;
  let goldPerHour = 0;
  let lmdPerDrone = 0;
  let goldPerDrone = 0;
  let specialMode: string | null = null;

  if (hasPepe) {
    const f = activeOfSkill('trade_ord_pepe[000]');
    specialMode = 'ペペ特別独占(純金0)';
    lmdPerHour = f * (1000 / 4.5) + (1 - f) * baseOrder.lmdPerHour;
    goldPerHour = (1 - f) * baseOrder.goldPerHour;
    lmdPerDrone =
      f * (1000 * (DRONE_TIME_REDUCTION_HOURS / 4.5)) +
      (1 - f) * baseOrder.lmdPerDrone;
    goldPerDrone = (1 - f) * baseOrder.goldPerDrone;
  } else if (hasClosure) {
    const f = activeOfSkill('trade_ord_closure[000]');
    specialMode = 'クロージャ特別(純金2→1200幣)';
    const ordersPerHour = speedMultiplier / 2.4;
    const ordersPerDrone = DRONE_TIME_REDUCTION_HOURS / 2.4;
    lmdPerHour = f * (ordersPerHour * 1200) + (1 - f) * baseOrder.lmdPerHour;
    goldPerHour = f * (ordersPerHour * 2) + (1 - f) * baseOrder.goldPerHour;
    lmdPerDrone = f * (ordersPerDrone * 1200) + (1 - f) * baseOrder.lmdPerDrone;
    goldPerDrone = f * (ordersPerDrone * 2) + (1 - f) * baseOrder.goldPerDrone;
  } else if (hasUOfficial) {
    const f = activeOfSkill('trade_ord_spd&wt[000]');
    specialMode = 'U-Official(純金2固定)';
    const ordersPerHour = speedMultiplier / 2.4;
    const ordersPerDrone = DRONE_TIME_REDUCTION_HOURS / 2.4;
    lmdPerHour = f * (ordersPerHour * 1000) + (1 - f) * baseOrder.lmdPerHour;
    goldPerHour = f * (ordersPerHour * 2) + (1 - f) * baseOrder.goldPerHour;
    lmdPerDrone = f * (ordersPerDrone * 1000) + (1 - f) * baseOrder.lmdPerDrone;
    goldPerDrone = f * (ordersPerDrone * 2) + (1 - f) * baseOrder.goldPerDrone;
  } else {
    // Standard / Proviso / Tequila / High-value probability shifted table
    let weights: [number, number, number] = [...baseWeights];
    if (highValueBetaCount >= 2) {
      weights = [0.1, 0.27, 0.63];
    } else if (highValueBetaCount >= 1 && highValueAlphaCount >= 1) {
      weights = [0.12, 0.3, 0.58];
    } else if (highValueBetaCount >= 1) {
      weights = [0.18, 0.39, 0.43];
    } else if (highValueAlphaCount >= 2) {
      weights = [0.16, 0.36, 0.48];
    } else if (highValueAlphaCount >= 1) {
      weights = [0.22, 0.43, 0.35];
    }

    const provisoFrac = hasProviso
      ? activeOfSkill('trade_ord_against[010]')
      : 0;
    const tequilaFrac = hasTequila ? activeOfSkill('trade_ord_long[010]') : 0;

    // Exact piecewise integration over [0, 1] for when Proviso / Tequila remain active
    const tPoints = Array.from(
      new Set([0, provisoFrac, tequilaFrac, 1].filter((t) => t >= 0 && t <= 1)),
    ).sort((a, b) => a - b);

    for (let seg = 0; seg < tPoints.length - 1; seg += 1) {
      const t0 = tPoints[seg] ?? 0;
      const t1 = tPoints[seg + 1] ?? 1;
      const dt = t1 - t0;
      if (dt <= 1e-9) continue;
      const mid = (t0 + t1) / 2;
      const pOn = hasProviso && mid <= provisoFrac;
      const tOn = hasTequila && mid <= tequilaFrac;
      const m = computeStandardOrderMetrics(weights, pOn, tOn);
      lmdPerHour += dt * m.lmdPerHour;
      goldPerHour += dt * m.goldPerHour;
      lmdPerDrone += dt * m.lmdPerDrone;
      goldPerDrone += dt * m.goldPerDrone;
    }

    if (hasProviso && hasTequila) specialMode = 'プロヴァイゾ+テキーラ';
    else if (hasProviso) specialMode = 'プロヴァイゾ違約(+2純金)';
    else if (
      hasTequila &&
      (highValueAlphaCount > 0 || highValueBetaCount > 0)
    ) {
      specialMode = 'テキーラ+高価値注文';
    } else if (hasTequila) specialMode = 'テキーラ(+500幣)';
  }

  return {
    roomIndex,
    operators: ops.map((o) => o.id),
    efficiencyBonusPct: totalEfficiencyBonusPct,
    speedMultiplier,
    orderLimitDelta: limitDelta,
    lmdPerHour,
    goldPerHour,
    lmdPerDrone,
    goldPerDrone,
    specialMode,
    moraleCostPerHour,
  };
}

/**
 * Evaluate a single Factory room (GOLD or EXP).
 */
function evaluateManufactureRoom(
  roomIndex: number,
  opIds: string[],
  item: ManufactureItemType,
  catalog: OperatorCatalog,
  params: IntermediateParams,
  control: ControlCenterResult,
  otherRoomRecovery: number,
  tradingNames: ReadonlySet<string>,
  powerNames: ReadonlySet<string>,
  activePowerRobots: number,
  abyssalManuCount: number,
  shiftHours: number,
  runtime?: ShiftRuntimeContext,
): ManufactureRoomEval {
  const ops: CompiledOperator[] = [];
  for (const id of opIds) {
    const op = catalog.byId.get(id);
    if (op) ops.push(op);
  }
  const roomNames = new Set(ops.map((o) => o.name));
  const hasSkill = (skillId: string) =>
    ops.some((o) => o.skillIds.has(skillId));

  // Skill family counts (Highmore converts rhine_tech & pinus_tech to standard, removing rhine_tech status)
  const hasHighmore = hasSkill('manu_skill_change[000]');
  let standardCount = 0;
  let rhineTechCount = 0;
  let metalCraftCount = 0;

  for (const op of ops) {
    const fams: ReadonlySet<SkillCategory> = op.manuFamilies;
    if (fams.has('standard')) standardCount += 1;
    else if (
      hasHighmore &&
      (fams.has('rhine_tech') || fams.has('pinus_tech'))
    ) {
      standardCount += 1;
    }
    if (!hasHighmore && fams.has('rhine_tech')) rhineTechCount += 1;
    if (fams.has('metal_craft')) metalCraftCount += 1;
  }

  const hasAutomationReset =
    hasSkill('manu_prod_spd&power[000]') ||
    hasSkill('manu_prod_spd&power[010]') ||
    hasSkill('manu_prod_spd&power[020]') ||
    hasSkill('manu_prod_spd&manu[100]');

  const hasWaaiFuReset = hasSkill('manu_cost_all[000]');
  const hasShuDrain = hasSkill('manu_cost[000]');

  const personalEff: number[] = [];
  const automationImmuneEff: number[] = [];
  const personalCap: number[] = [];
  const personalDrain: number[] = [];

  let vermeilIdx = -1;
  let bubbleIdx = -1;
  let waaiFuIdx = -1;

  for (let i = 0; i < ops.length; i += 1) {
    const op = ops[i];
    if (!op) continue;
    let eff = 0;
    let autoEff = 0;
    let cap = 0;
    let drainDelta = 0;

    for (const s of op.raw.skills) {
      if (s.roomType !== 'MANUFACTURE') continue;
      const id = s.buffId;
      switch (id) {
        case 'manu_prod_spd[000]':
        case 'manu_prod_spd[003]':
        case 'manu_prod_spd[1000]':
          eff += 15;
          break;
        case 'manu_prod_spd[010]':
        case 'manu_prod_spd[011]':
        case 'manu_prod_spd[012]':
          eff += 25;
          break;
        case 'manu_prod_spd[014]':
        case 'manu_prod_spd[020]':
        case 'manu_prod_spd[021]':
          eff += 30;
          break;
        case 'manu_formula_spd[000]':
          if (item === 'EXP') eff += 25;
          break;
        case 'manu_formula_spd[010]':
        case 'manu_formula_spd[031]':
          if (item === 'EXP') eff += 30;
          break;
        case 'manu_formula_spd[020]':
        case 'manu_formula_spd[022]':
          if (item === 'EXP') eff += 35;
          break;
        case 'manu_formula_spd[100]':
        case 'manu_formula_spd[101]':
        case 'manu_formula_spd[102]':
          if (item === 'GOLD') eff += 30;
          break;
        case 'manu_formula_spd[110]':
          if (item === 'GOLD') eff += 35;
          break;
        case 'manu_formula_spd_P[000]': // Leto + Gummy in trading
          if (item === 'EXP' && tradingNames.has('グム')) {
            eff += 35;
          }
          break;
        case 'manu_formula_spd&bd[001]': {
          // Zima Alter: EXP +30%, +10% if Ursus student in same room
          if (item === 'EXP') {
            const hasOtherUrsus = ops.some(
              (other, idx) => idx !== i && other.tags.has('ursus_student'),
            );
            eff += 30 + (hasOtherUrsus ? 10 : 0);
          }
          break;
        }
        case 'manu_formula_spd&cost[000]':
        case 'manu_formula_spd&cost[001]':
          if (item === 'GOLD') eff += 25;
          drainDelta += 0.25;
          break;
        case 'manu_formula_spd&cost_bd[000]': // Almond
          if (item === 'GOLD') {
            eff += Math.min(3, params.bswCount) * 2;
          }
          drainDelta -= Math.min(3, params.bswCount) * 0.15;
          break;
        case 'manu_formula_spd&cost_bd[100]': // Nasti
          if (item === 'GOLD') {
            eff += Math.min(5, params.rhineCount) * 3;
          }
          break;
        case 'manu_formula_spd&dorm&lv[000]': // Narantuya
          if (item === 'GOLD') eff += TOTAL_DORM_LEVEL;
          break;
        case 'manu_formula_spd&limit&cost[010]': // Tragodia
          if (item === 'EXP') eff += 35;
          drainDelta -= 0.25;
          break;
        case 'manu_formula_spd&limit&cost[100]': // Crackbone
          if (item === 'EXP') eff += 35;
          drainDelta += 0.25;
          break;
        case 'manu_formula_cost[000]': // Click
          if (item === 'EXP') drainDelta -= 0.25;
          break;
        case 'manu_formula_limit[0000]': // Scene
          if (item === 'EXP') cap += 12;
          break;
        case 'manu_formula_limit[010]': // Click
          if (item === 'EXP') cap += 15;
          break;
        case 'manu_formula_limit[020]': // Executor Alter
          if (item === 'EXP') cap += 4;
          break;
        case 'manu_prod_limit&cost[000]':
        case 'manu_prod_limit&cost[0000]':
        case 'manu_prod_limit&cost[001]':
        case 'manu_prod_limit&cost[002]':
        case 'manu_prod_limit&cost[003]':
          cap += 8;
          drainDelta -= 0.25;
          break;
        case 'manu_prod_limit&cost[010]':
        case 'manu_prod_limit&cost[011]':
        case 'manu_prod_limit&cost[012]':
        case 'manu_prod_limit&cost[021]':
          cap += 10;
          drainDelta -= 0.25;
          break;
        case 'manu_prod_limit&cost[020]':
        case 'manu_prod_limit&cost[1020]':
          cap += 16;
          drainDelta -= 0.25;
          break;
        case 'manu_prod_spd&limit[000]':
          eff += 10;
          cap += 6;
          break;
        case 'manu_prod_spd&limit[001]':
          eff += 10;
          cap += 10;
          break;
        case 'manu_prod_spd&limit&cost[001]': // Vulcan
          eff -= 5;
          cap += 19;
          drainDelta -= 0.25;
          break;
        case 'manu_prod_spd&limit&cost[010]': // Popukar
        case 'manu_prod_spd&limit&cost[011]': // Asbestos
          eff += 25;
          cap -= 12;
          drainDelta += 0.25;
          break;
        case 'manu_prod_spd&limit&cost[020]': // Bena
          eff -= 20;
          cap += 17;
          drainDelta -= 0.25;
          break;
        case 'manu_prod_spd&limit&cost[110]': // Snowhunter
          eff += 30;
          drainDelta += 0.25;
          break;
        case 'manu_prod_spd&limit&cost[200]': // Figurino
          eff += 25;
          cap += 6;
          break;
        case 'manu_prod_spd&limit&cost[300]': // Wulfenite
          eff += 20;
          cap -= 8;
          break;
        case 'manu_prod_spd_addition[030]': // Fang
        case 'manu_prod_spd_addition[031]': {
          // Ceobe
          const continued =
            item === 'GOLD'
              ? Boolean(runtime?.continuedGoldOps?.has(op.id))
              : Boolean(runtime?.continuedExpOps?.has(op.id));
          eff += computeTimeRampAverage(
            { initialPct: 20, stepPerHourPct: 1, maxPct: 25 },
            shiftHours,
            continued ? shiftHours : 0,
          );
          break;
        }
        case 'manu_prod_spd_addition[040]': // Kroos
        case 'manu_prod_spd_addition[041]': {
          // Scene
          const continued =
            item === 'GOLD'
              ? Boolean(runtime?.continuedGoldOps?.has(op.id))
              : Boolean(runtime?.continuedExpOps?.has(op.id));
          eff += computeTimeRampAverage(
            { initialPct: 15, stepPerHourPct: 2, maxPct: 25 },
            shiftHours,
            continued ? shiftHours : 0,
          );
          break;
        }
        case 'manu_prod_spd_addition[100]': {
          // Aroma
          const continued =
            item === 'GOLD'
              ? Boolean(runtime?.continuedGoldOps?.has(op.id))
              : Boolean(runtime?.continuedExpOps?.has(op.id));
          eff += computeTimeRampAverage(
            {
              initialPct: 2,
              stepPerHourPct: 2,
              maxPct: 20,
              startsAtZero: true,
            },
            shiftHours,
            continued ? shiftHours : 0,
          );
          break;
        }
        case 'manu_prod_spd_reduce[000]': {
          // Totter: +30%, -5% per 4 morale lost; +10% & cap+6 when morale lost > 12
          const estDrain = Math.max(
            0.1,
            0.9 - control.controlBaseReduction - otherRoomRecovery,
          );
          eff += computeTotterAverageBonus(
            runtime?.startMoralesByOpId?.get(op.id),
            estDrain,
            shiftHours,
          );
          break;
        }
        case 'manu_prod_spd_bd[010]': // Rosmontis
          eff += Math.floor(params.chainOfThought);
          break;
        case 'manu_prod_spd_bd[110]': // Minimalist
          eff += Math.floor(params.constructionRobots / 8) * 5;
          break;
        case 'manu_prod_spd_bd[201]': // Jieyun
          eff += params.witchcraftCrystal * 2;
          break;
        case 'manu_prod_spd_bd[300]': // Shu
          eff += Math.floor(params.worldlyPlight / 3);
          break;
        case 'manu_prod_spd_bd[400]': // Marcille
          eff += params.monsterCuisine;
          break;
        case 'manu_prod_bd[000]': // Fuze
          eff += 20;
          cap += params.ursusDrink * 2;
          break;
        case 'manu_prod_spd&limit&bd[000]': // Terra Research
          eff += 5 + params.felvine;
          cap += 8;
          break;
        case 'manu_prod_spd_double[000]': // Alanna + Warmy
          if (item === 'GOLD' && roomNames.has('ウォーミー')) {
            eff += 15;
          }
          break;
        case 'manu_prod_spd_double[100]': // Miss Christine + Tragodia
          if (item === 'EXP' && roomNames.has('トラゴーディア')) {
            eff += 30;
          }
          break;
        case 'manu_prod_spd_train&lv[000]': // Vii
          eff += Math.min(30, TRAINING_ROOM_LEVEL * 10);
          break;
        case 'manu_prod_spd&fraction[000]': {
          // Fang Alter: +10% per A1 squad op in room
          const a1Count = ops.filter((o) => o.tags.has('a1')).length;
          eff += a1Count * 10;
          break;
        }
        case 'manu_skill_spd1[000]': // Mizuki
          eff += standardCount * 5;
          break;
        case 'manu_skill_spd1[010]': // Dorothy
          eff += rhineTechCount * 5;
          break;
        case 'manu_skill_spd1[020]': // Bryophyta (Metal Craft skills only activate on GOLD)
          if (item === 'GOLD') {
            eff += metalCraftCount * 5;
          }
          break;
        case 'manu_skill_limit[000]': // Astgenne Alter
          cap += rhineTechCount * 5;
          break;
        case 'manu_token_prod_spd[010]': // Alanna
          if (item === 'GOLD') {
            eff += activePowerRobots * 10;
          }
          break;
        // Automation / Facility-count based (immune to automation reset!)
        case 'manu_prod_spd&power[000]': // Passenger / Windflit
          autoEff += params.effectivePowerPlants * 5;
          break;
        case 'manu_prod_spd&power[010]': // Eunectes
          autoEff += params.effectivePowerPlants * 10;
          break;
        case 'manu_prod_spd&power[020]': // Weedy
          autoEff += params.effectivePowerPlants * 15;
          break;
        case 'manu_prod_spd&manu[100]': // Snegurochka (per op in this factory)
          autoEff += ops.length * 10;
          cap += ops.length * 5;
          break;
        case 'manu_prod_spd&trade[000]': // Purestream (immune to automation reset!)
          if (item === 'GOLD') {
            autoEff += params.tradingPostCount * 20;
          }
          break;
        case 'manu_prod_spd&trade[1000]': // Thorns Alter (facility-count part)
          if (item === 'GOLD') {
            autoEff += params.tradingPostCount * 3;
          }
          break;
        case 'manu_prod_spd_variable[000]':
          vermeilIdx = i;
          break;
        case 'manu_prod_spd_variable3[000]':
          bubbleIdx = i;
          break;
        case 'manu_prod_spd_variable2[000]':
          waaiFuIdx = i;
          break;
        default:
          break;
      }
    }
    personalEff.push(eff);
    automationImmuneEff.push(autoEff);
    personalCap.push(cap);
    personalDrain.push(drainDelta);
  }

  // Gladiia Abyssal Hunters special factory buff (+10% * abyssalManuCount each, capped at +90% per room)
  // Overridden by automation reset; mutually exclusive with (takes priority over) Waai Fu's コンビネーション.
  const abyssalInRoom = ops.filter((o) => o.tags.has('abyssal')).length;
  const gladiiaAbyssalActive =
    control.hasGladiiaAbyssalBuff && abyssalInRoom > 0 && !hasAutomationReset;

  // Capacity-to-efficiency converters (Bubble takes priority over Vermeil, non-stackable)
  if (!hasAutomationReset) {
    if (bubbleIdx >= 0) {
      let bonus = 0;
      for (const cap of personalCap) {
        if (cap <= 0) continue;
        bonus += cap > 16 ? cap * 3 : cap * 1;
      }
      personalEff[bubbleIdx] = (personalEff[bubbleIdx] ?? 0) + bonus;
    } else if (vermeilIdx >= 0) {
      const totalCap = personalCap.reduce((a, b) => a + b, 0);
      if (totalCap > 0) {
        personalEff[vermeilIdx] = (personalEff[vermeilIdx] ?? 0) + totalCap * 2;
      }
    }

    if (waaiFuIdx >= 0 && !gladiiaAbyssalActive) {
      const otherEff = personalEff.reduce(
        (acc, v, idx) => (idx === waaiFuIdx ? acc : acc + Math.max(0, v)),
        0,
      );
      personalEff[waaiFuIdx] =
        (personalEff[waaiFuIdx] ?? 0) +
        Math.min(40, Math.floor(otherEff / 5) * 5);
    }

    if (gladiiaAbyssalActive) {
      const perOpAbyssal =
        Math.min(90, abyssalInRoom * abyssalManuCount * 10) / abyssalInRoom;
      for (let i = 0; i < ops.length; i += 1) {
        if (ops[i]?.tags.has('abyssal')) {
          personalEff[i] = (personalEff[i] ?? 0) + perOpAbyssal;
        }
      }
    }
  }

  // Hourly morale drain
  const baseRoomDrain = ROOM_BASE_DRAIN_BY_COUNT[ops.length] ?? 0.9;
  const roomDrainDelta = hasShuDrain ? -0.1 : 0;
  const moraleCostPerHour: Record<string, number> = {};
  const activeFractions: number[] = [];

  for (let i = 0; i < ops.length; i += 1) {
    const op = ops[i];
    if (!op) continue;
    const selfMod = hasWaaiFuReset ? 0 : (personalDrain[i] ?? 0);
    const drain = clampDrain(
      baseRoomDrain -
        control.controlBaseReduction +
        roomDrainDelta +
        selfMod -
        otherRoomRecovery,
    );
    moraleCostPerHour[op.id] = drain;
    activeFractions.push(activeShiftFraction(drain, shiftHours));
  }

  // Combine efficiencies
  let opsEfficiencyPct = 0;
  for (let i = 0; i < ops.length; i += 1) {
    const eff = hasAutomationReset
      ? (automationImmuneEff[i] ?? 0)
      : (personalEff[i] ?? 0) + (automationImmuneEff[i] ?? 0);
    opsEfficiencyPct += eff * (activeFractions[i] ?? 1);
  }

  // External & Control Center buffs
  const bswInRoom = ops.filter((o) => o.tags.has('bsw')).length;
  const pinusInRoom = ops.filter((o) => o.tags.has('pinus')).length;
  const knightInRoom = ops.filter((o) => o.tags.has('knight')).length;

  let externalBonusPct = control.globalManufactureBonusPct;
  if (item === 'GOLD') {
    externalBonusPct += control.sakikoGoldBonusPct;
  }
  if (!hasAutomationReset) {
    externalBonusPct += bswInRoom * control.bswManufactureBonusPerOp;
    externalBonusPct += knightInRoom * control.knightManufactureBonusPerOp;
    if (control.pinusExpBonusPerOp > 0) {
      externalBonusPct +=
        pinusInRoom *
        (item === 'EXP'
          ? control.pinusExpBonusPerOp
          : -control.pinusExpBonusPerOp);
    }
    if (
      powerNames.has('ジャスティスナイト') &&
      roomNames.has('ワイルドメイン')
    ) {
      externalBonusPct += 5;
    }
  }

  const totalEfficiencyBonusPct = opsEfficiencyPct + externalBonusPct;
  const avgActiveStation = activeFractions.reduce((a, b) => a + b, 0);
  const speedMultiplier = Math.max(
    1,
    1 +
      MANUFACTURE_STATION_BONUS_PER_OP * avgActiveStation +
      totalEfficiencyBonusPct / 100,
  );

  const totalCapDelta = personalCap.reduce((a, b) => a + b, 0);
  const goldPerHour =
    item === 'GOLD' ? speedMultiplier / GOLD_BAR_BASE_HOURS : 0;
  const expPerHour =
    item === 'EXP'
      ? (speedMultiplier / BATTLE_RECORD_BASE_HOURS) * BATTLE_RECORD_EXP_VALUE
      : 0;
  const outputPerDrone =
    item === 'GOLD'
      ? DRONE_TIME_REDUCTION_HOURS / GOLD_BAR_BASE_HOURS
      : (DRONE_TIME_REDUCTION_HOURS / BATTLE_RECORD_BASE_HOURS) *
        BATTLE_RECORD_EXP_VALUE;

  return {
    roomIndex,
    item,
    operators: ops.map((o) => o.id),
    efficiencyBonusPct: totalEfficiencyBonusPct,
    speedMultiplier,
    capacityDelta: totalCapDelta,
    goldPerHour,
    expPerHour,
    outputPerDrone,
    moraleCostPerHour,
  };
}

/**
 * Evaluate a single shift assignment.
 */
export function evaluateShift(
  shiftIndex: number,
  assignment: FacilityAssignment,
  catalog: OperatorCatalog,
  shiftHours: number,
  lancetZeroMorale: boolean,
  runtime?: ShiftRuntimeContext,
): ShiftEvaluation {
  // Collect stationed operators across all rooms for cross-room faction & name queries
  const allBaseOps: CompiledOperator[] = [];
  const allWorkOps: CompiledOperator[] = [];
  const roomOpLists: CompiledOperator[][] = [];

  const pushOps = (ids: Array<string | null>, isDorm: boolean) => {
    const list: CompiledOperator[] = [];
    for (const id of ids) {
      if (!id) continue;
      const op = catalog.byId.get(id);
      if (!op) continue;
      list.push(op);
      allBaseOps.push(op);
      if (!isDorm) allWorkOps.push(op);
    }
    if (!isDorm && list.length > 0) roomOpLists.push(list);
  };

  pushOps(assignment.control, false);
  for (const room of assignment.trading) pushOps(room, false);
  for (const room of assignment.manufacture) pushOps(room, false);
  for (const p of assignment.power) pushOps([p], false);
  pushOps([assignment.hire], false);
  pushOps(assignment.meeting, false);
  pushOps([assignment.workshop], false);
  pushOps(assignment.training, false);
  pushOps(assignment.dormBuffs, true);

  const allBaseNames = new Set(allBaseOps.map((o) => o.name));
  const allWorkNames = new Set(allWorkOps.map((o) => o.name));

  // Power plant robot inspection (crucial for Eunectes + Lancet-2 0-morale + Greyy Alter!)
  const powerOps: Array<CompiledOperator | null> = assignment.power.map((id) =>
    id ? (catalog.byId.get(id) ?? null) : null,
  );
  const powerNames = new Set(
    powerOps
      .filter((o): o is CompiledOperator => o !== null)
      .map((o) => o.name),
  );
  const lancetInPower = powerOps.some((o) => o?.isLancet2);

  // Active robots in power plants (Lancet-2 at 0 morale does NOT count as active robot for Greyy Alter!)
  const activePowerRobots = powerOps.filter(
    (o) => Boolean(o?.isRobot) && !(o?.isLancet2 && lancetZeroMorale),
  ).length;

  // Faction counts across base (excluding Dorm for Sui & Abyssal work count)
  const suiWorkCount = allWorkOps.filter((o) => o.tags.has('sui')).length;
  const abyssalWorkCount = allWorkOps.filter((o) =>
    o.tags.has('abyssal'),
  ).length;
  const rhineCount = allBaseOps.filter((o) => o.tags.has('rhine')).length;
  const bswCount = allBaseOps.filter((o) => o.tags.has('bsw')).length;
  const durinCount = allBaseOps.filter((o) => o.tags.has('durin')).length;

  const dormBuffOps = assignment.dormBuffs
    .map((id) => catalog.byId.get(id))
    .filter((o): o is CompiledOperator => Boolean(o));
  const abyssalDormBuffCount = dormBuffOps.filter((o) =>
    o.tags.has('abyssal'),
  ).length;

  let eliteRoomCount = 0;
  let suiRoomCount = 0;
  for (const room of roomOpLists) {
    if (room.some((o) => o.tags.has('elite_op'))) eliteRoomCount += 1;
    if (room.some((o) => o.tags.has('sui'))) suiRoomCount += 1;
  }
  // Mantra & Taraxacum also count distinct Dormitory rooms holding Elite Ops / Sui Ops (up to 4 dorms)
  for (const op of dormBuffOps) {
    if (op.tags.has('elite_op')) eliteRoomCount += 1;
    if (op.tags.has('sui')) suiRoomCount += 1;
  }

  // 1) Control Center evaluation
  const control = evaluateControlCenter(
    assignment,
    catalog,
    shiftHours,
    activePowerRobots,
    lancetInPower,
    suiWorkCount,
    abyssalWorkCount,
    abyssalDormBuffCount,
    assignment.trading.length,
    assignment.manufacture.length,
    assignment.power.length,
    runtime,
  );

  // 2) Resolve Intermediate Parameters DAG
  const hireOp = assignment.hire
    ? (catalog.byId.get(assignment.hire) ?? null)
    : null;

  const tradingOpsFlat = assignment.trading
    .flat()
    .map((id) => catalog.byId.get(id))
    .filter((o): o is CompiledOperator => Boolean(o));
  const manufactureOpsFlat = assignment.manufacture
    .flat()
    .map((id) => catalog.byId.get(id))
    .filter((o): o is CompiledOperator => Boolean(o));

  const hasWhisperainHire = Boolean(
    hireOp?.skillIds.has('hire_spd_bd_n1_n1[100]'),
  );
  const hasMulberryHire = Boolean(
    hireOp?.skillIds.has('hire_spd_bd_n1_n1[200]'),
  );
  const hasBasslineHire = Boolean(
    hireOp?.skillIds.has('hire_spd_bd_n1_n1[300]'),
  );

  const hasIrisDorm = dormBuffOps.some((o) =>
    o.skillIds.has('dorm_rec_bd_n1_n2[000]'),
  );
  const hasCzernyDorm = dormBuffOps.some((o) =>
    o.skillIds.has('dorm_rec_bd_n1_n3[000]'),
  );
  const hasVirtuosaDorm = dormBuffOps.some((o) =>
    o.skillIds.has('dorm_bd_num[000]'),
  );
  const hasSenshiDorm = dormBuffOps.some((o) =>
    o.skillIds.has('dorm_rec_bd_dungeon[000]'),
  );

  const hasRosmontis = manufactureOpsFlat.some((o) =>
    o.skillIds.has('manu_prod_spd_bd_n1[000]'),
  );
  const hasEbenholz = tradingOpsFlat.some((o) =>
    o.skillIds.has('trade_ord_spd_bd_n1[000]'),
  );
  const hasMrNothing = tradingOpsFlat.some((o) =>
    o.skillIds.has('trade_ord_spd_bd_n2[000]'),
  );
  const hasJieyun = manufactureOpsFlat.some((o) =>
    o.skillIds.has('manu_bd_to_bd[000]'),
  );
  const hasMinimalist = manufactureOpsFlat.some((o) =>
    o.skillIds.has('manu_constrLv[000]'),
  );

  // Perception (知覚情報)
  const memoryFragments = hasWhisperainHire ? RECRUIT_EXTRA_SLOTS * 10 : 0; // +20
  const dreams = hasIrisDorm ? DORM_LEVEL : 0; // +5
  const measures = hasCzernyDorm ? DORM_LEVEL : 0; // +5
  const perception =
    memoryFragments +
    dreams +
    measures +
    control.perceptionFromControl +
    (hasRosmontis ? TOTAL_DORM_SLOTS : 0) +
    (hasEbenholz ? TOTAL_DORM_SLOTS : 0);

  const chainOfThought = hasRosmontis ? perception : 0;
  const quietResonance =
    (hasEbenholz ? perception : 0) +
    (hasBasslineHire ? RECRUIT_EXTRA_SLOTS * 15 : 0) +
    (hasVirtuosaDorm ? 5 : 0);

  // Worldly Plight (俗世之憂)
  const worldlyPlight =
    control.worldlyPlightFromControl +
    (hasMulberryHire ? RECRUIT_EXTRA_SLOTS * 10 : 0) +
    (hasMrNothing ? TOTAL_DORM_SLOTS : 0);

  const witchcraftCrystal = hasJieyun ? Math.floor(worldlyPlight / 5) : 0;

  // Chongyue's other-room morale recovery depends on total Worldly Plight
  let otherRoomRecoveryTradeManu = control.otherRoomRecoveryTradeManu;
  let otherRoomRecoverySingle = control.otherRoomRecoverySingle;
  if (
    assignment.control.some((id) =>
      catalog.byId.get(id)?.skillIds.has('control_mp_bd_cost_expand[000]'),
    )
  ) {
    const chongyueRec = 0.05 + Math.floor(worldlyPlight / 20) * 0.05;
    otherRoomRecoveryTradeManu = Math.max(
      otherRoomRecoveryTradeManu,
      chongyueRec,
    );
    otherRoomRecoverySingle = Math.max(otherRoomRecoverySingle, chongyueRec);
  }

  // Effective Power Plant count (Greyy Alter +1 if no active robot in other power plants; Eunectes +2 if Lancet-2 in power)
  const greyyAlterIndex = powerOps.findIndex((o) =>
    o?.skillIds.has('power_count[000]'),
  );
  const greyyPowerBonus =
    greyyAlterIndex >= 0 && activePowerRobots === 0 ? 1 : 0;
  const effectivePowerPlants =
    assignment.power.length + control.eunectesPowerBonus + greyyPowerBonus;

  const goldLines = assignment.manufactureItems.filter(
    (item) => item === 'GOLD',
  ).length;
  const productionTypeCount = new Set(assignment.manufactureItems).size;

  const params: IntermediateParams = {
    perception,
    chainOfThought,
    quietResonance,
    worldlyPlight,
    witchcraftCrystal,
    intelReserve: control.intelReserve,
    ursusDrink: control.ursusDrink,
    felvine: control.felvine,
    constructionRobots: hasMinimalist ? TOTAL_BASE_FACILITY_LEVEL : 0,
    goldLines,
    monsterCuisine: hasSenshiDorm ? DORM_LEVEL : 0,
    passion: control.passion,
    effectivePowerPlants,
    tradingPostCount: assignment.trading.length,
    rhineCount,
    suiWorkCount,
    bswCount,
    durinCount,
    eliteRoomCount,
    suiRoomCount,
  };

  // 3) Evaluate Trading Posts
  const mhHunterInTrading = tradingOpsFlat.filter((o) =>
    o.tags.has('mh_hunter'),
  ).length;
  const tradingRooms: TradingRoomEval[] = assignment.trading.map((room, idx) =>
    evaluateTradingRoom(
      idx,
      room,
      catalog,
      params,
      control,
      otherRoomRecoveryTradeManu,
      allBaseNames,
      allWorkNames,
      mhHunterInTrading,
      productionTypeCount,
      shiftHours,
    ),
  );

  // 4) Evaluate Factories
  const tradingNames = new Set(tradingOpsFlat.map((o) => o.name));
  const abyssalManuCount = manufactureOpsFlat.filter((o) =>
    o.tags.has('abyssal'),
  ).length;
  const manufactureRooms: ManufactureRoomEval[] = assignment.manufacture.map(
    (room, idx) =>
      evaluateManufactureRoom(
        idx,
        room,
        assignment.manufactureItems[idx] ?? 'EXP',
        catalog,
        params,
        control,
        otherRoomRecoveryTradeManu,
        tradingNames,
        powerNames,
        activePowerRobots,
        abyssalManuCount,
        shiftHours,
        runtime,
      ),
  );

  // 5) Evaluate Power Plants
  const controlNames = new Set(
    assignment.control
      .map((id) => catalog.byId.get(id)?.name)
      .filter((n): n is string => Boolean(n)),
  );
  const trainingNames = new Set(
    assignment.training
      .map((id) => catalog.byId.get(id)?.name)
      .filter((n): n is string => Boolean(n)),
  );

  let totalPowerBonusFraction = 0;
  const powerRooms: PowerRoomEval[] = powerOps.map((op, idx) => {
    if (!op) {
      return {
        roomIndex: idx,
        operator: null,
        droneSpeedBonusPct: 0,
        moraleCostPerHour: 0,
        zeroMoraleAllowed: false,
      };
    }

    // Lancet-2 operating at 0 morale loses both its +5% station bonus and +10% skill bonus
    if (op.isLancet2 && lancetZeroMorale) {
      return {
        roomIndex: idx,
        operator: op.id,
        droneSpeedBonusPct: 0,
        moraleCostPerHour: 0,
        zeroMoraleAllowed: true,
      };
    }

    let bonusPct = 0;
    let drainMod = 0;
    for (const s of op.raw.skills) {
      if (s.roomType !== 'POWER') continue;
      const id = s.buffId;
      if (
        id === 'power_rec_spd[000]' ||
        id === 'power_rec_spd[001]' ||
        id === 'power_rec_spd[0010]' ||
        id === 'power_rec_spd[004]' ||
        id === 'power_rec_spd[005]' ||
        id === 'power_rec_spd[006]' ||
        id === 'power_rec_spd[007]'
      ) {
        bonusPct += 10;
      } else if (
        id === 'power_rec_spd[009]' ||
        id === 'power_rec_spd[010]' ||
        id === 'power_rec_spd[011]' ||
        id === 'power_rec_spd[013]' ||
        id === 'power_rec_spd[015]' ||
        id === 'power_rec_spd[016]' ||
        id === 'power_rec_spd[017]'
      ) {
        bonusPct += 15;
      } else if (
        id === 'power_rec_spd[020]' ||
        id === 'power_rec_spd[021]' ||
        id === 'power_rec_spd[022]' ||
        id === 'power_rec_spd[023]' ||
        id === 'power_rec_spd[024]' ||
        id === 'power_rec_spd[026]' ||
        id === 'power_rec_spd[1022]'
      ) {
        bonusPct += 20;
      } else if (id === 'power_rec_drone[000]') {
        // Greyy Alter: +1% per 10 drone cap (200 -> +20%)
        bonusPct += Math.min(25, Math.floor(DRONE_CAP / 10));
      } else if (id === 'power_rec_rhine[000]') {
        // Muelsyse: +10% + 3% per other Rhine Lab op (max 5)
        const otherRhine = Math.max(
          0,
          rhineCount - (op.tags.has('rhine') ? 1 : 0),
        );
        bonusPct += 10 + Math.min(5, otherRhine) * 3;
      } else if (id === 'power_rec_spd&dorm&lv[000]') {
        // Philae: +0.5% per dorm level (+10%)
        bonusPct += TOTAL_DORM_LEVEL * 0.5;
      } else if (id === 'power_rec_spd&addition[001]') {
        // Spuria: +15% first hour, +1%/h up to +20%
        const continued = Boolean(runtime?.continuedPowerOps?.has(op.id));
        bonusPct += computeTimeRampAverage(
          { initialPct: 15, stepPerHourPct: 1, maxPct: 20 },
          shiftHours,
          continued ? shiftHours : 0,
        );
      } else if (id === 'power_rec_spd&cost[000]') {
        drainMod -= 0.52;
      } else if (id === 'power_rec_spd&cost[010]') {
        drainMod -= 0.3;
      } else if (id === 'power_rec_spd_P[000]') {
        if (controlNames.has('ケルシー')) bonusPct += 5;
      } else if (id === 'power_rec_spd_P[001]') {
        if (trainingNames.has('ロゴス')) bonusPct += 5;
      } else if (id === 'power_rec_spd_ext&faction[000]') {
        const otherLaterano = powerOps.some(
          (other, j) => j !== idx && other?.tags.has('laterano'),
        );
        if (otherLaterano) bonusPct += 5;
      } else if (id === 'power_rec_spd_ext&tag[000]') {
        const otherRobot = powerOps.some(
          (other, j) =>
            j !== idx &&
            other !== null &&
            other.isRobot &&
            !(other.isLancet2 && lancetZeroMorale),
        );
        if (otherRobot) bonusPct += 5;
      }
    }

    const drain = clampDrain(
      POWER_BASE_DRAIN -
        control.controlBaseReduction +
        drainMod -
        otherRoomRecoverySingle,
    );
    const active = activeShiftFraction(drain, shiftHours);
    totalPowerBonusFraction +=
      (POWER_STATION_BONUS_PER_OP + bonusPct / 100) * active;

    return {
      roomIndex: idx,
      operator: op.id,
      droneSpeedBonusPct: bonusPct * active,
      moraleCostPerHour: drain,
      zeroMoraleAllowed: false,
    };
  });

  const dronesPerHour = BASE_DRONES_PER_HOUR * (1 + totalPowerBonusFraction);

  // 6) Collect morale drains for ALL stationed workers
  const moraleDrainPerHour: Record<string, number> = { ...control.moraleDrain };
  for (const tr of tradingRooms) {
    for (const [id, d] of Object.entries(tr.moraleCostPerHour)) {
      moraleDrainPerHour[id] = d;
    }
  }
  for (const mf of manufactureRooms) {
    for (const [id, d] of Object.entries(mf.moraleCostPerHour)) {
      moraleDrainPerHour[id] = d;
    }
  }
  for (const pw of powerRooms) {
    if (pw.operator && !pw.zeroMoraleAllowed) {
      moraleDrainPerHour[pw.operator] = pw.moraleCostPerHour;
    }
  }
  if (hireOp) {
    let hireDrainMod = 0;
    for (const s of hireOp.raw.skills) {
      if (s.roomType !== 'HIRE') continue;
      if (
        s.buffId === 'hire_spd_cost[110]' ||
        s.buffId === 'hire_spd_cost[111]' ||
        s.buffId === 'hire_spd_cost[120]' ||
        s.buffId === 'hire_spd_cost[121]' ||
        s.buffId === 'hire_spd_cost&char[001]'
      ) {
        hireDrainMod -= 0.25;
      } else if (s.buffId === 'hire_spd_cost[200]') {
        hireDrainMod += 2.0;
      } else if (s.buffId === 'hire_spd_cost[210]') {
        hireDrainMod += 0.5;
      } else if (s.buffId === 'hire_spd_cost[230]') {
        hireDrainMod += 1.0;
      } else if (s.buffId === 'hire_spd_cost&clue[000]') {
        hireDrainMod -= RECRUIT_EXTRA_SLOTS * 0.1;
      }
    }
    moraleDrainPerHour[hireOp.id] = clampDrain(
      HIRE_BASE_DRAIN -
        control.controlBaseReduction +
        hireDrainMod -
        otherRoomRecoverySingle,
    );
  }
  for (const id of assignment.meeting) {
    if (catalog.byId.has(id)) {
      moraleDrainPerHour[id] = clampDrain(
        MEETING_BASE_DRAIN -
          control.controlBaseReduction -
          otherRoomRecoverySingle,
      );
    }
  }
  // Workshop (not crafting) and Training (not training) consume 0 morale/h while still providing faction synergy!
  if (assignment.workshop && catalog.byId.has(assignment.workshop)) {
    moraleDrainPerHour[assignment.workshop] = 0;
  }
  for (const id of assignment.training) {
    if (catalog.byId.has(id)) {
      moraleDrainPerHour[id] = 0;
    }
  }

  const rawLmdPerHour = tradingRooms.reduce((s, r) => s + r.lmdPerHour, 0);
  const rawGoldConsumedPerHour = tradingRooms.reduce(
    (s, r) => s + r.goldPerHour,
    0,
  );
  const rawGoldProducedPerHour = manufactureRooms.reduce(
    (s, r) => s + r.goldPerHour,
    0,
  );
  const rawExpPerHour = manufactureRooms.reduce((s, r) => s + r.expPerHour, 0);

  return {
    shiftIndex,
    params,
    tradingRooms,
    manufactureRooms,
    powerRooms,
    dronesPerHour,
    moraleDrainPerHour,
    rawLmdPerHour,
    rawGoldConsumedPerHour,
    rawGoldProducedPerHour,
    rawExpPerHour,
    globalDormRecoveryBonus: control.globalDormRecoveryBonus,
    dormBuffSlotsUsed: dormBuffOps.length,
  };
}

/**
 * Simulate multi-day morale & dormitory rotation cycle.
 *
 * Rules:
 * - daily2 (12h): Daytime slots allow 1 dorm swap (two 6h recovery rounds);
 *   nighttime slots allow 0 dorm swaps (one 12h recovery round).
 *   For 3 shifts (A -> B -> C), the day/night phase alternates over 6 slots (72h cycle).
 * - daily1 (24h): 1 dorm swap allowed per day (6h + 18h recovery rounds).
 * - Fiammetta (if enabled & target set): swaps full morale (24) with target at shift boundary,
 *   then recovers at 6.0/h in dorm (full recovery in <= 4h, occupying 1 dorm slot in round 1).
 * - Lancet-2 with lancetZeroMorale: exempt from morale check.
 */
interface MoraleScheduleDetailed {
  result: MoraleCheckResult;
  /** Exact Cycle-2 starting morale samples (length 1 or 2) per shift -> opId */
  startMoralesByShift: Array<Map<string, number[]>>;
  /** Whether Fiammetta swapped her target at the start of shift `s` during Cycle 2 */
  fiammettaSwappedAtShift: boolean[];
}

function evaluateMoraleScheduleDetailed(
  plan: BaseSchedulePlan,
  shiftEvals: ShiftEvaluation[],
  catalog: OperatorCatalog,
  useFiammetta: boolean,
): MoraleScheduleDetailed {
  const shiftHours = SCHEDULE_CONFIG[plan.schedule].shiftHours;
  const shiftCount = plan.shiftCount;
  const startMoralesByShift: Array<Map<string, number[]>> = Array.from(
    { length: shiftCount },
    () => new Map<string, number[]>(),
  );
  const fiammettaSwappedAtShift: boolean[] = Array.from(
    { length: shiftCount },
    () => false,
  );

  // Collect all operators that ever drain morale across any shift
  const trackedIds = new Set<string>();
  for (const ev of shiftEvals) {
    for (const [id, drain] of Object.entries(ev.moraleDrainPerHour)) {
      if (drain > 0) trackedIds.add(id);
    }
  }

  // Also ensure no operator appears twice in the same shift
  let duplicatePenalty = 0;
  for (const shift of plan.shifts) {
    const seen = new Set<string>();
    const allInShift: string[] = [
      ...shift.control,
      ...shift.trading.flat(),
      ...shift.manufacture.flat(),
      ...shift.power.filter((x): x is string => x !== null),
      ...(shift.hire ? [shift.hire] : []),
      ...shift.dormBuffs,
      ...shift.meeting,
      ...(shift.workshop ? [shift.workshop] : []),
      ...shift.training,
    ];
    for (const id of allInShift) {
      if (seen.has(id)) duplicatePenalty += 24;
      seen.add(id);
    }
  }

  // Precompute which operators are busy (working OR occupying dormBuff/workshop/training) in each shift
  const busyByShift: Array<Set<string>> = plan.shifts.map((shift) => {
    const s = new Set<string>([
      ...shift.control,
      ...shift.trading.flat(),
      ...shift.manufacture.flat(),
      ...shift.power.filter((x): x is string => x !== null),
      ...(shift.hire ? [shift.hire] : []),
      ...shift.dormBuffs,
      ...shift.meeting,
      ...(shift.workshop ? [shift.workshop] : []),
      ...shift.training,
    ]);
    return s;
  });

  // Check if Fiammetta is valid and NOT stationed (busy) in ANY shift (even 0-drain workshop/training/dormBuff)
  const fiammettaOp = catalog.byName.get('フィアメッタ');
  const fiammettaBusyAnywhere = Boolean(
    fiammettaOp && busyByShift.some((b) => b.has(fiammettaOp.id)),
  );
  const fiammettaActive = Boolean(
    useFiammetta &&
      fiammettaOp &&
      plan.fiammettaTargetId &&
      trackedIds.has(plan.fiammettaTargetId) &&
      !fiammettaBusyAnywhere,
  );

  // Determine periodic cycle length (slots)
  // daily2: day/night period = 2, shift period = shiftCount -> lcm(2, shiftCount)
  // daily1: every slot has same dorm swap rule -> shiftCount
  const cycleSlots =
    plan.schedule === 'daily2' ? (shiftCount === 3 ? 6 : 2) : shiftCount;
  // Simulate 2 full cycles; record feasibility during the steady-state 2nd cycle
  const totalSlots = cycleSlots * 2;

  const morale = new Map<string, number>();
  const cycleStartMorale = new Map<string, number>();
  const workedShiftCount = new Map<string, number>();
  for (const id of trackedIds) {
    morale.set(id, MAX_MORALE);
    let cnt = 0;
    for (let s = 0; s < shiftCount; s += 1) {
      if ((shiftEvals[s]?.moraleDrainPerHour[id] ?? 0) > 0) cnt += 1;
    }
    workedShiftCount.set(id, cnt);
  }
  let fiammettaMorale = MAX_MORALE;

  // Precompute slots-until-next-work helper
  const slotsUntilWork = (id: string, currentSlot: number): number => {
    for (let offset = 1; offset <= shiftCount; offset += 1) {
      const nextShiftIdx = (currentSlot + offset) % shiftCount;
      const drain = shiftEvals[nextShiftIdx]?.moraleDrainPerHour[id] ?? 0;
      if (drain > 0) return offset;
    }
    return shiftCount + 1;
  };

  let totalDeficit = duplicatePenalty;
  let maxDeficit = duplicatePenalty;
  let minStartMorale = MAX_MORALE;
  const failingSet = new Set<string>();
  let peakDormDemand = 0;
  let minAvailableDormSlots = TOTAL_DORM_SLOTS;
  let fiammettaSwappedInSteadyState = false;

  for (let slot = 0; slot < totalSlots; slot += 1) {
    if (slot === cycleSlots) {
      for (const id of trackedIds) {
        cycleStartMorale.set(id, morale.get(id) ?? MAX_MORALE);
      }
    }
    const shiftIdx = slot % shiftCount;
    const ev = shiftEvals[shiftIdx];
    const busy = busyByShift[shiftIdx];
    if (!ev || !busy) continue;
    const inSteadyState = slot >= cycleSlots;

    // 1) Fiammetta morale swap at shift start (if target is working this shift and tired)
    let fiammettaNeedsRecovery = false;
    if (fiammettaActive && plan.fiammettaTargetId) {
      const targetId = plan.fiammettaTargetId;
      const targetDrain = ev.moraleDrainPerHour[targetId] ?? 0;
      const targetMorale = morale.get(targetId) ?? MAX_MORALE;
      if (
        targetDrain > 0 &&
        targetMorale < MAX_MORALE - 0.01 &&
        fiammettaMorale >= MAX_MORALE - 0.01
      ) {
        morale.set(targetId, MAX_MORALE);
        fiammettaMorale = targetMorale;
        fiammettaNeedsRecovery = true;
        if (inSteadyState) {
          fiammettaSwappedInSteadyState = true;
          fiammettaSwappedAtShift[shiftIdx] = true;
        }
      }
    }

    const prevShiftIdx = (slot - 1 + shiftCount) % shiftCount;
    const prevEv = shiftEvals[prevShiftIdx];

    // 2) Check morale constraints for all workers in this shift:
    //    No worker may run out of morale (projectedEnd < 0) during any shift in the
    //    2-loop steady-state cycle. (Low-drain workers who skip a nighttime dorm slot
    //    are valid as long as they stay > 0 morale through their work block and fully
    //    recover during the next daytime shift with zero periodic drift!)
    const startMap = startMoralesByShift[shiftIdx];
    for (const [id, drain] of Object.entries(ev.moraleDrainPerHour)) {
      if (drain <= 0) continue;
      const current = morale.get(id) ?? MAX_MORALE;
      const workedPrev = (prevEv?.moraleDrainPerHour[id] ?? 0) > 0;
      const projectedEnd = current - drain * shiftHours;

      if (inSteadyState) {
        if (startMap) {
          const arr = startMap.get(id);
          if (arr) arr.push(current);
          else startMap.set(id, [current]);
        }
        if (!workedPrev && current < minStartMorale) {
          minStartMorale = current;
        }
        if (projectedEnd < -0.05) {
          const def = -projectedEnd;
          totalDeficit += def;
          if (def > maxDeficit) maxDeficit = def;
          failingSet.add(id);
        }
      }
    }

    // 3) Drain morale of working operators during this shift
    for (const [id, drain] of Object.entries(ev.moraleDrainPerHour)) {
      if (drain <= 0) continue;
      const current = morale.get(id) ?? MAX_MORALE;
      morale.set(id, Math.max(0, current - drain * shiftHours));
    }

    // 4) Dormitory recovery for resting operators during this slot
    // Operators stationed in dormBuffs ARE inside a Dormitory for the full shiftHours,
    // so they recover morale in their own reserved dorm slot (allowing tired synergy
    // workers like Rhine Lab / Abyssal / Durin from other shifts to rest & buff simultaneously).
    const shiftAssign = plan.shifts[shiftIdx];
    if (shiftAssign) {
      for (const id of shiftAssign.dormBuffs) {
        if (!trackedIds.has(id)) continue;
        const cur = morale.get(id) ?? MAX_MORALE;
        if (cur >= MAX_MORALE - 0.01) continue;
        const op = catalog.byId.get(id);
        const rate =
          DORM_BASE_RECOVERY_PER_HOUR +
          ev.globalDormRecoveryBonus +
          (op?.dormSelfBonus ?? 0);
        morale.set(id, Math.min(MAX_MORALE, cur + rate * shiftHours));
      }
    }

    const isDaytime = plan.schedule === 'daily1' || slot % 2 === 0;
    const recoveryRounds: number[] =
      plan.schedule === 'daily1'
        ? [6, 18] // 1 daytime swap -> 6h + 18h
        : isDaytime
          ? [6, 6] // Daytime 1 swap -> 6h + 6h
          : [12]; // Nighttime 0 swaps -> 12h

    const baseDormSlots = Math.max(0, TOTAL_DORM_SLOTS - ev.dormBuffSlotsUsed);
    if (baseDormSlots < minAvailableDormSlots) {
      minAvailableDormSlots = baseDormSlots;
    }

    for (let r = 0; r < recoveryRounds.length; r += 1) {
      const roundHours = recoveryRounds[r];
      if (roundHours === undefined) continue;
      let slotsLeft = baseDormSlots;

      // Fiammetta recovers in round 1 (6.0/h -> recovers up to 36 morale in 6h, always full!)
      if (
        fiammettaActive &&
        (fiammettaNeedsRecovery || fiammettaMorale < MAX_MORALE - 0.01) &&
        slotsLeft > 0
      ) {
        fiammettaMorale = Math.min(
          MAX_MORALE,
          fiammettaMorale + FIAMMETTA_RECOVERY_PER_HOUR * roundHours,
        );
        slotsLeft -= 1;
        fiammettaNeedsRecovery = false;
      }

      // Resting operators eligible for dorm
      const candidates: Array<{
        id: string;
        missing: number;
        priority: number;
        dormAllBonus: number;
        catalogIdx: number;
      }> = [];
      for (const id of trackedIds) {
        if (busy.has(id)) continue;
        const cur = morale.get(id) ?? MAX_MORALE;
        const missing = MAX_MORALE - cur;
        if (missing <= 0.01) continue;
        const urgency = slotsUntilWork(id, slot);
        // Compute total morale drain of the upcoming consecutive work block
        let nextBlockDrain = 0;
        if (urgency <= shiftCount) {
          for (let k = 0; k < shiftCount; k += 1) {
            const ws = (slot + urgency + k) % shiftCount;
            const d = shiftEvals[ws]?.moraleDrainPerHour[id] ?? 0;
            if (d <= 0) break;
            nextBlockDrain += d * shiftHours;
          }
        }
        const mustRecover = cur < nextBlockDrain + 0.05 ? 1 : 0;
        const priority = (urgency << 1) | (1 - mustRecover);
        const op = catalog.byId.get(id);
        candidates.push({
          id,
          missing,
          priority,
          dormAllBonus: op?.dormAllBonus ?? 0,
          catalogIdx: op?.index ?? 9999,
        });
      }

      if (r === 0 && candidates.length > peakDormDemand) {
        peakDormDemand = candidates.length;
      }

      // Prioritize: (1) urgency asc, (2) mustRecover desc (cannot survive next work block without dorm),
      // (3) missing morale desc, (4) dormAllBonus desc, (5) catalogIdx asc (matches FastBaseEvaluator!)
      candidates.sort((a, b) => {
        if (a.priority !== b.priority) return a.priority - b.priority;
        const mDiff = b.missing - a.missing;
        if (Math.abs(mDiff) > 1e-6) return mDiff;
        const dDiff = b.dormAllBonus - a.dormAllBonus;
        if (Math.abs(dDiff) > 1e-6) return dDiff;
        return a.catalogIdx - b.catalogIdx;
      });

      const placed = candidates.slice(0, slotsLeft);
      // Estimate average dorm skill recovery boost from the resting pool itself
      let avgAllBonus = 0;
      for (const c of placed) {
        const op = catalog.byId.get(c.id);
        if (op && op.dormAllBonus > avgAllBonus) {
          avgAllBonus = Math.min(0.2, op.dormAllBonus);
        }
      }

      for (const c of placed) {
        const op = catalog.byId.get(c.id);
        const selfBonus = op?.dormSelfBonus ?? 0;
        const rate =
          DORM_BASE_RECOVERY_PER_HOUR +
          ev.globalDormRecoveryBonus +
          avgAllBonus * 0.5 +
          selfBonus;
        const cur = morale.get(c.id) ?? MAX_MORALE;
        morale.set(c.id, Math.min(MAX_MORALE, cur + rate * roundHours));
      }
    }
  }

  // Steady-state periodicity & zero-rest check:
  // Any operator whose morale strictly drifted downward over cycle 2 (or works ALL shifts without Fiammetta)
  // will inevitably collapse to 0 morale over infinite cycles!
  for (const id of trackedIds) {
    const startM = cycleStartMorale.get(id) ?? MAX_MORALE;
    const endM = morale.get(id) ?? MAX_MORALE;
    const drift = startM - endM;
    const noRestWithoutFiam =
      (workedShiftCount.get(id) ?? 0) >= shiftCount &&
      !(fiammettaSwappedInSteadyState && plan.fiammettaTargetId === id);

    if (drift > 0.02) {
      const pen = drift * 4;
      totalDeficit += pen;
      if (pen > maxDeficit) maxDeficit = pen;
      failingSet.add(id);
    } else if (noRestWithoutFiam && !failingSet.has(id)) {
      totalDeficit += MAX_MORALE;
      if (MAX_MORALE > maxDeficit) maxDeficit = MAX_MORALE;
      failingSet.add(id);
    }
  }

  return {
    result: {
      feasible: totalDeficit < 0.05 && duplicatePenalty === 0,
      totalDeficit,
      maxDeficit,
      minStartMorale,
      failingOperatorIds: Array.from(failingSet),
      peakDormDemand,
      availableDormSlots: minAvailableDormSlots,
      fiammettaActive: fiammettaSwappedInSteadyState,
    },
    startMoralesByShift,
    fiammettaSwappedAtShift,
  };
}

export function evaluateMoraleSchedule(
  plan: BaseSchedulePlan,
  shiftEvals: ShiftEvaluation[],
  catalog: OperatorCatalog,
  useFiammetta: boolean,
): MoraleCheckResult {
  return evaluateMoraleScheduleDetailed(plan, shiftEvals, catalog, useFiammetta)
    .result;
}

/**
 * Exact analytical drone allocation maximizing total daily sanity (CE-6 / LS-6),
 * respecting the in-game DRONE_CAP (200) cross-shift banking limit via exact
 * cyclic polymatroid cut constraints across the 2- or 3-shift rotation.
 */
function allocateDronesOptimally(
  shiftEvals: ShiftEvaluation[],
  shiftHours: number,
): {
  drones: DroneAllocationSummary;
  lmdPerDay: number;
  expPerDay: number;
  goldProducedPerDay: number;
  goldConsumedPerDay: number;
  goldStarved: boolean;
} {
  const n = shiftEvals.length;
  const invN = 24 / n;
  const cycleDays = (n * shiftHours) / 24;
  const bankCapPerDay = DRONE_CAP / cycleDays;

  let avgRawLmdPerDay = 0;
  let avgRawGoldConsumedPerDay = 0;
  let avgRawGoldProducedPerDay = 0;
  let avgRawExpPerDay = 0;
  let totalDronesPerDay = 0;

  const genPerDay: number[] = [];
  const spentPerDay: number[] = [];
  const shiftTradeLmd: number[] = [];
  const shiftTradeGold: number[] = [];
  const shiftTradeRoom: number[] = [];
  const shiftGoldPerDrone: number[] = [];
  const shiftGoldRoom: number[] = [];
  const shiftExpPerDrone: number[] = [];
  const shiftExpRoom: number[] = [];

  for (let s = 0; s < n; s += 1) {
    const ev = shiftEvals[s];
    if (!ev) continue;
    avgRawLmdPerDay += ev.rawLmdPerHour * invN;
    avgRawGoldConsumedPerDay += ev.rawGoldConsumedPerHour * invN;
    avgRawGoldProducedPerDay += ev.rawGoldProducedPerHour * invN;
    avgRawExpPerDay += ev.rawExpPerHour * invN;
    const g = ev.dronesPerHour * invN;
    genPerDay.push(g);
    spentPerDay.push(0);
    totalDronesPerDay += g;

    let bestTLmd = 0;
    let bestTGold = 0;
    let bestTRoom = -1;
    for (const tr of ev.tradingRooms) {
      if (tr.lmdPerDrone > bestTLmd) {
        bestTLmd = tr.lmdPerDrone;
        bestTGold = tr.goldPerDrone;
        bestTRoom = tr.roomIndex;
      }
    }
    shiftTradeLmd.push(bestTLmd);
    shiftTradeGold.push(bestTGold);
    shiftTradeRoom.push(bestTRoom);

    let bestGD = 0;
    let bestGRoom = -1;
    let bestED = 0;
    let bestERoom = -1;
    for (const mf of ev.manufactureRooms) {
      if (mf.item === 'GOLD' && mf.outputPerDrone > bestGD) {
        bestGD = mf.outputPerDrone;
        bestGRoom = mf.roomIndex;
      }
      if (mf.item === 'EXP' && mf.outputPerDrone > bestED) {
        bestED = mf.outputPerDrone;
        bestERoom = mf.roomIndex;
      }
    }
    shiftGoldPerDrone.push(bestGD);
    shiftGoldRoom.push(bestGRoom);
    shiftExpPerDrone.push(bestED);
    shiftExpRoom.push(bestERoom);
  }

  let totalSpent = 0;
  const maxAddInShift = (s: number): number => {
    let slack = totalDronesPerDay - totalSpent;
    const single = (genPerDay[s] ?? 0) + bankCapPerDay - (spentPerDay[s] ?? 0);
    if (single < slack) slack = single;
    if (n === 3) {
      for (let o = 0; o < 3; o += 1) {
        if (o === s) continue;
        const pair =
          (genPerDay[s] ?? 0) +
          (genPerDay[o] ?? 0) +
          bankCapPerDay -
          (spentPerDay[s] ?? 0) -
          (spentPerDay[o] ?? 0);
        if (pair < slack) slack = pair;
      }
    }
    return Math.max(slack, 0);
  };

  // Shift indices ordered by trading value ascending (for Gold/EXP to preserve best trading shift slack)
  const shiftsByTradeAsc = Array.from({ length: n }, (_, i) => i).sort(
    (a, b) => (shiftTradeLmd[a] ?? 0) - (shiftTradeLmd[b] ?? 0) || a - b,
  );
  // Shift indices ordered by trading value descending (for spending surplus gold on Trading)
  const shiftsByTradeDesc = [...shiftsByTradeAsc].reverse();

  let dronesToGold = 0;
  let dronesToTrading = 0;
  let dronesToExp = 0;
  let bestGoldTarget: { shiftIndex: number; roomIndex: number } | null = null;
  let bestGoldTargetSpent = 0;
  let bestTradingTarget: { shiftIndex: number; roomIndex: number } | null =
    null;
  let bestTradingTargetSpent = 0;
  let bestExpTarget: { shiftIndex: number; roomIndex: number } | null = null;
  let bestExpTargetSpent = 0;

  let goldProducedPerDay = avgRawGoldProducedPerDay;
  let goldConsumedPerDay = avgRawGoldConsumedPerDay;
  let lmdPerDay = avgRawLmdPerDay;
  let expPerDay = avgRawExpPerDay;
  let goldStarved = false;

  const spendOnGoldAcrossShifts = (neededDrones: number): number => {
    let left = neededDrones;
    let usedTotal = 0;
    for (const s of shiftsByTradeAsc) {
      if (left <= 1e-9) break;
      const gD = shiftGoldPerDrone[s] ?? 0;
      if (gD <= 0) continue;
      const cap = maxAddInShift(s);
      if (cap <= 1e-9) continue;
      const used = Math.min(left, cap);
      spentPerDay[s] = (spentPerDay[s] ?? 0) + used;
      totalSpent += used;
      dronesToGold += used;
      goldProducedPerDay += used * gD;
      left -= used;
      usedTotal += used;
      if (used > bestGoldTargetSpent) {
        bestGoldTargetSpent = used;
        bestGoldTarget = { shiftIndex: s, roomIndex: shiftGoldRoom[s] ?? 0 };
      }
    }
    return usedTotal;
  };

  // Step 1: Cover gold deficit first if gold factories exist
  let commonGoldPerDrone = 0;
  for (let s = 0; s < n; s += 1) {
    const gD = shiftGoldPerDrone[s] ?? 0;
    if (gD > commonGoldPerDrone) commonGoldPerDrone = gD;
  }
  let commonExpPerDrone = 0;
  for (let s = 0; s < n; s += 1) {
    const eD = shiftExpPerDrone[s] ?? 0;
    if (eD > commonExpPerDrone) commonExpPerDrone = eD;
  }

  if (goldProducedPerDay < goldConsumedPerDay) {
    const deficit = goldConsumedPerDay - goldProducedPerDay;
    if (commonGoldPerDrone > 0) {
      spendOnGoldAcrossShifts(deficit / commonGoldPerDrone);
    }

    if (goldProducedPerDay + 1e-6 < goldConsumedPerDay) {
      goldStarved = true;
      const ratio =
        goldConsumedPerDay > 0
          ? Math.max(0, goldProducedPerDay / goldConsumedPerDay)
          : 0;
      lmdPerDay *= ratio;
      goldConsumedPerDay = goldProducedPerDay;
    }
  }

  // Step 2: Spend remaining drones on highest marginal sanity/drone (Trading with surplus gold)
  const expSanityPerDrone =
    commonExpPerDrone > 0 ? commonExpPerDrone / EXP_PER_SANITY : 0;

  if (totalDronesPerDay - totalSpent > 1e-6) {
    // 2a: Direct Trading acceleration consuming surplus gold, highest lmdPerDrone shift first
    for (const s of shiftsByTradeDesc) {
      const rem = totalDronesPerDay - totalSpent;
      if (rem <= 1e-6) break;
      const tLmd = shiftTradeLmd[s] ?? 0;
      const tGold = shiftTradeGold[s] ?? 0;
      if (tLmd <= 0) continue;
      const tradeSan = tLmd / LMD_PER_SANITY;
      const surplusGold = Math.max(0, goldProducedPerDay - goldConsumedPerDay);
      if (tradeSan <= expSanityPerDrone) break;
      if (tGold > 0 && surplusGold <= 1e-6) continue;
      const cap = maxAddInShift(s);
      if (cap <= 1e-6) continue;
      const maxFromGold = tGold > 0 ? surplusGold / tGold : cap;
      const used = Math.min(cap, maxFromGold);
      if (used <= 1e-9) continue;
      spentPerDay[s] = (spentPerDay[s] ?? 0) + used;
      totalSpent += used;
      dronesToTrading += used;
      lmdPerDay += used * tLmd;
      goldConsumedPerDay += used * tGold;
      if (used > bestTradingTargetSpent) {
        bestTradingTargetSpent = used;
        bestTradingTarget = {
          shiftIndex: s,
          roomIndex: shiftTradeRoom[s] ?? 0,
        };
      }
    }

    // 2b: Paired (gold factory drone + trading drone) when it beats EXP acceleration (e.g. no EXP factory)
    if (totalDronesPerDay - totalSpent > 1e-6 && commonGoldPerDrone > 0) {
      for (const s of shiftsByTradeDesc) {
        const rem = totalDronesPerDay - totalSpent;
        if (rem <= 1e-6) break;
        const tLmd = shiftTradeLmd[s] ?? 0;
        const tGold = shiftTradeGold[s] ?? 0;
        if (tLmd <= 0 || tGold <= 0) continue;
        const tradeSan = tLmd / LMD_PER_SANITY;
        const goldDronesPerTradeDrone = tGold / commonGoldPerDrone;
        const pairedSanityPerDrone = tradeSan / (1 + goldDronesPerTradeDrone);
        if (pairedSanityPerDrone <= expSanityPerDrone) break;
        const capT = maxAddInShift(s);
        if (capT <= 1e-6) continue;
        const desiredTrade = Math.min(
          capT,
          rem / (1 + goldDronesPerTradeDrone),
        );
        // Reserve trade drones first, then see how many paired gold drones fit
        spentPerDay[s] = (spentPerDay[s] ?? 0) + desiredTrade;
        totalSpent += desiredTrade;
        const goldUsed = spendOnGoldAcrossShifts(
          desiredTrade * goldDronesPerTradeDrone,
        );
        const actualTrade = Math.min(
          desiredTrade,
          goldUsed / goldDronesPerTradeDrone,
        );
        if (actualTrade < desiredTrade) {
          const refund = desiredTrade - actualTrade;
          spentPerDay[s] = (spentPerDay[s] ?? 0) - refund;
          totalSpent -= refund;
        }
        if (actualTrade > 1e-9) {
          dronesToTrading += actualTrade;
          lmdPerDay += actualTrade * tLmd;
          goldConsumedPerDay += actualTrade * tGold;
          if (actualTrade > bestTradingTargetSpent) {
            bestTradingTargetSpent = actualTrade;
            bestTradingTarget = {
              shiftIndex: s,
              roomIndex: shiftTradeRoom[s] ?? 0,
            };
          }
        }
      }
    }
  }

  // Step 3: Put remaining drones into EXP factories (respecting DRONE_CAP across shifts without EXP)
  if (totalDronesPerDay - totalSpent > 1e-6 && commonExpPerDrone > 0) {
    for (let s = 0; s < n; s += 1) {
      const eD = shiftExpPerDrone[s] ?? 0;
      if (eD <= 0) continue;
      const cap = maxAddInShift(s);
      if (cap <= 1e-9) continue;
      spentPerDay[s] = (spentPerDay[s] ?? 0) + cap;
      totalSpent += cap;
      dronesToExp += cap;
      expPerDay += cap * eD;
      if (cap > bestExpTargetSpent) {
        bestExpTargetSpent = cap;
        bestExpTarget = { shiftIndex: s, roomIndex: shiftExpRoom[s] ?? 0 };
      }
    }
  }

  // Step 3b: Fallback for any remaining drones if some shifts lack EXP factories -> put into Gold
  if (totalDronesPerDay - totalSpent > 1e-6 && commonGoldPerDrone > 0) {
    spendOnGoldAcrossShifts(totalDronesPerDay - totalSpent);
  }

  return {
    drones: {
      totalDronesPerDay,
      dronesToGold,
      dronesToTrading,
      dronesToExp,
      tradingTarget: dronesToTrading > 0.5 ? bestTradingTarget : null,
      goldTarget: dronesToGold > 0.5 ? bestGoldTarget : null,
      expTarget: dronesToExp > 0.5 ? bestExpTarget : null,
    },
    lmdPerDay,
    expPerDay,
    goldProducedPerDay,
    goldConsumedPerDay,
    goldStarved,
  };
}

function summarizeStrategy(
  plan: BaseSchedulePlan,
  shiftEvals: ShiftEvaluation[],
  morale: MoraleCheckResult,
  catalog: OperatorCatalog,
): string {
  const tags: string[] = [];
  const allNames = new Set<string>();
  for (const shift of plan.shifts) {
    for (const id of [
      ...shift.control,
      ...shift.trading.flat(),
      ...shift.manufacture.flat(),
      ...shift.power.filter((x): x is string => x !== null),
      ...(shift.hire ? [shift.hire] : []),
      ...shift.dormBuffs,
    ]) {
      const op = catalog.byId.get(id);
      if (op) allNames.add(op.name);
    }
  }

  if (shiftEvals.some((e) => e.params.perception >= 35)) tags.push('知覚情報');
  if (shiftEvals.some((e) => e.params.worldlyPlight >= 30))
    tags.push('俗世之憂');
  if (shiftEvals.some((e) => e.params.passion >= 30)) tags.push('パッション');
  const lancetZeroActive = shiftEvals.some((s) =>
    s.powerRooms.some((pw) => pw.zeroMoraleAllowed),
  );
  if (lancetZeroActive && allNames.has('ユーネクテス')) {
    tags.push('自動化+Lancet-2体力0');
  } else if (allNames.has('ウィーディ') || allNames.has('ユーネクテス')) {
    tags.push('自動化');
  }
  if (allNames.has('クロージャ')) tags.push('クロージャ貿易');
  if (allNames.has('プロヴァイゾ')) tags.push('プロヴァイゾ貿易');
  if (allNames.has('シャマレ') && allNames.has('テキーラ')) {
    tags.push('シャマレ+テキーラ');
  }
  if (allNames.has('グレイディーア')) {
    tags.push('アビサル製造');
  }
  if (morale.fiammettaActive && plan.fiammettaTargetId) {
    const targetName = catalog.byId.get(plan.fiammettaTargetId)?.name;
    if (targetName) tags.push(`フィアメッタ→${targetName}`);
  }

  return tags.length > 0 ? tags.slice(0, 4).join(' / ') : '汎用高効率ローテ';
}

/**
 * Full deterministic simulation of a base rotation plan.
 * Pass 1 evaluates each shift cleanly; Pass 2 resolves consecutive-shift morale states
 * (Dusk / Ling / Totter) and continuous time-ramp stationing (Fang / Ceobe / Kroos / Scene / Aroma / Spuria).
 */
export function simulateBasePlan(
  plan: BaseSchedulePlan,
  catalog: OperatorCatalog,
  useFiammetta: boolean,
): SimulationResult {
  const shiftHours = SCHEDULE_CONFIG[plan.schedule].shiftHours;
  const shiftCount = plan.shiftCount;

  const shifts: ShiftEvaluation[] = plan.shifts.map((assignment, idx) =>
    evaluateShift(idx, assignment, catalog, shiftHours, plan.lancetZeroMorale),
  );

  let moraleDetailed = evaluateMoraleScheduleDetailed(
    plan,
    shifts,
    catalog,
    useFiammetta,
  );

  // Check if any shift needs stateful re-evaluation for consecutive-shift morale or continuous time-ramps
  const duskId = catalog.byName.get('シー')?.id ?? null;
  const lingId = catalog.byName.get('リィン')?.id ?? null;
  const totterId = catalog.byName.get('トター')?.id ?? null;
  let anyDrainPotentiallyChanged = false;

  for (let s = 0; s < shiftCount; s += 1) {
    const sh = plan.shifts[s];
    const prevSh = plan.shifts[(s - 1 + shiftCount) % shiftCount];
    const startMap = moraleDetailed.startMoralesByShift[s];
    if (!sh || !prevSh || !startMap) continue;

    const swappedThisShift = moraleDetailed.fiammettaSwappedAtShift[s]
      ? plan.fiammettaTargetId
      : null;

    const hasSubFullStart = (id: string | null): boolean => {
      if (!id) return false;
      const samples = startMap.get(id);
      return Boolean(samples?.some((m) => m < MAX_MORALE - 0.01));
    };

    const duskOrLingAdjusted =
      (duskId !== null &&
        sh.control.includes(duskId) &&
        hasSubFullStart(duskId)) ||
      (lingId !== null &&
        sh.control.includes(lingId) &&
        hasSubFullStart(lingId));
    const totterAdjusted =
      totterId !== null &&
      sh.manufacture.some((room) => room.includes(totterId)) &&
      hasSubFullStart(totterId);

    // Build sets of operators staying continuously in a matching facility from prevShift
    const continuedGoldOps = new Set<string>();
    const continuedExpOps = new Set<string>();
    for (let r = 0; r < prevSh.manufacture.length; r += 1) {
      const prevRoom = prevSh.manufacture[r];
      const prevItem = prevSh.manufactureItems[r] ?? 'EXP';
      if (!prevRoom) continue;
      for (const id of prevRoom) {
        if (id === swappedThisShift) continue;
        if (prevItem === 'GOLD') continuedGoldOps.add(id);
        else continuedExpOps.add(id);
      }
    }
    const continuedPowerOps = new Set<string>();
    for (const id of prevSh.power) {
      if (id && id !== swappedThisShift) continuedPowerOps.add(id);
    }

    let rampAdjusted = false;
    for (let r = 0; r < sh.manufacture.length && !rampAdjusted; r += 1) {
      const room = sh.manufacture[r];
      const item = sh.manufactureItems[r] ?? 'EXP';
      const contSet = item === 'GOLD' ? continuedGoldOps : continuedExpOps;
      if (!room) continue;
      for (const id of room) {
        if (!contSet.has(id)) continue;
        const op = catalog.byId.get(id);
        if (
          op &&
          (op.skillIds.has('manu_prod_spd_addition[030]') ||
            op.skillIds.has('manu_prod_spd_addition[031]') ||
            op.skillIds.has('manu_prod_spd_addition[040]') ||
            op.skillIds.has('manu_prod_spd_addition[041]') ||
            op.skillIds.has('manu_prod_spd_addition[100]'))
        ) {
          rampAdjusted = true;
          break;
        }
      }
    }
    if (!rampAdjusted) {
      for (const id of sh.power) {
        if (!id || !continuedPowerOps.has(id)) continue;
        const op = catalog.byId.get(id);
        if (op?.skillIds.has('power_rec_spd&addition[001]')) {
          rampAdjusted = true;
          break;
        }
      }
    }

    if (duskOrLingAdjusted || totterAdjusted || rampAdjusted) {
      shifts[s] = evaluateShift(
        s,
        sh,
        catalog,
        shiftHours,
        plan.lancetZeroMorale,
        {
          startMoralesByOpId: startMap,
          continuedGoldOps,
          continuedExpOps,
          continuedPowerOps,
        },
      );
      if (duskOrLingAdjusted) {
        // Dusk/Ling WP changes can affect Chongyue / Windchimes morale drain in other rooms
        const hasWpDrainCoupled =
          sh.control.some((id) =>
            catalog.byId
              .get(id)
              ?.skillIds.has('control_mp_bd_cost_expand[000]'),
          ) ||
          sh.trading.some((room) =>
            room.some((id) =>
              catalog.byId.get(id)?.skillIds.has('trade_cost&bd2[001]'),
            ),
          );
        if (hasWpDrainCoupled) anyDrainPotentiallyChanged = true;
      }
    }
  }

  if (anyDrainPotentiallyChanged) {
    moraleDetailed = evaluateMoraleScheduleDetailed(
      plan,
      shifts,
      catalog,
      useFiammetta,
    );
  }

  const morale = moraleDetailed.result;
  const {
    drones,
    lmdPerDay,
    expPerDay,
    goldProducedPerDay,
    goldConsumedPerDay,
    goldStarved,
  } = allocateDronesOptimally(shifts, shiftHours);

  const lmdSanityPerDay = lmdPerDay / LMD_PER_SANITY;
  const expSanityPerDay = expPerDay / EXP_PER_SANITY;
  const totalSanityPerDay = lmdSanityPerDay + expSanityPerDay;

  return {
    plan,
    shifts,
    morale,
    drones,
    lmdPerDay,
    expPerDay,
    goldProducedPerDay,
    goldConsumedPerDay,
    goldBalancePerDay: goldProducedPerDay - goldConsumedPerDay,
    goldStarved,
    lmdSanityPerDay,
    expSanityPerDay,
    totalSanityPerDay,
    strategySummary: summarizeStrategy(plan, shifts, morale, catalog),
  };
}
