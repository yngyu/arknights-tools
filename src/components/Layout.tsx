import { Building2, Search, Sparkles, Users } from 'lucide-react';
import type { ReactNode } from 'react';

export type ToolTab = 'recruit' | 'roster' | 'base';

interface LayoutProps {
  activeTab: ToolTab;
  onSelectTab: (tab: ToolTab) => void;
  sourceUpdatedAt?: string | null;
  ownedCount?: number;
  children: ReactNode;
}

export function Layout({
  activeTab,
  onSelectTab,
  sourceUpdatedAt,
  ownedCount = 0,
  children,
}: LayoutProps) {
  return (
    <div className="min-h-screen flex flex-col bg-zinc-950 text-zinc-100">
      <header className="sticky top-0 z-30 border-b border-zinc-800/80 bg-zinc-950/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-amber-400/40 bg-amber-400/10 text-amber-300 shadow-sm">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-bold tracking-wider text-zinc-100 sm:text-lg">
                ARKNIGHTS UTILITY
              </h1>
              <p className="hidden text-xs text-zinc-400 sm:block">
                ドクター向けユーティリティ集
              </p>
            </div>
          </div>

          <nav className="flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900/80 p-1">
            <button
              type="button"
              onClick={() => onSelectTab('recruit')}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors cursor-pointer ${
                activeTab === 'recruit'
                  ? 'bg-amber-400/20 text-amber-200 border border-amber-400/40'
                  : 'text-zinc-400 hover:text-zinc-200 border border-transparent'
              }`}
            >
              <Search className="h-4 w-4" />
              <span>公開求人</span>
            </button>
            <button
              type="button"
              onClick={() => onSelectTab('roster')}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors cursor-pointer ${
                activeTab === 'roster'
                  ? 'bg-amber-400/20 text-amber-200 border border-amber-400/40'
                  : 'text-zinc-400 hover:text-zinc-200 border border-transparent'
              }`}
            >
              <Users className="h-4 w-4" />
              <span>所持キャラ</span>
              {ownedCount > 0 && (
                <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-zinc-300">
                  {ownedCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => onSelectTab('base')}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors cursor-pointer ${
                activeTab === 'base'
                  ? 'bg-amber-400/20 text-amber-200 border border-amber-400/40'
                  : 'text-zinc-400 hover:text-zinc-200 border border-transparent'
              }`}
            >
              <Building2 className="h-4 w-4" />
              <span>基地最適化</span>
            </button>
          </nav>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6">
        {children}
      </main>

      <footer className="border-t border-zinc-800/80 bg-zinc-950 py-4 text-xs text-zinc-500">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-2 px-4 sm:flex-row sm:px-6">
          <div>
            {sourceUpdatedAt ? `公開求人最終更新: ${sourceUpdatedAt}` : ''}
          </div>
          <div className="text-center sm:text-right">
            本サイトは非公式ファンツールです。ゲーム内画像・データの権利は
            HYPERGRYPH / Yostar に帰属します。
          </div>
        </div>
      </footer>
    </div>
  );
}
