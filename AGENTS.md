# AGENTS.md

このリポジトリ（`battle-app`）でコードの追加・修正を行う際の共通ガイドラインです。

---

## 1. コメント規約（最重要：History を書かず、Why を書く）

コンテキスト（KV キャッシュ）の肥大化と、古い仕様記述による誤認識を防ぐため、コメントは以下のルールを厳守してください。

### 書かないこと（NG）

1. **変更履歴・開発ステップ番号（History）**
   - `Step UI-3`, `Step Net-2`, `Step B-3` のような実装フェーズ番号は書かない。
   - 「以前は〇〇だったが変更」「旧 △△ を統合」「末尾追記のみ」といった差分メモは書かない（履歴は Git に任せる）。
2. **コードを読めば分かる自明な説明（What）**
   - `// ヘッダー`, `// モーダルを閉じる`, `// ポーリング間隔: 1000ms` のような翻訳コメントは書かない。
3. **過剰な装飾・長文サマリ**
   - 長大な区切り線（`// ===== ... =====`）や、実装内容をそのまま繰り返すファイル先頭コメントは避ける。

### 書くこと（OK）

コードだけでは意図が読み取れず、将来の変更で壊しやすい **「理由（Why）・制約・外部仕様」** だけを簡潔（1〜2行）に書く。

- **タイミング・描画制約**（例：アニメーション再生時間は 440ms 以内に収める、`null` を返して次回 CSS アニメーションを再発火させる等）
- **ブラウザ・デバイス固有の対策**（例：iOS Safari の自動再生制限、`object-fit: cover` のクロップ補正、Web Audio のプチノイズ防止等）
- **外部仕様・互換性**（例：ONNX モデルの入出力テンソル形式、単体テスト互換のための `re-export` 等）
- **ツール制御ディレクティブ**（例：`// eslint-disable-next-line ...` は維持する）

### 良い例・悪い例

```js
// NG（History・自明な What）
// Step UI-8: 旧実装のタイマー不整合を修正。setInterval で 250ms ごとに呼ぶ。
const timerId = window.setInterval(tick, FRAME_INTERVAL_MS);

// OK（Why・制約のみ）
// 映像未準備でスキップされても自動復帰できるよう setInterval + 実行中ガードを使う
const timerId = window.setInterval(tick, FRAME_INTERVAL_MS);
```

---

## 2. 変更時の衛生ルール

- **旧仕様の残骸を残さない**：UI やロジックを置き換えた際は、使われなくなったコンポーネント・CSS セレクタ・ヘルパー関数をリポジトリ全体で参照ゼロを確認したうえで同時に削除する。
- **巨大な静的パーツの分離**：ロジックと無関係な大きい SVG や固定データは、画面コンポーネントに直書きせず別ファイルへ切り出す。

---

## 3. 検証コマンド

コードを変更したら、完了報告前に以下を実行して回帰がないことを確認してください。

```bash
# 本番ビルド
npm run build

# 純粋関数の単体テスト（Vite SSR で実コードを import）
node verify-unit.mjs
node test-fatigue.mjs
node verify-effectiveness.mjs

# サーバーロジックの単体テスト
node server/testCpuAgent.js
node server/db/testDb.js
node server/db/testOcrSearch.js
node server/services/testCpuRoomBattle.js
node server/services/testPickOcrParser.js
node server/services/testRoomBattle.js
node server/services/testRustfsStore.js

# モックサーバーを使った E2E テスト（実サーバー起動不要）
npm run test:e2e

# 手動機能不能検証スクリプト（FX レイヤー・被弾リアクション。vite dev 起動）
node verify-step1-online-cpu.mjs
```

---

## 4. 実行環境・ネットワーク制約

この開発環境（devcontainer）では、セキュリティ確保のため外部通信が `squid` および `dnsmasq` 経由のホワイトリスト方式に制限されています。

- **名前解決・通信の制限**：ホワイトリスト未登録のドメインは `dnsmasq` による名前解決自体が失敗し、`squid` 経由の通信もブロックされます。
- **エラー時の切り分け**：外部 URL へのアクセスで名前解決失敗・接続拒否・403 等が発生した場合、ネットワーク障害とみなしてリトライや代替ミラー探索を繰り返さず、まず「ホワイトリスト未登録ドメイン」を疑ってください。
- **設定変更の禁止**：`squid` や `dnsmasq` の設定・許可ドメイン一覧をエージェント側で変更しないでください。新規ドメインへの通信が必須な場合は、対象ドメインと用途をユーザーに報告してください。
- **ローカル完結の優先**：新規パッケージや外部 CDN・API を安易に追加せず、既存の依存パッケージ・ローカルキャッシュ・モック環境で完結する実装を優先してください。
