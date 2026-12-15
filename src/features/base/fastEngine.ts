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
  LAYOUT_CONFIG,
  LMD_PER_SANITY,
  MANUFACTURE_STATION_BONUS_PER_OP,
  MAX_MORALE,
  MEETING_BASE_DRAIN,
  MEETING_ROOM_LEVEL,
  POWER_BASE_DRAIN,
  POWER_STATION_BONUS_PER_OP,
  RECRUIT_SLOT_COUNT,
  ROOM_BASE_DRAIN_BY_COUNT,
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
} from './skillCatalog.ts';
import type {
  BaseFactionTag,
  BaseLayoutId,
  BaseSchedulePlan,
  FacilityAssignment,
  ManufactureItemType,
  ShiftScheduleId,
} from './types.ts';

/**
 * Flat slot layout per shift (Int16Array of length SHIFT_STRIDE, -1 = empty).
 *   0..4   : control (5)
 *   5..10  : trading (2 rooms x 3)
 *   11..25 : manufacture (5 rooms x 3)
 *   26..28 : power (3)
 *   29     : hire (1)
 *   30..33 : dormBuffs (4)
 *   34..35 : meeting (2)
 *   36     : workshop (1)
 *   37..38 : training (2)
 */
export const SHIFT_STRIDE = 39;
export const OFF_CONTROL = 0;
export const OFF_TRADING = 5;
export const OFF_MANU = 11;
export const OFF_POWER = 26;
export const OFF_HIRE = 29;
export const OFF_DORM = 30;
export const OFF_MEETING = 34;
export const OFF_WORKSHOP = 36;
export const OFF_TRAINING = 37;
export const MAX_MANU_ROOMS = 5;

// Tag bitmask constants (matches BaseFactionTag)
const TAG_RHINE = 1 << 0;
const TAG_SUI = 1 << 1;
const TAG_BSW = 1 << 2;
const TAG_GLASGOW = 1 << 3;
const TAG_KJERAG = 1 << 4;
const TAG_LGD = 1 << 5;
const TAG_URSUS_STUDENT = 1 << 6;
const TAG_PINUS = 1 << 7;
const TAG_KNIGHT = 1 << 8;
const TAG_DURIN = 1 << 9;
const TAG_RAINBOW = 1 << 10;
const TAG_MH_CAT = 1 << 11;
const TAG_MH_HUNTER = 1 << 12;
const TAG_ELITE_OP = 1 << 13;
const TAG_LEE = 1 << 14;
const TAG_LATERANO = 1 << 15;
const TAG_SIRACUSA = 1 << 16;
const TAG_A1 = 1 << 17;
const TAG_ALTER = 1 << 18;
const TAG_ROBOT = 1 << 19;
const TAG_ABYSSAL = 1 << 20;

const TAG_BIT_MAP: Partial<Record<BaseFactionTag, number>> = {
  rhine: TAG_RHINE,
  sui: TAG_SUI,
  bsw: TAG_BSW,
  glasgow: TAG_GLASGOW,
  kjerag: TAG_KJERAG,
  lgd: TAG_LGD,
  ursus_student: TAG_URSUS_STUDENT,
  pinus: TAG_PINUS,
  knight: TAG_KNIGHT,
  durin: TAG_DURIN,
  rainbow: TAG_RAINBOW,
  mh_cat: TAG_MH_CAT,
  mh_hunter: TAG_MH_HUNTER,
  elite_op: TAG_ELITE_OP,
  lee: TAG_LEE,
  laterano: TAG_LATERANO,
  siracusa: TAG_SIRACUSA,
  a1: TAG_A1,
  alter: TAG_ALTER,
  robot: TAG_ROBOT,
  abyssal: TAG_ABYSSAL,
};

// Control flags
const CF_GLOBAL_DRAIN_005 = 1 << 0;
const CF_FACTION_LGD = 1 << 1;
const CF_FACTION_URSUS = 1 << 2;
const CF_FACTION_KJERAG = 1 << 3;
const CF_FACTION_ALTER = 1 << 4;
const CF_FACTION_RAINBOW = 1 << 5;
const CF_FACTION_LEE = 1 << 6;
const CF_LEE_AAK = 1 << 7;
const CF_AAK_PENALTY = 1 << 8;
const CF_ELA_PENALTY = 1 << 9;
const CF_LING_RESET = 1 << 10;
const CF_MUTSUMI_RESET = 1 << 11;
const CF_MUTSUMI_PASSION = 1 << 12;
const CF_UMIRI_PASSION = 1 << 13;
const CF_NYAMU_PASSION = 1 << 14;
const CF_UIKA_PASSION = 1 << 15;
const CF_SAKIKO_COST = 1 << 16;
const CF_DUSK = 1 << 17;
const CF_LING = 1 << 18;
const CF_CHONGYUE_WP = 1 << 19;
const CF_CHONGYUE_REC = 1 << 20;
const CF_ASH_INTEL = 1 << 21;
const CF_TACHANKA_DRINK = 1 << 22;
const CF_KIRIN_FELVINE = 1 << 23;
const CF_RATHALOS_FELVINE = 1 << 24;
const CF_TRADE_7 = 1 << 25;
const CF_TRADE_7_MH = 1 << 26;
const CF_PROD_2 = 1 << 27;
const CF_PROD_2_ROBOT2 = 1 << 28;
const CF_PROD_2_MH = 1 << 29;
const CF_PROD_3_LGD = 1 << 30;
const CF_WANG_FLEX = 1 << 31;

// Control flags 2
const CF2_WISADEL_REC = 1 << 0;
const CF2_MLYNAR_REC = 1 << 1;
const CF2_STD_COST_HELPER = 1 << 2;
const CF2_DORM_REC_005 = 1 << 3;
const CF2_EUNECTES_POWER = 1 << 4;
const CF2_BSW_MANU = 1 << 5;
const CF2_PINUS_MANU = 1 << 6;
const CF2_KNIGHT_MANU = 1 << 7;
const CF2_SAKIKO_GOLD = 1 << 8;
const CF2_GNOSIS_TRADE = 1 << 9;
const CF2_SILVERASH_ALTER = 1 << 10;
const CF2_DELPHINE_TRADE = 1 << 11;
const CF2_UMIRI_TRADE = 1 << 12;
const CF2_WISADEL_HOEDERER = 1 << 13;
const CF2_GLADIIA_DRAIN = 1 << 14;
const CF2_GLADIIA_BUFF = 1 << 15;

// Trading flags
const TF_PROVISO = 1 << 0;
const TF_CLOSURE = 1 << 1;
const TF_PEPE = 1 << 2;
const TF_UOFFICIAL = 1 << 3;
const TF_TEQUILA = 1 << 4;
const TF_SHAMARE = 1 << 5;
const TF_WINDCHIMES = 1 << 6;
const TF_TEXAS_LAPP = 1 << 7;
const TF_TEXAS_EXU = 1 << 8;
const TF_LAPP_TEXAS = 1 << 9;
const TF_BELLONE_VIGIL = 1 << 10;
const TF_LEMUEN = 1 << 11;
const TF_MORGAN = 1 << 12;
const TF_VINA = 1 << 13;
const TF_EXU_ALTER = 1 << 14;
const TF_ORCHID_ALTER = 1 << 15;
const TF_UNDERFLOW = 1 << 16;
const TF_BELLONE_EXT = 1 << 17;
const TF_HOEDERER = 1 << 18;
const TF_QUARTZ = 1 << 19;
const TF_TUYE = 1 << 20;
const TF_POZY = 1 << 21;
const TF_KIRARA = 1 << 22;
const TF_FIREWHISTLE = 1 << 23;
const TF_KICHISEI = 1 << 24;
const TF_MANTRA = 1 << 25;
const TF_TARAXACUM = 1 << 26;
const TF_MR_NOTHING = 1 << 27;
const TF_EBENHOLZ = 1 << 28;
const TF_CHILCHUCK = 1 << 29;
const TF_TERRA_RESEARCH = 1 << 30;
const TF_VARIABLE_ANY = 1 << 31;

// Trading variable sub-flags
const TVF_SWIRE_ALTER = 1 << 0;
const TVF_DEGEN = 1 << 1;
const TVF_SNOWSANT = 1 << 2;
const TVF_JAYE = 1 << 3;
const TVF_POZY_DURIN = 1 << 4;

// Manufacture flags
const MF_AUTO_RESET = 1 << 0;
const MF_WAAIFU_RESET = 1 << 1;
const MF_SHU_DRAIN = 1 << 2;
const MF_HIGHMORE = 1 << 3;
const MF_LETO = 1 << 4;
const MF_ZIMA_ALTER = 1 << 5;
const MF_ALMOND = 1 << 6;
const MF_NASTI = 1 << 7;
const MF_TOTTER = 1 << 8;
const MF_ROSMONTIS = 1 << 9;
const MF_MINIMALIST = 1 << 10;
const MF_JIEYUN = 1 << 11;
const MF_SHU_WP = 1 << 12;
const MF_MARCILLE = 1 << 13;
const MF_FUZE = 1 << 14;
const MF_TERRA_RESEARCH = 1 << 15;
const MF_ALANNA_WARMY = 1 << 16;
const MF_CHRISTINE_TRAG = 1 << 17;
const MF_FANG_ALTER = 1 << 18;
const MF_MIZUKI = 1 << 19;
const MF_DOROTHY = 1 << 20;
const MF_BRYOPHYTA = 1 << 21;
const MF_ASTGENNE_ALTER = 1 << 22;
const MF_ALANNA_ROBOT = 1 << 23;
const MF_AUTO_POW_5 = 1 << 24;
const MF_AUTO_POW_10 = 1 << 25;
const MF_AUTO_POW_15 = 1 << 26;
const MF_SNEGUROCHKA = 1 << 27;
const MF_PURESTREAM = 1 << 28;
const MF_THORNS_ALTER = 1 << 29;
const MF_VERMEIL = 1 << 30;
const MF_BUBBLE = 1 << 31;

const MF2_WAAIFU = 1 << 0;
const MF2_CLICK_EXP_DRAIN = 1 << 1;
const MF2_RAMP_FANG_CEOBE = 1 << 2;
const MF2_RAMP_KROOS_SCENE = 1 << 3;
const MF2_RAMP_AROMA = 1 << 4;

// Manufacture family bitmask
const FAM_STD = 1 << 0;
const FAM_RHINE = 1 << 1;
const FAM_PINUS = 1 << 2;
const FAM_METAL = 1 << 3;

// Power flags
const PF_GREYY_COUNT = 1 << 0;
const PF_MUELSYSE = 1 << 1;
const PF_FRISTON = 1 << 2;
const PF_PHONOR = 1 << 3;
const PF_CONFESS = 1 << 4;
const PF_GALLUS = 1 << 5;
const PF_SPURIA_RAMP = 1 << 6;

// Per-shift stateful skill flags (triggers zero-alloc Pass-2 adjustment only when consecutive-shift state applies)
const SF_DUSK_OR_LING = 1 << 0;
const SF_TOTTER = 1 << 1;
const SF_MANU_RAMP = 1 << 2;
const SF_POWER_RAMP = 1 << 3;
const SF_WP_DRAIN_COUPLED = 1 << 4;

// Hire flags
const HF_WHISPERAIN = 1 << 0;
const HF_MULBERRY = 1 << 1;
const HF_BASSLINE = 1 << 2;

// Dorm buff flags
const DF_IRIS = 1 << 0;
const DF_CZERNY = 1 << 1;
const DF_VIRTUOSA = 1 << 2;
const DF_SENSHI = 1 << 3;

const RECRUIT_EXTRA_SLOTS = Math.max(0, RECRUIT_SLOT_COUNT - 2);

export interface FastCatalog {
  count: number;
  shiftHours: number;
  ops: CompiledOperator[];
  idToIdx: Map<string, number>;
  idxToId: string[];

  // Special operator indices (-1 if absent)
  idxFiammetta: number;
  idxLancet2: number;
  idxAak: number;
  idxEla: number;
  idxCivilight: number;
  idxAmiya: number;
  idxSakiko: number;
  idxUika: number;
  idxNyamu: number;
  idxHoederer: number;
  idxLappland: number;
  idxExusiai: number;
  idxExusiaiAlter: number;
  idxTexas: number;
  idxVigil: number;
  idxSiege: number;
  idxUlpianus: number;
  idxInes: number;
  idxW: number;
  idxGummy: number;
  idxWarmy: number;
  idxTragodia: number;
  idxJusticeKnight: number;
  idxWildMane: number;
  idxKaltsit: number;
  idxLogos: number;
  idxDusk: number;
  idxLing: number;
  idxTotter: number;

  // Continuous-shift time-ramp bonus deltas (continued avg - fresh avg)
  rampDeltaFangCeobe: number;
  rampDeltaKroosScene: number;
  rampDeltaAroma: number;
  rampDeltaSpuria: number;

  // Flat attribute arrays (Float64Array for exact bit-parity with simulator.ts)
  tagMask: Uint32Array;
  dormSelfBonus: Float64Array;
  dormAllBonus: Float64Array;
  dormBuffFlags: Uint8Array;
  hireFlags: Uint8Array;
  hireDrainDelta: Float64Array;

  ctrlFlags: Uint32Array;
  ctrlFlags2: Uint32Array;
  ctrlPersonalDrain: Float64Array;

  tradeFlags: Uint32Array;
  tradeVarFlags: Uint8Array;
  tradeFixedEff: Float64Array;
  tradeFixedLimit: Int16Array;
  tradePersonalDrain: Float64Array;
  tradeRoomDrain: Float64Array;
  tradeHighAlpha: Uint8Array;
  tradeHighBeta: Uint8Array;

  manuFlags: Uint32Array;
  manuFlags2: Uint8Array;
  manuFamMask: Uint8Array;
  manuFixedAllEff: Float64Array;
  manuFixedGoldEff: Float64Array;
  manuFixedExpEff: Float64Array;
  manuFixedAllCap: Int16Array;
  manuFixedExpCap: Int16Array;
  manuPersonalDrain: Float64Array;

  powerFlags: Uint8Array;
  powerFixedBonus: Float64Array;
  powerDrainDelta: Float64Array;
}

