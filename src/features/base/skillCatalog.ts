import type { BaseFactionTag, BaseOperator, BaseRoomType } from './types.ts';

export type SkillCategory =
  'standard' | 'rhine_tech' | 'pinus_tech' | 'metal_craft';

export interface TimeRampSpec {
  initialPct: number; // First hour bonus (%)
  stepPerHourPct: number; // Added per hour after hour 1 (%)
  maxPct: number; // Maximum bonus (%)
  startsAtZero?: boolean; // e.g. Aroma: +2%/h from hour 1 up to +20%
}

export interface CompiledOperator {
  /** Deterministic 0-based index in catalog.all (matches FastCatalog index) */
  index: number;
  raw: BaseOperator;
  id: string;
  name: string;
  gameId: string;
  isSpChar: boolean;
  isRobot: boolean;
  tags: ReadonlySet<BaseFactionTag>;
  skillIds: ReadonlySet<string>;
  /** Quick room capability flags for candidate filtering */
  canControl: boolean;
  canTrading: boolean;
  canManufacture: boolean;
  canManufactureGold: boolean;
  canManufactureExp: boolean;
  canPower: boolean;
  canHire: boolean;
  canDormBuff: boolean;
  /** Categorized manufacture skill families (used by Mizuki / Dorothy / Highmore / Bryophyta / Astgenne Alter) */
  manuFamilies: ReadonlySet<SkillCategory>;
  /** Dormitory recovery attributes (for dorm simulation) */
  dormSelfBonus: number;
  dormAllBonus: number;
  dormSingleBonus: number;
  dormIgnoreOther: boolean; // Fiammetta
  isFiammetta: boolean;
  isLancet2: boolean;
  /** Rough static solo score estimates used by optimizer heuristics */
  soloTradingScore: number;
  soloGoldScore: number;
  soloExpScore: number;
  soloPowerScore: number;
  soloControlScore: number;
}

export interface OperatorCatalog {
  all: CompiledOperator[];
  byId: Map<string, CompiledOperator>;
  byName: Map<string, CompiledOperator>;
  /** Maps any owned operator ID (including Amiya class-change aliases) to canonical base operator ID */
  aliasToCanonicalId: Map<string, string>;
}

/**
 * Compute time-averaged efficiency bonus (%) over a shift of `hours` length
 * for skills that ramp up over time. When `elapsedOffsetHours > 0` (continuous
 * stationing from the previous shift without leaving the room), ramping continues
 * from `elapsedOffsetHours`.
 */
export function computeTimeRampAverage(
  spec: TimeRampSpec,
  hours: number,
  elapsedOffsetHours = 0,
): number {
  if (hours <= 0) return 0;
  let total = 0;
  const fullHours = Math.floor(hours);
  for (let h = 0; h < fullHours; h += 1) {
    const t = h + elapsedOffsetHours;
    const val = spec.startsAtZero
      ? Math.min(spec.maxPct, (t + 1) * spec.stepPerHourPct)
      : Math.min(spec.maxPct, spec.initialPct + t * spec.stepPerHourPct);
    total += val;
  }
  const rem = hours - fullHours;
  if (rem > 0) {
    const t = fullHours + elapsedOffsetHours;
    const val = spec.startsAtZero
      ? Math.min(spec.maxPct, (t + 1) * spec.stepPerHourPct)
      : Math.min(spec.maxPct, spec.initialPct + t * spec.stepPerHourPct);
    total += val * rem;
  }
  return total / hours;
}

/**
 * Extract simple numeric dorm bonuses from buffId / description.
 */
