import { ALL_RECRUIT_TAGS, CLASS_TAGS, MAX_INPUT_TAGS } from '../constants.ts';
import type { RecruitTag } from '../types.ts';

/**
 * Common OCR misreads & in-game variants mapped to canonical RecruitTag values.
 * In-game class tags appear with "タイプ" suffix (e.g. "先鋒タイプ").
 */
const ALIAS_ENTRIES: ReadonlyArray<{ pattern: string; tag: RecruitTag }> = [
  ...CLASS_TAGS.map((cls) => ({ pattern: `${cls}タイプ`, tag: cls })),
  ...CLASS_TAGS.map((cls) => ({ pattern: `${cls}夕イプ`, tag: cls })),
  ...CLASS_TAGS.map((cls) => ({ pattern: `${cls}タイブ`, tag: cls })),
  // Class confusions
  { pattern: '先蜂', tag: '先鋒' },
  { pattern: '先縫', tag: '先鋒' },
  { pattern: '光鋒', tag: '先鋒' },
  { pattern: '前街', tag: '前衛' },
  { pattern: '前衝', tag: '前衛' },
  { pattern: '重袋', tag: '重装' },
  { pattern: '重袈', tag: '重装' },
  { pattern: '狙摯', tag: '狙撃' },
  { pattern: '組撃', tag: '狙撃' },
  { pattern: '阻撃', tag: '狙撃' },
  { pattern: '術帥', tag: '術師' },
  { pattern: '述師', tag: '術師' },
  { pattern: '医寮', tag: '医療' },
  { pattern: '医瞭', tag: '医療' },
  { pattern: '補肋', tag: '補助' },
  { pattern: '捕助', tag: '補助' },
  { pattern: '特珠', tag: '特殊' },
  { pattern: '持殊', tag: '特殊' },
  // Position confusions
  { pattern: '近距雅', tag: '近距離' },
  { pattern: '近距誰', tag: '近距離' },
  { pattern: '近距雛', tag: '近距離' },
  { pattern: '近距', tag: '近距離' },
  { pattern: '遠距雅', tag: '遠距離' },
  { pattern: '遠距誰', tag: '遠距離' },
  { pattern: '遠距雛', tag: '遠距離' },
  { pattern: '達距離', tag: '遠距離' },
  { pattern: '遠距', tag: '遠距離' },
  // Trait & qualification confusions
  { pattern: 'C0ST回復', tag: 'COST回復' },
  { pattern: 'COST回複', tag: 'COST回復' },
  { pattern: 'COST回収', tag: 'COST回復' },
  { pattern: 'C05T', tag: 'COST回復' },
  { pattern: 'CO5T', tag: 'COST回復' },
  { pattern: 'COST', tag: 'COST回復' },
  { pattern: '高速再配直', tag: '高速再配置' },
  { pattern: '高遠再配置', tag: '高速再配置' },
  { pattern: '高速再配', tag: '高速再配置' },
  { pattern: '強制移勤', tag: '強制移動' },
  { pattern: '強制移働', tag: '強制移動' },
  { pattern: '強割移動', tag: '強制移動' },
  { pattern: '強制移', tag: '強制移動' },
  { pattern: '範困攻撃', tag: '範囲攻撃' },
  { pattern: '範園攻撃', tag: '範囲攻撃' },
  { pattern: '範囲攻繋', tag: '範囲攻撃' },
  { pattern: '範囲攻摯', tag: '範囲攻撃' },
  { pattern: '範囲攻', tag: '範囲攻撃' },
  { pattern: '爆尭力', tag: '爆発力' },
  { pattern: '爆登力', tag: '爆発力' },
  { pattern: '爆発', tag: '爆発力' },
  { pattern: '上級エリ', tag: '上級エリート' },
  { pattern: '上綴エリート', tag: '上級エリート' },
  { pattern: 'エリ一ト', tag: 'エリート' },
  { pattern: 'エリー卜', tag: 'エリート' },
  { pattern: 'ロボツト', tag: 'ロボット' },
  { pattern: '口ボット', tag: 'ロボット' },
  { pattern: '口ボツト', tag: 'ロボット' },
  { pattern: 'ロポット', tag: 'ロボット' },
  { pattern: 'ロボッ', tag: 'ロボット' },
  { pattern: '治寮', tag: '治療' },
  { pattern: '治瞭', tag: '治療' },
  { pattern: '防卸', tag: '防御' },
  { pattern: '防街', tag: '防御' },
  { pattern: '生有', tag: '生存' },
  { pattern: '支授', tag: '支援' },
  { pattern: '支緩', tag: '支援' },
  { pattern: '減遠', tag: '減速' },
  { pattern: '滅速', tag: '減速' },
  { pattern: '幸制', tag: '牽制' },
  { pattern: '率制', tag: '牽制' },
  { pattern: '挙制', tag: '牽制' },
  { pattern: '牽削', tag: '牽制' },
  { pattern: '羽化', tag: '弱化' },
  { pattern: '召換', tag: '召喚' },
  { pattern: '召還', tag: '召喚' },
  { pattern: '火刀', tag: '火力' },
  { pattern: '初朝', tag: '初期' },
  { pattern: '元索', tag: '元素' },
];

