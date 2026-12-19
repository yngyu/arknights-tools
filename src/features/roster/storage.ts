import { CLASS_TAGS } from '../recruit/constants.ts';
import type { OperatorClass, Rarity } from '../recruit/types.ts';
import type { Operator } from './types.ts';

export const OWNED_OPERATORS_STORAGE_KEY = 'arknights-utility:owned-operators:v1';
export const OWNED_OPERATORS_EXPORT_VERSION = 1;

export const RARITY_DESC_ORDER: readonly Rarity[] = [6, 5, 4, 3, 2, 1];

const CLASS_ORDER = new Map<OperatorClass, number>(
  CLASS_TAGS.map((cls, idx) => [cls, idx]),
);

interface StoredOwnedOperators {
  version: 1;
  ownedIds: string[];
  updatedAt: string;
}

export interface OwnedOperatorsExport {
  version: 1;
  exportedAt: string;
  ownedIds: string[];
  ownedNames: string[];
}

export type ImportOwnedOperatorsResult =
  | {
      ok: true;
      ownedIds: Set<string>;
      matchedCount: number;
      unknownEntries: string[];
    }
  | {
      ok: false;
      error: string;
    };

export interface RarityClassGroup {
  operatorClass: OperatorClass;
  operators: Operator[];
}

export interface RaritySection {
  rarity: Rarity;
  operators: Operator[];
  classGroups: RarityClassGroup[];
}

export function loadOwnedOperatorIds(
  storage: Pick<Storage, 'getItem'> | null = typeof window !== 'undefined'
    ? window.localStorage
    : null,
): Set<string> {
  if (!storage) return new Set();
  try {
    const raw = storage.getItem(OWNED_OPERATORS_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed: unknown = JSON.parse(raw);
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      'ownedIds' in parsed &&
      Array.isArray((parsed as StoredOwnedOperators).ownedIds)
    ) {
      return new Set(
        (parsed as StoredOwnedOperators).ownedIds.filter(
          (id): id is string => typeof id === 'string' && id.length > 0,
        ),
      );
    }
    if (Array.isArray(parsed)) {
      return new Set(
        parsed.filter(
          (id): id is string => typeof id === 'string' && id.length > 0,
        ),
      );
    }
    return new Set();
  } catch {
    return new Set();
  }
}

