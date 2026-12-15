import type { BaseLayoutId, SearchDepthId, ShiftScheduleId } from './types.ts';

/**
 * Sanity conversion constants based on CE-6 & LS-6 (36 sanity each).
 * - CE-6: 36 sanity -> 10,000 LMD
 * - LS-6: 36 sanity -> 10,000 EXP (10 Battle Records * 1,000 EXP)
 */
export const CE6_SANITY_COST = 36;
export const CE6_LMD_REWARD = 10_000;
export const LMD_PER_SANITY = CE6_LMD_REWARD / CE6_SANITY_COST; // 277.777...

export const LS6_SANITY_COST = 36;
export const LS6_EXP_REWARD = 10_000;
export const EXP_PER_SANITY = LS6_EXP_REWARD / LS6_SANITY_COST; // 277.777...

/** Core RIIC game constants verified from JP building_data.json */
export const MAX_MORALE = 24;
export const BASE_DRONE_RECOVER_SECONDS = 360; // 6 min / drone -> 10 drones/h -> 240/day
export const BASE_DRONES_PER_HOUR = 3600 / BASE_DRONE_RECOVER_SECONDS; // 10
export const DRONE_TIME_REDUCTION_SECONDS = 180; // 3 min = 0.05h per drone
export const DRONE_TIME_REDUCTION_HOURS = DRONE_TIME_REDUCTION_SECONDS / 3600; // 0.05h

/** Manufacture formula base times (seconds) */
export const GOLD_BAR_BASE_SECONDS = 4320; // 1h 12m = 1.2h -> 0.83333 bars/h at 100%
export const GOLD_BAR_BASE_HOURS = GOLD_BAR_BASE_SECONDS / 3600; // 1.2h
export const GOLD_BAR_LMD_VALUE = 500;

export const BATTLE_RECORD_BASE_SECONDS = 10800; // 3h -> 1,000 EXP / 3h at 100%
export const BATTLE_RECORD_BASE_HOURS = BATTLE_RECORD_BASE_SECONDS / 3600; // 3.0h
export const BATTLE_RECORD_EXP_VALUE = 1000;

/** Base stationed speed bonus per operator */
export const TRADING_STATION_BONUS_PER_OP = 0.01;
export const MANUFACTURE_STATION_BONUS_PER_OP = 0.01;
export const POWER_STATION_BONUS_PER_OP = 0.05;

/** Base hourly morale drain by facility (at max level & full staffing) */
export const CONTROL_BASE_DRAIN = 1.0; // -0.05 per operator in control center (5 ops -> 0.75)
export const CONTROL_DRAIN_REDUCTION_PER_OP = 0.05;
export const ROOM_BASE_DRAIN_BY_COUNT = [0, 1.0, 0.95, 0.9] as const; // 1->1.0, 2->0.95, 3->0.90
export const POWER_BASE_DRAIN = 1.0;
export const HIRE_BASE_DRAIN = 1.0;
export const MEETING_BASE_DRAIN = 1.0;

/**
 * Dormitory Lv5 x 4 rooms, 5000 ambiance each:
 * - Base Lv5 recovery: 2.00/h
 * - 5000 ambiance bonus: 2.00/h
 * -> Total base recovery = 4.00/h (recovers 24 morale in 6.0 hours!)
 */
export const DORM_COUNT = 4;
export const DORM_SLOTS_PER_ROOM = 5;
export const TOTAL_DORM_SLOTS = DORM_COUNT * DORM_SLOTS_PER_ROOM; // 20
export const DORM_LEVEL = 5;
export const TOTAL_DORM_LEVEL = DORM_COUNT * DORM_LEVEL; // 20
export const DORM_BASE_RECOVERY_PER_HOUR = 4.0;
export const FIAMMETTA_RECOVERY_PER_HOUR = 6.0; // 4.0 base + 2.0 自律 (ignores external buffs)

/** Assumed maxed base facility levels */
export const RECRUIT_SLOT_COUNT = 4; // Max 4 public recruitment slots (2 above base 2)
export const MEETING_ROOM_LEVEL = 3;
export const TRAINING_ROOM_LEVEL = 3;
export const TRADING_ROOM_LEVEL = 3;
/** Sum of facility levels in a maxed 153 / 243 base:
 * Control(5) + 4*Dorm(20) + 9*LeftRooms(27) + Meeting(3) + Workshop(3) + Hire(3) + Training(3) = 64
 */
export const TOTAL_BASE_FACILITY_LEVEL = 64;
export const DRONE_CAP = 200; // Max drone cap at Control Lv5

/** Standard Lv3 Trading Post gold order table: [bars, lmd, baseHours, baseWeight] */
export const STANDARD_GOLD_ORDERS = [
  { bars: 2, lmd: 1000, baseHours: 2.4, weight: 0.3 },
  { bars: 3, lmd: 1500, baseHours: 3.5, weight: 0.5 },
  { bars: 4, lmd: 2000, baseHours: 4.6, weight: 0.2 },
] as const;

export const LAYOUT_CONFIG: Record<
  BaseLayoutId,
  {
    label: string;
    tradingCount: number;
    manufactureCount: number;
    powerCount: number;
    description: string;
  }
> = {
  '153': {
    label: '153型',
    tradingCount: 1,
    manufactureCount: 5,
    powerCount: 3,
    description: '貿易1・製造5・発電3（作戦記録寄り・高総生産）',
  },
  '243': {
    label: '243型',
    tradingCount: 2,
    manufactureCount: 4,
    powerCount: 3,
    description: '貿易2・製造4・発電3（龍門幣と作戦記録のバランス型）',
  },
};

export const SCHEDULE_CONFIG: Record<
  ShiftScheduleId,
  {
    label: string;
    shiftHours: number;
    description: string;
  }
> = {
  daily1: {
    label: '1日1交代 (24h)',
    shiftHours: 24,
    description: '24時間ごと交代・日中に宿舎1回入替可',
  },
  daily2: {
    label: '1日2交代 (12h)',
    shiftHours: 12,
    description: '12時間ごと交代・昼は宿舎1回入替可、夜は入替不可',
  },
};

export const SEARCH_DEPTH_CONFIG: Record<
  SearchDepthId,
  {
    label: string;
    timeBudgetMs: number;
    description: string;
  }
> = {
  fast: {
    label: '高速 (~3秒)',
    timeBudgetMs: 3000,
    description: '短時間で実用解を探索',
  },
  standard: {
    label: '標準 (~15秒)',
    timeBudgetMs: 15000,
    description: 'バランス良く高精度な解を探索',
  },
  thorough: {
    label: '徹底 (~45秒)',
    timeBudgetMs: 45000,
    description: '再加熱付き長時間探索で極限まで最適化',
  },
};

export const FOUR_PATTERNS: ReadonlyArray<{
  layout: BaseLayoutId;
  schedule: ShiftScheduleId;
}> = [
  { layout: '153', schedule: 'daily2' },
  { layout: '243', schedule: 'daily2' },
  { layout: '153', schedule: 'daily1' },
  { layout: '243', schedule: 'daily1' },
];