function normalizeOcrText(raw: string): string {
  return raw
    .normalize('NFKC')
    .replace(/[|｜!！_＿・･、,。.[\]「」『』()（）<>＜＞'"`~〜\-+=:;?？]/g, ' ')
    .replace(/0/g, 'O')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripTypeSuffix(compact: string): string {
  return compact.replace(/(タイプ|夕イプ|タイブ|夕イブ|タイフ|夕イフ)$/, '');
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  let prev = new Array<number>(n + 1);
  let curr = new Array<number>(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;

  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    [prev, curr] = [curr, prev];
  }
  return prev[n];
}

/**
 * Matches OCR output from a single isolated tag button box to one RecruitTag.
 * Returns null if the box appears to be a non-tag UI button (e.g. キャンセル / 募集開始).
 */
export function matchSingleTagBox(rawText: string): RecruitTag | null {
  const compact = normalizeOcrText(rawText).replace(/\s+/g, '');
  if (compact.length < 2) return null;

  const stripped = stripTypeSuffix(compact);

  // 1. Special handling for 上級エリート vs エリート:
  //    Check 上級エリート (including 1–2 char misreads of 上級 before エリート)
  //    BEFORE ever matching bare エリート, so ★6 Top Operator is never downgraded!
  if (
    compact.includes('上級エリート') ||
    compact.includes('上級エリ') ||
    (stripped.length >= 5 &&
      stripped.length <= 7 &&
      (levenshtein(stripped, '上級エリート') <= 1 ||
        ((stripped.includes('上') || stripped.includes('級')) &&
          levenshtein(stripped, '上級エリート') <= 2)))
  ) {
    return '上級エリート';
  }
  if (compact === 'エリート' || stripped === 'エリート') {
    return 'エリート';
  }

  // 2. Exact match against canonical tags (after stripping タイプ)
  for (const tag of ALL_RECRUIT_TAGS) {
    if (stripped === tag || compact === tag) {
      return tag;
    }
  }

  // 3. Alias / known OCR confusion match
  for (const { pattern, tag } of ALIAS_ENTRIES) {
    const normalizedPattern = normalizeOcrText(pattern).replace(/\s+/g, '');
    if (
      compact === normalizedPattern ||
      stripped === normalizedPattern ||
      compact.includes(normalizedPattern)
    ) {
      return tag;
    }
  }

  // 4. Canonical substring match (for noisy prefix/suffix characters)
  const longestFirst = [...ALL_RECRUIT_TAGS].sort(
    (a, b) => b.length - a.length,
  );
  for (const tag of longestFirst) {
    if (tag === 'エリート' && stripped.length >= 5) continue;
    if (stripped.includes(tag)) {
      return tag;
    }
  }

  // 5. Edit-distance match against all 29 canonical tags
  const scored = ALL_RECRUIT_TAGS.map((tag) => {
    const dist = levenshtein(stripped, tag);
    return { tag, dist, ratio: dist / Math.max(stripped.length, tag.length) };
  }).sort((a, b) => a.dist - b.dist || a.ratio - b.ratio);

  const best = scored[0];
  const second = scored[1];
  if (!best) return null;

  // For >= 5-char tags (上級エリート, 高速再配置, COST回復), allow up to 2 edits
  if (best.tag.length >= 5 && best.dist <= 2 && best.ratio <= 0.4) {
    return best.tag;
  }
  // For 3–4 char tags, allow 1 edit
  if (best.tag.length >= 3 && best.dist <= 1) {
    return best.tag;
  }
  // For 2-char tags, allow 1 edit ONLY when length is 2 and it is the unique closest tag
  // (e.g. 治寮 -> 治療 is dist 1 while 医療 is dist 2; avoids ambiguous matches).
  if (
    best.tag.length === 2 &&
    stripped.length === 2 &&
    best.dist === 1 &&
    (!second || second.dist > 1)
  ) {
    return best.tag;
  }

  return null;
}

interface CandidateMatch {
  tag: RecruitTag;
  score: number; // 0 = exact, lower is better
  position: number;
}

/**
 * Extracts up to 5 recruitment tags from multi-line / full-image OCR text.
 * Used as fallback when button box detection yields fewer than 5 tags.
 */
export function extractTagsFromOcrText(rawText: string): RecruitTag[] {
  const lines = rawText
    .split(/\r?\n/)
    .map((line) => normalizeOcrText(line))
    .filter((line) => line.length >= 2);

  const bestByTag = new Map<RecruitTag, CandidateMatch>();
  let globalOffset = 0;

  const recordMatch = (tag: RecruitTag, score: number, position: number) => {
    const existing = bestByTag.get(tag);
    if (!existing || score < existing.score) {
      bestByTag.set(tag, { tag, score, position });
    }
  };

  for (const line of lines) {
    // Also try matching whitespace-separated tokens individually
    const tokens = line.split(' ').filter((t) => t.length >= 2);
    for (let ti = 0; ti < tokens.length; ti++) {
      const single = matchSingleTagBox(tokens[ti]);
      if (single) {
        recordMatch(single, 0.08, globalOffset + ti);
      }
    }

    const compact = line.replace(/\s+/g, '');

    // 1. Special handling for 上級エリート vs エリート to avoid substring double-hit
    //    AND prevent 1-char typos like "上綴エリート" / "土級エリート" from matching bare エリート.
    let working = compact;
    const upperEliteIdx = working.indexOf('上級エリート');
    if (upperEliteIdx !== -1) {
      recordMatch('上級エリート', 0, globalOffset + upperEliteIdx);
      working = working.replaceAll('上級エリート', '######');
    } else if (working.includes('上級エリ')) {
      recordMatch(
        '上級エリート',
        0.1,
        globalOffset + working.indexOf('上級エリ'),
      );
      working = working.replaceAll('上級エリ', '####');
    }

    // Check 6-char windows with 1-char typo of 上級エリート BEFORE bare エリート
    // (dist <= 1 requires at least one of 上/級 to match, so adjacent tags like "重装エリート" won't false-match)
    if (working.length >= 6) {
      for (let i = 0; i <= working.length - 6; i++) {
        const slice = working.slice(i, i + 6);
        if (slice.includes('#')) continue;
        const dist = levenshtein(slice, '上級エリート');
        if (dist <= 1) {
          recordMatch('上級エリート', dist / 6, globalOffset + i);
          working = `${working.slice(0, i)}######${working.slice(i + 6)}`;
          break;
        }
      }
    }

    const eliteIdx = working.indexOf('エリート');
    if (eliteIdx !== -1) {
      recordMatch('エリート', 0, globalOffset + eliteIdx);
      working = working.replaceAll('エリート', '####');
    }

    // 2. Exact matches for aliases first
    for (const { pattern, tag } of ALIAS_ENTRIES) {
      const normalizedPattern = normalizeOcrText(pattern).replace(/\s+/g, '');
      const idx = working.indexOf(normalizedPattern);
      if (idx !== -1) {
        recordMatch(tag, 0.05, globalOffset + idx);
        working =
          working.slice(0, idx) +
          '#'.repeat(normalizedPattern.length) +
          working.slice(idx + normalizedPattern.length);
      }
    }

    // 3. Exact matches for canonical tags (longest first)
    const sortedCanonical = [...ALL_RECRUIT_TAGS]
      .filter((t) => t !== '上級エリート' && t !== 'エリート')
      .sort((a, b) => b.length - a.length);

    for (const tag of sortedCanonical) {
      const idx = working.indexOf(tag);
      if (idx !== -1) {
        recordMatch(tag, 0, globalOffset + idx);
        working =
          working.slice(0, idx) +
          '#'.repeat(tag.length) +
          working.slice(idx + tag.length);
      }
    }

    // 4. Sliding-window fuzzy match for >= 3 char tags
    const fuzzyCandidates = ALL_RECRUIT_TAGS.filter((t) => t.length >= 3);
    for (const tag of fuzzyCandidates) {
      if (bestByTag.has(tag)) continue;
      const maxDist = tag.length >= 5 ? 2 : 1;
      const winLen = tag.length;
      if (working.length < winLen) continue;

      for (let i = 0; i <= working.length - winLen; i++) {
        const slice = working.slice(i, i + winLen);
        if (slice.includes('#')) continue;
        const dist = levenshtein(slice, tag);
        if (dist <= maxDist) {
          recordMatch(tag, dist / tag.length, globalOffset + i);
          break;
        }
      }
    }

    globalOffset += compact.length + 1;
  }

  return Array.from(bestByTag.values())
    .sort((a, b) => {
      if (a.score !== b.score) return a.score - b.score;
      return a.position - b.position;
    })
    .slice(0, MAX_INPUT_TAGS)
    .map((m) => m.tag);
}
