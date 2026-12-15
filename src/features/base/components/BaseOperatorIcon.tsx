import { Flame, ZapOff } from 'lucide-react';
import { useState } from 'react';
import { RARITY_STYLE } from '../../recruit/constants.ts';
import type { BaseOperator, BaseRoomType } from '../types.ts';

interface BaseOperatorIconProps {
  operator: BaseOperator;
  roomType?: BaseRoomType;
  moraleDrainPerHour?: number;
  isFiammettaTarget?: boolean;
  isZeroMorale?: boolean;
  size?: 'sm' | 'md';
}

export function BaseOperatorIcon({
  operator,
  roomType,
  moraleDrainPerHour,
  isFiammettaTarget = false,
  isZeroMorale = false,
  size = 'md',
}: BaseOperatorIconProps) {
  const [imgError, setImgError] = useState(false);
  const style = RARITY_STYLE[operator.rarity];

  const relevantSkills = roomType
    ? operator.skills.filter((s) => s.roomType === roomType)
    : operator.skills;
  const shownSkills =
    relevantSkills.length > 0 ? relevantSkills : operator.skills;

  const tooltipLines: string[] = [
    `${operator.name} (${style.label} ${operator.operatorClass})`,
  ];
  if (isZeroMorale) {
    tooltipLines.push(
      '状態: 体力0常駐（ユーネクテス中枢＋承曦グレイ両立運用）',
    );
  } else if (moraleDrainPerHour !== undefined) {
    tooltipLines.push(`体力消費: ${moraleDrainPerHour.toFixed(2)} / 時間`);
  }
  if (isFiammettaTarget) {
    tooltipLines.push('フィアメッタ対象: シフト交代時に体力全回復で連続勤務');
  }
  for (const sk of shownSkills) {
    tooltipLines.push(`【${sk.buffName}】${sk.description}`);
  }
  if (operator.baseTags.length > 0) {
    tooltipLines.push(`基地タグ: ${operator.baseTags.join(', ')}`);
  }

  const sizeClass = size === 'sm' ? 'h-11 w-11' : 'h-12 w-12';
  const px = size === 'sm' ? 44 : 48;

  return (
    <a
      href={operator.wikiUrl}
      target="_blank"
      rel="noreferrer"
      title={tooltipLines.join('\n')}
      aria-label={`${operator.name} (${style.label})`}
      className={`group relative block ${sizeClass} shrink-0 overflow-hidden rounded-lg border-[3px] bg-zinc-900 transition-transform hover:scale-105 hover:brightness-110 ${style.iconFrame}`}
    >
      {operator.iconPath && !imgError ? (
        <img
          src={operator.iconPath}
          alt={operator.name}
          loading="lazy"
          width={px}
          height={px}
          onError={() => setImgError(true)}
          className={`h-full w-full object-cover ${isZeroMorale ? 'grayscale-[45%]' : ''}`}
        />
      ) : (
        <div
          className={`flex h-full w-full items-center justify-center text-xs font-bold ${style.text}`}
        >
          {operator.name.slice(0, 2)}
        </div>
      )}

      {isFiammettaTarget && (
        <span
          className="absolute right-0.5 bottom-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-orange-500 text-zinc-950 shadow"
          aria-hidden="true"
        >
          <Flame className="h-2.5 w-2.5" />
        </span>
      )}

      {isZeroMorale && (
        <span
          className="absolute top-0.5 right-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-cyan-400 text-zinc-950 shadow"
          aria-hidden="true"
        >
          <ZapOff className="h-2.5 w-2.5" />
        </span>
      )}
    </a>
  );
}