export function buildFastCatalog(
  catalog: OperatorCatalog,
  shiftHours: number,
): FastCatalog {
  const ops = catalog.all;
  const n = ops.length;
  const idToIdx = new Map<string, number>();
  const idxToId: string[] = new Array(n);

  const nameToIdx = new Map<string, number>();
  for (let i = 0; i < n; i += 1) {
    const op = ops[i];
    if (!op) continue;
    idToIdx.set(op.id, i);
    idxToId[i] = op.id;
    nameToIdx.set(op.name, i);
  }
  const idxOf = (name: string) => nameToIdx.get(name) ?? -1;

  const tagMask = new Uint32Array(n);
  const dormSelfBonus = new Float64Array(n);
  const dormAllBonus = new Float64Array(n);
  const dormBuffFlags = new Uint8Array(n);
  const hireFlags = new Uint8Array(n);
  const hireDrainDelta = new Float64Array(n);

  const ctrlFlags = new Uint32Array(n);
  const ctrlFlags2 = new Uint32Array(n);
  const ctrlPersonalDrain = new Float64Array(n);

  const tradeFlags = new Uint32Array(n);
  const tradeVarFlags = new Uint8Array(n);
  const tradeFixedEff = new Float64Array(n);
  const tradeFixedLimit = new Int16Array(n);
  const tradePersonalDrain = new Float64Array(n);
  const tradeRoomDrain = new Float64Array(n);
  const tradeHighAlpha = new Uint8Array(n);
  const tradeHighBeta = new Uint8Array(n);

  const manuFlags = new Uint32Array(n);
  const manuFlags2 = new Uint8Array(n);
  const manuFamMask = new Uint8Array(n);
  const manuFixedAllEff = new Float64Array(n);
  const manuFixedGoldEff = new Float64Array(n);
  const manuFixedExpEff = new Float64Array(n);
  const manuFixedAllCap = new Int16Array(n);
  const manuFixedExpCap = new Int16Array(n);
  const manuPersonalDrain = new Float64Array(n);

  const powerFlags = new Uint8Array(n);
  const powerFixedBonus = new Float64Array(n);
  const powerDrainDelta = new Float64Array(n);

  // Precompute time-ramped averages (fresh & continuous) for this shiftHours
  const specFangCeobe = { initialPct: 20, stepPerHourPct: 1, maxPct: 25 };
  const specKroosScene = { initialPct: 15, stepPerHourPct: 2, maxPct: 25 };
  const specAroma = {
    initialPct: 2,
    stepPerHourPct: 2,
    maxPct: 20,
    startsAtZero: true,
  };
  const specSpuria = { initialPct: 15, stepPerHourPct: 1, maxPct: 20 };

  const rampFangCeobe = computeTimeRampAverage(specFangCeobe, shiftHours);
  const rampKroosScene = computeTimeRampAverage(specKroosScene, shiftHours);
  const rampAroma = computeTimeRampAverage(specAroma, shiftHours);
  const rampSpuria = computeTimeRampAverage(specSpuria, shiftHours);

  const rampDeltaFangCeobe =
    computeTimeRampAverage(specFangCeobe, shiftHours, shiftHours) -
    rampFangCeobe;
  const rampDeltaKroosScene =
    computeTimeRampAverage(specKroosScene, shiftHours, shiftHours) -
    rampKroosScene;
  const rampDeltaAroma =
    computeTimeRampAverage(specAroma, shiftHours, shiftHours) - rampAroma;
  const rampDeltaSpuria =
    computeTimeRampAverage(specSpuria, shiftHours, shiftHours) - rampSpuria;

  for (let i = 0; i < n; i += 1) {
    const op = ops[i];
    if (!op) continue;

    let tMask = 0;
    for (const tag of op.tags) {
      tMask |= TAG_BIT_MAP[tag] ?? 0;
    }
    if (op.isRobot) tMask |= TAG_ROBOT;
    if (op.isSpChar) tMask |= TAG_ALTER;
    tagMask[i] = tMask;

    dormSelfBonus[i] = op.dormSelfBonus;
    dormAllBonus[i] = op.dormAllBonus;

    let fam = 0;
    if (op.manuFamilies.has('standard')) fam |= FAM_STD;
    if (op.manuFamilies.has('rhine_tech')) fam |= FAM_RHINE;
    if (op.manuFamilies.has('pinus_tech')) fam |= FAM_PINUS;
    if (op.manuFamilies.has('metal_craft')) fam |= FAM_METAL;
    manuFamMask[i] = fam;

    let cf = 0;
    let cf2 = 0;
    let cDrain = 0;

    let tf = 0;
    let tvf = 0;
    let tEff = 0;
    let tLim = 0;
    let tDrain = 0;
    let tRoomDrain = 0;
    let tAlpha = 0;
    let tBeta = 0;

    let mf = 0;
    let mf2 = 0;
    let mAllEff = 0;
    let mGoldEff = 0;
    let mExpEff = 0;
    let mAllCap = 0;
    let mExpCap = 0;
    let mDrain = 0;

    let pf = 0;
    let pBonus = 0;
    let pDrain = 0;

    let hf = 0;
    let hDrain = 0;
    let df = 0;

    for (const s of op.raw.skills) {
      const id = s.buffId;
      if (s.roomType === 'CONTROL') {
        if (id.startsWith('control_mp_cost[')) {
          cf |= CF_GLOBAL_DRAIN_005;
          cf2 |= CF2_STD_COST_HELPER;
        } else if (id === 'control_mp_aegir1[000]') {
          cf2 |= CF2_GLADIIA_DRAIN;
        } else if (id === 'control_mp_aegir2[010]') {
          cf |= CF_GLOBAL_DRAIN_005;
          cf2 |= CF2_GLADIIA_BUFF;
        } else if (id === 'control_mp_cost&bd1[000]') {
          cf |= CF_GLOBAL_DRAIN_005 | CF_DUSK;
        } else if (id === 'control_mp_cost&faction[000]') {
          cf |= CF_FACTION_LGD;
        } else if (id === 'control_mp_cost&faction[020]') {
          cf |= CF_FACTION_URSUS;
        } else if (id === 'control_mp_cost&faction[030]') {
          cf |= CF_FACTION_KJERAG;
        } else if (id === 'control_mp_cost&faction[900]') {
          cf |= CF_FACTION_ALTER;
        } else if (id === 'control_mp_cost&faction[990]') {
          cf |= CF_FACTION_RAINBOW;
        } else if (id === 'control_mp_cost&faction2[000]') {
          cf |= CF_FACTION_LEE;
        } else if (id === 'control_allCost_condChar[000]') {
          cf |= CF_LEE_AAK;
        } else if (id === 'control_clue_cost[000]') {
          cf |= CF_AAK_PENALTY;
        } else if (id === 'control_clue_cost&faction[990]') {
          cf |= CF_ELA_PENALTY;
        } else if (id === 'control_facCostReset[000]') {
          cf |= CF_LING_RESET;
        } else if (id === 'control_mp_cost_reset[000]') {
          cf |= CF_MUTSUMI_RESET;
        } else if (id === 'control_mp_bd&trade[000]') {
          cf |= CF_MUTSUMI_PASSION;
        } else if (id === 'control_hire_spd&bd[000]') {
          cf |= CF_UMIRI_PASSION;
        } else if (id === 'control_meeting_spd&bd[000]') {
          cf |= CF_NYAMU_PASSION;
        } else if (id === 'control_dorm_bd[000]') {
          cf |= CF_UIKA_PASSION;
        } else if (id === 'control_mp_cost&bd3[000]') {
          cf |= CF_SAKIKO_COST;
        } else if (id === 'control_costToBD[000]') {
          cf |= CF_LING;
        } else if (id === 'control_mp_cost&bd_up[000]') {
          cf |= CF_CHONGYUE_WP;
          cDrain += 0.5;
        } else if (id === 'control_mp_bd_cost_expand[000]') {
          cf |= CF_CHONGYUE_REC;
        } else if (id === 'control_mp_cost&bd2[000]') {
          cDrain += 0.5;
        } else if (id === 'control_mp_cost&bd2[010]') {
          cf |= CF_KIRIN_FELVINE;
          cDrain += 0.5;
        } else if (id === 'control_bd_spd[000]') {
          cf2 |= CF2_BSW_MANU;
          cDrain += 0.5;
        } else if (id === 'control_meeting_bd[000]') {
          cDrain += 0.5;
        } else if (id === 'control_mp_bd[000]') {
          cf |= CF_ASH_INTEL;
        } else if (id === 'control_mp_bd[010]') {
          cf |= CF_TACHANKA_DRINK;
        } else if (id === 'control_mp_bd2[000]') {
          cf |= CF_RATHALOS_FELVINE;
        } else if (
          id === 'control_tra_spd[000]' ||
          id === 'control_tra_spd[010]' ||
          id === 'control_tra_spd[020]' ||
          id === 'control_tra_spd[030]'
        ) {
          cf |= CF_TRADE_7;
        } else if (id === 'control_token_tra_spd[000]') {
          cf |= CF_TRADE_7_MH;
        } else if (
          id === 'control_prod_spd[000]' ||
          id === 'control_prod_spd[1000]'
        ) {
          cf |= CF_PROD_2;
        } else if (id === 'control_token_prod_spd[000]') {
          cf |= CF_PROD_2_ROBOT2;
        } else if (id === 'control_token_prod_spd2[000]') {
          cf |= CF_PROD_2_MH;
        } else if (id === 'control_token_prod_spd3[000]') {
          cf |= CF_PROD_3_LGD;
        } else if (id === 'control_prod_tra_spd[000]') {
          cf |= CF_WANG_FLEX;
        } else if (id === 'control_mp_expand_double[000]') {
          cf2 |= CF2_WISADEL_REC;
        } else if (id === 'control_mp_lonely[000]') {
          cf2 |= CF2_MLYNAR_REC;
        } else if (
          id === 'control_dorm_rec[000]' ||
          id === 'control_dorm_rec[001]' ||
          id === 'control_dorm_rec[002]' ||
          id === 'control_dorm_rec2[000]'
        ) {
          cf2 |= CF2_DORM_REC_005;
        } else if (id === 'control_pow_bot[000]') {
          cf2 |= CF2_EUNECTES_POWER;
        } else if (id === 'control_mp_psk[000]') {
          cf2 |= CF2_PINUS_MANU;
        } else if (id === 'control_prod_fraction[000]') {
          cf2 |= CF2_KNIGHT_MANU;
        } else if (id === 'control_prod_bd_spd[010]') {
          cf2 |= CF2_SAKIKO_GOLD;
        } else if (id === 'control_tra_limit&spd[000]') {
          cf2 |= CF2_GNOSIS_TRADE;
        } else if (id === 'control_tra_limit&spd3[000]') {
          cf2 |= CF2_SILVERASH_ALTER;
        } else if (id === 'control_tra_limit&spd[010]') {
          cf2 |= CF2_DELPHINE_TRADE;
        } else if (id === 'control_tra_limit&spd2[000]') {
          cf2 |= CF2_UMIRI_TRADE;
        } else if (id === 'control_meeting&ord[001]') {
          cf2 |= CF2_WISADEL_HOEDERER;
        }
      } else if (s.roomType === 'TRADING') {
        switch (id) {
          case 'trade_ord_spd[000]':
            tEff += 20;
            break;
          case 'trade_ord_spd[001]':
          case 'trade_ord_spd[011]':
          case 'trade_ord_spd[1001]':
            tEff += 30;
            break;
          case 'trade_ord_spd[020]':
          case 'trade_ord_spd[021]':
          case 'trade_ord_spd[022]':
            tEff += 35;
            break;
          case 'trade_ord_spd&cost[000]':
            tEff += 30;
            tDrain -= 0.25;
            break;
          case 'trade_ord_spd&limit[000]':
            tEff += 10;
            tLim += 2;
            break;
          case 'trade_ord_spd&limit[001]':
            tEff += 10;
            tLim += 4;
            break;
          case 'trade_ord_spd&limit[010]':
            tEff += 25;
            tLim += 1;
            break;
          case 'trade_ord_spd&limit[020]':
            tEff += 15;
            tLim += 2;
            break;
          case 'trade_ord_spd&limit[021]':
            tEff += 15;
            tLim += 4;
            break;
          case 'trade_ord_spd&limit[022]':
            tEff += 20;
            tLim += 4;
            break;
          case 'trade_ord_spd&limit[031]':
          case 'trade_ord_spd&limit[033]':
          case 'trade_ord_spd&limit[035]':
          case 'trade_ord_spd&limit[036]':
            tEff += 30;
            tLim += 1;
            break;
          case 'trade_ord_spd&limit[101]':
            tEff += 25;
            tLim -= 6;
            break;
          case 'trade_ord_limit&cost[000]':
            tLim += 5;
            tDrain -= 0.25;
            break;
          case 'trade_ord_limit&trade&lv[000]':
          case 'trade_ord_limit&trade&lv[001]':
            tLim += TRADING_ROOM_LEVEL;
            break;
          case 'trade_cost[000]':
            tRoomDrain -= 0.1;
            break;
          case 'trade_cost&bd2[001]':
            tf |= TF_WINDCHIMES;
            break;
          case 'trade_ord_against[010]':
            tf |= TF_PROVISO;
            break;
          case 'trade_ord_closure[000]':
            tf |= TF_CLOSURE;
            tEff += 10;
            break;
          case 'trade_ord_pepe[000]':
            tf |= TF_PEPE;
            break;
          case 'trade_ord_spd&wt[000]':
            tf |= TF_UOFFICIAL;
            tEff += 10;
            break;
          case 'trade_ord_long[010]':
            tf |= TF_TEQUILA;
            tDrain -= 0.25;
            break;
          case 'trade_ord_vodfox[000]':
            tf |= TF_SHAMARE;
            tRoomDrain += 0.25;
            break;
          case 'trade_ord_wt&cost[000]':
          case 'trade_ord_wt&cost[003]':
            tAlpha += 1;
            tDrain -= 0.25;
            break;
          case 'trade_ord_wt&cost[010]':
          case 'trade_ord_wt&cost[011]':
          case 'trade_ord_wt&cost[012]':
            tBeta += 1;
            tDrain -= 0.25;
            break;
          case 'trade_ord_spd&cost_P[000]':
            tf |= TF_TEXAS_LAPP;
            break;
          case 'trade_ord_limit&cost_P[010]':
            tf |= TF_TEXAS_EXU;
            break;
          case 'trade_ord_limit&cost_P[001]':
            tf |= TF_LAPP_TEXAS;
            break;
          case 'trade_ord_limit&cost_P[020]':
            tf |= TF_BELLONE_VIGIL;
            break;
          case 'trade_ord_spd&multiPar[100]':
            tf |= TF_LEMUEN;
            break;
          case 'trade_ord_spd_par[000]':
            tf |= TF_MORGAN;
            break;
          case 'trade_ord_spd&par[001]':
            tf |= TF_VINA;
            break;
          case 'trade_ord_spd_par[001]':
            tf |= TF_EXU_ALTER;
            break;
          case 'trade_ord_spd&limit_tag[000]':
            tf |= TF_ORCHID_ALTER;
            tLim += 3;
            break;
          case 'trade_ord_spd_ext[001]':
            tf |= TF_UNDERFLOW;
            break;
          case 'trade_ord_spd_ext[021]':
            tf |= TF_BELLONE_EXT;
            break;
          case 'trade_ord_par&per[001]':
            tf |= TF_HOEDERER;
            break;
          case 'trade_ord_spd&dorm&lv[010]':
            tEff += TOTAL_DORM_LEVEL * 2;
            break;
          case 'trade_ord_spd&meet[000]':
            tEff += Math.min(40, 25 + MEETING_ROOM_LEVEL * 5);
            break;
          case 'trade_ord_spd&meet[010]':
            tEff += Math.min(30, 15 + MEETING_ROOM_LEVEL * 5);
            break;
          case 'trade_ord_spd&formula[000]':
            tf |= TF_QUARTZ;
            break;
          case 'trade_ord_spd&gold[010]':
            tf |= TF_TUYE;
            break;
          case 'trade_ord_spd&gold[100]':
            tf |= TF_POZY;
            break;
          case 'trade_ord_line_durin[010]':
            tvf |= TVF_POZY_DURIN;
            break;
          case 'trade_ord_line_gold[010]':
            tf |= TF_KIRARA;
            tEff += 5;
            break;
          case 'trade_ord_spd&share[000]':
            tf |= TF_FIREWHISTLE;
            break;
          case 'trade_ord_spd&share[002]':
            tf |= TF_KICHISEI;
            break;
          case 'trade_ord_spd&tag[010]':
            tf |= TF_MANTRA;
            break;
          case 'trade_ord_spd&tag[020]':
            tf |= TF_TARAXACUM;
            break;
          case 'trade_ord_spd_bd_n2[000]':
            tf |= TF_MR_NOTHING;
            break;
          case 'trade_ord_spd_bd[010]':
            tf |= TF_EBENHOLZ;
            break;
          case 'trade_ord_spd_bd_n1[000]':
            // Ebenholz also produces perception -> quietResonance (handled by TF_EBENHOLZ)
            tf |= TF_EBENHOLZ;
            break;
          case 'trade_ord_spd_bd[100]':
            tf |= TF_CHILCHUCK;
            break;
          case 'trade_ord_spd&limit&bd[000]':
            tf |= TF_TERRA_RESEARCH;
            tLim += 2;
            break;
          case 'trade_ord_spd_variable[000]':
            tf |= TF_VARIABLE_ANY;
            tvf |= TVF_SWIRE_ALTER;
            break;
          case 'trade_ord_spd_variable3[000]':
            tf |= TF_VARIABLE_ANY;
            tvf |= TVF_DEGEN;
            break;
          case 'trade_ord_spd_variable2[001]':
            tf |= TF_VARIABLE_ANY;
            tvf |= TVF_SNOWSANT;
            break;
          case 'trade_ord_limit_count[000]':
            tf |= TF_VARIABLE_ANY;
            tvf |= TVF_JAYE;
            break;
          default:
            break;
        }
      } else if (s.roomType === 'MANUFACTURE') {
        switch (id) {
          case 'manu_prod_spd[000]':
          case 'manu_prod_spd[003]':
          case 'manu_prod_spd[1000]':
            mAllEff += 15;
            break;
          case 'manu_prod_spd[010]':
          case 'manu_prod_spd[011]':
          case 'manu_prod_spd[012]':
            mAllEff += 25;
            break;
          case 'manu_prod_spd[014]':
          case 'manu_prod_spd[020]':
          case 'manu_prod_spd[021]':
            mAllEff += 30;
            break;
          case 'manu_formula_spd[000]':
            mExpEff += 25;
            break;
          case 'manu_formula_spd[010]':
          case 'manu_formula_spd[031]':
            mExpEff += 30;
            break;
          case 'manu_formula_spd[020]':
          case 'manu_formula_spd[022]':
            mExpEff += 35;
            break;
          case 'manu_formula_spd[100]':
          case 'manu_formula_spd[101]':
          case 'manu_formula_spd[102]':
            mGoldEff += 30;
            break;
          case 'manu_formula_spd[110]':
            mGoldEff += 35;
            break;
          case 'manu_formula_spd_P[000]':
            mf |= MF_LETO;
            break;
          case 'manu_formula_spd&bd[001]':
            mf |= MF_ZIMA_ALTER;
            break;
          case 'manu_formula_spd&cost[000]':
          case 'manu_formula_spd&cost[001]':
            mGoldEff += 25;
            mDrain += 0.25;
            break;
          case 'manu_formula_spd&cost_bd[000]':
            mf |= MF_ALMOND;
            break;
          case 'manu_formula_spd&cost_bd[100]':
            mf |= MF_NASTI;
            break;
          case 'manu_formula_spd&dorm&lv[000]':
            mGoldEff += TOTAL_DORM_LEVEL;
            break;
          case 'manu_formula_spd&limit&cost[010]':
            mExpEff += 35;
            mDrain -= 0.25;
            break;
          case 'manu_formula_spd&limit&cost[100]':
            mExpEff += 35;
            mDrain += 0.25;
            break;
          case 'manu_formula_cost[000]':
            mf2 |= MF2_CLICK_EXP_DRAIN;
            break;
          case 'manu_formula_limit[0000]':
            mExpCap += 12;
            break;
          case 'manu_formula_limit[010]':
            mExpCap += 15;
            break;
          case 'manu_formula_limit[020]':
            mExpCap += 4;
            break;
          case 'manu_prod_limit&cost[000]':
          case 'manu_prod_limit&cost[0000]':
          case 'manu_prod_limit&cost[001]':
          case 'manu_prod_limit&cost[002]':
          case 'manu_prod_limit&cost[003]':
            mAllCap += 8;
            mDrain -= 0.25;
            break;
          case 'manu_prod_limit&cost[010]':
          case 'manu_prod_limit&cost[011]':
          case 'manu_prod_limit&cost[012]':
          case 'manu_prod_limit&cost[021]':
            mAllCap += 10;
            mDrain -= 0.25;
            break;
          case 'manu_prod_limit&cost[020]':
          case 'manu_prod_limit&cost[1020]':
            mAllCap += 16;
            mDrain -= 0.25;
            break;
          case 'manu_prod_spd&limit[000]':
            mAllEff += 10;
            mAllCap += 6;
            break;
          case 'manu_prod_spd&limit[001]':
            mAllEff += 10;
            mAllCap += 10;
            break;
          case 'manu_prod_spd&limit&cost[001]':
            mAllEff -= 5;
            mAllCap += 19;
            mDrain -= 0.25;
            break;
          case 'manu_prod_spd&limit&cost[010]':
          case 'manu_prod_spd&limit&cost[011]':
            mAllEff += 25;
            mAllCap -= 12;
            mDrain += 0.25;
            break;
          case 'manu_prod_spd&limit&cost[020]':
            mAllEff -= 20;
            mAllCap += 17;
            mDrain -= 0.25;
            break;
          case 'manu_prod_spd&limit&cost[110]':
            mAllEff += 30;
            mDrain += 0.25;
            break;
          case 'manu_prod_spd&limit&cost[200]':
            mAllEff += 25;
            mAllCap += 6;
            break;
          case 'manu_prod_spd&limit&cost[300]':
            mAllEff += 20;
            mAllCap -= 8;
            break;
          case 'manu_prod_spd_addition[030]':
          case 'manu_prod_spd_addition[031]':
            mAllEff += rampFangCeobe;
            mf2 |= MF2_RAMP_FANG_CEOBE;
            break;
          case 'manu_prod_spd_addition[040]':
          case 'manu_prod_spd_addition[041]':
            mAllEff += rampKroosScene;
            mf2 |= MF2_RAMP_KROOS_SCENE;
            break;
          case 'manu_prod_spd_addition[100]':
            mAllEff += rampAroma;
            mf2 |= MF2_RAMP_AROMA;
            break;
          case 'manu_prod_spd_reduce[000]':
            mf |= MF_TOTTER;
            break;
          case 'manu_prod_spd_bd[010]':
          case 'manu_prod_spd_bd_n1[000]':
            mf |= MF_ROSMONTIS;
            break;
          case 'manu_prod_spd_bd[110]':
          case 'manu_constrLv[000]':
            mf |= MF_MINIMALIST;
            break;
          case 'manu_prod_spd_bd[201]':
          case 'manu_bd_to_bd[000]':
            mf |= MF_JIEYUN;
            break;
          case 'manu_prod_spd_bd[300]':
            mf |= MF_SHU_WP;
            break;
          case 'manu_cost[000]':
            mf |= MF_SHU_DRAIN;
            break;
          case 'manu_cost_all[000]':
            mf |= MF_WAAIFU_RESET;
            break;
          case 'manu_skill_change[000]':
            mf |= MF_HIGHMORE;
            break;
          case 'manu_prod_spd_bd[400]':
            mf |= MF_MARCILLE;
            break;
          case 'manu_prod_bd[000]':
            mf |= MF_FUZE;
            mAllEff += 20;
            break;
          case 'manu_prod_spd&limit&bd[000]':
            mf |= MF_TERRA_RESEARCH;
            mAllCap += 8;
            break;
          case 'manu_prod_spd_double[000]':
            mf |= MF_ALANNA_WARMY;
            break;
          case 'manu_prod_spd_double[100]':
            mf |= MF_CHRISTINE_TRAG;
            break;
          case 'manu_prod_spd_train&lv[000]':
            mAllEff += Math.min(30, TRAINING_ROOM_LEVEL * 10);
            break;
          case 'manu_prod_spd&fraction[000]':
            mf |= MF_FANG_ALTER;
            break;
          case 'manu_skill_spd1[000]':
            mf |= MF_MIZUKI;
            break;
          case 'manu_skill_spd1[010]':
            mf |= MF_DOROTHY;
            break;
          case 'manu_skill_spd1[020]':
            mf |= MF_BRYOPHYTA;
            break;
          case 'manu_skill_limit[000]':
            mf |= MF_ASTGENNE_ALTER;
            break;
          case 'manu_token_prod_spd[010]':
            mf |= MF_ALANNA_ROBOT;
            break;
          case 'manu_prod_spd&power[000]':
            mf |= MF_AUTO_RESET | MF_AUTO_POW_5;
            break;
          case 'manu_prod_spd&power[010]':
            mf |= MF_AUTO_RESET | MF_AUTO_POW_10;
            break;
          case 'manu_prod_spd&power[020]':
            mf |= MF_AUTO_RESET | MF_AUTO_POW_15;
            break;
          case 'manu_prod_spd&manu[100]':
            mf |= MF_AUTO_RESET | MF_SNEGUROCHKA;
            break;
          case 'manu_prod_spd&trade[000]':
            mf |= MF_PURESTREAM;
            break;
          case 'manu_prod_spd&trade[1000]':
            mf |= MF_THORNS_ALTER;
            break;
          case 'manu_prod_spd_variable[000]':
            mf |= MF_VERMEIL;
            break;
          case 'manu_prod_spd_variable3[000]':
            mf |= MF_BUBBLE;
            break;
          case 'manu_prod_spd_variable2[000]':
            mf2 |= MF2_WAAIFU;
            break;
          default:
            break;
        }
      } else if (s.roomType === 'POWER') {
        if (
          id === 'power_rec_spd[000]' ||
          id === 'power_rec_spd[001]' ||
          id === 'power_rec_spd[0010]' ||
          id === 'power_rec_spd[004]' ||
          id === 'power_rec_spd[005]' ||
          id === 'power_rec_spd[006]' ||
          id === 'power_rec_spd[007]'
        ) {
          pBonus += 10;
        } else if (
          id === 'power_rec_spd[009]' ||
          id === 'power_rec_spd[010]' ||
          id === 'power_rec_spd[011]' ||
          id === 'power_rec_spd[013]' ||
          id === 'power_rec_spd[015]' ||
          id === 'power_rec_spd[016]' ||
          id === 'power_rec_spd[017]'
        ) {
          pBonus += 15;
        } else if (
          id === 'power_rec_spd[020]' ||
          id === 'power_rec_spd[021]' ||
          id === 'power_rec_spd[022]' ||
          id === 'power_rec_spd[023]' ||
          id === 'power_rec_spd[024]' ||
          id === 'power_rec_spd[026]' ||
          id === 'power_rec_spd[1022]'
        ) {
          pBonus += 20;
        } else if (id === 'power_rec_drone[000]') {
          pBonus += Math.min(25, Math.floor(DRONE_CAP / 10));
        } else if (id === 'power_count[000]') {
          pf |= PF_GREYY_COUNT;
        } else if (id === 'power_rec_rhine[000]') {
          pf |= PF_MUELSYSE;
        } else if (id === 'power_rec_spd&dorm&lv[000]') {
          pBonus += TOTAL_DORM_LEVEL * 0.5;
        } else if (id === 'power_rec_spd&addition[001]') {
          pBonus += rampSpuria;
          pf |= PF_SPURIA_RAMP;
        } else if (id === 'power_rec_spd&cost[000]') {
          pDrain -= 0.52;
        } else if (id === 'power_rec_spd&cost[010]') {
          pDrain -= 0.3;
        } else if (id === 'power_rec_spd_P[000]') {
          pf |= PF_FRISTON;
        } else if (id === 'power_rec_spd_P[001]') {
          pf |= PF_PHONOR;
        } else if (id === 'power_rec_spd_ext&faction[000]') {
          pf |= PF_CONFESS;
        } else if (id === 'power_rec_spd_ext&tag[000]') {
          pf |= PF_GALLUS;
        }
      } else if (s.roomType === 'HIRE') {
        if (id === 'hire_spd_bd_n1_n1[100]') hf |= HF_WHISPERAIN;
        else if (id === 'hire_spd_bd_n1_n1[200]') hf |= HF_MULBERRY;
        else if (id === 'hire_spd_bd_n1_n1[300]') hf |= HF_BASSLINE;

        if (
          id === 'hire_spd_cost[110]' ||
          id === 'hire_spd_cost[111]' ||
          id === 'hire_spd_cost[120]' ||
          id === 'hire_spd_cost[121]' ||
          id === 'hire_spd_cost&char[001]'
        ) {
          hDrain -= 0.25;
        } else if (id === 'hire_spd_cost[200]') hDrain += 2.0;
        else if (id === 'hire_spd_cost[210]') hDrain += 0.5;
        else if (id === 'hire_spd_cost[230]') hDrain += 1.0;
        else if (id === 'hire_spd_cost&clue[000]') {
          hDrain -= RECRUIT_EXTRA_SLOTS * 0.1;
        }
      } else if (s.roomType === 'DORMITORY') {
        if (id === 'dorm_rec_bd_n1_n2[000]') df |= DF_IRIS;
        else if (id === 'dorm_rec_bd_n1_n3[000]') df |= DF_CZERNY;
        else if (id === 'dorm_bd_num[000]') df |= DF_VIRTUOSA;
        else if (id === 'dorm_rec_bd_dungeon[000]') df |= DF_SENSHI;
      }
    }

    ctrlFlags[i] = cf;
    ctrlFlags2[i] = cf2;
    ctrlPersonalDrain[i] = cDrain;

    tradeFlags[i] = tf;
    tradeVarFlags[i] = tvf;
    tradeFixedEff[i] = tEff;
    tradeFixedLimit[i] = tLim;
    tradePersonalDrain[i] = tDrain;
    tradeRoomDrain[i] = tRoomDrain;
    tradeHighAlpha[i] = tAlpha;
    tradeHighBeta[i] = tBeta;

    manuFlags[i] = mf;
    manuFlags2[i] = mf2;
    manuFixedAllEff[i] = mAllEff;
    manuFixedGoldEff[i] = mGoldEff;
    manuFixedExpEff[i] = mExpEff;
    manuFixedAllCap[i] = mAllCap;
    manuFixedExpCap[i] = mExpCap;
    manuPersonalDrain[i] = mDrain;

    powerFlags[i] = pf;
    powerFixedBonus[i] = pBonus;
    powerDrainDelta[i] = pDrain;

    hireFlags[i] = hf;
    hireDrainDelta[i] = hDrain;
    dormBuffFlags[i] = df;
  }

  return {
    count: n,
    shiftHours,
    ops,
    idToIdx,
    idxToId,
    idxFiammetta: idxOf('フィアメッタ'),
    idxLancet2: idxOf('Lancet-2'),
    idxAak: idxOf('ア'),
    idxEla: idxOf('Ela'),
    idxCivilight: idxOf('シヴィライト・エテルナ'),
    idxAmiya: idxOf('アーミヤ'),
    idxSakiko: idxOf('豊川祥子'),
    idxUika: idxOf('三角初華'),
    idxNyamu: idxOf('祐天寺にゃむ'),
    idxHoederer: idxOf('ヘドリー'),
    idxLappland: idxOf('ラップランド'),
    idxExusiai: idxOf('エクシア'),
    idxExusiaiAlter: idxOf('新約エクシア'),
    idxTexas: idxOf('テキサス'),
    idxVigil: idxOf('ヴィジェル'),
    idxSiege: idxOf('シージ'),
    idxUlpianus: idxOf('ウルピアヌス'),
    idxInes: idxOf('イネス'),
    idxW: idxOf('W'),
    idxGummy: idxOf('グム'),
    idxWarmy: idxOf('ウォーミー'),
    idxTragodia: idxOf('トラゴーディア'),
    idxJusticeKnight: idxOf('ジャスティスナイト'),
    idxWildMane: idxOf('ワイルドメイン'),
    idxKaltsit: idxOf('ケルシー'),
    idxLogos: idxOf('ロゴス'),
    idxDusk: idxOf('シー'),
    idxLing: idxOf('リィン'),
    idxTotter: idxOf('トター'),
    rampDeltaFangCeobe,
    rampDeltaKroosScene,
    rampDeltaAroma,
    rampDeltaSpuria,
    tagMask,
    dormSelfBonus,
    dormAllBonus,
    dormBuffFlags,
    hireFlags,
    hireDrainDelta,
    ctrlFlags,
    ctrlFlags2,
    ctrlPersonalDrain,
    tradeFlags,
    tradeVarFlags,
    tradeFixedEff,
    tradeFixedLimit,
    tradePersonalDrain,
    tradeRoomDrain,
    tradeHighAlpha,
    tradeHighBeta,
    manuFlags,
    manuFlags2,
    manuFamMask,
    manuFixedAllEff,
    manuFixedGoldEff,
    manuFixedExpEff,
    manuFixedAllCap,
    manuFixedExpCap,
    manuPersonalDrain,
    powerFlags,
    powerFixedBonus,
    powerDrainDelta,
  };
}

