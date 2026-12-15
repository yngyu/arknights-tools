import type { OperatorClass, Rarity } from '../recruit/types.ts';

export type BaseRoomType =
  | 'CONTROL'
  | 'TRADING'
  | 'MANUFACTURE'
  | 'POWER'
  | 'DORMITORY'
  | 'HIRE'
  | 'MEETING'
  | 'WORKSHOP'
  | 'TRAINING';

export type BaseLayoutId = '153' | '243';

export type ShiftScheduleId = 'daily1' | 'daily2';

export type ManufactureItemType = 'GOLD' | 'EXP';

/**
 * Base-specific faction / synergy tags (respecting Arknights' RIIC rule where
 * alter operators are excluded from original faction checks unless explicitly included).
 */
export type BaseFactionTag =
  | 'rhine'
  | 'sui'
  | 'bsw'
  | 'glasgow'
  | 'karlan'
  | 'kjerag'
  | 'lgd'
  | 'ursus_student'
  | 'abyssal'
  | 'pinus'
  | 'knight'
  | 'durin'
  | 'rainbow'
  | 'mh_cat'
  | 'mh_hunter'
  | 'elite_op'
  | 'lee'
  | 'laterano'
  | 'siracusa'
  | 'a1'
  | 'laios'
  | 'mujica'
  | 'robot'
  | 'alter'
  | 'wandermedic';

export interface BaseSkillEntry {
  buffId: string;
  buffName: string;
  roomType: BaseRoomType;
  description: string;
}

export interface BaseOperator {
  /** Shared ID matching public/data/operators.json */
  id: string;
  /** Additional operator IDs that unlock this base operator (e.g. Amiya class conversions) */
  aliasIds: string[];
  /** Internal game character ID (e.g. char_4032_provs) */
  gameId: string;
  name: string;
  rarity: Rarity;
  operatorClass: OperatorClass;
  iconPath: string | null;
  wikiUrl: string;
  /** Whether this operator is an alter (異格) */
  isSpChar: boolean;
  /** Whether this operator is a robot (作業用プラットフォーム) */
  isRobot: boolean;
  /** Verified RIIC faction / synergy tags (excludes battle-only alter factions) */
  baseTags: BaseFactionTag[];
  /** Max-promoted base skills active for this operator */
  skills: BaseSkillEntry[];
}

export interface BaseDataset {
  sourceUrl: string;
  gameDataSourceUrl: string;
  operatorCount: number;
  operators: BaseOperator[];
}

export type SearchDepthId = 'fast' | 'standard' | 'thorough';

export interface BaseOptimizerOptions {
  /** Allow Fiammetta's stamina-swap manual trick when Fiammetta is owned */
  useFiammetta: boolean;
  /** Allow placing synergy operators (e.g. Sui / Rhine / Durin) in Meeting / Workshop / Training */
  useSynergySupportRooms: boolean;
  /** Search time budget preset */
  searchDepth?: SearchDepthId;
}

export interface FacilityAssignment {
  /** Control center (max 5) */
  control: string[];
  /** Trading posts: 1 for 153, 2 for 243 (max 3 each) */
  trading: string[][];
  /** Factories: 5 for 153, 4 for 243 (max 3 each) */
  manufacture: string[][];
  /** Item produced by each factory (same length as manufacture) */
  manufactureItems: ManufactureItemType[];
  /** Power plants: 3 rooms (max 1 each) */
  power: Array<string | null>;
  /** HR Office (max 1) */
  hire: string | null;
  /**
   * Permanent dormitory buff operators (e.g. Iris, Czerny, Virtuosa, Senshi)
   * occupying dorm slots during this shift.
   */
  dormBuffs: string[];
  /** Optional synergy-only support rooms */
  meeting: string[]; // max 2
  workshop: string | null; // max 1
  training: string[]; // max 2 (trainer + trainee slot)
}

export interface BaseSchedulePlan {
  layout: BaseLayoutId;
  schedule: ShiftScheduleId;
  /** Number of rotating shifts (2 or 3) */
  shiftCount: 2 | 3;
  /** Operator assignments for each shift (length = shiftCount) */
  shifts: FacilityAssignment[];
  /**
   * Optional operator ID kept at full morale across consecutive shifts via Fiammetta's swap.
   */
  fiammettaTargetId: string | null;
  /**
   * Optional Lancet-2 permanent 0-morale power station assignment (for Eunectes control center combo).
   */
  lancetZeroMorale: boolean;
}

export interface IntermediateParams {
  perception: number; // 知覚情報
  chainOfThought: number; // 思念連鎖
  quietResonance: number; // 静かなる共鳴
  worldlyPlight: number; // 俗世之憂
  witchcraftCrystal: number; // 巫術の結晶
  intelReserve: number; // 情報備蓄
  ursusDrink: number; // ウルサスドリンク
  felvine: number; // マタタビ
  constructionRobots: number; // 建設ロボット
  goldLines: number; // 純金生産ライン数（基本）
  monsterCuisine: number; // 魔物料理
  passion: number; // パッション
  effectivePowerPlants: number; // 発電所数（ユーネクテス/承曦グレイ込み）
  tradingPostCount: number; // 貿易所数
  rhineCount: number; // 基地内ライン生命人数（異格除く）
  suiWorkCount: number; // 宿舎以外の歳人数
  bswCount: number; // 基地内BSW人数
  durinCount: number; // 基地内ドゥリン族人数
  eliteRoomCount: number; // エリートオペレーター配置施設数
  suiRoomCount: number; // 歳配置施設数
}

