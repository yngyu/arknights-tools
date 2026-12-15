# Arknights Tools

アークナイツ（Arknights）向けの非公式 Web ツール集です。

## 機能

- **公開求人シミュレーター (`/`)**
  - `Ctrl+V` でクリップボードのスクリーンショット（全画面 / タグ部分切り抜き両対応）を貼り付けるだけで、ブラウザ内 OCR（`tesseract.js` + Canvas 前処理）により最大 5 タグを自動選択
  - 選択した最大 5 タグから 1〜3 タグの組み合わせ（最大 25 通り）を計算し、確定枠を優先表示・各組み合わせ内は低レア順にアイコン＋レアリティ枠色で表示
  - オペレーター名前・タグ逆引き検索、URL クエリ同期（`?tags=...`）
  - GitHub Actions により毎日 **16:00 JST** に `arknights.wikiru.jp`・`ArknightsGamedata` から最新データを自動同期
- **所持キャラクター設定 (`/operators`)**
  - 日本版実装済みの全オペレーターをレアリティ降順（★6→★1）× 職業順（先鋒→特殊）でアイコン表示・トグル選択
  - 全て選択 / 全て選択解除、レアリティ別・職業別の一括操作、フィルタ検索
  - `localStorage` 自動保存および JSON インポート・エクスポート
- **基地シフト最適化 (`/base`)**
  - 所持キャラクターをもとに、`153` / `243` × 1 日 1 交代 / 2 交代の 4 パターンについて、CE-6 / LS-6 換算の日次理性効率が最大となる 2〜3 シフト編成をブラウザ内の Web Worker で高速探索
  - 知覚情報・俗世之憂・各種陣営シナジー・異格仕様・フィアメッタ体力交換・Lancet-2（体力 0 運用）・2 ループ昼夜宿舎回復判定・ドローン配分（上限 200）を考慮

## 技術スタック

- Node.js LTS (`.nvmrc`: `lts/lithium` / v26)
- `pnpm@12.18.0`
- TypeScript + React 19 + Vite + Tailwind CSS v4 + Biome
- `tesseract.js`（クライアント完結 OCR）
- `cheerio` + `sharp`（データ & アイコン同期スクリプト）
- Docker (`nginx:1-alpine` マルチステージビルド、`linux/amd64` / `linux/arm64`)

## ローカル開発

```bash
pnpm install
pnpm run sync-data  # オペレーターデータとアイコン（public/img/operators/）を同期
pnpm run dev        # 開発サーバー起動 (http://localhost:5173)
```

その他のコマンド:

```bash
pnpm run lint       # Biome lint
pnpm run format     # Biome format
pnpm run typecheck  # TypeScript 型チェック
pnpm test           # ユニットテスト実行
pnpm run build      # 本番ビルド (dist/)
```

> オペレーターアイコン（`public/img/operators/`）はリポジトリに含めていません。初回開発時やローカルでのコンテナビルド前に `pnpm run sync-data` を実行してください（GitHub Actions の `Deployment` ワークフローではビルド前に自動取得します）。

## コンテナビルド

```bash
pnpm run sync-data
docker build -t arknights-tools:local .
docker run --rm -p 8080:80 arknights-tools:local
```

- ヘルスチェックエンドポイント: `GET /healthz`（`200 ok`）
- `main` / `master` への push およびデータ更新時に GitHub Actions（`.github/workflows/deploy.yaml`）が `ghcr.io/<owner>/arknights-tools:latest`（`linux/amd64`, `linux/arm64`）をビルド・プッシュします。

## ライセンス・免責事項

- 本リポジトリのソースコードは [MIT License](./LICENSE) のもとで公開されています。
- **本プロジェクトは非公式のファンツールです。** 使用しているゲーム内画像・キャラクター情報・ゲームデータ等の知的財産権は **HYPERGRYPH** および **Yostar** に帰属します（MIT ライセンスはこれらに適用されません）。