export interface FastPlan {
  layout: BaseLayoutId;
  schedule: ShiftScheduleId;
  shiftCount: 2 | 3;
  tradingCount: number;
  manufactureCount: number;
  /** length = shiftCount * SHIFT_STRIDE, -1 = empty */
  slots: Int16Array;
  /** length = shiftCount * MAX_MANU_ROOMS, 1 = GOLD, 0 = EXP */
  manuItems: Uint8Array;
  /** Operator index or -1 */
  fiammettaTargetIdx: number;
  lancetZeroMorale: boolean;
}

export function createEmptyFastPlan(
  layout: BaseLayoutId,
  schedule: ShiftScheduleId,
  shiftCount: 2 | 3,
): FastPlan {
  const cfg = LAYOUT_CONFIG[layout];
  const slots = new Int16Array(shiftCount * SHIFT_STRIDE);
  slots.fill(-1);
  const manuItems = new Uint8Array(shiftCount * MAX_MANU_ROOMS);
  return {
    layout,
    schedule,
    shiftCount,
    tradingCount: cfg.tradingCount,
    manufactureCount: cfg.manufactureCount,
    slots,
    manuItems,
    fiammettaTargetIdx: -1,
    lancetZeroMorale: false,
  };
}

export function copyFastPlan(dst: FastPlan, src: FastPlan): void {
  dst.layout = src.layout;
  dst.schedule = src.schedule;
  dst.shiftCount = src.shiftCount;
  dst.tradingCount = src.tradingCount;
  dst.manufactureCount = src.manufactureCount;
  dst.slots.set(src.slots);
  dst.manuItems.set(src.manuItems);
  dst.fiammettaTargetIdx = src.fiammettaTargetIdx;
  dst.lancetZeroMorale = src.lancetZeroMorale;
}

export function cloneFastPlan(src: FastPlan): FastPlan {
  return {
    layout: src.layout,
    schedule: src.schedule,
    shiftCount: src.shiftCount,
    tradingCount: src.tradingCount,
    manufactureCount: src.manufactureCount,
    slots: new Int16Array(src.slots),
    manuItems: new Uint8Array(src.manuItems),
    fiammettaTargetIdx: src.fiammettaTargetIdx,
    lancetZeroMorale: src.lancetZeroMorale,
  };
}

export function toFastPlan(plan: BaseSchedulePlan, fc: FastCatalog): FastPlan {
  const fp = createEmptyFastPlan(plan.layout, plan.schedule, plan.shiftCount);
  fp.fiammettaTargetIdx = plan.fiammettaTargetId
    ? (fc.idToIdx.get(plan.fiammettaTargetId) ?? -1)
    : -1;
  fp.lancetZeroMorale = plan.lancetZeroMorale;

  const toIdx = (id: string | null | undefined): number =>
    id ? (fc.idToIdx.get(id) ?? -1) : -1;

  for (let s = 0; s < plan.shiftCount; s += 1) {
    const sh = plan.shifts[s];
    if (!sh) continue;
    const base = s * SHIFT_STRIDE;
    for (let i = 0; i < Math.min(5, sh.control.length); i += 1) {
      fp.slots[base + OFF_CONTROL + i] = toIdx(sh.control[i]);
    }
    for (let r = 0; r < fp.tradingCount; r += 1) {
      const room = sh.trading[r];
      if (!room) continue;
      for (let i = 0; i < Math.min(3, room.length); i += 1) {
        fp.slots[base + OFF_TRADING + r * 3 + i] = toIdx(room[i]);
      }
    }
    for (let r = 0; r < fp.manufactureCount; r += 1) {
      const room = sh.manufacture[r];
      if (room) {
        for (let i = 0; i < Math.min(3, room.length); i += 1) {
          fp.slots[base + OFF_MANU + r * 3 + i] = toIdx(room[i]);
        }
      }
      fp.manuItems[s * MAX_MANU_ROOMS + r] =
        sh.manufactureItems[r] === 'GOLD' ? 1 : 0;
    }
    for (let p = 0; p < 3; p += 1) {
      fp.slots[base + OFF_POWER + p] = toIdx(sh.power[p]);
    }
    fp.slots[base + OFF_HIRE] = toIdx(sh.hire);
    for (let i = 0; i < Math.min(4, sh.dormBuffs.length); i += 1) {
      fp.slots[base + OFF_DORM + i] = toIdx(sh.dormBuffs[i]);
    }
    for (let i = 0; i < Math.min(2, sh.meeting.length); i += 1) {
      fp.slots[base + OFF_MEETING + i] = toIdx(sh.meeting[i]);
    }
    fp.slots[base + OFF_WORKSHOP] = toIdx(sh.workshop);
    for (let i = 0; i < Math.min(2, sh.training.length); i += 1) {
      fp.slots[base + OFF_TRAINING + i] = toIdx(sh.training[i]);
    }
  }

  return fp;
}

export function fromFastPlan(fp: FastPlan, fc: FastCatalog): BaseSchedulePlan {
  const shifts: FacilityAssignment[] = [];
  const toId = (idx: number): string | null =>
    idx >= 0 ? (fc.idxToId[idx] ?? null) : null;

  for (let s = 0; s < fp.shiftCount; s += 1) {
    const base = s * SHIFT_STRIDE;
    const control: string[] = [];
    for (let i = 0; i < 5; i += 1) {
      const id = toId(fp.slots[base + OFF_CONTROL + i] ?? -1);
      if (id) control.push(id);
    }
    const trading: string[][] = [];
    for (let r = 0; r < fp.tradingCount; r += 1) {
      const room: string[] = [];
      for (let i = 0; i < 3; i += 1) {
        const id = toId(fp.slots[base + OFF_TRADING + r * 3 + i] ?? -1);
        if (id) room.push(id);
      }
      trading.push(room);
    }
    const manufacture: string[][] = [];
    const manufactureItems: ManufactureItemType[] = [];
    for (let r = 0; r < fp.manufactureCount; r += 1) {
      const room: string[] = [];
      for (let i = 0; i < 3; i += 1) {
        const id = toId(fp.slots[base + OFF_MANU + r * 3 + i] ?? -1);
        if (id) room.push(id);
      }
      manufacture.push(room);
      manufactureItems.push(
        (fp.manuItems[s * MAX_MANU_ROOMS + r] ?? 0) === 1 ? 'GOLD' : 'EXP',
      );
    }
    const power: Array<string | null> = [
      toId(fp.slots[base + OFF_POWER] ?? -1),
      toId(fp.slots[base + OFF_POWER + 1] ?? -1),
      toId(fp.slots[base + OFF_POWER + 2] ?? -1),
    ];
    const hire = toId(fp.slots[base + OFF_HIRE] ?? -1);
    const dormBuffs: string[] = [];
    for (let i = 0; i < 4; i += 1) {
      const id = toId(fp.slots[base + OFF_DORM + i] ?? -1);
      if (id) dormBuffs.push(id);
    }
    const meeting: string[] = [];
    for (let i = 0; i < 2; i += 1) {
      const id = toId(fp.slots[base + OFF_MEETING + i] ?? -1);
      if (id) meeting.push(id);
    }
    const workshop = toId(fp.slots[base + OFF_WORKSHOP] ?? -1);
    const training: string[] = [];
    for (let i = 0; i < 2; i += 1) {
      const id = toId(fp.slots[base + OFF_TRAINING + i] ?? -1);
      if (id) training.push(id);
    }

    shifts.push({
      control,
      trading,
      manufacture,
      manufactureItems,
      power,
      hire,
      dormBuffs,
      meeting,
      workshop,
      training,
    });
  }

  return {
    layout: fp.layout,
    schedule: fp.schedule,
    shiftCount: fp.shiftCount,
    shifts,
    fiammettaTargetId:
      fp.fiammettaTargetIdx >= 0
        ? (fc.idxToId[fp.fiammettaTargetIdx] ?? null)
        : null,
    lancetZeroMorale: fp.lancetZeroMorale,
  };
}

export interface FastShiftSummary {
  rawLmdPerHour: number;
  rawGoldConsumedPerHour: number;
  rawGoldProducedPerHour: number;
  rawExpPerHour: number;
  dronesPerHour: number;
  bestTradeLmdPerDrone: number;
  bestTradeGoldPerDrone: number;
  bestGoldPerDrone: number;
  bestExpPerDrone: number;
  globalDormRecoveryBonus: number;
  dormBuffSlotsUsed: number;
  duplicatePenalty: number;
  statefulFlags: number;
  /** Compact list of (opIdx, drain) pairs for workers with drain > 0 in this shift */
  drainCount: number;
  drainOps: Int16Array;
  drainRates: Float64Array;
  /** Compact list of all stationed opIdx in this shift (busy = working or dormBuff) */
  busyCount: number;
  busyOps: Int16Array;
}

