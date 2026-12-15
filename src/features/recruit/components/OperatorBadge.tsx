import { ExternalLink } from 'lucide-react';
import { useState } from 'react';
import { RARITY_STYLE } from '../constants.ts';
import type { RecruitOperator } from '../types.ts';

interface OperatorBadgeProps {
  operator: RecruitOperator;
  iconOnly?: boolean;
  compact?: boolean;
}

export function OperatorBadge({
  operator,
  iconOnly = false,
  compact = false,
}: OperatorBadgeProps) {
  const [imgError, setImgError] = useState(false);
  const style = RARITY_STYLE[operator.rarity];
  const tooltip = `${operator.name} (${style.label} ${operator.operatorClass})\nタグ: ${operator.tags.join(' / ')}`;

  if (iconOnly) {
    return (
      <a
        href={operator.wikiUrl}
        target="_blank"
        rel="noreferrer"
        title={tooltip}
        aria-label={`${operator.name} (${style.label} ${operator.operatorClass})`}
        className={`group relative block h-13 w-13 shrink-0 overflow-hidden rounded-lg border-[3px] bg-zinc-900 transition-transform hover:scale-105 hover:brightness-110 ${style.iconFrame}`}
      >
        {operator.iconPath && !imgError ? (
          <img
            src={operator.iconPath}
            alt={operator.name}
            loading="lazy"
            width={52}
            height={52}
            onError={() => setImgError(true)}
            className="h-full w-full object-cover"
          />
        ) : (
          <div
            className={`flex h-full w-full items-center justify-center text-sm font-bold ${style.text}`}
          >
            {operator.name.slice(0, 2)}
          </div>
        )}
      </a>
    );
  }

  return (
    <a
      href={operator.wikiUrl}
      target="_blank"
      rel="noreferrer"
      title={tooltip}
      className={`group flex items-center gap-2 rounded-lg border transition-all hover:brightness-115 ${style.border} ${style.bg} ${
        compact ? 'px-2 py-1' : 'px-2.5 py-1.5'
      }`}
    >
      {operator.iconPath && !imgError ? (
        <img
          src={operator.iconPath}
          alt={operator.name}
          loading="lazy"
          width={compact ? 28 : 36}
          height={compact ? 28 : 36}
          onError={() => setImgError(true)}
          className={`shrink-0 rounded-md border-2 bg-zinc-900 object-cover ${style.border} ${
            compact ? 'h-7 w-7' : 'h-9 w-9'
          }`}
        />
      ) : (
        <div
          className={`flex shrink-0 items-center justify-center rounded-md border-2 bg-zinc-900 text-xs font-bold ${style.border} ${style.text} ${
            compact ? 'h-7 w-7' : 'h-9 w-9'
          }`}
        >
          {operator.name.slice(0, 1)}
        </div>
      )}

      <div className="min-w-0 leading-tight">
        <div className="flex items-center gap-1">
          <span
            className={`truncate font-semibold text-zinc-100 ${
              compact ? 'text-xs' : 'text-xs sm:text-sm'
            }`}
          >
            {operator.name}
          </span>
          <ExternalLink className="h-3 w-3 shrink-0 text-zinc-500 opacity-0 transition-opacity group-hover:opacity-100" />
        </div>
        <div className="mt-0.5 flex items-center gap-1.5 text-[11px]">
          <span className={`font-bold ${style.text}`}>{style.label}</span>
          <span className="text-zinc-400">{operator.operatorClass}</span>
        </div>
      </div>
    </a>
  );
}
