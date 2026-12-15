import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { RecruitOperator } from '../types.ts';
import {
  calculateRecruitCombinations,
  generateTagCombinations,
} from './recruit.ts';

const SAMPLE_OPERATORS: RecruitOperator[] = [
  {
    id: 'thrm-ex',
    name: 'THRM-EX',
    rarity: 1,
    operatorClass: '特殊',
    tags: ['特殊', '近距離', '爆発力', 'ロボット'],
    addedAt: '2020/11/11',
    wikiUrl: 'https://arknights.wikiru.jp/?THRM-EX',
    iconPath: null,
  },
  {
    id: 'yato',
    name: 'ヤトウ',
    rarity: 2,
    operatorClass: '先鋒',
    tags: ['先鋒', '初期', '近距離'],
    addedAt: '2020/01/16',
    wikiUrl: 'https://arknights.wikiru.jp/?%E3%83%A4%E3%83%88%E3%82%A6',
    iconPath: null,
  },
  {
    id: 'melantha',
    name: 'メランサ',
    rarity: 3,
    operatorClass: '前衛',
    tags: ['前衛', '近距離', '火力', '生存'],
    addedAt: '2020/01/16',
    wikiUrl:
      'https://arknights.wikiru.jp/?%E3%83%A1%E3%83%A9%E3%83%B3%E3%82%B5',
    iconPath: null,
  },
  {
    id: 'gravel',
    name: 'グラベル',
    rarity: 4,
    operatorClass: '特殊',
    tags: ['特殊', '近距離', '高速再配置', '防御'],
    addedAt: '2020/01/16',
    wikiUrl:
      'https://arknights.wikiru.jp/?%E3%82%B0%E3%83%A9%E3%83%99%E3%83%AB',
    iconPath: null,
  },
  {
    id: 'vulcan',
    name: 'ヴァルカン',
    rarity: 5,
    operatorClass: '重装',
    tags: ['重装', 'エリート', '近距離', '生存', '防御', '火力'],
    addedAt: '2020/01/16',
    wikiUrl:
      'https://arknights.wikiru.jp/?%E3%83%B4%E3%82%A1%E3%83%AB%E3%82%AB%E3%83%B3',
    iconPath: null,
  },
  {
    id: 'silverash',
    name: 'シルバーアッシュ',
    rarity: 6,
    operatorClass: '前衛',
    tags: ['前衛', '上級エリート', '近距離', '火力', '支援'],
    addedAt: '2020/01/16',
    wikiUrl:
      'https://arknights.wikiru.jp/?%E3%82%B7%E3%83%AB%E3%83%90%E3%83%BC%E3%82%A2%E3%83%83%E3%82%B7%E3%83%A5',
    iconPath: null,
  },
];

describe('generateTagCombinations', () => {
  it('generates C(5,1)+C(5,2)+C(5,3) = 25 combinations for 5 tags', () => {
    const combos = generateTagCombinations([
      '近距離',
      '火力',
      '生存',
      '防御',
      '支援',
    ]);
    assert.equal(combos.length, 25);
    assert.ok(combos.every((c) => c.length >= 1 && c.length <= 3));
  });
});

describe('calculateRecruitCombinations', () => {
  it('excludes ★6 unless 上級エリート is present', () => {
    const results = calculateRecruitCombinations(SAMPLE_OPERATORS, [
      '前衛',
      '火力',
    ]);
    const guardDps = results.find(
      (r) =>
        r.tags.length === 2 &&
        r.tags.includes('前衛') &&
        r.tags.includes('火力'),
    );
    assert.ok(guardDps);
    assert.deepEqual(
      guardDps.operators.map((op) => op.id),
      ['melantha'],
    );
  });

  it('includes ★6 and ranks ★6 guarantee first when 上級エリート is selected', () => {
    const results = calculateRecruitCombinations(SAMPLE_OPERATORS, [
      '上級エリート',
      '火力',
      '近距離',
    ]);
    assert.equal(results[0]?.minRarity, 6);
    assert.deepEqual(
      results[0]?.operators.map((op) => op.id),
      ['silverash'],
    );
  });

  it('includes all rarities (any recruit time) and sorts operators by rarity ascending', () => {
    const results = calculateRecruitCombinations(SAMPLE_OPERATORS, ['近距離']);
    assert.equal(results.length, 1);
    assert.deepEqual(
      results[0]?.operators.map((op) => op.rarity),
      [1, 2, 3, 4, 5],
    );
  });

  it('marks 特殊 as guaranteed ★4+ (with ★1 robot) regardless of recruitment time', () => {
    const results = calculateRecruitCombinations(SAMPLE_OPERATORS, ['特殊']);
    assert.equal(results.length, 1);
    assert.equal(results[0]?.isGuaranteedHighRarity, true);
    assert.equal(results[0]?.minNonRobotRarity, 4);
    assert.equal(results[0]?.hasRobot, true);
    assert.deepEqual(
      results[0]?.operators.map((op) => op.id),
      ['thrm-ex', 'gravel'],
    );
  });

  it('marks ロボット as guaranteed ★1 robot', () => {
    const results = calculateRecruitCombinations(SAMPLE_OPERATORS, [
      'ロボット',
    ]);
    assert.equal(results.length, 1);
    assert.equal(results[0]?.isGuaranteedRobot, true);
  });

  it('ranks ★5 guarantee (防御+生存) above ★3+ combinations', () => {
    const results = calculateRecruitCombinations(SAMPLE_OPERATORS, [
      '防御',
      '生存',
      '火力',
    ]);
    assert.equal(results[0]?.minRarity, 5);
    assert.deepEqual(
      results[0]?.operators.map((op) => op.id),
      ['vulcan'],
    );
  });
});