export interface FastEvalResult {
  totalSanityPerDay: number;
  lmdPerDay: number;
  expPerDay: number;
  goldStarved: boolean;
  feasible: boolean;
  totalDeficit: number;
  fiammettaActive: boolean;
}

function createShiftSummary(): FastShiftSummary {
  return {
    rawLmdPerHour: 0,
    rawGoldConsumedPerHour: 0,
    rawGoldProducedPerHour: 0,
    rawExpPerHour: 0,
    dronesPerHour: 0,
    bestTradeLmdPerDrone: 0,
    bestTradeGoldPerDrone: 0,
    bestGoldPerDrone: 0,
    bestExpPerDrone: 0,
    globalDormRecoveryBonus: 0,
    dormBuffSlotsUsed: 0,
    duplicatePenalty: 0,
    statefulFlags: 0,
    drainCount: 0,
    drainOps: new Int16Array(SHIFT_STRIDE),
    drainRates: new Float64Array(SHIFT_STRIDE),
    busyCount: 0,
    busyOps: new Int16Array(SHIFT_STRIDE),
  };
}

function copyShiftSummary(dst: FastShiftSummary, src: FastShiftSummary): void {
  dst.rawLmdPerHour = src.rawLmdPerHour;
  dst.rawGoldConsumedPerHour = src.rawGoldConsumedPerHour;
  dst.rawGoldProducedPerHour = src.rawGoldProducedPerHour;
  dst.rawExpPerHour = src.rawExpPerHour;
  dst.dronesPerHour = src.dronesPerHour;
  dst.bestTradeLmdPerDrone = src.bestTradeLmdPerDrone;
  dst.bestTradeGoldPerDrone = src.bestTradeGoldPerDrone;
  dst.bestGoldPerDrone = src.bestGoldPerDrone;
  dst.bestExpPerDrone = src.bestExpPerDrone;
  dst.globalDormRecoveryBonus = src.globalDormRecoveryBonus;
  dst.dormBuffSlotsUsed = src.dormBuffSlotsUsed;
  dst.duplicatePenalty = src.duplicatePenalty;
  dst.statefulFlags = src.statefulFlags;
  dst.drainCount = src.drainCount;
  dst.drainOps.set(src.drainOps.subarray(0, src.drainCount));
  dst.drainRates.set(src.drainRates.subarray(0, src.drainCount));
  dst.busyCount = src.busyCount;
  dst.busyOps.set(src.busyOps.subarray(0, src.busyCount));
}

function activeShiftFrac(drain: number, shiftHours: number): number {
  if (drain <= 0 || shiftHours <= 0) return 1;
  const f = MAX_MORALE / (drain * shiftHours);
  return Math.min(f, 1);
}

const BASE_WEIGHT_0 = STANDARD_GOLD_ORDERS[0].weight;
const BASE_WEIGHT_1 = STANDARD_GOLD_ORDERS[1].weight;
const BASE_WEIGHT_2 = STANDARD_GOLD_ORDERS[2].weight;
const ORD0_H = STANDARD_GOLD_ORDERS[0].baseHours;
const ORD1_H = STANDARD_GOLD_ORDERS[1].baseHours;
const ORD2_H = STANDARD_GOLD_ORDERS[2].baseHours;

/**
 * Zero-allocation evaluator with per-shift incremental caching.
 * Reuses preallocated TypedArrays across hundreds of thousands of SA steps.
 */
export class FastBaseEvaluator {
  readonly fc: FastCatalog;
  private readonly n: number;

  // Stamp arrays for O(1) presence checks without allocation or fill(0)
  private stamp = 1;
  private readonly seenStamp: Int32Array;
  private readonly basePresenceStamp: Int32Array;
  private readonly workPresenceStamp: Int32Array;
  private readonly tradePresenceStamp: Int32Array;
  private readonly powerPresenceStamp: Int32Array;
  private readonly ctrlPresenceStamp: Int32Array;
  private readonly trainPresenceStamp: Int32Array;

  // Small scratch arrays for room evaluation (max 5 ops in control, max 3 in rooms)
  private readonly roomOps = new Int16Array(5);
  private readonly roomEff = new Float64Array(5);
  private readonly roomAutoEff = new Float64Array(5);
  private readonly roomCap = new Int32Array(5);
  private readonly roomDrain = new Float64Array(5);
  private readonly roomActive = new Float64Array(5);

  // Morale schedule reusable buffers
  private readonly morale: Float64Array;
  private readonly cycleStartMorale: Float64Array;
  private readonly workedShiftCount: Uint8Array;
  private readonly failedMark: Int32Array;
  private readonly trackedMark: Int32Array;
  private readonly trackedList: Int16Array;
  private readonly drainMatrix: Float64Array; // 3 * n
  private readonly busyMatrix: Int32Array; // 3 * n (stamped!)
  private readonly candIds: Int16Array;
  private readonly candUrgency: Uint8Array;
  private readonly candMissing: Float64Array;
  private moraleStamp = 1;

  // Per-shift cached summaries (current & backup for O(1) rollback!)
  readonly shiftCache: [FastShiftSummary, FastShiftSummary, FastShiftSummary];
  private readonly shiftBackup: [
    FastShiftSummary,
    FastShiftSummary,
    FastShiftSummary,
  ];
  // Scratch summaries for Pass-2 stateful shifts (keeps shiftCache pure for dirtyMask/rollback!)
  private readonly adjShiftCache: [
    FastShiftSummary,
    FastShiftSummary,
    FastShiftSummary,
  ];
  private readonly activeSummaries: [
    FastShiftSummary,
    FastShiftSummary,
    FastShiftSummary,
  ];
  private backupMask = 0;

  // Cycle-2 starting morale samples for Dusk / Ling / Totter (shiftIdx * 2 + occ)
  private readonly occStartDusk = new Float64Array(6);
  private readonly occStartLing = new Float64Array(6);
  private readonly occStartTotter = new Float64Array(6);
  private readonly occCount = new Uint8Array(3);
  private readonly fiamSwappedShift = new Uint8Array(3);
  private readonly contGoldStamp: Int32Array;
  private readonly contExpStamp: Int32Array;
  private readonly contPowerStamp: Int32Array;
  private contStamp = 1;

  // Scratch buffers for cyclic DRONE_CAP drone allocation
  private readonly droneGen = new Float64Array(3);
  private readonly droneSpent = new Float64Array(3);
  private readonly droneOrderAsc = new Int8Array(3);

  // Reusable output object
  readonly out: FastEvalResult = {
    totalSanityPerDay: 0,
    lmdPerDay: 0,
    expPerDay: 0,
    goldStarved: false,
    feasible: false,
    totalDeficit: 0,
    fiammettaActive: false,
  };

  constructor(fc: FastCatalog) {
    this.fc = fc;
    this.n = fc.count;
    this.seenStamp = new Int32Array(this.n);
    this.basePresenceStamp = new Int32Array(this.n);
    this.workPresenceStamp = new Int32Array(this.n);
    this.tradePresenceStamp = new Int32Array(this.n);
    this.powerPresenceStamp = new Int32Array(this.n);
    this.ctrlPresenceStamp = new Int32Array(this.n);
    this.trainPresenceStamp = new Int32Array(this.n);
    this.contGoldStamp = new Int32Array(this.n);
    this.contExpStamp = new Int32Array(this.n);
    this.contPowerStamp = new Int32Array(this.n);

    this.morale = new Float64Array(this.n);
    this.cycleStartMorale = new Float64Array(this.n);
    this.workedShiftCount = new Uint8Array(this.n);
    this.failedMark = new Int32Array(this.n);
    this.trackedMark = new Int32Array(this.n);
    this.trackedList = new Int16Array(this.n);
    this.drainMatrix = new Float64Array(3 * this.n);
    this.busyMatrix = new Int32Array(3 * this.n);
    this.candIds = new Int16Array(this.n);
    this.candUrgency = new Uint8Array(this.n);
    this.candMissing = new Float64Array(this.n);

    this.shiftCache = [
      createShiftSummary(),
      createShiftSummary(),
      createShiftSummary(),
    ];
    this.shiftBackup = [
      createShiftSummary(),
      createShiftSummary(),
      createShiftSummary(),
    ];
    this.adjShiftCache = [
      createShiftSummary(),
      createShiftSummary(),
      createShiftSummary(),
    ];
    this.activeSummaries = [
      this.shiftCache[0],
      this.shiftCache[1],
      this.shiftCache[2],
    ];
  }

  private nextStamp(): number {
    this.stamp += 1;
    if (this.stamp >= 0x70000000) {
      this.stamp = 1;
      this.seenStamp.fill(0);
      this.basePresenceStamp.fill(0);
      this.workPresenceStamp.fill(0);
      this.tradePresenceStamp.fill(0);
      this.powerPresenceStamp.fill(0);
      this.ctrlPresenceStamp.fill(0);
      this.trainPresenceStamp.fill(0);
    }
    return this.stamp;
  }