export interface TradingRoomEval {
  roomIndex: number;
  operators: string[];
  /** Total efficiency bonus in percent (e.g. 135 means +135%, effective speed = 1 + 0.03 + 1.35) */
  efficiencyBonusPct: number;
  /** Total speed multiplier including base 1.00 + stationed 0.01*n */
  speedMultiplier: number;
  orderLimitDelta: number;
  /** Expected LMD produced per hour (before gold shortage cap) */
  lmdPerHour: number;
  /** Expected pure gold bars consumed per hour */
  goldPerHour: number;
  /** Expected LMD gained per single drone spent accelerating this room */
  lmdPerDrone: number;
  /** Expected gold consumed per single drone spent accelerating this room */
  goldPerDrone: number;
  /** Special trading mode description if applicable */
  specialMode: string | null;
  moraleCostPerHour: Record<string, number>;
}

export interface ManufactureRoomEval {
  roomIndex: number;
  item: ManufactureItemType;
  operators: string[];
  efficiencyBonusPct: number;
  speedMultiplier: number;
  capacityDelta: number;
  /** Pure gold bars / hour (when item === 'GOLD') */
  goldPerHour: number;
  /** EXP / hour (when item === 'EXP') */
  expPerHour: number;
  /** Production gained per drone (gold bars or EXP) */
  outputPerDrone: number;
  moraleCostPerHour: Record<string, number>;
}

export interface PowerRoomEval {
  roomIndex: number;
  operator: string | null;
  droneSpeedBonusPct: number;
  moraleCostPerHour: number;
  zeroMoraleAllowed: boolean;
}

export interface ShiftEvaluation {
  shiftIndex: number;
  params: IntermediateParams;
  tradingRooms: TradingRoomEval[];
  manufactureRooms: ManufactureRoomEval[];
  powerRooms: PowerRoomEval[];
  /** Total drones recovered per hour during this shift */
  dronesPerHour: number;
  /** Map of operatorId -> hourly morale drain during this shift (0 for workshop/training/dorm) */
  moraleDrainPerHour: Record<string, number>;
  /** Total LMD/hour before gold cap */
  rawLmdPerHour: number;
  /** Total gold consumed/hour by trading posts */
  rawGoldConsumedPerHour: number;
  /** Total gold produced/hour by gold factories */
  rawGoldProducedPerHour: number;
  /** Total EXP/hour by EXP factories */
  rawExpPerHour: number;
  /** Control center global dorm recovery bonus (/h) */
  globalDormRecoveryBonus: number;
  /** Number of dorm slots permanently occupied by dorm buff operators */
  dormBuffSlotsUsed: number;
}

export interface MoraleCheckResult {
  feasible: boolean;
  /** Total morale deficit across all shifts (0 when feasible) */
  totalDeficit: number;
  /** Maximum single-operator morale deficit */
  maxDeficit: number;
  /** Minimum morale reached at shift start (24.0 when feasible; < 24 indicates failure) */
  minStartMorale: number;
  /** Operators that could not recover to full morale in time */
  failingOperatorIds: string[];
  /** Peak number of workers needing dorm recovery simultaneously */
  peakDormDemand: number;
  /** Available dorm recovery slots per rotation */
  availableDormSlots: number;
  /** Whether Fiammetta swap was successfully scheduled */
  fiammettaActive: boolean;
}

export interface DroneAllocationSummary {
  totalDronesPerDay: number;
  dronesToGold: number;
  dronesToTrading: number;
  dronesToExp: number;
  /** Best trading room target (shiftIndex, roomIndex) if dronesToTrading > 0 */
  tradingTarget: { shiftIndex: number; roomIndex: number } | null;
  /** Best gold factory target if dronesToGold > 0 */
  goldTarget: { shiftIndex: number; roomIndex: number } | null;
  /** Best EXP factory target if dronesToExp > 0 */
  expTarget: { shiftIndex: number; roomIndex: number } | null;
}

export interface SimulationResult {
  plan: BaseSchedulePlan;
  shifts: ShiftEvaluation[];
  morale: MoraleCheckResult;
  drones: DroneAllocationSummary;
  /** Final net LMD earned per 24h (accounting for gold balance and drones) */
  lmdPerDay: number;
  /** Final net EXP earned per 24h (accounting for drones) */
  expPerDay: number;
  /** Pure gold produced per 24h (including drone acceleration) */
  goldProducedPerDay: number;
  /** Pure gold consumed per 24h (including drone acceleration, capped by supply) */
  goldConsumedPerDay: number;
  /** Net pure gold surplus per 24h (>= 0 unless severely gold starved) */
  goldBalancePerDay: number;
  /** True if even with all drones on gold, trading demand exceeds supply */
  goldStarved: boolean;
  /** Sanity equivalent per day from LMD (CE-6 basis) */
  lmdSanityPerDay: number;
  /** Sanity equivalent per day from EXP (LS-6 basis) */
  expSanityPerDay: number;
  /** Combined optimization objective: total sanity equivalent per 24h */
  totalSanityPerDay: number;
  /** Archetype / strategy summary label */
  strategySummary: string;
}

export interface PatternOptimizationResult {
  layout: BaseLayoutId;
  schedule: ShiftScheduleId;
  best: SimulationResult;
  elapsedMs: number;
  iterations: number;
}