export function saveOwnedOperatorIds(
  ownedIds: ReadonlySet<string>,
  storage: Pick<Storage, 'setItem'> | null = typeof window !== 'undefined'
    ? window.localStorage
    : null,
): boolean {
  if (!storage) return false;
  try {
    const payload: StoredOwnedOperators = {
      version: OWNED_OPERATORS_EXPORT_VERSION,
      ownedIds: Array.from(ownedIds).sort(),
      updatedAt: new Date().toISOString(),
    };
    storage.setItem(OWNED_OPERATORS_STORAGE_KEY, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

export function serializeOwnedOperatorsExport(
  ownedIds: ReadonlySet<string>,
  operators: readonly Operator[],
  now: Date = new Date(),
): string {
  const orderedOwned = operators.filter((op) => ownedIds.has(op.id));
  const payload: OwnedOperatorsExport = {
    version: OWNED_OPERATORS_EXPORT_VERSION,
    exportedAt: now.toISOString(),
    ownedIds: orderedOwned.map((op) => op.id),
    ownedNames: orderedOwned.map((op) => op.name),
  };
  return `${JSON.stringify(payload, null, 2)}\n`;
}

export function parseOwnedOperatorsImport(
  rawText: string,
  operators: readonly Operator[],
): ImportOwnedOperatorsResult {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return { ok: false, error: 'インポートする JSON データが空です。' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return {
      ok: false,
      error:
        'JSON の形式が正しくありません。エクスポートした JSON を指定してください。',
    };
  }

  const byId = new Map<string, Operator>();
  const byName = new Map<string, Operator>();
  for (const op of operators) {
    byId.set(op.id, op);
    byName.set(op.name, op);
  }

  const matched = new Set<string>();
  const unknownEntries: string[] = [];

  if (Array.isArray(parsed)) {
    for (const item of parsed) {
      if (typeof item !== 'string') {
        return {
          ok: false,
          error:
            '配列インポートはオペレーター ID または名前の文字列配列である必要があります。',
        };
      }
      const key = item.trim();
      if (!key) continue;
      const op = byId.get(key) ?? byName.get(key);
      if (op) {
        matched.add(op.id);
      } else {
        unknownEntries.push(key);
      }
    }
    return {
      ok: true,
      ownedIds: matched,
      matchedCount: matched.size,
      unknownEntries,
    };
  }

  if (typeof parsed !== 'object' || parsed === null) {
    return {
      ok: false,
      error: 'JSON オブジェクトまたは文字列配列を指定してください。',
    };
  }

  const record = parsed as Record<string, unknown>;
  const hasOwnedIds = Array.isArray(record.ownedIds);
  const hasOwnedNames = Array.isArray(record.ownedNames);

  if (!hasOwnedIds && !hasOwnedNames) {
    return {
      ok: false,
      error:
        'ownedIds または ownedNames 配列が見つかりません。エクスポート形式を確認してください。',
    };
  }

  const idList = hasOwnedIds ? (record.ownedIds as unknown[]) : [];
  const nameList = hasOwnedNames ? (record.ownedNames as unknown[]) : [];
  const pairedLength =
    hasOwnedIds && hasOwnedNames && idList.length === nameList.length
      ? idList.length
      : 0;

  if (pairedLength > 0) {
    for (let i = 0; i < pairedLength; i += 1) {
      const rawId = idList[i];
      const rawName = nameList[i];
      const idKey = typeof rawId === 'string' ? rawId.trim() : '';
      const nameKey = typeof rawName === 'string' ? rawName.trim() : '';
      if (!idKey && !nameKey) continue;
      const op =
        (idKey ? (byId.get(idKey) ?? byName.get(idKey)) : undefined) ??
        (nameKey ? (byName.get(nameKey) ?? byId.get(nameKey)) : undefined);
      if (op) {
        matched.add(op.id);
      } else {
        unknownEntries.push(nameKey || idKey);
      }
    }
  } else {
    const unresolvedIds: string[] = [];
    if (hasOwnedIds) {
      for (const item of idList) {
        if (typeof item !== 'string') continue;
        const key = item.trim();
        if (!key) continue;
        const op = byId.get(key) ?? byName.get(key);
        if (op) {
          matched.add(op.id);
        } else {
          unresolvedIds.push(key);
        }
      }
    }

    let resolvedFromNames = 0;
    if (hasOwnedNames) {
      for (const item of nameList) {
        if (typeof item !== 'string') continue;
        const key = item.trim();
        if (!key) continue;
        const op = byName.get(key) ?? byId.get(key);
        if (op) {
          if (!matched.has(op.id)) {
            matched.add(op.id);
            resolvedFromNames += 1;
          }
        } else {
          unknownEntries.push(key);
        }
      }
    }

    // Only report unresolved IDs that were not recovered via ownedNames
    const remainingUnresolved = Math.max(
      0,
      unresolvedIds.length - resolvedFromNames,
    );
    for (let i = 0; i < remainingUnresolved; i += 1) {
      const entry = unresolvedIds[i];
      if (entry) unknownEntries.push(entry);
    }
  }

  return {
    ok: true,
    ownedIds: matched,
    matchedCount: matched.size,
    unknownEntries,
  };
}

export function sortOperatorsByRarityAndClass(
  operators: readonly Operator[],
): Operator[] {
  return [...operators].sort((a, b) => {
    if (a.rarity !== b.rarity) {
      return b.rarity - a.rarity;
    }
    const classDiff =
      (CLASS_ORDER.get(a.operatorClass) ?? 99) -
      (CLASS_ORDER.get(b.operatorClass) ?? 99);
    if (classDiff !== 0) return classDiff;
    return a.name.localeCompare(b.name, 'ja');
  });
}

export function groupOperatorsByRarityAndClass(
  operators: readonly Operator[],
): RaritySection[] {
  const sorted = sortOperatorsByRarityAndClass(operators);
  const byRarity = new Map<Rarity, Operator[]>();
  for (const op of sorted) {
    const list = byRarity.get(op.rarity) ?? [];
    list.push(op);
    byRarity.set(op.rarity, list);
  }

  const sections: RaritySection[] = [];
  for (const rarity of RARITY_DESC_ORDER) {
    const rarityOps = byRarity.get(rarity);
    if (!rarityOps || rarityOps.length === 0) continue;

    const byClass = new Map<OperatorClass, Operator[]>();
    for (const op of rarityOps) {
      const list = byClass.get(op.operatorClass) ?? [];
      list.push(op);
      byClass.set(op.operatorClass, list);
    }

    const classGroups: RarityClassGroup[] = [];
    for (const operatorClass of CLASS_TAGS) {
      const classOps = byClass.get(operatorClass);
      if (classOps && classOps.length > 0) {
        classGroups.push({ operatorClass, operators: classOps });
      }
    }

    sections.push({ rarity, operators: rarityOps, classGroups });
  }

  return sections;
}