  /**
   * Evaluate one shift into `outSummary`. Completely allocation-free.
   */
  evaluateShiftInto(
    plan: FastPlan,
    shiftIdx: number,
    out: FastShiftSummary,
    useRuntime = false,
    runtimeOccCount = 0,
    contSt = 0,
  ): void {
    const fc = this.fc;
    const slots = plan.slots;
    const base = shiftIdx * SHIFT_STRIDE;
    const shiftHours = fc.shiftHours;
    const lancetZero = plan.lancetZeroMorale;
    const st = this.nextStamp();
    let statefulFlags = 0;

    const seen = this.seenStamp;
    const basePres = this.basePresenceStamp;
    const workPres = this.workPresenceStamp;
    const tradePres = this.tradePresenceStamp;
    const powerPres = this.powerPresenceStamp;
    const ctrlPres = this.ctrlPresenceStamp;
    const trainPres = this.trainPresenceStamp;
    const tagMask = fc.tagMask;

    let dupPenalty = 0;
    let busyCount = 0;
    let drainCount = 0;
    const busyOps = out.busyOps;
    const drainOps = out.drainOps;
    const drainRates = out.drainRates;

    let suiWorkCount = 0;
    let abyssalWorkCount = 0;
    let abyssalManuCount = 0;
    let abyssalDormBuffCount = 0;
    let rhineCount = 0;
    let bswCount = 0;
    let durinCount = 0;
    let eliteRoomCount = 0;
    let suiRoomCount = 0;

    // Helper inline logic via local closures avoided for V8 speed; scan each room section
    // Control (0..4)
    let ctrlLen = 0;
    let ctrlHasElite = false;
    let ctrlHasSui = false;
    for (let i = 0; i < 5; i += 1) {
      const id = slots[base + OFF_CONTROL + i] ?? -1;
      if (id < 0) continue;
      if (seen[id] === st) dupPenalty += 24;
      seen[id] = st;
      busyOps[busyCount++] = id;
      basePres[id] = st;
      workPres[id] = st;
      ctrlPres[id] = st;
      ctrlLen += 1;
      const tm = tagMask[id] ?? 0;
      if (tm & TAG_SUI) {
        suiWorkCount += 1;
        ctrlHasSui = true;
      }
      if (tm & TAG_ABYSSAL) abyssalWorkCount += 1;
      if (tm & TAG_RHINE) rhineCount += 1;
      if (tm & TAG_BSW) bswCount += 1;
      if (tm & TAG_DURIN) durinCount += 1;
      if (tm & TAG_ELITE_OP) ctrlHasElite = true;
    }
    if (ctrlHasElite) eliteRoomCount += 1;
    if (ctrlHasSui) suiRoomCount += 1;

    // Trading (tradingCount x 3)
    let hasEbenholz = false;
    let hasMrNothing = false;
    let mhHunterInTrading = 0;
    for (let r = 0; r < plan.tradingCount; r += 1) {
      let rElite = false;
      let rSui = false;
      for (let i = 0; i < 3; i += 1) {
        const id = slots[base + OFF_TRADING + r * 3 + i] ?? -1;
        if (id < 0) continue;
        if (seen[id] === st) dupPenalty += 24;
        seen[id] = st;
        busyOps[busyCount++] = id;
        basePres[id] = st;
        workPres[id] = st;
        tradePres[id] = st;
        const tm = tagMask[id] ?? 0;
        if (tm & TAG_SUI) {
          suiWorkCount += 1;
          rSui = true;
        }
        if (tm & TAG_ABYSSAL) abyssalWorkCount += 1;
        if (tm & TAG_RHINE) rhineCount += 1;
        if (tm & TAG_BSW) bswCount += 1;
        if (tm & TAG_DURIN) durinCount += 1;
        if (tm & TAG_MH_HUNTER) mhHunterInTrading += 1;
        if (tm & TAG_ELITE_OP) rElite = true;
        const tf = fc.tradeFlags[id] ?? 0;
        if (tf & TF_EBENHOLZ) hasEbenholz = true;
        if (tf & TF_MR_NOTHING) hasMrNothing = true;
        if (tf & TF_WINDCHIMES) statefulFlags |= SF_WP_DRAIN_COUPLED;
      }
      if (rElite) eliteRoomCount += 1;
      if (rSui) suiRoomCount += 1;
    }

    // Manufacture (manufactureCount x 3)
    let hasRosmontis = false;
    let hasJieyun = false;
    let hasMinimalist = false;
    let goldLines = 0;
    let hasExpLine = false;
    for (let r = 0; r < plan.manufactureCount; r += 1) {
      if ((plan.manuItems[shiftIdx * MAX_MANU_ROOMS + r] ?? 0) === 1) {
        goldLines += 1;
      } else {
        hasExpLine = true;
      }
      let rElite = false;
      let rSui = false;
      for (let i = 0; i < 3; i += 1) {
        const id = slots[base + OFF_MANU + r * 3 + i] ?? -1;
        if (id < 0) continue;
        if (seen[id] === st) dupPenalty += 24;
        seen[id] = st;
        busyOps[busyCount++] = id;
        basePres[id] = st;
        workPres[id] = st;
        const tm = tagMask[id] ?? 0;
        if (tm & TAG_SUI) {
          suiWorkCount += 1;
          rSui = true;
        }
        if (tm & TAG_ABYSSAL) {
          abyssalWorkCount += 1;
          abyssalManuCount += 1;
        }
        if (tm & TAG_RHINE) rhineCount += 1;
        if (tm & TAG_BSW) bswCount += 1;
        if (tm & TAG_DURIN) durinCount += 1;
        if (tm & TAG_ELITE_OP) rElite = true;
        const mf = fc.manuFlags[id] ?? 0;
        if (mf & MF_ROSMONTIS) hasRosmontis = true;
        if (mf & MF_JIEYUN) hasJieyun = true;
        if (mf & MF_MINIMALIST) hasMinimalist = true;
      }
      if (rElite) eliteRoomCount += 1;
      if (rSui) suiRoomCount += 1;
    }
    const productionTypeCount = (goldLines > 0 ? 1 : 0) + (hasExpLine ? 1 : 0);

    // Power (3)
    let lancetInPower = false;
    let activePowerRobots = 0;
    let hasGreyyPowerCount = false;
    for (let p = 0; p < 3; p += 1) {
      const id = slots[base + OFF_POWER + p] ?? -1;
      if (id < 0) continue;
      if (seen[id] === st) dupPenalty += 24;
      seen[id] = st;
      busyOps[busyCount++] = id;
      basePres[id] = st;
      workPres[id] = st;
      powerPres[id] = st;
      const tm = tagMask[id] ?? 0;
      if (tm & TAG_SUI) {
        suiWorkCount += 1;
        suiRoomCount += 1;
      }
      if (tm & TAG_ABYSSAL) abyssalWorkCount += 1;
      if (tm & TAG_RHINE) rhineCount += 1;
      if (tm & TAG_BSW) bswCount += 1;
      if (tm & TAG_DURIN) durinCount += 1;
      if (tm & TAG_ELITE_OP) eliteRoomCount += 1;
      if (id === fc.idxLancet2) lancetInPower = true;
      if (tm & TAG_ROBOT && !(id === fc.idxLancet2 && lancetZero)) {
        activePowerRobots += 1;
      }
      if ((fc.powerFlags[id] ?? 0) & PF_GREYY_COUNT) {
        hasGreyyPowerCount = true;
      }
    }

    // Hire (1)
    const hireId = slots[base + OFF_HIRE] ?? -1;
    let hireF = 0;
    if (hireId >= 0) {
      if (seen[hireId] === st) dupPenalty += 24;
      seen[hireId] = st;
      busyOps[busyCount++] = hireId;
      basePres[hireId] = st;
      workPres[hireId] = st;
      const tm = tagMask[hireId] ?? 0;
      if (tm & TAG_SUI) {
        suiWorkCount += 1;
        suiRoomCount += 1;
      }
      if (tm & TAG_ABYSSAL) abyssalWorkCount += 1;
      if (tm & TAG_RHINE) rhineCount += 1;
      if (tm & TAG_BSW) bswCount += 1;
      if (tm & TAG_DURIN) durinCount += 1;
      if (tm & TAG_ELITE_OP) eliteRoomCount += 1;
      hireF = fc.hireFlags[hireId] ?? 0;
    }

    // Meeting (2)
    let mElite = false;
    let mSui = false;
    for (let i = 0; i < 2; i += 1) {
      const id = slots[base + OFF_MEETING + i] ?? -1;
      if (id < 0) continue;
      if (seen[id] === st) dupPenalty += 24;
      seen[id] = st;
      busyOps[busyCount++] = id;
      basePres[id] = st;
      workPres[id] = st;
      const tm = tagMask[id] ?? 0;
      if (tm & TAG_SUI) {
        suiWorkCount += 1;
        mSui = true;
      }
      if (tm & TAG_ABYSSAL) abyssalWorkCount += 1;
      if (tm & TAG_RHINE) rhineCount += 1;
      if (tm & TAG_BSW) bswCount += 1;
      if (tm & TAG_DURIN) durinCount += 1;
      if (tm & TAG_ELITE_OP) mElite = true;
    }
    if (mElite) eliteRoomCount += 1;
    if (mSui) suiRoomCount += 1;

    // Workshop (1, 0 morale drain)
    const workshopId = slots[base + OFF_WORKSHOP] ?? -1;
    if (workshopId >= 0) {
      if (seen[workshopId] === st) dupPenalty += 24;
      seen[workshopId] = st;
      busyOps[busyCount++] = workshopId;
      basePres[workshopId] = st;
      workPres[workshopId] = st;
      const tm = tagMask[workshopId] ?? 0;
      if (tm & TAG_SUI) {
        suiWorkCount += 1;
        suiRoomCount += 1;
      }
      if (tm & TAG_ABYSSAL) abyssalWorkCount += 1;
      if (tm & TAG_RHINE) rhineCount += 1;
      if (tm & TAG_BSW) bswCount += 1;
      if (tm & TAG_DURIN) durinCount += 1;
      if (tm & TAG_ELITE_OP) eliteRoomCount += 1;
    }

    // Training (2, 0 morale drain)
    let trElite = false;
    let trSui = false;
    for (let i = 0; i < 2; i += 1) {
      const id = slots[base + OFF_TRAINING + i] ?? -1;
      if (id < 0) continue;
      if (seen[id] === st) dupPenalty += 24;
      seen[id] = st;
      busyOps[busyCount++] = id;
      basePres[id] = st;
      workPres[id] = st;
      trainPres[id] = st;
      const tm = tagMask[id] ?? 0;
      if (tm & TAG_SUI) {
        suiWorkCount += 1;
        trSui = true;
      }
      if (tm & TAG_ABYSSAL) abyssalWorkCount += 1;
      if (tm & TAG_RHINE) rhineCount += 1;
      if (tm & TAG_BSW) bswCount += 1;
      if (tm & TAG_DURIN) durinCount += 1;
      if (tm & TAG_ELITE_OP) trElite = true;
    }
    if (trElite) eliteRoomCount += 1;
    if (trSui) suiRoomCount += 1;

    // DormBuffs (4, NOT in workOps; counts as distinct dorm rooms for Mantra/Taraxacum)
    let dormBuffCount = 0;
    let dormFlags = 0;
    for (let i = 0; i < 4; i += 1) {
      const id = slots[base + OFF_DORM + i] ?? -1;
      if (id < 0) continue;
      if (seen[id] === st) dupPenalty += 24;
      seen[id] = st;
      busyOps[busyCount++] = id;
      basePres[id] = st;
      dormBuffCount += 1;
      const tm = tagMask[id] ?? 0;
      if (tm & TAG_RHINE) rhineCount += 1;
      if (tm & TAG_BSW) bswCount += 1;
      if (tm & TAG_DURIN) durinCount += 1;
      if (tm & TAG_ABYSSAL) abyssalDormBuffCount += 1;
      if (tm & TAG_ELITE_OP) eliteRoomCount += 1;
      if (tm & TAG_SUI) suiRoomCount += 1;
      dormFlags |= fc.dormBuffFlags[id] ?? 0;
    }

    // === 1) Control Center ===
    let ctrlLgd = 0;
    let ctrlUrsus = 0;
    let ctrlKjerag = 0;
    let ctrlAlter = 0;
    let ctrlRainbow = 0;
    let ctrlLee = 0;
    let ctrlMhCat = 0;
    let ctrlCombinedFlags = 0;
    let ctrlCombinedFlags2 = 0;
    let stdCostHelperCount = 0;

    for (let i = 0; i < 5; i += 1) {
      const id = slots[base + OFF_CONTROL + i] ?? -1;
      if (id < 0) continue;
      const tm = tagMask[id] ?? 0;
      if (tm & TAG_LGD) ctrlLgd += 1;
      if (tm & TAG_URSUS_STUDENT) ctrlUrsus += 1;
      if (tm & TAG_KJERAG) ctrlKjerag += 1;
      if (tm & TAG_ALTER) ctrlAlter += 1;
      if (tm & TAG_RAINBOW) ctrlRainbow += 1;
      if (tm & TAG_LEE) ctrlLee += 1;
      if (tm & TAG_MH_CAT) ctrlMhCat += 1;
      ctrlCombinedFlags |= fc.ctrlFlags[id] ?? 0;
      const f2 = fc.ctrlFlags2[id] ?? 0;
      ctrlCombinedFlags2 |= f2;
      if (f2 & CF2_STD_COST_HELPER) stdCostHelperCount += 1;
    }

    let passion = 0;
    if (ctrlCombinedFlags & CF_MUTSUMI_PASSION) passion += 20;
    if (ctrlCombinedFlags & CF_UMIRI_PASSION) passion += 10;
    if (ctrlCombinedFlags & CF_NYAMU_PASSION) passion += 10;
    if (ctrlCombinedFlags & CF_UIKA_PASSION) passion += TOTAL_DORM_SLOTS;

    const hasAakInCtrl = fc.idxAak >= 0 && ctrlPres[fc.idxAak] === st;
    const hasCivilightInCtrl =
      fc.idxCivilight >= 0 && ctrlPres[fc.idxCivilight] === st;
    const hasAmiyaInCtrl = fc.idxAmiya >= 0 && ctrlPres[fc.idxAmiya] === st;
    const hasSakikoInCtrl = fc.idxSakiko >= 0 && ctrlPres[fc.idxSakiko] === st;
    const hasUikaInCtrl = fc.idxUika >= 0 && ctrlPres[fc.idxUika] === st;
    const hasNyamuInCtrl = fc.idxNyamu >= 0 && ctrlPres[fc.idxNyamu] === st;
    const hasLingReset = (ctrlCombinedFlags & CF_LING_RESET) !== 0;
    const hasElaPenalty = (ctrlCombinedFlags & CF_ELA_PENALTY) !== 0;
    const hasLeeFactionBuff = (ctrlCombinedFlags & CF_FACTION_LEE) !== 0;

    let globalCtrlDelta = 0;
    for (let i = 0; i < 5; i += 1) {
      const id = slots[base + OFF_CONTROL + i] ?? -1;
      if (id < 0) continue;
      const f = fc.ctrlFlags[id] ?? 0;
      if (f & CF_GLOBAL_DRAIN_005) globalCtrlDelta -= 0.05;
      if (f & CF_FACTION_LGD) globalCtrlDelta -= 0.05 * ctrlLgd;
      if (f & CF_FACTION_URSUS) globalCtrlDelta -= 0.05 * ctrlUrsus;
      if (f & CF_FACTION_KJERAG) globalCtrlDelta -= 0.05 * ctrlKjerag;
      if (f & CF_FACTION_ALTER) globalCtrlDelta -= 0.05 * ctrlAlter;
      if (f & CF_FACTION_RAINBOW) globalCtrlDelta -= 0.05 * ctrlRainbow;
      if (f & CF_FACTION_LEE) globalCtrlDelta -= 0.05 * ctrlLee;
      if (f & CF_LEE_AAK && hasAakInCtrl) globalCtrlDelta -= 0.25;
      if (f & CF_AAK_PENALTY) globalCtrlDelta += 1.5;
    }

    const controlBaseReduction = CONTROL_DRAIN_REDUCTION_PER_OP * ctrlLen;
    const ctrlBaseDrain = CONTROL_BASE_DRAIN - controlBaseReduction;
    let perceptionFromCtrl = 0;
    let wpFromCtrl = 0;

    for (let i = 0; i < 5; i += 1) {
      const id = slots[base + OFF_CONTROL + i] ?? -1;
      if (id < 0) continue;
      const f = fc.ctrlFlags[id] ?? 0;
      const f2 = fc.ctrlFlags2[id] ?? 0;
      let pDelta = fc.ctrlPersonalDrain[id] ?? 0;
      if (f & CF_SAKIKO_COST && passion >= 40) pDelta += 0.05;
      if (f & CF_MUTSUMI_PASSION) pDelta += Math.floor(passion / 8) * 0.01;
      if (f2 & CF2_GLADIIA_DRAIN) {
        pDelta += 0.5 * abyssalWorkCount - 1.0 * abyssalDormBuffCount;
      }
      if (hasLingReset && (tagMask[id] ?? 0) & TAG_SUI) pDelta = 0;
      if (f & CF_MUTSUMI_RESET && hasSakikoInCtrl) pDelta = 0;

      let extra = 0;
      if (hasElaPenalty && id !== fc.idxEla) extra += 0.25;
      if (
        hasCivilightInCtrl &&
        hasAmiyaInCtrl &&
        (id === fc.idxCivilight || id === fc.idxAmiya)
      ) {
        extra -= 0.1;
      }
      if (id === fc.idxSakiko) {
        if (hasUikaInCtrl) extra -= 0.1;
        if (hasNyamuInCtrl) extra += 0.05;
      }
      if (hasLeeFactionBuff && (tagMask[id] ?? 0) & TAG_LEE) {
        extra -= 0.2 * ctrlLee;
      }

      const d = ctrlBaseDrain + globalCtrlDelta + pDelta + extra;
      const clamped = Math.max(d, 0);
      if (clamped > 0) {
        drainOps[drainCount] = id;
        drainRates[drainCount] = clamped;
        drainCount += 1;
      }

      if (f & CF_DUSK) {
        statefulFlags |= SF_DUSK_OR_LING;
        let high = 0;
        if (useRuntime && runtimeOccCount > 0) {
          for (let k = 0; k < runtimeOccCount; k += 1) {
            const m = this.occStartDusk[shiftIdx * 2 + k] ?? MAX_MORALE;
            if (m > 12) {
              high +=
                clamped <= 0
                  ? 1
                  : Math.min(1, (m - 12) / (clamped * shiftHours));
            }
          }
          high /= runtimeOccCount;
        } else {
          high = clamped <= 0 ? 1 : Math.min(1, 12 / (clamped * shiftHours));
        }
        perceptionFromCtrl += 10 * high;
        wpFromCtrl += 15 * (1 - high);
      }
      if (f & CF_LING) {
        statefulFlags |= SF_DUSK_OR_LING;
        let high = 0;
        if (useRuntime && runtimeOccCount > 0) {
          for (let k = 0; k < runtimeOccCount; k += 1) {
            const m = this.occStartLing[shiftIdx * 2 + k] ?? MAX_MORALE;
            if (m > 12) {
              high +=
                clamped <= 0
                  ? 1
                  : Math.min(1, (m - 12) / (clamped * shiftHours));
            }
          }
          high /= runtimeOccCount;
        } else {
          high = clamped <= 0 ? 1 : Math.min(1, 12 / (clamped * shiftHours));
        }
        wpFromCtrl += 15 * high;
        perceptionFromCtrl += 10 * (1 - high);
      }
    }

    if (ctrlCombinedFlags & CF_CHONGYUE_REC) {
      statefulFlags |= SF_WP_DRAIN_COUPLED;
    }

    if (ctrlCombinedFlags & CF_CHONGYUE_WP) {
      wpFromCtrl += Math.min(5, suiWorkCount) * 5;
    }

    const ursusDrink = ctrlCombinedFlags & CF_TACHANKA_DRINK ? ctrlUrsus : 0;
    const felvine =
      (ctrlCombinedFlags & CF_KIRIN_FELVINE ? 8 : 0) +
      (ctrlCombinedFlags & CF_RATHALOS_FELVINE ? ctrlMhCat * 2 : 0);

    // Global trade & manufacture buffs
    let globalTradeBonus = 0;
    if (ctrlCombinedFlags & CF_TRADE_7) globalTradeBonus = 7;
    if (ctrlCombinedFlags & CF_TRADE_7_MH && ctrlMhCat >= 2) {
      if (7 > globalTradeBonus) globalTradeBonus = 7;
    }
    if (ctrlCombinedFlags & CF_MUTSUMI_PASSION) {
      const mBonus = Math.floor(passion / 8);
      if (mBonus > globalTradeBonus) globalTradeBonus = mBonus;
    }

    let globalManuBonus = 0;
    if (ctrlCombinedFlags & CF_PROD_2) globalManuBonus = 2;
    if (ctrlCombinedFlags & CF_PROD_2_ROBOT2 && activePowerRobots >= 2) {
      if (2 > globalManuBonus) globalManuBonus = 2;
    }
    if (ctrlCombinedFlags & CF_PROD_2_MH && ctrlMhCat >= 2) {
      if (2 > globalManuBonus) globalManuBonus = 2;
    }
    if (ctrlCombinedFlags & CF_PROD_3_LGD && ctrlLgd >= 1) {
      if (3 > globalManuBonus) globalManuBonus = 3;
    }
    if (ctrlCombinedFlags & CF_WANG_FLEX) {
      if (plan.tradingCount + 3 >= plan.manufactureCount) {
        if (7 > globalTradeBonus) globalTradeBonus = 7;
      } else if (2 > globalManuBonus) {
        globalManuBonus = 2;
      }
    }

    // Intermediate parameters
    const perception =
      (hireF & HF_WHISPERAIN ? RECRUIT_EXTRA_SLOTS * 10 : 0) +
      (dormFlags & DF_IRIS ? DORM_LEVEL : 0) +
      (dormFlags & DF_CZERNY ? DORM_LEVEL : 0) +
      perceptionFromCtrl +
      (hasRosmontis ? TOTAL_DORM_SLOTS : 0) +
      (hasEbenholz ? TOTAL_DORM_SLOTS : 0);
    const chainOfThought = hasRosmontis ? perception : 0;
    const quietResonance =
      (hasEbenholz ? perception : 0) +
      (hireF & HF_BASSLINE ? RECRUIT_EXTRA_SLOTS * 15 : 0) +
      (dormFlags & DF_VIRTUOSA ? 5 : 0);

    const worldlyPlight =
      wpFromCtrl +
      (hireF & HF_MULBERRY ? RECRUIT_EXTRA_SLOTS * 10 : 0) +
      (hasMrNothing ? TOTAL_DORM_SLOTS : 0);
    const witchcraftCrystal = hasJieyun ? Math.floor(worldlyPlight / 5) : 0;
    const constructionRobots = hasMinimalist ? TOTAL_BASE_FACILITY_LEVEL : 0;
    const monsterCuisine = dormFlags & DF_SENSHI ? DORM_LEVEL : 0;

    // Other-room morale recovery (split between Trading/Manufacture vs Power/Hire/Meeting for Mlynar)
    let otherRoomRecTradeManu = 0;
    let otherRoomRecSingle = 0;
    if (ctrlCombinedFlags2 & CF2_WISADEL_REC) {
      const wRec = hasCivilightInCtrl ? 0.2 : 0.1;
      otherRoomRecTradeManu = wRec;
      otherRoomRecSingle = wRec;
    }
    if (ctrlCombinedFlags2 & CF2_MLYNAR_REC) {
      const baseM = Math.min(0.25, stdCostHelperCount * 0.05);
      if (baseM > otherRoomRecTradeManu) otherRoomRecTradeManu = baseM;
      const singleM = Math.min(0.35, 0.1 + baseM);
      if (singleM > otherRoomRecSingle) otherRoomRecSingle = singleM;
    }
    if (ctrlCombinedFlags & CF_CHONGYUE_REC) {
      const cRec = 0.05 + Math.floor(worldlyPlight / 20) * 0.05;
      if (cRec > otherRoomRecTradeManu) otherRoomRecTradeManu = cRec;
      if (cRec > otherRoomRecSingle) otherRoomRecSingle = cRec;
    }

    const eunectesPowerBonus =
      ctrlCombinedFlags2 & CF2_EUNECTES_POWER && lancetInPower ? 2 : 0;
    const greyyPowerBonus =
      hasGreyyPowerCount && activePowerRobots === 0 ? 1 : 0;
    const effectivePowerPlants = 3 + eunectesPowerBonus + greyyPowerBonus;

    // === 2) Trading Posts ===
    let rawLmdPerHour = 0;
    let rawGoldConsumedPerHour = 0;
    let bestTradeLmdPerDrone = 0;
    let bestTradeGoldPerDrone = 0;

    const gnosisOn = (ctrlCombinedFlags2 & CF2_GNOSIS_TRADE) !== 0;
    const saAlterOn = (ctrlCombinedFlags2 & CF2_SILVERASH_ALTER) !== 0;
    const delphineOn = (ctrlCombinedFlags2 & CF2_DELPHINE_TRADE) !== 0;
    const umiriTradeOn = (ctrlCombinedFlags2 & CF2_UMIRI_TRADE) !== 0;
    const wisadelHoedOn = (ctrlCombinedFlags2 & CF2_WISADEL_HOEDERER) !== 0;

    const rOps = this.roomOps;
    const rEff = this.roomEff;
    const rDrain = this.roomDrain;
    const rActive = this.roomActive;

    for (let r = 0; r < plan.tradingCount; r += 1) {
      let len = 0;
      let glasgowN = 0;
      let lateranoN = 0;
      let kjeragN = 0;
      let siracusaN = 0;
      let hasLapp = false;
      let hasExu = false;
      let hasExuAlter = false;
      let hasTexas = false;
      let hasVigil = false;
      let hasSiege = false;
      let hasPozyDurin = false;
      let hasKirara = false;

      for (let i = 0; i < 3; i += 1) {
        const id = slots[base + OFF_TRADING + r * 3 + i] ?? -1;
        if (id < 0) continue;
        rOps[len++] = id;
        const tm = tagMask[id] ?? 0;
        if (tm & TAG_GLASGOW) glasgowN += 1;
        if (tm & TAG_LATERANO) lateranoN += 1;
        if (tm & TAG_KJERAG) kjeragN += 1;
        if (tm & TAG_SIRACUSA) siracusaN += 1;
        if (id === fc.idxLappland) hasLapp = true;
        if (id === fc.idxExusiai) hasExu = true;
        if (id === fc.idxExusiaiAlter) hasExuAlter = true;
        if (id === fc.idxTexas) hasTexas = true;
        if (id === fc.idxVigil) hasVigil = true;
        if (id === fc.idxSiege) hasSiege = true;
        if ((fc.tradeVarFlags[id] ?? 0) & TVF_POZY_DURIN) hasPozyDurin = true;
        if ((fc.tradeFlags[id] ?? 0) & TF_KIRARA) hasKirara = true;
      }

      let roomGoldLines = goldLines;
      if (hasPozyDurin) roomGoldLines += Math.min(4, durinCount);
      if (hasKirara) roomGoldLines += Math.floor(roomGoldLines / 2) * 2;

      let limitDelta = 0;
      let roomDrainDelta = 0;
      let hasShamare = false;
      let shamareSlot = -1;
      let hasProviso = false;
      let provisoSlot = -1;
      let hasClosure = false;
      let closureSlot = -1;
      let hasPepe = false;
      let pepeSlot = -1;
      let hasUOfficial = false;
      let uOfficialSlot = -1;
      let hasTequila = false;
      let tequilaSlot = -1;
      let alphaCount = 0;
      let betaCount = 0;
      let swireAlterSlot = -1;
      let degenSlot = -1;
      let snowsantSlot = -1;
      let jayeSlot = -1;

      for (let i = 0; i < len; i += 1) {
        const id = rOps[i] ?? -1;
        let eff = fc.tradeFixedEff[id] ?? 0;
        let drainD = fc.tradePersonalDrain[id] ?? 0;
        limitDelta += fc.tradeFixedLimit[id] ?? 0;
        roomDrainDelta += fc.tradeRoomDrain[id] ?? 0;
        alphaCount += fc.tradeHighAlpha[id] ?? 0;
        betaCount += fc.tradeHighBeta[id] ?? 0;

        if (gnosisOn && (tagMask[id] ?? 0) & TAG_KJERAG) {
          eff -= 15;
          limitDelta += 6;
        }
        if (wisadelHoedOn && id === fc.idxHoederer) {
          limitDelta += 2;
        }

        const tf = fc.tradeFlags[id] ?? 0;
        if (tf !== 0) {
          if (tf & TF_WINDCHIMES) {
            roomDrainDelta -= 0.1 + Math.floor(worldlyPlight / 10) * 0.02;
          }
          if (tf & TF_PROVISO) {
            hasProviso = true;
            provisoSlot = i;
          }
          if (tf & TF_CLOSURE) {
            hasClosure = true;
            closureSlot = i;
          }
          if (tf & TF_PEPE) {
            hasPepe = true;
            pepeSlot = i;
          }
          if (tf & TF_UOFFICIAL) {
            hasUOfficial = true;
            uOfficialSlot = i;
          }
          if (tf & TF_TEQUILA) {
            hasTequila = true;
            tequilaSlot = i;
          }
          if (tf & TF_SHAMARE) {
            hasShamare = true;
            shamareSlot = i;
          }
          if (tf & TF_TEXAS_LAPP && hasLapp) {
            eff += 65;
            drainD += 0.3;
          }
          if (tf & TF_TEXAS_EXU && hasExu) drainD -= 0.3;
          if (tf & TF_LAPP_TEXAS && hasTexas) {
            drainD -= 0.1;
            limitDelta += 4;
          }
          if (tf & TF_BELLONE_VIGIL && hasVigil) {
            drainD -= 0.1;
            limitDelta += 2;
          }
          if (tf & TF_LEMUEN) eff += 20 + (hasExu || hasExuAlter ? 25 : 0);
          if (tf & TF_MORGAN) eff += glasgowN * 20 + (hasSiege ? 35 : 0);
          if (tf & TF_VINA) eff += 30 + (glasgowN > 0 ? 10 : 0);
          if (tf & TF_EXU_ALTER) eff += lateranoN * 15;
          if (tf & TF_ORCHID_ALTER) eff += mhHunterInTrading * 20;
          if (tf & TF_UNDERFLOW) {
            eff +=
              30 +
              (fc.idxUlpianus >= 0 && basePres[fc.idxUlpianus] === st ? 10 : 0);
          }
          if (tf & TF_BELLONE_EXT) {
            eff +=
              30 + (fc.idxVigil >= 0 && basePres[fc.idxVigil] === st ? 10 : 0);
          }
          if (tf & TF_HOEDERER) {
            eff +=
              30 +
              (fc.idxInes >= 0 && workPres[fc.idxInes] === st ? 5 : 0) +
              (fc.idxW >= 0 && workPres[fc.idxW] === st ? 5 : 0);
          }
          if (tf & TF_QUARTZ) eff += 30 + productionTypeCount * 2;
          if (tf & TF_TUYE) eff += 5 + Math.floor(roomGoldLines / 2) * 15;
          if (tf & TF_POZY) eff += roomGoldLines * 5;
          if (tf & TF_FIREWHISTLE) eff += Math.max(0, len - 1) * 15;
          if (tf & TF_KICHISEI) eff += Math.max(0, len - 1) * 20;
          if (tf & TF_MANTRA) eff += 25 + Math.min(10, eliteRoomCount) * 2;
          if (tf & TF_TARAXACUM) eff += Math.min(5, suiRoomCount) * 4;
          if (tf & TF_MR_NOTHING) eff += Math.floor(worldlyPlight);
          if (tf & TF_EBENHOLZ) eff += Math.floor(quietResonance / 2);
          if (tf & TF_CHILCHUCK) eff += monsterCuisine;
          if (tf & TF_TERRA_RESEARCH) eff += 5 + felvine * 3;
          if (tf & TF_VARIABLE_ANY) {
            const tvf = fc.tradeVarFlags[id] ?? 0;
            if (tvf & TVF_SWIRE_ALTER) swireAlterSlot = i;
            if (tvf & TVF_DEGEN) degenSlot = i;
            if (tvf & TVF_SNOWSANT) snowsantSlot = i;
            if (tvf & TVF_JAYE) jayeSlot = i;
          }
        }
        rEff[i] = eff;
        rDrain[i] = drainD;
      }

      if (degenSlot >= 0 && limitDelta > 0) {
        rEff[degenSlot] =
          (rEff[degenSlot] ?? 0) +
          Math.min(100, Math.floor(limitDelta / 5) * 25);
      }
      if (jayeSlot >= 0) {
        let otherEff = 0;
        for (let i = 0; i < len; i += 1) {
          if (i !== jayeSlot) otherEff += rEff[i] ?? 0;
        }
        const effLim = Math.max(1, 10 + limitDelta - Math.floor(otherEff / 10));
        rEff[jayeSlot] = (rEff[jayeSlot] ?? 0) + effLim * 4;
        limitDelta = effLim - 10;
      }
      if (swireAlterSlot >= 0 && limitDelta > 0) {
        rEff[swireAlterSlot] = (rEff[swireAlterSlot] ?? 0) + limitDelta * 4;
      }
      if (snowsantSlot >= 0) {
        let otherEff = 0;
        for (let i = 0; i < len; i += 1) {
          if (i !== snowsantSlot) {
            const v = rEff[i] ?? 0;
            if (v > 0) otherEff += v;
          }
        }
        rEff[snowsantSlot] =
          (rEff[snowsantSlot] ?? 0) +
          Math.min(35, Math.floor(otherEff / 5) * 5);
      }

      const baseRoomDrain = ROOM_BASE_DRAIN_BY_COUNT[len] ?? 0.9;
      let activeSum = 0;
      for (let i = 0; i < len; i += 1) {
        const id = rOps[i] ?? -1;
        const d =
          baseRoomDrain -
          controlBaseReduction +
          roomDrainDelta +
          (rDrain[i] ?? 0) -
          otherRoomRecTradeManu;
        const clamped = Math.max(d, 0);
        if (clamped > 0) {
          drainOps[drainCount] = id;
          drainRates[drainCount] = clamped;
          drainCount += 1;
        }
        const af = activeShiftFrac(clamped, shiftHours);
        rActive[i] = af;
        activeSum += af;
      }

      let opsEff = 0;
      if (hasShamare) {
        opsEff = Math.max(0, len - 1) * 45 * (rActive[shamareSlot] ?? 1);
      } else {
        for (let i = 0; i < len; i += 1) {
          opsEff += (rEff[i] ?? 0) * (rActive[i] ?? 1);
        }
      }

      const roomCtrlBonus =
        globalTradeBonus +
        (delphineOn ? glasgowN * 10 : 0) +
        (umiriTradeOn ? siracusaN * 5 : 0) +
        (saAlterOn && kjeragN >= 3 ? 10 : 0);

      const speedMult = Math.max(
        1,
        1 +
          TRADING_STATION_BONUS_PER_OP * activeSum +
          (opsEff + roomCtrlBonus) / 100,
      );

      // Base standard order (avgHours = 3.39, avgBars = 2.9, avgLmd = 1450)
      const baseOrdPerH = speedMult / 3.39;
      const baseLmdH = baseOrdPerH * 1450;
      const baseGoldH = baseOrdPerH * 2.9;
      const baseOrdPerD = DRONE_TIME_REDUCTION_HOURS / 3.39;
      const baseLmdD = baseOrdPerD * 1450;
      const baseGoldD = baseOrdPerD * 2.9;

      let lmdH = 0;
      let goldH = 0;
      let lmdD = 0;
      let goldD = 0;

      if (hasPepe) {
        const f = rActive[pepeSlot] ?? 0;
        lmdH = f * (1000 / 4.5) + (1 - f) * baseLmdH;
        goldH = (1 - f) * baseGoldH;
        lmdD =
          f * (1000 * (DRONE_TIME_REDUCTION_HOURS / 4.5)) + (1 - f) * baseLmdD;
        goldD = (1 - f) * baseGoldD;
      } else if (hasClosure) {
        const f = rActive[closureSlot] ?? 0;
        const oH = speedMult / 2.4;
        const oD = DRONE_TIME_REDUCTION_HOURS / 2.4;
        lmdH = f * (oH * 1200) + (1 - f) * baseLmdH;
        goldH = f * (oH * 2) + (1 - f) * baseGoldH;
        lmdD = f * (oD * 1200) + (1 - f) * baseLmdD;
        goldD = f * (oD * 2) + (1 - f) * baseGoldD;
      } else if (hasUOfficial) {
        const f = rActive[uOfficialSlot] ?? 0;
        const oH = speedMult / 2.4;
        const oD = DRONE_TIME_REDUCTION_HOURS / 2.4;
        lmdH = f * (oH * 1000) + (1 - f) * baseLmdH;
        goldH = f * (oH * 2) + (1 - f) * baseGoldH;
        lmdD = f * (oD * 1000) + (1 - f) * baseLmdD;
        goldD = f * (oD * 2) + (1 - f) * baseGoldD;
      } else {
        let w0: number = BASE_WEIGHT_0;
        let w1: number = BASE_WEIGHT_1;
        let w2: number = BASE_WEIGHT_2;
        if (betaCount >= 2) {
          w0 = 0.1;
          w1 = 0.27;
          w2 = 0.63;
        } else if (betaCount >= 1 && alphaCount >= 1) {
          w0 = 0.12;
          w1 = 0.3;
          w2 = 0.58;
        } else if (betaCount >= 1) {
          w0 = 0.18;
          w1 = 0.39;
          w2 = 0.43;
        } else if (alphaCount >= 2) {
          w0 = 0.16;
          w1 = 0.36;
          w2 = 0.48;
        } else if (alphaCount >= 1) {
          w0 = 0.22;
          w1 = 0.43;
          w2 = 0.35;
        }

        const avgH = w0 * ORD0_H + w1 * ORD1_H + w2 * ORD2_H;
        const oH = speedMult / avgH;
        const oD = DRONE_TIME_REDUCTION_HOURS / avgH;

        const pF = hasProviso ? (rActive[provisoSlot] ?? 0) : 0;
        const tF = hasTequila ? (rActive[tequilaSlot] ?? 0) : 0;

        // Exact closed-form piecewise integration over [0, 1] without allocating arrays!
        const minF = Math.min(pF, tF);
        const maxF = Math.max(pF, tF);
        // Segment 1: [0, minF] -> both active if hasProviso & hasTequila
        // Segment 2: [minF, maxF] -> only the longer-lasting one active
        // Segment 3: [maxF, 1] -> neither active
        const addSeg = (dt: number, pOn: boolean, tOn: boolean) => {
          if (dt <= 1e-9) return;
          const b0 = pOn ? 4 : 2;
          const b1 = pOn ? 5 : 3;
          const b2 = 4;
          const l0 = b0 * 500;
          const l1 = b1 * 500;
          const l2 = tOn ? 2500 : 2000;
          const avgBars = w0 * b0 + w1 * b1 + w2 * b2;
          const avgLmd = w0 * l0 + w1 * l1 + w2 * l2;
          lmdH += dt * oH * avgLmd;
          goldH += dt * oH * avgBars;
          lmdD += dt * oD * avgLmd;
          goldD += dt * oD * avgBars;
        };
        addSeg(minF, hasProviso, hasTequila);
        addSeg(maxF - minF, hasProviso && pF > tF, hasTequila && tF > pF);
        addSeg(1 - maxF, false, false);
      }

      rawLmdPerHour += lmdH;
      rawGoldConsumedPerHour += goldH;
      if (lmdD > bestTradeLmdPerDrone) {
        bestTradeLmdPerDrone = lmdD;
        bestTradeGoldPerDrone = goldD;
      }
    }

    // === 3) Factories ===
    let rawGoldProducedPerHour = 0;
    let rawExpPerHour = 0;
    let bestGoldPerDrone = 0;
    let bestExpPerDrone = 0;

    const bswManuOn = (ctrlCombinedFlags2 & CF2_BSW_MANU) !== 0;
    const pinusManuOn = (ctrlCombinedFlags2 & CF2_PINUS_MANU) !== 0;
    const knightManuOn = (ctrlCombinedFlags2 & CF2_KNIGHT_MANU) !== 0;
    const gladiiaBuffOn = (ctrlCombinedFlags2 & CF2_GLADIIA_BUFF) !== 0;
    const sakikoGoldBonus =
      ctrlCombinedFlags2 & CF2_SAKIKO_GOLD ? 1 + Math.floor(passion / 20) : 0;
    const justiceInPower =
      fc.idxJusticeKnight >= 0 && powerPres[fc.idxJusticeKnight] === st;
    const gummyInTrade = fc.idxGummy >= 0 && tradePres[fc.idxGummy] === st;

    const rAutoEff = this.roomAutoEff;
    const rCap = this.roomCap;
    const goldDroneOut = DRONE_TIME_REDUCTION_HOURS / GOLD_BAR_BASE_HOURS;
    const expDroneOut =
      (DRONE_TIME_REDUCTION_HOURS / BATTLE_RECORD_BASE_HOURS) *
      BATTLE_RECORD_EXP_VALUE;

    for (let r = 0; r < plan.manufactureCount; r += 1) {
      const isGold = (plan.manuItems[shiftIdx * MAX_MANU_ROOMS + r] ?? 0) === 1;
      let len = 0;
      let combinedMF = 0;
      let _combinedMF2 = 0;
      let hasWarmy = false;
      let hasTragodia = false;
      let hasWildMane = false;
      let a1Count = 0;
      let bswInRoom = 0;
      let pinusInRoom = 0;
      let knightInRoom = 0;
      let abyssalInRoom = 0;

      for (let i = 0; i < 3; i += 1) {
        const id = slots[base + OFF_MANU + r * 3 + i] ?? -1;
        if (id < 0) continue;
        rOps[len++] = id;
        combinedMF |= fc.manuFlags[id] ?? 0;
        _combinedMF2 |= fc.manuFlags2[id] ?? 0;
        if (id === fc.idxWarmy) hasWarmy = true;
        if (id === fc.idxTragodia) hasTragodia = true;
        if (id === fc.idxWildMane) hasWildMane = true;
        const tm = tagMask[id] ?? 0;
        if (tm & TAG_A1) a1Count += 1;
        if (tm & TAG_BSW) bswInRoom += 1;
        if (tm & TAG_PINUS) pinusInRoom += 1;
        if (tm & TAG_KNIGHT) knightInRoom += 1;
        if (tm & TAG_ABYSSAL) abyssalInRoom += 1;
      }

      const hasHighmore = (combinedMF & MF_HIGHMORE) !== 0;
      let stdCnt = 0;
      let rhineCnt = 0;
      let metalCnt = 0;
      for (let i = 0; i < len; i += 1) {
        const fam = fc.manuFamMask[rOps[i] ?? 0] ?? 0;
        if (fam & FAM_STD) stdCnt += 1;
        else if (hasHighmore && fam & (FAM_RHINE | FAM_PINUS)) stdCnt += 1;
        if (!hasHighmore && fam & FAM_RHINE) rhineCnt += 1;
        if (fam & FAM_METAL) metalCnt += 1;
      }

      const hasAutoReset = (combinedMF & MF_AUTO_RESET) !== 0;
      const hasWaaiFuReset = (combinedMF & MF_WAAIFU_RESET) !== 0;
      const hasShuDrain = (combinedMF & MF_SHU_DRAIN) !== 0;

      let vermeilSlot = -1;
      let bubbleSlot = -1;
      let waaiFuSlot = -1;

      for (let i = 0; i < len; i += 1) {
        const id = rOps[i] ?? -1;
        let eff =
          (fc.manuFixedAllEff[id] ?? 0) +
          (isGold
            ? (fc.manuFixedGoldEff[id] ?? 0)
            : (fc.manuFixedExpEff[id] ?? 0));
        let autoEff = 0;
        let cap =
          (fc.manuFixedAllCap[id] ?? 0) +
          (isGold ? 0 : (fc.manuFixedExpCap[id] ?? 0));
        let drainD = fc.manuPersonalDrain[id] ?? 0;

        const mf = fc.manuFlags[id] ?? 0;
        const mf2 = fc.manuFlags2[id] ?? 0;

        if (mf !== 0) {
          if (mf & MF_LETO && !isGold && gummyInTrade) eff += 35;
          if (mf & MF_ZIMA_ALTER && !isGold) {
            let otherUrsus = false;
            for (let j = 0; j < len; j += 1) {
              if (j !== i && (tagMask[rOps[j] ?? 0] ?? 0) & TAG_URSUS_STUDENT) {
                otherUrsus = true;
                break;
              }
            }
            eff += 30 + (otherUrsus ? 10 : 0);
          }
          if (mf & MF_ALMOND) {
            const c = Math.min(3, bswCount);
            if (isGold) eff += c * 2;
            drainD -= c * 0.15;
          }
          if (mf & MF_NASTI && isGold) eff += Math.min(5, rhineCount) * 3;
          if (mf & MF_TOTTER) {
            statefulFlags |= SF_TOTTER;
            const estDrain = Math.max(
              0.1,
              0.9 - controlBaseReduction - otherRoomRecTradeManu,
            );
            const steps = Math.max(1, Math.round(shiftHours));
            if (useRuntime && runtimeOccCount > 0) {
              let total = 0;
              for (let k = 0; k < runtimeOccCount; k += 1) {
                const m = this.occStartTotter[shiftIdx * 2 + k] ?? MAX_MORALE;
                const initLost = Math.max(0, MAX_MORALE - m);
                let sum = 0;
                for (let h = 0; h < steps; h += 1) {
                  const lost = initLost + (h + 0.5) * estDrain;
                  let sEff = 30 - Math.floor(lost / 4) * 5;
                  if (lost > 12) sEff += 10;
                  sum += sEff;
                }
                total += sum / steps;
              }
              eff += total / runtimeOccCount;
            } else {
              let sum = 0;
              for (let h = 0; h < steps; h += 1) {
                const lost = (h + 0.5) * estDrain;
                let sEff = 30 - Math.floor(lost / 4) * 5;
                if (lost > 12) sEff += 10;
                sum += sEff;
              }
              eff += sum / steps;
            }
          }
          if (mf & MF_ROSMONTIS) eff += Math.floor(chainOfThought);
          if (mf & MF_MINIMALIST) eff += Math.floor(constructionRobots / 8) * 5;
          if (mf & MF_JIEYUN) eff += witchcraftCrystal * 2;
          if (mf & MF_SHU_WP) eff += Math.floor(worldlyPlight / 3);
          if (mf & MF_MARCILLE) eff += monsterCuisine;
          if (mf & MF_FUZE) cap += ursusDrink * 2;
          if (mf & MF_TERRA_RESEARCH) eff += 5 + felvine;
          if (mf & MF_ALANNA_WARMY && isGold && hasWarmy) eff += 15;
          if (mf & MF_CHRISTINE_TRAG && !isGold && hasTragodia) eff += 30;
          if (mf & MF_FANG_ALTER) eff += a1Count * 10;
          if (mf & MF_MIZUKI) eff += stdCnt * 5;
          if (mf & MF_DOROTHY) eff += rhineCnt * 5;
          if (mf & MF_BRYOPHYTA && isGold) eff += metalCnt * 5;
          if (mf & MF_ASTGENNE_ALTER) cap += rhineCnt * 5;
          if (mf & MF_ALANNA_ROBOT && isGold) eff += activePowerRobots * 10;
          if (mf & MF_AUTO_POW_5) autoEff += effectivePowerPlants * 5;
          if (mf & MF_AUTO_POW_10) autoEff += effectivePowerPlants * 10;
          if (mf & MF_AUTO_POW_15) autoEff += effectivePowerPlants * 15;
          if (mf & MF_SNEGUROCHKA) {
            autoEff += len * 10;
            cap += len * 5;
          }
          if (mf & MF_PURESTREAM && isGold) {
            autoEff += plan.tradingCount * 20;
          }
          if (mf & MF_THORNS_ALTER && isGold) {
            autoEff += plan.tradingCount * 3;
          }
          if (mf & MF_VERMEIL) vermeilSlot = i;
          if (mf & MF_BUBBLE) bubbleSlot = i;
        }
        if (mf2 & MF2_WAAIFU) waaiFuSlot = i;
        if (mf2 & MF2_CLICK_EXP_DRAIN && !isGold) drainD -= 0.25;
        if (
          mf2 &
          (MF2_RAMP_FANG_CEOBE | MF2_RAMP_KROOS_SCENE | MF2_RAMP_AROMA)
        ) {
          statefulFlags |= SF_MANU_RAMP;
          if (useRuntime) {
            const cont = isGold
              ? this.contGoldStamp[id] === contSt
              : this.contExpStamp[id] === contSt;
            if (cont) {
              if (mf2 & MF2_RAMP_FANG_CEOBE) eff += fc.rampDeltaFangCeobe;
              if (mf2 & MF2_RAMP_KROOS_SCENE) eff += fc.rampDeltaKroosScene;
              if (mf2 & MF2_RAMP_AROMA) eff += fc.rampDeltaAroma;
            }
          }
        }

        rEff[i] = eff;
        rAutoEff[i] = autoEff;
        rCap[i] = cap;
        rDrain[i] = drainD;
      }

      const gladiiaAbyssalActive =
        gladiiaBuffOn && abyssalInRoom > 0 && !hasAutoReset;

      if (!hasAutoReset) {
        if (bubbleSlot >= 0) {
          let bonus = 0;
          for (let i = 0; i < len; i += 1) {
            const c = rCap[i] ?? 0;
            if (c > 0) bonus += c > 16 ? c * 3 : c;
          }
          rEff[bubbleSlot] = (rEff[bubbleSlot] ?? 0) + bonus;
        } else if (vermeilSlot >= 0) {
          let totalCap = 0;
          for (let i = 0; i < len; i += 1) totalCap += rCap[i] ?? 0;
          if (totalCap > 0) {
            rEff[vermeilSlot] = (rEff[vermeilSlot] ?? 0) + totalCap * 2;
          }
        }
        if (waaiFuSlot >= 0 && !gladiiaAbyssalActive) {
          let otherEff = 0;
          for (let i = 0; i < len; i += 1) {
            if (i !== waaiFuSlot) {
              const v = rEff[i] ?? 0;
              if (v > 0) otherEff += v;
            }
          }
          rEff[waaiFuSlot] =
            (rEff[waaiFuSlot] ?? 0) +
            Math.min(40, Math.floor(otherEff / 5) * 5);
        }
        if (gladiiaAbyssalActive) {
          const perOpAbyssal =
            Math.min(90, abyssalInRoom * abyssalManuCount * 10) / abyssalInRoom;
          for (let i = 0; i < len; i += 1) {
            if ((tagMask[rOps[i] ?? 0] ?? 0) & TAG_ABYSSAL) {
              rEff[i] = (rEff[i] ?? 0) + perOpAbyssal;
            }
          }
        }
      }

      const baseRoomDrain = ROOM_BASE_DRAIN_BY_COUNT[len] ?? 0.9;
      const roomDrainDelta = hasShuDrain ? -0.1 : 0;
      let activeSum = 0;
      let opsEff = 0;

      for (let i = 0; i < len; i += 1) {
        const id = rOps[i] ?? -1;
        const selfMod = hasWaaiFuReset ? 0 : (rDrain[i] ?? 0);
        const d =
          baseRoomDrain -
          controlBaseReduction +
          roomDrainDelta +
          selfMod -
          otherRoomRecTradeManu;
        const clamped = Math.max(d, 0);
        if (clamped > 0) {
          drainOps[drainCount] = id;
          drainRates[drainCount] = clamped;
          drainCount += 1;
        }
        const af = activeShiftFrac(clamped, shiftHours);
        activeSum += af;
        const eff = hasAutoReset
          ? (rAutoEff[i] ?? 0)
          : (rEff[i] ?? 0) + (rAutoEff[i] ?? 0);
        opsEff += eff * af;
      }

      let extBonus = globalManuBonus + (isGold ? sakikoGoldBonus : 0);
      if (!hasAutoReset) {
        if (bswManuOn) extBonus += bswInRoom * 5;
        if (knightManuOn) extBonus += knightInRoom * 7;
        if (pinusManuOn) extBonus += pinusInRoom * (isGold ? -10 : 10);
        if (justiceInPower && hasWildMane) extBonus += 5;
      }

      const speedMult = Math.max(
        1,
        1 +
          MANUFACTURE_STATION_BONUS_PER_OP * activeSum +
          (opsEff + extBonus) / 100,
      );

      if (isGold) {
        rawGoldProducedPerHour += speedMult / GOLD_BAR_BASE_HOURS;
        bestGoldPerDrone = goldDroneOut;
      } else {
        rawExpPerHour +=
          (speedMult / BATTLE_RECORD_BASE_HOURS) * BATTLE_RECORD_EXP_VALUE;
        bestExpPerDrone = expDroneOut;
      }
    }

    // === 4) Power Plants ===
    const kaltsitInCtrl = fc.idxKaltsit >= 0 && ctrlPres[fc.idxKaltsit] === st;
    const logosInTrain = fc.idxLogos >= 0 && trainPres[fc.idxLogos] === st;
    let totalPowerBonusFrac = 0;

    for (let p = 0; p < 3; p += 1) {
      const id = slots[base + OFF_POWER + p] ?? -1;
      if (id < 0) continue;
      if (id === fc.idxLancet2 && lancetZero) continue;

      let bonusPct = fc.powerFixedBonus[id] ?? 0;
      const pf = fc.powerFlags[id] ?? 0;
      if (pf !== 0) {
        if (pf & PF_MUELSYSE) {
          const otherRhine = Math.max(
            0,
            rhineCount - ((tagMask[id] ?? 0) & TAG_RHINE ? 1 : 0),
          );
          bonusPct += 10 + Math.min(5, otherRhine) * 3;
        }
        if (pf & PF_FRISTON && kaltsitInCtrl) bonusPct += 5;
        if (pf & PF_PHONOR && logosInTrain) bonusPct += 5;
        if (pf & PF_CONFESS) {
          for (let j = 0; j < 3; j += 1) {
            if (j === p) continue;
            const oid = slots[base + OFF_POWER + j] ?? -1;
            if (oid >= 0 && (tagMask[oid] ?? 0) & TAG_LATERANO) {
              bonusPct += 5;
              break;
            }
          }
        }
        if (pf & PF_SPURIA_RAMP) {
          statefulFlags |= SF_POWER_RAMP;
          if (useRuntime && this.contPowerStamp[id] === contSt) {
            bonusPct += fc.rampDeltaSpuria;
          }
        }
        if (pf & PF_GALLUS) {
          for (let j = 0; j < 3; j += 1) {
            if (j === p) continue;
            const oid = slots[base + OFF_POWER + j] ?? -1;
            if (
              oid >= 0 &&
              (tagMask[oid] ?? 0) & TAG_ROBOT &&
              !(oid === fc.idxLancet2 && lancetZero)
            ) {
              bonusPct += 5;
              break;
            }
          }
        }
      }

      const d =
        POWER_BASE_DRAIN -
        controlBaseReduction +
        (fc.powerDrainDelta[id] ?? 0) -
        otherRoomRecSingle;
      const clamped = Math.max(d, 0);
      if (clamped > 0) {
        drainOps[drainCount] = id;
        drainRates[drainCount] = clamped;
        drainCount += 1;
      }
      const af = activeShiftFrac(clamped, shiftHours);
      totalPowerBonusFrac += (POWER_STATION_BONUS_PER_OP + bonusPct / 100) * af;
    }

    // === 5) Hire & Meeting morale drains ===
    if (hireId >= 0) {
      const d =
        HIRE_BASE_DRAIN -
        controlBaseReduction +
        (fc.hireDrainDelta[hireId] ?? 0) -
        otherRoomRecSingle;
      const clamped = Math.max(d, 0);
      if (clamped > 0) {
        drainOps[drainCount] = hireId;
        drainRates[drainCount] = clamped;
        drainCount += 1;
      }
    }
    for (let i = 0; i < 2; i += 1) {
      const id = slots[base + OFF_MEETING + i] ?? -1;
      if (id < 0) continue;
      const d = MEETING_BASE_DRAIN - controlBaseReduction - otherRoomRecSingle;
      const clamped = Math.max(d, 0);
      if (clamped > 0) {
        drainOps[drainCount] = id;
        drainRates[drainCount] = clamped;
        drainCount += 1;
      }
    }

    out.rawLmdPerHour = rawLmdPerHour;
    out.rawGoldConsumedPerHour = rawGoldConsumedPerHour;
    out.rawGoldProducedPerHour = rawGoldProducedPerHour;
    out.rawExpPerHour = rawExpPerHour;
    out.dronesPerHour = BASE_DRONES_PER_HOUR * (1 + totalPowerBonusFrac);
    out.bestTradeLmdPerDrone = bestTradeLmdPerDrone;
    out.bestTradeGoldPerDrone = bestTradeGoldPerDrone;
    out.bestGoldPerDrone = bestGoldPerDrone;
    out.bestExpPerDrone = bestExpPerDrone;
    out.globalDormRecoveryBonus =
      ctrlCombinedFlags2 & CF2_DORM_REC_005 ? 0.05 : 0;
    out.dormBuffSlotsUsed = dormBuffCount;
    out.duplicatePenalty = dupPenalty;
    out.statefulFlags = statefulFlags;
    out.drainCount = drainCount;
    out.busyCount = busyCount;
  }

