import { AlertCircle, FileUp, Upload, X } from 'lucide-react';
import { type ChangeEvent, useEffect, useRef, useState } from 'react';
import { parseOwnedOperatorsImport } from '../storage.ts';
import type { Operator } from '../types.ts';

interface ImportModalProps {
  operators: readonly Operator[];
  onClose: () => void;
  onImported: (ownedIds: Set<string>, unknownEntries: string[]) => void;
}

export function ImportModal({
  operators,
  onClose,
  onImported,
}: ImportModalProps) {
  const [rawText, setRawText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    try {
      const text = await file.text();
      setRawText(text);
      setError(null);
    } catch {
      setError('ファイルの読み込みに失敗しました。');
    }
  };

  const handleSubmit = () => {
    const result = parseOwnedOperatorsImport(rawText, operators);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    onImported(result.ownedIds, result.unknownEntries);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-modal-title"
    >
      <div className="w-full max-w-lg rounded-2xl border border-zinc-700 bg-zinc-900 p-5 shadow-2xl">
        <div className="flex items-center justify-between gap-3 border-b border-zinc-800 pb-3">
          <div className="flex items-center gap-2">
            <Upload className="h-4 w-4 text-amber-300" />
            <h3
              id="import-modal-title"
              className="text-base font-bold text-zinc-100"
            >
              所持キャラクターをインポート
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="rounded-md p-1 text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-200 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-3">
          <p className="text-xs leading-relaxed text-zinc-400">
            エクスポートした JSON
            ファイルを読み込むか、JSONテキスト（またはオペレーター名の JSON
            配列）を貼り付けてください。現在の選択状態は上書きされます。
          </p>

          <div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:border-amber-400/50 hover:bg-zinc-700 cursor-pointer"
            >
              <FileUp className="h-3.5 w-3.5" />
              <span>JSON ファイルを選択</span>
            </button>
          </div>

          <textarea
            value={rawText}
            onChange={(event) => {
              setRawText(event.target.value);
              setError(null);
            }}
            rows={8}
            placeholder={
              '{\n  "version": 1,\n  "ownedIds": [...],\n  "ownedNames": ["イネス", "テキサス"]\n}'
            }
            className="w-full rounded-lg border border-zinc-700 bg-zinc-950 p-3 font-mono text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-amber-400/60 focus:outline-none"
          />

          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 p-2.5 text-xs text-rose-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              <span>{error}</span>
            </div>
          )}
        </div>

        <div className="mt-4 flex items-center justify-end gap-2 border-t border-zinc-800 pt-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-300 transition-colors hover:bg-zinc-800 cursor-pointer"
          >
            キャンセル
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            className="rounded-lg border border-amber-400/50 bg-amber-400/20 px-4 py-1.5 text-xs font-semibold text-amber-200 transition-colors hover:bg-amber-400/30 cursor-pointer"
          >
            インポート実行
          </button>
        </div>
      </div>
    </div>
  );
}
