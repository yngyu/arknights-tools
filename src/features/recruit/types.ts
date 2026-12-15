export type Rarity = 1 | 2 | 3 | 4 | 5 | 6;

export type OperatorClass =
  '先鋒' | '前衛' | '重装' | '狙撃' | '術師' | '医療' | '補助' | '特殊';

export type QualificationTag =
  '上級エリート' | 'エリート' | '初期' | 'ロボット';

export type PositionTag = '近距離' | '遠距離';

export type TraitTag =
  | '火力'
  | '生存'
  | '防御'
  | '治療'
  | '支援'
  | '範囲攻撃'
  | '減速'
  | '牽制'
  | '弱化'
  | 'COST回復'
  | '強制移動'
  | '爆発力'
  | '召喚'
  | '高速再配置'
  | '元素';

export type RecruitTag =
  QualificationTag | PositionTag | OperatorClass | TraitTag;

export interface RecruitOperator {
  /** Deterministic ASCII ID (used for icon filename and React keys) */
  id: string;
  name: string;
  rarity: Rarity;
  operatorClass: OperatorClass;
  /** All recruitment tags matching this operator (includes class, エリート/上級エリート, position, traits) */
  tags: RecruitTag[];
  addedAt: string;
  wikiUrl: string;
  /** Relative URL under public/, e.g. /img/operators/<id>.webp, or null if unavailable */
  iconPath: string | null;
}

export interface RecruitDataset {
  sourceUrl: string;
  sourceUpdatedAt: string | null;
  operatorCount: number;
  operators: RecruitOperator[];
}

export interface RecruitCombinationResult {
  tags: RecruitTag[];
  /** Matching operators sorted by rarity ascending (low rarity first) */
  operators: RecruitOperator[];
  /** Minimum rarity among all matching operators */
  minRarity: Rarity;
  /** Minimum rarity among matching operators excluding ★1 robots (null if ★1 only) */
  minNonRobotRarity: Rarity | null;
  maxRarity: Rarity;
  /** True when ★1 robot is included in the candidate pool */
  hasRobot: boolean;
  /** True when only ★4+ (or ★4+ with ★1 robot) operators can appear */
  isGuaranteedHighRarity: boolean;
  /** True when only ★1 robot operators can appear */
  isGuaranteedRobot: boolean;
}