  /**
   * Evaluate full plan (recomputing only shifts marked in `dirtyMask`, e.g. 0b111 for all,
   * or `1 << s` when only shift `s` was mutated!). Saves backups for `rollback()`.
   */
  evaluate(
    plan: FastPlan,
    useFiammetta: boolean,
    dirtyMask = 0b111,
    saveBackup = false,
  ): FastEvalResult {
    const shiftCount = plan.shiftCount;
    if (saveBackup) {
      this.backupMask = dirtyMask;
      for (let s = 0; s < shiftCount; s += 1) {
        if (dirtyMask & (1 << s)) {
          const dst = this.shiftBackup[s];
          const src = this.shiftCache[s];
          if (dst && src) copyShiftSummary(dst, src);
        }
      }
    }

    for (let s = 0; s < shiftCount; s += 1) {
      if (dirtyMask & (1 << s)) {
        const target = this.shiftCache[s];
        if (target) this.evaluateShiftInto(plan, s, target);
      }
    }

    return this.aggregateAndCheckMorale(plan, useFiammetta);
  }

  /** Restore shiftCache after rejecting a tentative mutation */
  rollback(shiftCount: 2 | 3): void {
    const mask = this.backupMask;
    for (let s = 0; s < shiftCount; s += 1) {
      if (mask & (1 << s)) {
        const dst = this.shiftCache[s];
        const src = this.shiftBackup[s];
        if (dst && src) copyShiftSummary(dst, src);
      }
    }
    this.backupMask = 0;
  }

