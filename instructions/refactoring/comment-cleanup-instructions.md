# コメント整理・軽量化 指示書（History削除・Why保持）

## 1. 目的

`src/` 配下のコメントを整理し、エージェントがソースファイルを直接読み込む際のコンテキスト（KVキャッシュ）消費を削減するとともに、過去の仕様・変更履歴メモによる誤認識を防ぎます。
コードの実行結果・見た目・挙動は一切変更せず、**「歴史（History）や自明な説明（What）」を削り、「なぜそう書いているか（Why）・外部仕様・制約」だけを簡潔に残す**ことを目指します。

---

## 2. 厳守事項・安全ルール

1. **実行コードは 1 文字も変更しないこと**
   - ロジック、JSX 構造、CSS ルール、変数名、関数名、文字列リテラル、`import` / `export` は一切変更しないでください。
   - 変更対象は **コメント（`//`, `/* */`, `{/* */}`）およびコメント削除に伴って生じた連続空行の整理のみ** です。
2. **ツール制御コメントは絶対に削除しないこと**
   - `eslint-disable-next-line` 等のディレクティブコメント（例：`src/components/OnlineBattleScreen.jsx` の `// eslint-disable-next-line react-hooks/exhaustive-deps`）は必ず残してください。
3. **文字列内の `//` を誤削除しないこと**
   - URL や正規表現など、コメントではない箇所を誤って削らないよう注意してください。
4. **対象範囲**
   - `src/**`（`.js`, `.jsx`, `.css`）を対象とします。
   - テストやモック（`e2e/**`, ルート直下の `.mjs`）は今回対象外とします。

---

## 3. 削除・保持の判断基準

### A. 削除・簡潔化してよいコメント（History / What）

- **開発ステップ・フェーズ番号タグ**
  - 例：`Step UI-3`, `Step UI-7`, `Step Net-2`, `Step B-3`, `Step 2-3c`, `Step TTS-1`, `Step BGM-1`, `Step 3` などの表記
- **過去仕様との差分・変更履歴メモ（Git 履歴に任せるもの）**
  - 例：「旧実装では〜だったため修正」「旧 OpponentTargetOverlay の統合」「Step UI-9 で廃止」「末尾追記のみ。既存スタイルは変更しない」等
- **コードを読めば自明な説明**
  - 例：`// ヘッダー`, `// 遅延ヘルパー`, `// モダルを閉じる`, `// ポーリング間隔：1000ms` 等
- **過剰な区切り線・長文のファイル先頭サマリ**
  - 長大な `// ===== ... =====` や重複した仕様解説は削除、または 1〜2 行の簡潔な要約に圧縮する。

### B. 必ず残すべきコメント（Why / Constraints / Contracts）

以下のカテゴリは**削除せず残す**こと（冗長な場合は意図を損なわない範囲で 1〜2 行に要約してよい）：

1. **タイミング・描画制約**
   - `AttackEffectOverlay.css` / `SpecialCutInOverlay.css` の再生時間上限（440ms / 750ms 以内）や `prefers-reduced-motion` 対応の意図
   - `AttackEffectOverlay.jsx` / `SpecialCutInOverlay.jsx` で対象フェーズ外に `null` を返し、次回 CSS アニメーションを確実に再発火させる理由
2. **ブラウザ・デバイス固有の制約対策**
   - `battleBgm.js` / `battleSfx.js` / `battleTts.js` の自動再生ポリシー（iOS Safari / `NotAllowedError`）対策、`.mp3` → `.wav` フォールバック、プチノイズ防止エンベロープの意図
   - `CameraScanModal.jsx` の `object-fit: cover` を考慮したガイド枠クロップ計算、`setInterval + isProcessing` ガードを使う理由、iOS Safari 向け `<video>` 属性の意図
3. **外部インターフェース・データ仕様・テスト互換性**
   - `pickDetector.js` の ONNX モデル入出力テンソル仕様（`[1, 3, 224, 224] float32 / RGB / NCHW`、値域 `0.0〜1.0` 等）
   - `BattleScreen.jsx` 冒頭の「既存単体テスト互換のための `re-export`」である旨の注記
   - `battleLogic.js` の詰み防止ルールやダメージ・勝敗判定の前提条件（簡潔に 1 行で残す）
   - `App.jsx` のグローバルクリック委譲（UI 操作 SE）の優先順位ルール
4. **ツール制御ディレクティブ**
   - `eslint-disable-next-line` 等すべて

---

## 4. 進め方（優先ファイル）

コメント密度が高い以下のファイルを中心に `src/**` 全体を整理してください。

1. `src/components/BattleScreen.css`
2. `src/components/AttackEffectOverlay.jsx` / `src/components/AttackEffectOverlay.css`
3. `src/components/CameraScanModal.jsx` / `src/components/CameraScanModal.css`
4. `src/utils/battleSfx.js` / `src/utils/battleBgm.js` / `src/utils/battleTts.js`
5. `src/components/OnlineLobbyScreen.jsx` / `src/components/EntryScreen.jsx` / `src/components/OnlineBattleScreen.jsx` / `src/components/BattleScreen.jsx`
6. その他 `src/**` の各ファイル

※整理後、連続する空行は最大 1 行に揃えてください。

---

## 5. 検証手順と完了条件

1. 作業後、以下をすべて実行し、エラー・失敗が 0 件であることを確認してください：
   ```bash
   npm run build
   node test-fatigue.mjs
   node verify-effectiveness.mjs
   npm run test:e2e
   ```
2. `git diff` を確認し、コメント・空行以外の実コードに変更が混入していないことをセルフチェックしてください。
3. 完了報告には以下をまとめてください：
   - 変更したファイル一覧と削減行数（`git diff --stat` 相当）
   - 意図的に残した主な「Why / 制約」コメントの概要
   - 各検証コマンド（build / 単体テスト / E2E テスト）の実行結果サマリ
