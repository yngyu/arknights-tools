import type {
  OperatorClass,
  PositionTag,
  QualificationTag,
  Rarity,
  RecruitTag,
  TraitTag,
} from './types.ts';

export const QUALIFICATION_TAGS = [
  '上級エリート',
  'エリート',
  'ロボット',
  '初期',
] as const satisfies readonly QualificationTag[];

export const POSITION_TAGS = [
  '近距離',
  '遠距離',
] as const satisfies readonly PositionTag[];

export const CLASS_TAGS = [
  '先鋒',
  '前衛',
  '重装',
  '狙撃',
  '術師',
  '医療',
  '補助',
  '特殊',
] as const satisfies readonly OperatorClass[];

export const TRAIT_TAGS = [
  '火力',
  '生存',
  '防御',
  '治療',
  '支援',
  '範囲攻撃',
  '減速',
  '牽制',
  '弱化',
  'COST回復',
  '強制移動',
  '爆発力',
  '召喚',
  '高速再配置',
  '元素',
] as const satisfies readonly TraitTag[];

export const ALL_RECRUIT_TAGS = [
  ...QUALIFICATION_TAGS,
  ...POSITION_TAGS,
  ...CLASS_TAGS,
  ...TRAIT_TAGS,
] as const satisfies readonly RecruitTag[];

export const ALL_RECRUIT_TAG_SET: ReadonlySet<string> = new Set(
  ALL_RECRUIT_TAGS,
);

export const TAG_GROUPS: ReadonlyArray<{
  id: 'qualification' | 'position' | 'class' | 'trait';
  label: string;
  tags: readonly RecruitTag[];
}> = [
  { id: 'qualification', label: '資格・特殊', tags: QUALIFICATION_TAGS },
  { id: 'position', label: '配置', tags: POSITION_TAGS },
  { id: 'class', label: '職業', tags: CLASS_TAGS },
  { id: 'trait', label: '特性', tags: TRAIT_TAGS },
];

export const MAX_INPUT_TAGS = 5;
export const MAX_COMBINATION_SIZE = 3;

export const RARITY_STYLE: Record<
  Rarity,
  {
    badge: string;
    border: string;
    iconFrame: string;
    swatch: string;
    bg: string;
    text: string;
    label: string;
  }
> = {
  6: {
    badge: 'bg-orange-500/20 text-orange-300 border-orange-500/50',
    border: 'border-orange-500/70',
    iconFrame:
      'border-orange-500 ring-2 ring-orange-500/50 shadow-md shadow-orange-500/25',
    swatch: 'bg-orange-500',
    bg: 'bg-orange-500/10',
    text: 'text-orange-300',
    label: '★6',
  },
  5: {
    badge: 'bg-amber-400/20 text-amber-300 border-amber-400/50',
    border: 'border-amber-400/70',
    iconFrame:
      'border-amber-400 ring-2 ring-amber-400/45 shadow-md shadow-amber-400/20',
    swatch: 'bg-amber-400',
    bg: 'bg-amber-400/10',
    text: 'text-amber-300',
    label: '★5',
  },
  4: {
    badge: 'bg-violet-400/20 text-violet-300 border-violet-400/50',
    border: 'border-violet-400/70',
    iconFrame: 'border-violet-400 ring-1 ring-violet-400/40',
    swatch: 'bg-violet-400',
    bg: 'bg-violet-400/10',
    text: 'text-violet-300',
    label: '★4',
  },
  3: {
    badge: 'bg-sky-400/20 text-sky-300 border-sky-400/40',
    border: 'border-sky-400/60',
    iconFrame: 'border-sky-400',
    swatch: 'bg-sky-400',
    bg: 'bg-sky-400/10',
    text: 'text-sky-300',
    label: '★3',
  },
  2: {
    badge: 'bg-emerald-400/20 text-emerald-300 border-emerald-400/40',
    border: 'border-emerald-400/60',
    iconFrame: 'border-emerald-400',
    swatch: 'bg-emerald-400',
    bg: 'bg-emerald-400/10',
    text: 'text-emerald-300',
    label: '★2',
  },
  1: {
    badge: 'bg-zinc-400/20 text-zinc-200 border-zinc-400/50',
    border: 'border-zinc-300/70',
    iconFrame: 'border-zinc-300',
    swatch: 'bg-zinc-300',
    bg: 'bg-zinc-500/15',
    text: 'text-zinc-200',
    label: '★1',
  },
};

export function isRecruitTag(value: string): value is RecruitTag {
  return ALL_RECRUIT_TAG_SET.has(value);
}