  private nextContStamp(): number {
    this.contStamp += 1;
    if (this.contStamp >= 0x70000000) {
      this.contStamp = 1;
      this.contGoldStamp.fill(0);
      this.contExpStamp.fill(0);
      this.contPowerStamp.fill(0);
    }
    return this.contStamp;
  }

  private runMoraleCycle(
    plan: FastPlan,
    summaries: readonly FastShiftSummary[],
    useFiammetta: boolean,
    recordRuntime: boolean,
  ): { totalDeficit: number; dupPenalty: number; fiamSwappedSteady: boolean } {
    const fc = this.fc;
    const n = this.n;
    const shiftCount = plan.shiftCount;
    const shiftHours = fc.shiftHours;

    this.moraleStamp += 1;
    if (this.moraleStamp >= 0x70000000) {
      this.moraleStamp = 1;
      this.trackedMark.fill(0);
      this.busyMatrix.fill(0);
      this.failedMark.fill(0);
    }
    const ms = this.moraleStamp;
    const trackedMark = this.trackedMark;
    const trackedList = this.trackedList;
    const drainMatrix = this.drainMatrix;
    const busyMatrix = this.busyMatrix;
    const workedCnt = this.workedShiftCount;
    const cycleStart = this.cycleStartMorale;
    const failedMark = this.failedMark;
    let trackedCount = 0;
    let dupPenalty = 0;

    for (let s = 0; s < shiftCount; s += 1) {
      const sh = summaries[s];
      if (!sh) continue;
      dupPenalty += sh.duplicatePenalty;
      const rowOff = s * n;
      const bOps = sh.busyOps;
      const bCnt = sh.busyCount;
      for (let i = 0; i < bCnt; i += 1) {
        const id = bOps[i] ?? 0;
        busyMatrix[rowOff + id] = ms;
      }
      const dOps = sh.drainOps;
      const dRates = sh.drainRates;
      const dCnt = sh.drainCount;
      for (let i = 0; i < dCnt; i += 1) {
        const id = dOps[i] ?? 0;
        if (trackedMark[id] !== ms) {
          trackedMark[id] = ms;
          trackedList[trackedCount++] = id;
          drainMatrix[id] = 0;
          drainMatrix[n + id] = 0;
          if (shiftCount === 3) drainMatrix[2 * n + id] = 0;
          workedCnt[id] = 0;
          this.morale[id] = MAX_MORALE;
        }
        const rate = dRates[i] ?? 0;
        const prevRate = drainMatrix[rowOff + id] ?? 0;
        if (prevRate <= 0 && rate > 0) {
          workedCnt[id] = (workedCnt[id] ?? 0) + 1;
        }
        drainMatrix[rowOff + id] = rate;
      }
    }

    const fiamIdx = fc.idxFiammetta;
    const fiamTarget = plan.fiammettaTargetIdx;
    let fiamBusyAnywhere = false;
    if (fiamIdx >= 0) {
      for (let s = 0; s < shiftCount; s += 1) {
        if (busyMatrix[s * n + fiamIdx] === ms) {
          fiamBusyAnywhere = true;
          break;
        }
      }
    }
    const fiammettaCanSwap =
      useFiammetta &&
      fiamIdx >= 0 &&
      fiamTarget >= 0 &&
      trackedMark[fiamTarget] === ms &&
      !fiamBusyAnywhere;

    let fiamMorale = MAX_MORALE;
    let fiamSwappedSteady = false;

    const cycleSlots =
      plan.schedule === 'daily2' ? (shiftCount === 3 ? 6 : 2) : shiftCount;
    const totalSlots = cycleSlots * 2;
    let totalDeficit = dupPenalty;

    if (recordRuntime) {
      this.occCount[0] = 0;
      this.occCount[1] = 0;
      this.occCount[2] = 0;
      this.fiamSwappedShift[0] = 0;
      this.fiamSwappedShift[1] = 0;
      this.fiamSwappedShift[2] = 0;
    }

    const morale = this.morale;
    const candIds = this.candIds;
    const candUrg = this.candUrgency;
    const candMiss = this.candMissing;
    const dormSelf = fc.dormSelfBonus;
    const dormAll = fc.dormAllBonus;
    const idxDusk = fc.idxDusk;
    const idxLing = fc.idxLing;
    const idxTotter = fc.idxTotter;

    for (let slot = 0; slot < totalSlots; slot += 1) {
      if (slot === cycleSlots) {
        for (let i = 0; i < trackedCount; i += 1) {
          const id = trackedList[i] ?? 0;
          cycleStart[id] = morale[id] ?? MAX_MORALE;
        }
      }
      const sIdx = slot % shiftCount;
      const sh = summaries[sIdx];
      if (!sh) continue;
      const rowOff = sIdx * n;
      const inSteady = slot >= cycleSlots;

      let fiamNeedsRec = false;
      if (fiammettaCanSwap) {
        const tDrain = drainMatrix[rowOff + fiamTarget] ?? 0;
        const tMor = morale[fiamTarget] ?? MAX_MORALE;
        if (
          tDrain > 0 &&
          tMor < MAX_MORALE - 0.01 &&
          fiamMorale >= MAX_MORALE - 0.01
        ) {
          morale[fiamTarget] = MAX_MORALE;
          fiamMorale = tMor;
          fiamNeedsRec = true;
          if (inSteady) {
            fiamSwappedSteady = true;
            if (recordRuntime) this.fiamSwappedShift[sIdx] = 1;
          }
        }
      }

      if (recordRuntime && inSteady) {
        const occ = this.occCount[sIdx] ?? 0;
        this.occCount[sIdx] = occ + 1;
        const oIdx = sIdx * 2 + occ;
        this.occStartDusk[oIdx] =
          idxDusk >= 0 && (drainMatrix[rowOff + idxDusk] ?? 0) > 0
            ? (morale[idxDusk] ?? MAX_MORALE)
            : MAX_MORALE;
        this.occStartLing[oIdx] =
          idxLing >= 0 && (drainMatrix[rowOff + idxLing] ?? 0) > 0
            ? (morale[idxLing] ?? MAX_MORALE)
            : MAX_MORALE;
        this.occStartTotter[oIdx] =
          idxTotter >= 0 && (drainMatrix[rowOff + idxTotter] ?? 0) > 0
            ? (morale[idxTotter] ?? MAX_MORALE)
            : MAX_MORALE;
      }

      // Check & drain working operators
      for (let i = 0; i < trackedCount; i += 1) {
        const id = trackedList[i] ?? 0;
        const drain = drainMatrix[rowOff + id] ?? 0;
        if (drain <= 0) continue;
        const cur = morale[id] ?? MAX_MORALE;
        const projEnd = cur - drain * shiftHours;
        if (inSteady && projEnd < -0.05) {
          totalDeficit += -projEnd;
          failedMark[id] = ms;
        }
        morale[id] = Math.max(projEnd, 0);
      }

      // Dormitory recovery for operators stationed in dormBuffs (matches simulator.ts)
      const dormBase = sIdx * SHIFT_STRIDE + OFF_DORM;
      for (let d = 0; d < 4; d += 1) {
        const id = plan.slots[dormBase + d] ?? -1;
        if (id < 0 || trackedMark[id] !== ms) continue;
        const cur = morale[id] ?? MAX_MORALE;
        if (cur >= MAX_MORALE - 0.01) continue;
        const rate =
          DORM_BASE_RECOVERY_PER_HOUR +
          sh.globalDormRecoveryBonus +
          (dormSelf[id] ?? 0);
        morale[id] = Math.min(MAX_MORALE, cur + rate * shiftHours);
      }

      // Dormitory recovery rounds
      const isDay = plan.schedule === 'daily1' || (slot & 1) === 0;
      const roundCount = plan.schedule === 'daily1' ? 2 : isDay ? 2 : 1;
      const r0Hours = plan.schedule === 'daily1' ? 6 : isDay ? 6 : 12;
      const r1Hours = plan.schedule === 'daily1' ? 18 : 6;
      const baseDormSlots = Math.max(
        0,
        TOTAL_DORM_SLOTS - sh.dormBuffSlotsUsed,
      );

      for (let r = 0; r < roundCount; r += 1) {
        const roundHours = r === 0 ? r0Hours : r1Hours;
        let slotsLeft = baseDormSlots;

        if (
          fiammettaCanSwap &&
          (fiamNeedsRec || fiamMorale < MAX_MORALE - 0.01) &&
          slotsLeft > 0
        ) {
          fiamMorale = Math.min(
            MAX_MORALE,
            fiamMorale + FIAMMETTA_RECOVERY_PER_HOUR * roundHours,
          );
          slotsLeft -= 1;
          fiamNeedsRec = false;
        }

        // Gather tired resting candidates
        let candCount = 0;
        for (let i = 0; i < trackedCount; i += 1) {
          const id = trackedList[i] ?? 0;
          if (busyMatrix[rowOff + id] === ms) continue;
          const cur = morale[id] ?? MAX_MORALE;
          const miss = MAX_MORALE - cur;
          if (miss <= 0.01) continue;

          // Compute urgency (slots until next work: 1..shiftCount+1) and upcoming consecutive block drain
          let urg = shiftCount + 1;
          for (let off = 1; off <= shiftCount; off += 1) {
            const ns = (slot + off) % shiftCount;
            if ((drainMatrix[ns * n + id] ?? 0) > 0) {
              urg = off;
              break;
            }
          }
          let nextBlockDrain = 0;
          if (urg <= shiftCount) {
            for (let k = 0; k < shiftCount; k += 1) {
              const ws = (slot + urg + k) % shiftCount;
              const d = drainMatrix[ws * n + id] ?? 0;
              if (d <= 0) break;
              nextBlockDrain += d * shiftHours;
            }
          }
          const mustRec = cur < nextBlockDrain + 0.05 ? 1 : 0;
          const prio = (urg << 1) | (1 - mustRec);

          // Deterministic insertion sort by (prio asc, miss desc [eps 1e-6], dormAll desc [eps 1e-6], id asc)
          const dAll = dormAll[id] ?? 0;
          let pos = candCount;
          while (pos > 0) {
            const prevId = candIds[pos - 1] ?? 0;
            const prevP = candUrg[pos - 1] ?? 0;
            const prevM = candMiss[pos - 1] ?? 0;
            let prevBefore = false;
            if (prevP < prio) {
              prevBefore = true;
            } else if (prevP === prio) {
              const mDiff = prevM - miss;
              if (mDiff > 1e-6) {
                prevBefore = true;
              } else if (mDiff >= -1e-6) {
                const prevD = dormAll[prevId] ?? 0;
                const dDiff = prevD - dAll;
                if (dDiff > 1e-6 || (dDiff >= -1e-6 && prevId < id)) {
                  prevBefore = true;
                }
              }
            }
            if (prevBefore) break;
            candIds[pos] = prevId;
            candUrg[pos] = prevP;
            candMiss[pos] = prevM;
            pos -= 1;
          }
          candIds[pos] = id;
          candUrg[pos] = prio;
          candMiss[pos] = miss;
          candCount += 1;
        }

        const take = Math.min(candCount, slotsLeft);
        let avgAllBonus = 0;
        for (let i = 0; i < take; i += 1) {
          const b = dormAll[candIds[i] ?? 0] ?? 0;
          if (b > avgAllBonus) avgAllBonus = Math.min(b, 0.2);
        }
        const sharedRate =
          DORM_BASE_RECOVERY_PER_HOUR +
          sh.globalDormRecoveryBonus +
          avgAllBonus * 0.5;
        for (let i = 0; i < take; i += 1) {
          const id = candIds[i] ?? 0;
          const rate = sharedRate + (dormSelf[id] ?? 0);
          const nextM = (morale[id] ?? MAX_MORALE) + rate * roundHours;
          morale[id] = Math.min(nextM, MAX_MORALE);
        }
      }
    }

    // Steady-state periodicity & zero-rest check (matches simulator.ts)
    for (let i = 0; i < trackedCount; i += 1) {
      const id = trackedList[i] ?? 0;
      const drift = (cycleStart[id] ?? MAX_MORALE) - (morale[id] ?? MAX_MORALE);
      const noRestWithoutFiam =
        (workedCnt[id] ?? 0) >= shiftCount &&
        !(fiamSwappedSteady && fiamTarget === id);
      if (drift > 0.02) {
        totalDeficit += drift * 4;
      } else if (noRestWithoutFiam && failedMark[id] !== ms) {
        totalDeficit += MAX_MORALE;
      }
    }

    return { totalDeficit, dupPenalty, fiamSwappedSteady };
  }