function extractDormRecoveryStats(op: BaseOperator): {
  selfBonus: number;
  allBonus: number;
  singleBonus: number;
  ignoreOther: boolean;
} {
  let selfBonus = 0;
  let allBonus = 0;
  let singleBonus = 0;
  let ignoreOther = false;

  for (const s of op.skills) {
    if (s.roomType !== 'DORMITORY') continue;
    const id = s.buffId;
    const desc = s.description;

    if (id === 'dorm_recExcludeOther[000]') {
      selfBonus += 2.0;
      ignoreOther = true;
      continue;
    }

    // All-in-dorm bonuses (highest applies in game)
    const allMatch = desc.match(
      /全員の1時間ごとの体力回復量([+-]\d+(?:\.\d+)?)/,
    );
    if (allMatch?.[1]) {
      allBonus = Math.max(allBonus, Number(allMatch[1]));
    }
    if (id === 'dorm_hireToRecAll[000]') {
      // Penance: +0.15 + 2*0.05 = +0.25 at 4 recruit slots
      allBonus = Math.max(allBonus, 0.25);
    } else if (id === 'dorm_hireToRecAll[021]') {
      // Entelechia: +0.1 + 2*0.1 = +0.30 at 4 recruit slots
      allBonus = Math.max(allBonus, 0.3);
    } else if (id === 'dorm_powToRecAll[010]') {
      // Lumen: +0.15 + 3*0.05 = +0.30 at 3 power plants
      allBonus = Math.max(allBonus, 0.3);
    } else if (id === 'dorm_rec_all&lv[100]') {
      // Cairn: +0.15 + 5*0.02 = +0.25 at Lv5 dorm
      allBonus = Math.max(allBonus, 0.25);
    } else if (id === 'dorm_rec_all&single[000]') {
      // Coldshot: +0.8 split among non-full (~+0.20 each for 4 tired ops)
      allBonus = Math.max(allBonus, 0.2);
    } else if (id === 'dorm_rec_all&tired[000]') {
      allBonus = Math.max(allBonus, 0.22);
    } else if (id === 'dorm_rec_all&unfull[001]') {
      allBonus = Math.max(allBonus, 0.24);
    }

    // Single target bonuses
    const singleMatch = desc.match(
      /オペレーター1人の1時間ごとの体力回復量([+-]\d+(?:\.\d+)?)/,
    );
    if (singleMatch?.[1]) {
      singleBonus = Math.max(singleBonus, Number(singleMatch[1]));
    }

    // Self recovery bonuses
    const selfMatch = desc.match(
      /自身の1時間ごとの体力回復量([+-]\d+(?:\.\d+)?)/,
    );
    if (selfMatch?.[1]) {
      selfBonus += Number(selfMatch[1]);
    }
  }

  return { selfBonus, allBonus, singleBonus, ignoreOther };
}

const DORM_BUFF_SKILL_IDS = new Set<string>([
  'dorm_rec_bd_n1_n2[000]', // Iris (夢 -> 知覚情報)
  'dorm_rec_bd_n1_n3[000]', // Czerny (小節 -> 知覚情報)
  'dorm_bd_num[000]', // Virtuosa (静かなる共鳴)
  'dorm_rec_bd_dungeon[000]', // Senshi (魔物料理)
]);

const HIRE_SYNERGY_SKILL_IDS = new Set<string>([
  'hire_spd_bd_n1_n1[100]', // Whisperain (記憶の欠片 -> 知覚情報)
  'hire_spd_bd_n1_n1[200]', // Mulberry (俗世之憂)
  'hire_spd_bd_n1_n1[300]', // Bassline (静かなる共鳴)
]);

function hasRoomSkill(op: BaseOperator, room: BaseRoomType): boolean {
  return op.skills.some((s) => s.roomType === room);
}

