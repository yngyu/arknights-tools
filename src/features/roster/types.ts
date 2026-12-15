import type { OperatorClass, Rarity } from '../recruit/types.ts';

export interface Operator {
  /** Deterministic ASCII ID (shared across all tools & icon filenames) */
  id: string;
  name: string;
  rarity: Rarity;
  operatorClass: OperatorClass;
  subClass: string;
  wikiUrl: string;
  /** Relative URL under public/, e.g. /img/operators/<id>.webp, or null if unavailable */
  iconPath: string | null;
}

export interface OperatorDataset {
  sourceUrl: string;
  operatorCount: number;
  operators: Operator[];
}
