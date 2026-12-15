import {
  CLASS_TAGS,
  MAX_COMBINATION_SIZE,
  MAX_INPUT_TAGS,
} from '../constants.ts';
import type {
  Rarity,
  RecruitCombinationResult,
  RecruitOperator,
  RecruitTag,
} from '../types.ts';

const CLASS_ORDER = new Map<string, number>(
  CLASS_TAGS.map((cls, idx) => [cls, idx]),
);

/**
 * Generates all non-empty subsets of `tags` with size 1..maxSize.
 */
export function generateTagCombinations(
  tags: readonly RecruitTag[],
  maxSize: number = MAX_COMBINATION_SIZE,
): RecruitTag[][] {
  const unique = Array.from(new Set(tags)).slice(0, MAX_INPUT_TAGS);
  const results: RecruitTag[][] = [];
  const limit = Math.min(unique.length, maxSize);

  const backtrack = (start: number, current: RecruitTag[]) => {
    if (current.length > 0) {
      results.push([...current]);
    }
    if (current.length === limit) return;
    for (let i = start; i < unique.length; i++) {
      current.push(unique[i]);
      backtrack(i + 1, current);
      current.pop();
    }
  };

  backtrack(0, []);
  return results;
}

export function operatorMatchesCombination(
  operator: RecruitOperator,
  combination: readonly RecruitTag[],
): boolean {
  const hasUpperElite = combination.includes('上級エリート');
  if (operator.rarity === 6 && !hasUpperElite) {
    return false;
  }
  return combination.every((tag) => operator.tags.includes(tag));
}

function getCombinationPriority(result: RecruitCombinationResult): number {
  const effectiveMin = result.minNonRobotRarity;
  if (effectiveMin === 6) return 100;
  if (effectiveMin === 5) return 90;
  if (effectiveMin === 4) return 80;
  if (result.isGuaranteedRobot) return 70;
  return (effectiveMin ?? result.minRarity) * 10;
}

/**
 * Sort operators by rarity ASCENDING (★1 -> ★6) so low-rarity operators appear
 * immediately on the left — making it obvious at a glance whether a combination
 * is polluted by low-rarity drops.
 */
function compareOperatorsAsc(a: RecruitOperator, b: RecruitOperator): number {
  if (a.rarity !== b.rarity) return a.rarity - b.rarity;
  const classDiff =
    (CLASS_ORDER.get(a.operatorClass) ?? 99) -
    (CLASS_ORDER.get(b.operatorClass) ?? 99);
  if (classDiff !== 0) return classDiff;
  return a.name.localeCompare(b.name, 'ja');
}

export function calculateRecruitCombinations(
  allOperators: readonly RecruitOperator[],
  selectedTags: readonly RecruitTag[],
): RecruitCombinationResult[] {
  const combinations = generateTagCombinations(selectedTags);
  const results: RecruitCombinationResult[] = [];

  for (const combination of combinations) {
    const matched = allOperators
      .filter((op) => operatorMatchesCombination(op, combination))
      .sort(compareOperatorsAsc);

    if (matched.length === 0) continue;

    let minRarity: Rarity = 6;
    let maxRarity: Rarity = 1;
    let minNonRobotRarity: Rarity | null = null;
    let hasRobot = false;

    for (const op of matched) {
      if (op.rarity < minRarity) minRarity = op.rarity;
      if (op.rarity > maxRarity) maxRarity = op.rarity;
      if (op.rarity === 1) {
        hasRobot = true;
      } else if (minNonRobotRarity === null || op.rarity < minNonRobotRarity) {
        minNonRobotRarity = op.rarity;
      }
    }

    const isGuaranteedRobot = maxRarity === 1;
    const isGuaranteedHighRarity =
      minNonRobotRarity !== null && minNonRobotRarity >= 4;

    results.push({
      tags: combination,
      operators: matched,
      minRarity,
      minNonRobotRarity,
      maxRarity,
      hasRobot,
      isGuaranteedHighRarity,
      isGuaranteedRobot,
    });
  }

  results.sort((a, b) => {
    const prioDiff = getCombinationPriority(b) - getCombinationPriority(a);
    if (prioDiff !== 0) return prioDiff;

    if (a.maxRarity !== b.maxRarity) return b.maxRarity - a.maxRarity;
    if (a.operators.length !== b.operators.length) {
      return a.operators.length - b.operators.length;
    }
    return a.tags.length - b.tags.length;
  });

  return results;
}