function estimateSoloScores(op: BaseOperator): {
  trading: number;
  gold: number;
  exp: number;
  power: number;
  control: number;
} {
  let trading = 0;
  let gold = 0;
  let exp = 0;
  let power = 0;
  let control = 0;

  for (const s of op.skills) {
    const id = s.buffId;
    const desc = s.description;
    if (s.roomType === 'TRADING') {
      switch (id) {
        case 'trade_ord_closure[000]': // Closure (+10% + 2->1200 special order)
          trading += 105;
          break;
        case 'trade_ord_against[010]': // Proviso (+2 gold breach orders)
          trading += 95;
          break;
        case 'trade_ord_law[000]': // Proviso skill 1 (counted above)
          break;
        case 'trade_ord_vodfox[000]': // Shamare (+90% in 3-op room, zeroes teammates)
          trading += 70;
          break;
        case 'trade_ord_spd_bd_n2[000]': // Mr. Nothing
          trading += 55;
          break;
        case 'trade_ord_long[010]': // Tequila
          trading += 50;
          break;
        case 'trade_ord_spd_bd[010]': // Ebenholz
          trading += 45;
          break;
        case 'trade_ord_spd_bd_n1[000]': // Ebenholz skill 1 (counted above)
          break;
        case 'trade_ord_spd&dorm&lv[010]': // Archetto (+40%)
          trading += 40;
          break;
        case 'trade_ord_spd&meet[000]': // Vigil (max +40%)
          trading += 40;
          break;
        case 'trade_ord_spd&meet[010]': // Mitm (max +30%)
          trading += 30;
          break;
        case 'trade_ord_spd&share[002]': // Kichisei (+40% in 3-op room)
          trading += 40;
          break;
        case 'trade_ord_spd&share[000]': // Firewhistle (+30% in 3-op room)
          trading += 30;
          break;
        case 'trade_ord_spd&gold[010]': // Tuye
          trading += 35;
          break;
        case 'trade_ord_spd&gold[100]': // Pozyomka
          trading += 35;
          break;
        case 'trade_ord_line_gold[010]': // Kirara
          trading += 25;
          break;
        case 'trade_ord_spd&cost_P[000]': // Texas (conditional on Lappland)
          trading += 35;
          break;
        case 'trade_ord_limit&cost_P[001]': // Lappland (conditional on Texas)
          trading += 30;
          break;
        case 'trade_ord_spd&multiPar[100]': // Lemuen (+20% / +45% w/ Exusiai)
          trading += 35;
          break;
        case 'trade_ord_spd_par[000]': // Morgan (Glasgow combo)
          trading += 35;
          break;
        case 'trade_ord_spd_par[001]': // Exusiai Alter (Laterano combo)
          trading += 30;
          break;
        case 'trade_ord_spd&limit_tag[000]': // Orchid Alter (MH Hunter combo)
          trading += 35;
          break;
        case 'trade_ord_spd&tag[010]': // Mantra (+25% + 2%/room)
          trading += 33;
          break;
        case 'trade_ord_spd&tag[020]': // Taraxacum (+4%/sui room, on top of +20%)
          trading += 12;
          break;
        case 'trade_ord_spd_variable3[000]': // Degenbrecher (combo bonus on top of +25%)
          trading += 20;
          break;
        case 'trade_ord_spd_variable[000]': // Swire Alter (combo bonus on top of +20%)
          trading += 20;
          break;
        case 'trade_ord_spd_variable2[001]': // Snowsant (up to +35%)
          trading += 30;
          break;
        case 'trade_ord_spd&limit&bd[000]': // Terra Research
          trading += 30;
          break;
        case 'trade_ord_spd_bd[100]': // Chilchuck (+5 on top of +30% skill 1)
          trading += 5;
          break;
        case 'trade_ord_limit_count[000]': // Jaye
          trading += 30;
          break;
        case 'trade_ord_limit_diff[000]': // Jaye skill 1 (counted above)
          break;
        case 'trade_ord_wt&cost[010]':
        case 'trade_ord_wt&cost[011]':
        case 'trade_ord_wt&cost[012]':
          trading += 25;
          break;
        case 'trade_ord_wt&cost[000]':
        case 'trade_ord_wt&cost[003]':
          trading += 15;
          break;
        case 'trade_ord_limit&cost[000]': // +5 order limit (Myrtle/Steward/Rope)
          trading += 12;
          break;
        case 'trade_ord_pepe[000]':
        case 'trade_ord_spd&wt[000]':
          trading += 10;
          break;
        default: {
          const m = desc.match(/受注効率\+(\d+)%/);
          if (m?.[1]) trading += Number(m[1]);
          break;
        }
      }
    } else if (s.roomType === 'MANUFACTURE') {
      switch (id) {
        case 'manu_prod_spd&power[020]': // Weedy
          gold += 60;
          exp += 60;
          break;
        case 'manu_prod_spd_bd[010]': // Rosmontis
          gold += 55;
          exp += 55;
          break;
        case 'manu_prod_spd_bd_n1[000]': // Rosmontis skill 1
          break;
        case 'manu_prod_spd&power[010]': // Eunectes
          gold += 40;
          exp += 40;
          break;
        case 'manu_prod_spd_bd[110]': // Minimalist (+40% at 64 lv)
          gold += 40;
          exp += 40;
          break;
        case 'manu_constrLv[000]': // Minimalist skill 1
          break;
        case 'manu_prod_spd_bd[300]': // Shu
          gold += 35;
          exp += 35;
          break;
        case 'manu_prod_spd_bd[201]': // Jieyun
          gold += 30;
          exp += 30;
          break;
        case 'manu_bd_to_bd[000]': // Jieyun skill 1
          break;
        case 'manu_prod_spd_bd[400]': // Marcille (+5 on top of +30% skill 1)
          gold += 5;
          exp += 5;
          break;
        case 'manu_prod_spd&manu[100]': // Snegurochka (+30% in 3-op room)
          gold += 30;
          exp += 30;
          break;
        case 'manu_prod_spd&trade[000]': // Purestream (+20% in 153 / +40% in 243)
          gold += 35;
          break;
        case 'manu_prod_spd&trade[1000]': // Thorns Alter (+3%/trade on top of +30% metal)
          gold += 5;
          break;
        case 'manu_prod_spd_train&lv[000]': // Vii (+30% at Lv.3 training)
          gold += 30;
          exp += 30;
          break;
        case 'manu_formula_spd&dorm&lv[000]': // Narantuya (+20% gold at Lv20 dorm)
          gold += 20;
          break;
        case 'manu_prod_spd_variable2[000]': // Waai Fu (up to +40%)
          gold += 35;
          exp += 35;
          break;
        case 'manu_prod_spd_variable[000]': // Vermeil
          gold += 32;
          exp += 32;
          break;
        case 'manu_prod_spd_variable3[000]': // Bubble
          gold += 32;
          exp += 32;
          break;
        case 'manu_prod_spd_addition[030]': // Fang
        case 'manu_prod_spd_addition[031]': // Ceobe
          gold += 24;
          exp += 24;
          break;
        case 'manu_prod_spd_addition[040]': // Kroos
        case 'manu_prod_spd_addition[041]': // Scene
          gold += 23;
          exp += 23;
          break;
        case 'manu_prod_spd_addition[100]': // Aroma (+12.5..15.4% generic ramp)
          gold += 14;
          exp += 14;
          break;
        case 'manu_prod_spd_reduce[000]': // Totter
          gold += 24;
          exp += 24;
          break;
        case 'manu_prod_spd_addition&cost[000]': // Totter skill 2 (counted above)
          break;
        case 'manu_formula_spd_P[000]': // Leto (conditional +35% EXP w/ Gummy)
          exp += 28;
          break;
        case 'manu_prod_spd_double[100]': // Miss Christine (conditional +30% EXP w/ Tragodia)
          exp += 28;
          break;
        case 'manu_prod_spd_double[000]': // Alanna (+15% Gold w/ Warmy)
          gold += 12;
          break;
        case 'manu_token_prod_spd[010]': // Alanna (+10%/robot Gold)
          gold += 10;
          break;
        case 'manu_prod_spd&power[000]': // Passenger / Windflit (automation-immune partner)
          gold += 25;
          exp += 25;
          break;
        case 'manu_prod_spd&fraction[000]': // Fang Alter (+10%/A1 on top of +15%)
          gold += 10;
          exp += 10;
          break;
        case 'manu_formula_spd&cost_bd[000]': // Almond (on top of +25% Gold)
          gold += 4;
          break;
        case 'manu_formula_spd&cost_bd[100]': // Nasti (on top of +25% generic)
          gold += 12;
          break;
        case 'manu_skill_spd1[000]': // Mizuki (on top of +25% standard)
          gold += 10;
          exp += 10;
          break;
        case 'manu_skill_spd1[010]': // Dorothy (on top of +25% rhine_tech)
          gold += 10;
          exp += 10;
          break;
        case 'manu_skill_spd1[020]': // Bryophyta (Gold only, on top of +30% metal)
          gold += 10;
          break;
        case 'manu_skill_limit[000]': // Astgenne Alter (cap synergy)
          gold += 8;
          exp += 8;
          break;
        case 'manu_prod_spd&limit&cost[001]': // Vulcan (+19 cap)
        case 'manu_prod_spd&limit&cost[020]': // Bena (+17 cap)
          gold += 22;
          exp += 22;
          break;
        case 'manu_formula_limit[010]': // Click (+15 EXP cap)
          exp += 18;
          break;
        case 'manu_formula_limit[0000]': // Scene (+12 EXP cap)
          exp += 14;
          break;
        case 'manu_prod_limit&cost[020]':
        case 'manu_prod_limit&cost[1020]':
          gold += 16;
          exp += 16;
          break;
        case 'manu_prod_limit&cost[010]':
        case 'manu_prod_limit&cost[011]':
        case 'manu_prod_limit&cost[012]':
        case 'manu_prod_limit&cost[021]':
          gold += 10;
          exp += 10;
          break;
        case 'manu_prod_limit&cost[000]':
        case 'manu_prod_limit&cost[0000]':
        case 'manu_prod_limit&cost[001]':
        case 'manu_prod_limit&cost[002]':
        case 'manu_prod_limit&cost[003]':
          gold += 8;
          exp += 8;
          break;
        case 'manu_prod_spd&limit&bd[000]': // Terra Research
          gold += 15;
          exp += 15;
          break;
        default: {
          const genMatch = desc.match(/製造所配置時、.*?製造効率\+(\d+)%/);
          const isGoldOnly = desc.includes('金属製造の製造効率');
          const isExpOnly = desc.includes('作戦記録製造の製造効率');
          const isOrigOnly = desc.includes('源石製造の製造効率');
          if (!isOrigOnly && genMatch?.[1]) {
            const v = Number(genMatch[1]);
            if (isGoldOnly) gold += v;
            else if (isExpOnly) exp += v;
            else {
              gold += v;
              exp += v;
            }
          }
          break;
        }
      }
    } else if (s.roomType === 'POWER') {
      switch (id) {
        case 'power_rec_rhine[000]': // Muelsyse (up to +25% w/ 5 Rhine)
          power += 25;
          break;
        case 'power_rec_drone[000]': // Greyy Alter (+20% + +1 power plant)
          power += 22;
          break;
        case 'power_rec_spd&dorm&lv[000]': // Philae (+10% on top of +10% skill 1)
          power += 10;
          break;
        case 'power_rec_spd&addition[001]': // Spuria (+18.75%..19.375%)
          power += 19;
          break;
        default: {
          const m = desc.match(/ドローンの回復速度\+(\d+)%/);
          if (m?.[1]) power += Number(m[1]);
          break;
        }
      }
    } else if (s.roomType === 'CONTROL') {
      if (id.startsWith('control_tra_spd')) control += 25;
      else if (
        id.startsWith('control_prod_spd') ||
        id === 'control_token_prod_spd3[000]'
      )
        control += 25;
      else if (id === 'control_prod_tra_spd[000]')
        control += 28; // Wang
      else if (id === 'control_pow_bot[000]')
        control += 35; // Eunectes
      else if (
        id === 'control_mp_cost&bd1[000]' ||
        id === 'control_costToBD[000]'
      )
        control += 30; // Dusk / Ling
      else if (id === 'control_mp_cost&bd_up[000]')
        control += 32; // Chongyue
      else if (id === 'control_mp_bd_cost_expand[000]')
        control += 10; // Chongyue rec
      else if (id === 'control_prod_bd_spd[010]')
        control += 28; // Sakiko
      else if (id === 'control_mp_bd&trade[000]')
        control += 24; // Mutsumi
      else if (id === 'control_dorm_bd[000]')
        control += 16; // Uika (Passion +20)
      else if (id === 'control_hire_spd&bd[000]')
        control += 14; // Umiri (Passion +10)
      else if (id === 'control_meeting_spd&bd[000]')
        control += 12; // Nyamu (Passion +10)
      else if (id === 'control_tra_limit&spd2[000]')
        control += 10; // Umiri (Siracusa)
      else if (id === 'control_tra_limit&spd[010]')
        control += 14; // Delphine (Glasgow)
      else if (id === 'control_tra_limit&spd[000]')
        control += 16; // Gnosis (Kjerag)
      else if (id === 'control_tra_limit&spd3[000]')
        control += 12; // SilverAsh Alter
      else if (id === 'control_bd_spd[000]')
        control += 16; // Jessica Alter (BSW)
      else if (id === 'control_token_tra_spd[000]')
        control += 16; // Rathalos S Noir Corne
      else if (id === 'control_token_prod_spd2[000]')
        control += 16; // Kirin R Yato
      else if (id === 'control_token_prod_spd[000]')
        control += 14; // Pudding
      else if (id === 'control_mp_cost_double[001]')
        control += 14; // Civilight Eterna
      else if (
        id === 'control_mp_expand_double[000]' ||
        id === 'control_mp_lonely[000]'
      )
        control += 18;
      else if (id === 'control_mp_psk[000]')
        control += 22; // Flametail
      else if (id === 'control_prod_fraction[000]')
        control += 18; // Viviana
      else if (id === 'control_mp_aegir2[010]')
        control += 24; // Gladiia
      else if (id.startsWith('control_mp_cost[')) control += 8;
      else if (id.startsWith('control_mp_cost&faction')) control += 12;
      else if (id === 'control_allCost_condChar[000]')
        control += 8; // Lee
      else if (id === 'control_mp_bd[000]' || id === 'control_mp_bd[010]')
        control += 10; // Ash / Tachanka
      else if (
        id === 'control_mp_cost&bd2[010]' ||
        id === 'control_mp_bd2[000]'
      )
        control += 8; // Kirin / Rathalos felvine
      else if (
        id === 'control_dorm_rec[000]' ||
        id === 'control_dorm_rec[001]' ||
        id === 'control_dorm_rec[002]' ||
        id === 'control_dorm_rec2[000]'
      )
        control += 6;
    }
  }

  return { trading, gold, exp, power, control };
}

