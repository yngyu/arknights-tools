import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  groupOperatorsByRarityAndClass,
  loadOwnedOperatorIds,
  OWNED_OPERATORS_STORAGE_KEY,
  parseOwnedOperatorsImport,
  saveOwnedOperatorIds,
  serializeOwnedOperatorsExport,
} from './storage.ts';
import type { Operator } from './types.ts';

const SAMPLE_OPERATORS: Operator[] = [
  {
    id: 'op-exia',
    name: 'エクシア',
    rarity: 6,
    operatorClass: '狙撃',
    subClass: '速射手',
    wikiUrl:
      'https://arknights.wikiru.jp/?%E3%82%A8%E3%82%AF%E3%82%B7%E3%82%A2',
    iconPath: '/img/operators/op-exia.webp',
  },
  {
    id: 'op-ines',
    name: 'イネス',
    rarity: 6,
    operatorClass: '先鋒',
    subClass: '偵察兵',
    wikiUrl: 'https://arknights.wikiru.jp/?%E3%82%A4%E3%83%8D%E3%82%B9',
    iconPath: '/img/operators/op-ines.webp',
  },
  {
    id: 'op-texas',
    name: 'テキサス',
    rarity: 5,
    operatorClass: '先鋒',
    subClass: '先駆兵',
    wikiUrl:
      'https://arknights.wikiru.jp/?%E3%83%86%E3%82%AD%E3%82%B5%E3%82%B9',
    iconPath: '/img/operators/op-texas.webp',
  },
  {
    id: 'op-myrtle',
    name: 'テンニンカ',
    rarity: 4,
    operatorClass: '先鋒',
    subClass: '旗手',
    wikiUrl:
      'https://arknights.wikiru.jp/?%E3%83%86%E3%83%B3%E3%83%8B%E3%83%B3%E3%82%AB',
    iconPath: '/img/operators/op-myrtle.webp',
  },
  {
    id: 'op-lappland',
    name: 'ラップランド',
    rarity: 5,
    operatorClass: '前衛',
    subClass: '領主',
    wikiUrl:
      'https://arknights.wikiru.jp/?%E3%83%A9%E3%83%83%E3%83%97%E3%83%A9%E3%83%B3%E3%83%89',
    iconPath: '/img/operators/op-lappland.webp',
  },
];

describe('groupOperatorsByRarityAndClass', () => {
  it('groups operators by rarity descending and class order ascending', () => {
    const sections = groupOperatorsByRarityAndClass(SAMPLE_OPERATORS);
    assert.deepEqual(
      sections.map((s) => s.rarity),
      [6, 5, 4],
    );

    // ★6: 先鋒 (イネス) before 狙撃 (エクシア)
    assert.deepEqual(
      sections[0]?.classGroups.map((g) => g.operatorClass),
      ['先鋒', '狙撃'],
    );
    assert.deepEqual(
      sections[0]?.operators.map((op) => op.name),
      ['イネス', 'エクシア'],
    );

    // ★5: 先鋒 (テキサス) before 前衛 (ラップランド)
    assert.deepEqual(
      sections[1]?.classGroups.map((g) => g.operatorClass),
      ['先鋒', '前衛'],
    );
  });
});

describe('localStorage persistence helpers', () => {
  it('saves and loads owned operator IDs cleanly', () => {
    const store = new Map<string, string>();
    const mockStorage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
    };

    const ok = saveOwnedOperatorIds(
      new Set(['op-texas', 'op-ines']),
      mockStorage,
    );
    assert.equal(ok, true);
    assert.ok(store.has(OWNED_OPERATORS_STORAGE_KEY));

    const loaded = loadOwnedOperatorIds(mockStorage);
    assert.deepEqual(Array.from(loaded).sort(), ['op-ines', 'op-texas']);
  });

  it('returns an empty set on malformed JSON in storage', () => {
    const mockStorage = {
      getItem: () => '{broken json',
    };
    const loaded = loadOwnedOperatorIds(mockStorage);
    assert.equal(loaded.size, 0);
  });
});

describe('export and import serialization', () => {
  it('round-trips exported JSON cleanly', () => {
    const owned = new Set(['op-ines', 'op-texas']);
    const json = serializeOwnedOperatorsExport(
      owned,
      SAMPLE_OPERATORS,
      new Date('2026-12-14T00:00:00.000Z'),
    );

    const parsed = JSON.parse(json) as {
      version: number;
      ownedIds: string[];
      ownedNames: string[];
    };
    assert.equal(parsed.version, 1);
    assert.deepEqual(parsed.ownedIds, ['op-ines', 'op-texas']);
    assert.deepEqual(parsed.ownedNames, ['イネス', 'テキサス']);

    const imported = parseOwnedOperatorsImport(json, SAMPLE_OPERATORS);
    assert.equal(imported.ok, true);
    if (imported.ok) {
      assert.equal(imported.matchedCount, 2);
      assert.deepEqual(imported.unknownEntries, []);
      assert.deepEqual(Array.from(imported.ownedIds).sort(), [
        'op-ines',
        'op-texas',
      ]);
    }
  });

  it('supports importing by operator name list and reports unknown entries', () => {
    const raw = JSON.stringify(['イネス', 'テンニンカ', '存在しないキャラ']);
    const result = parseOwnedOperatorsImport(raw, SAMPLE_OPERATORS);
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.deepEqual(Array.from(result.ownedIds).sort(), [
        'op-ines',
        'op-myrtle',
      ]);
      assert.deepEqual(result.unknownEntries, ['存在しないキャラ']);
    }
  });

  it('rejects invalid JSON or unsupported objects', () => {
    const badJson = parseOwnedOperatorsImport('{not-json', SAMPLE_OPERATORS);
    assert.equal(badJson.ok, false);

    const missingKeys = parseOwnedOperatorsImport(
      JSON.stringify({ version: 1 }),
      SAMPLE_OPERATORS,
    );
    assert.equal(missingKeys.ok, false);
  });

  it('recovers renamed IDs via paired ownedNames without false warnings and honors appended ownedNames', () => {
    // 1) Paired fallback: stale ID recovered by matching ownedNames[i]
    const renamed = JSON.stringify({
      version: 1,
      ownedIds: ['stale-id-ines', 'op-texas'],
      ownedNames: ['イネス', 'テキサス'],
    });
    const res1 = parseOwnedOperatorsImport(renamed, SAMPLE_OPERATORS);
    assert.equal(res1.ok, true);
    if (res1.ok) {
      assert.deepEqual(Array.from(res1.ownedIds).sort(), [
        'op-ines',
        'op-texas',
      ]);
      assert.deepEqual(res1.unknownEntries, []);
    }

    // 2) User manually appends a name to ownedNames while keeping ownedIds intact
    const appended = JSON.stringify({
      version: 1,
      ownedIds: ['op-ines'],
      ownedNames: ['イネス', 'エクシア'],
    });
    const res2 = parseOwnedOperatorsImport(appended, SAMPLE_OPERATORS);
    assert.equal(res2.ok, true);
    if (res2.ok) {
      assert.deepEqual(Array.from(res2.ownedIds).sort(), [
        'op-exia',
        'op-ines',
      ]);
      assert.deepEqual(res2.unknownEntries, []);
    }
  });
});