  private aggregateAndCheckMorale(
    plan: FastPlan,
    useFiammetta: boolean,
  ): FastEvalResult {
    const fc = this.fc;
    const shiftCount = plan.shiftCount;
    const shiftHours = fc.shiftHours;

    // 1) Morale schedule Pass 1 on cached independent shift summaries
    let moraleRes = this.runMoraleCycle(
      plan,
      this.shiftCache,
      useFiammetta,
      true,
    );

    // 2) Pass 2: adjust ONLY shifts with consecutive-shift stateful skills (Dusk/Ling/Totter/time-ramps)
    const active = this.activeSummaries;
    let needMoraleRecompute = false;
    const slots = plan.slots;

    for (let s = 0; s < shiftCount; s += 1) {
      const sh = this.shiftCache[s];
      if (!sh) continue;
      active[s] = sh;
      const sf = sh.statefulFlags;
      if (
        (sf & (SF_DUSK_OR_LING | SF_TOTTER | SF_MANU_RAMP | SF_POWER_RAMP)) ===
        0
      ) {
        continue;
      }

      const occN = this.occCount[s] ?? 0;
      let duskOrLingAdj = false;
      if (sf & SF_DUSK_OR_LING) {
        for (let k = 0; k < occN; k += 1) {
          if (
            (this.occStartDusk[s * 2 + k] ?? MAX_MORALE) < MAX_MORALE - 0.01 ||
            (this.occStartLing[s * 2 + k] ?? MAX_MORALE) < MAX_MORALE - 0.01
          ) {
            duskOrLingAdj = true;
            break;
          }
        }
      }
      let totterAdj = false;
      if (sf & SF_TOTTER) {
        for (let k = 0; k < occN; k += 1) {
          if (
            (this.occStartTotter[s * 2 + k] ?? MAX_MORALE) <
            MAX_MORALE - 0.01
          ) {
            totterAdj = true;
            break;
          }
        }
      }

      let rampAdj = false;
      let contSt = 0;
      if (sf & (SF_MANU_RAMP | SF_POWER_RAMP)) {
        const prevS = (s - 1 + shiftCount) % shiftCount;
        const prevBase = prevS * SHIFT_STRIDE;
        const curBase = s * SHIFT_STRIDE;
        const swappedId =
          this.fiamSwappedShift[s] === 1 ? plan.fiammettaTargetIdx : -1;
        contSt = this.nextContStamp();

        for (let r = 0; r < plan.manufactureCount; r += 1) {
          const isPrevGold =
            (plan.manuItems[prevS * MAX_MANU_ROOMS + r] ?? 0) === 1;
          const stampArr = isPrevGold ? this.contGoldStamp : this.contExpStamp;
          const rOff = prevBase + OFF_MANU + r * 3;
          for (let i = 0; i < 3; i += 1) {
            const pid = slots[rOff + i] ?? -1;
            if (pid >= 0 && pid !== swappedId) stampArr[pid] = contSt;
          }
        }
        for (let p = 0; p < 3; p += 1) {
          const pid = slots[prevBase + OFF_POWER + p] ?? -1;
          if (pid >= 0 && pid !== swappedId) this.contPowerStamp[pid] = contSt;
        }

        if (sf & SF_MANU_RAMP) {
          for (let r = 0; r < plan.manufactureCount && !rampAdj; r += 1) {
            const isCurGold =
              (plan.manuItems[s * MAX_MANU_ROOMS + r] ?? 0) === 1;
            const stampArr = isCurGold ? this.contGoldStamp : this.contExpStamp;
            const rOff = curBase + OFF_MANU + r * 3;
            for (let i = 0; i < 3; i += 1) {
              const cid = slots[rOff + i] ?? -1;
              if (
                cid >= 0 &&
                stampArr[cid] === contSt &&
                ((fc.manuFlags2[cid] ?? 0) &
                  (MF2_RAMP_FANG_CEOBE |
                    MF2_RAMP_KROOS_SCENE |
                    MF2_RAMP_AROMA)) !==
                  0
              ) {
                rampAdj = true;
                break;
              }
            }
          }
        }
        if (!rampAdj && sf & SF_POWER_RAMP) {
          for (let p = 0; p < 3; p += 1) {
            const cid = slots[curBase + OFF_POWER + p] ?? -1;
            if (
              cid >= 0 &&
              this.contPowerStamp[cid] === contSt &&
              ((fc.powerFlags[cid] ?? 0) & PF_SPURIA_RAMP) !== 0
            ) {
              rampAdj = true;
              break;
            }
          }
        }
      }

      if (duskOrLingAdj || totterAdj || rampAdj) {
        const adj = this.adjShiftCache[s];
        if (adj) {
          this.evaluateShiftInto(plan, s, adj, true, occN, contSt);
          active[s] = adj;
        }
        if (duskOrLingAdj && sf & SF_WP_DRAIN_COUPLED) {
          needMoraleRecompute = true;
        }
      }
    }

    if (needMoraleRecompute) {
      moraleRes = this.runMoraleCycle(plan, active, useFiammetta, false);
    }

    // 3) Aggregate raw production & exact DRONE_CAP (200) cyclic drone allocation (matches simulator.ts)
    const invN = 24 / shiftCount;
    const cycleDays = (shiftCount * shiftHours) / 24;
    const bankCapPerDay = DRONE_CAP / cycleDays;

    let lmdPerDay = 0;
    let goldCons = 0;
    let goldProd = 0;
    let expPerDay = 0;
    let totalDronesPerDay = 0;
    let commonGoldD = 0;
    let commonExpD = 0;

    const gen = this.droneGen;
    const spent = this.droneSpent;
    const orderAsc = this.droneOrderAsc;

    for (let s = 0; s < shiftCount; s += 1) {
      const sh = active[s];
      if (!sh) continue;
      lmdPerDay += sh.rawLmdPerHour * invN;
      goldCons += sh.rawGoldConsumedPerHour * invN;
      goldProd += sh.rawGoldProducedPerHour * invN;
      expPerDay += sh.rawExpPerHour * invN;
      const g = sh.dronesPerHour * invN;
      gen[s] = g;
      spent[s] = 0;
      totalDronesPerDay += g;
      if (sh.bestGoldPerDrone > commonGoldD) commonGoldD = sh.bestGoldPerDrone;
      if (sh.bestExpPerDrone > commonExpD) commonExpD = sh.bestExpPerDrone;
      orderAsc[s] = s;
    }

    // Insertion sort 2 or 3 shift indices by bestTradeLmdPerDrone asc, then shiftIdx asc
    for (let i = 1; i < shiftCount; i += 1) {
      const key = orderAsc[i] ?? 0;
      const keyVal = active[key]?.bestTradeLmdPerDrone ?? 0;
      let j = i - 1;
      while (j >= 0) {
        const pj = orderAsc[j] ?? 0;
        const pVal = active[pj]?.bestTradeLmdPerDrone ?? 0;
        if (pVal < keyVal || (pVal === keyVal && pj < key)) break;
        orderAsc[j + 1] = pj;
        j -= 1;
      }
      orderAsc[j + 1] = key;
    }

    let totalSpent = 0;
    const maxAddInShift = (s: number): number => {
      let slack = totalDronesPerDay - totalSpent;
      const single = (gen[s] ?? 0) + bankCapPerDay - (spent[s] ?? 0);
      if (single < slack) slack = single;
      if (shiftCount === 3) {
        for (let o = 0; o < 3; o += 1) {
          if (o === s) continue;
          const pair =
            (gen[s] ?? 0) +
            (gen[o] ?? 0) +
            bankCapPerDay -
            (spent[s] ?? 0) -
            (spent[o] ?? 0);
          if (pair < slack) slack = pair;
        }
      }
      return Math.max(slack, 0);
    };

    const spendGoldAcross = (needed: number): number => {
      let left = needed;
      let usedTotal = 0;
      for (let i = 0; i < shiftCount; i += 1) {
        if (left <= 1e-9) break;
        const s = orderAsc[i] ?? 0;
        const gD = active[s]?.bestGoldPerDrone ?? 0;
        if (gD <= 0) continue;
        const cap = maxAddInShift(s);
        if (cap <= 1e-9) continue;
        const used = Math.min(left, cap);
        spent[s] = (spent[s] ?? 0) + used;
        totalSpent += used;
        goldProd += used * gD;
        left -= used;
        usedTotal += used;
      }
      return usedTotal;
    };

    let goldStarved = false;
    if (goldProd < goldCons) {
      const deficit = goldCons - goldProd;
      if (commonGoldD > 0) {
        spendGoldAcross(deficit / commonGoldD);
      }
      if (goldProd + 1e-6 < goldCons) {
        goldStarved = true;
        const ratio = goldCons > 0 ? Math.max(0, goldProd / goldCons) : 0;
        lmdPerDay *= ratio;
        goldCons = goldProd;
      }
    }

    const expSanPerDrone = commonExpD > 0 ? commonExpD / EXP_PER_SANITY : 0;
    if (totalDronesPerDay - totalSpent > 1e-6) {
      // 2a: Direct Trading acceleration consuming surplus gold (highest lmdPerDrone shift first)
      for (let i = shiftCount - 1; i >= 0; i -= 1) {
        if (totalDronesPerDay - totalSpent <= 1e-6) break;
        const s = orderAsc[i] ?? 0;
        const sh = active[s];
        if (!sh || sh.bestTradeLmdPerDrone <= 0) continue;
        const tradeSan = sh.bestTradeLmdPerDrone / LMD_PER_SANITY;
        const surplusGold = Math.max(0, goldProd - goldCons);
        if (tradeSan <= expSanPerDrone) break;
        if (sh.bestTradeGoldPerDrone > 0 && surplusGold <= 1e-6) continue;
        const cap = maxAddInShift(s);
        if (cap <= 1e-6) continue;
        const maxFromGold =
          sh.bestTradeGoldPerDrone > 0
            ? surplusGold / sh.bestTradeGoldPerDrone
            : cap;
        const used = Math.min(cap, maxFromGold);
        if (used <= 1e-9) continue;
        spent[s] = (spent[s] ?? 0) + used;
        totalSpent += used;
        lmdPerDay += used * sh.bestTradeLmdPerDrone;
        goldCons += used * sh.bestTradeGoldPerDrone;
      }

      // 2b: Paired Gold + Trading when it beats EXP acceleration
      if (totalDronesPerDay - totalSpent > 1e-6 && commonGoldD > 0) {
        for (let i = shiftCount - 1; i >= 0; i -= 1) {
          const rem = totalDronesPerDay - totalSpent;
          if (rem <= 1e-6) break;
          const s = orderAsc[i] ?? 0;
          const sh = active[s];
          if (
            !sh ||
            sh.bestTradeLmdPerDrone <= 0 ||
            sh.bestTradeGoldPerDrone <= 0
          ) {
            continue;
          }
          const tradeSan = sh.bestTradeLmdPerDrone / LMD_PER_SANITY;
          const gPerT = sh.bestTradeGoldPerDrone / commonGoldD;
          if (tradeSan / (1 + gPerT) <= expSanPerDrone) break;
          const capT = maxAddInShift(s);
          if (capT <= 1e-6) continue;
          const desiredTrade = Math.min(capT, rem / (1 + gPerT));
          spent[s] = (spent[s] ?? 0) + desiredTrade;
          totalSpent += desiredTrade;
          const goldUsed = spendGoldAcross(desiredTrade * gPerT);
          const actualTrade = Math.min(desiredTrade, goldUsed / gPerT);
          if (actualTrade < desiredTrade) {
            const refund = desiredTrade - actualTrade;
            spent[s] = (spent[s] ?? 0) - refund;
            totalSpent -= refund;
          }
          if (actualTrade > 1e-9) {
            lmdPerDay += actualTrade * sh.bestTradeLmdPerDrone;
            goldCons += actualTrade * sh.bestTradeGoldPerDrone;
          }
        }
      }
    }

    // 3) Remaining drones -> EXP factories
    if (totalDronesPerDay - totalSpent > 1e-6 && commonExpD > 0) {
      for (let s = 0; s < shiftCount; s += 1) {
        const eD = active[s]?.bestExpPerDrone ?? 0;
        if (eD <= 0) continue;
        const cap = maxAddInShift(s);
        if (cap <= 1e-9) continue;
        spent[s] = (spent[s] ?? 0) + cap;
        totalSpent += cap;
        expPerDay += cap * eD;
      }
    }

    const totalSanityPerDay =
      lmdPerDay / LMD_PER_SANITY + expPerDay / EXP_PER_SANITY;

    const out = this.out;
    out.totalSanityPerDay = totalSanityPerDay;
    out.lmdPerDay = lmdPerDay;
    out.expPerDay = expPerDay;
    out.goldStarved = goldStarved;
    out.feasible = moraleRes.totalDeficit < 0.05 && moraleRes.dupPenalty === 0;
    out.totalDeficit = moraleRes.totalDeficit;
    out.fiammettaActive = moraleRes.fiamSwappedSteady;
    return out;
  }
}