export function buildOperatorCatalog(
  operators: BaseOperator[],
): OperatorCatalog {
  const all: CompiledOperator[] = [];
  const byId = new Map<string, CompiledOperator>();
  const byName = new Map<string, CompiledOperator>();
  const aliasToCanonicalId = new Map<string, string>();

  for (const raw of operators) {
    const skillIds = new Set(raw.skills.map((s) => s.buffId));
    const tags = new Set<BaseFactionTag>(raw.baseTags);

    const manuFamilies = new Set<SkillCategory>();
    for (const s of raw.skills) {
      if (
        s.buffId === 'manu_prod_spd[000]' ||
        s.buffId === 'manu_prod_spd[010]' ||
        s.buffId === 'manu_prod_spd[1000]'
      ) {
        manuFamilies.add('standard');
      }
      if (
        s.buffId === 'manu_prod_spd[011]' ||
        s.buffId === 'manu_prod_spd[021]'
      ) {
        manuFamilies.add('rhine_tech');
      }
      if (s.buffId === 'manu_prod_spd[012]') {
        manuFamilies.add('pinus_tech');
      }
      if (
        s.buffId === 'manu_formula_spd[100]' ||
        s.buffId === 'manu_formula_spd[101]' ||
        s.buffId === 'manu_formula_spd[102]' ||
        s.buffId === 'manu_formula_spd[110]'
      ) {
        manuFamilies.add('metal_craft');
      }
    }

    const dorm = extractDormRecoveryStats(raw);
    const solo = estimateSoloScores(raw);

    const canControl = hasRoomSkill(raw, 'CONTROL');
    const canTrading = hasRoomSkill(raw, 'TRADING');
    const canManufacture = hasRoomSkill(raw, 'MANUFACTURE');
    const canPower = hasRoomSkill(raw, 'POWER');
    const canHire =
      raw.skills.some((s) => HIRE_SYNERGY_SKILL_IDS.has(s.buffId)) ||
      hasRoomSkill(raw, 'HIRE');
    const canDormBuff = raw.skills.some((s) =>
      DORM_BUFF_SKILL_IDS.has(s.buffId),
    );

    const compiled: CompiledOperator = {
      index: all.length,
      raw,
      id: raw.id,
      name: raw.name,
      gameId: raw.gameId,
      isSpChar: raw.isSpChar,
      isRobot: raw.isRobot,
      tags,
      skillIds,
      canControl,
      canTrading,
      canManufacture,
      canManufactureGold:
        canManufacture &&
        (solo.gold > 0 ||
          !raw.skills.every(
            (s) =>
              s.roomType !== 'MANUFACTURE' ||
              s.description.includes('作戦記録') ||
              s.description.includes('源石'),
          )),
      canManufactureExp:
        canManufacture &&
        (solo.exp > 0 ||
          !raw.skills.every(
            (s) =>
              s.roomType !== 'MANUFACTURE' ||
              s.description.includes('金属') ||
              s.description.includes('源石'),
          )),
      canPower,
      canHire,
      canDormBuff,
      manuFamilies,
      dormSelfBonus: dorm.selfBonus,
      dormAllBonus: dorm.allBonus,
      dormSingleBonus: dorm.singleBonus,
      dormIgnoreOther: dorm.ignoreOther,
      isFiammetta: raw.name === 'フィアメッタ',
      isLancet2: raw.name === 'Lancet-2',
      soloTradingScore: solo.trading,
      soloGoldScore: solo.gold,
      soloExpScore: solo.exp,
      soloPowerScore: solo.power,
      soloControlScore: solo.control,
    };

    all.push(compiled);
    byId.set(compiled.id, compiled);
    byName.set(compiled.name, compiled);
    aliasToCanonicalId.set(compiled.id, compiled.id);
    for (const alias of raw.aliasIds) {
      aliasToCanonicalId.set(alias, compiled.id);
    }
  }

  return { all, byId, byName, aliasToCanonicalId };
}

/**
 * Filter a catalog down to only the operators owned by the user (resolving Amiya aliases).
 */
export function filterOwnedBaseOperators(
  catalog: OperatorCatalog,
  ownedIds: ReadonlySet<string>,
): CompiledOperator[] {
  const canonicalOwned = new Set<string>();
  for (const id of ownedIds) {
    const canonical = catalog.aliasToCanonicalId.get(id);
    if (canonical) canonicalOwned.add(canonical);
  }
  return catalog.all.filter((op) => canonicalOwned.has(op.id));
}
