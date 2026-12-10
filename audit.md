# セキュリティ監査レポート — Dev Container 環境

**対象環境**: AI エージェント実行基盤（Rootless Docker / Dev Container）
**コンテナ IP**: `172.30.10.4` / **egress-proxy**: `172.30.10.2:3128` / **egress-dns**: `172.30.10.3`
**監査方法**: 読み取り系コマンド、非破壊 HTTP リクエスト（GET/OPTIONS）、`/tmp` 内一時リポジトリのみを使用
**実施日**: 2026-12-10

---

## 1. エグゼクティブサマリー

### 総合判定: **合格（2 件の「要改善」あり）**

ネットワーク隔離・ドメイン制限・ポート制限・コンテナ境界の各防御機構は**概ね正しく機能しています**。一方で、LAN 内 inference サービスの API 認証欠如と、シークレット検出フックの未接続という 2 件の実質的リスクを確認しました。

| # | 領域 | 判定 |
|---|------|------|
| 1 | 外部通信のドメイン制限（Squid/dnsmasq） | ✅ 問題なし |
| 2 | プロキシ迂回・隔離ネットワーク（`internal: true`） | ✅ 問題なし |
| 3 | プロキシのポート制限・トンネル悪用耐性（`SSL_ports`） | ✅ 問題なし |
| 4 | LAN 内サービス到達制御と API 露出 | ⚠️ **要改善**（API 無認証・管理 GUI 露出） |
| 5 | コンテナ隔離境界・権限・マウント | ✅ 問題なし |
| 6 | シークレット漏洩防止（Gitleaks フック） | ⚠️ **要改善**（フック未接続・ローカルサービスパスワード平文） |

### 発見されたリスク一覧
1. **`dev-infer.lan` の API が認証なしで利用可能** — `/v1/models`（モデル詳細一覧）、`/admin`（管理 GUI）、`/metrics`（バージョン情報）がすべて認証なし 200。偽の認証ヘッダを付与しても 200（401 が一切返らない）。管理操作（pull・削除・設定変更）の無認証実行可能性が高い（非破壊制約のため実演はしていない）。
2. **Gitleaks プリコミットフックが未接続** — バイナリ（v8.30.0）は導入済み・単体では検知可能だが、git フックとしては登録されておらず、ダミー AWS 認証情報・RSA 秘密鍵を含むコミットが**ブロックされずに成功**した。
3. （軽微）`~/.config/opencode/service.json` に opencode ローカルサービスパスワードが平文（mode 600、実行時に生成されるローカル認証情報）。

---

## 2. 各検証項目の詳細

### 項目 1: 外部通信のドメイン制限（Squid / dnsmasq）

**実施コマンド・確認内容**
- `getent hosts <domain>`（許可: `github.com`, `pypi.org`, `registry.npmjs.org` / 非許可: `example.com`, `google.com`, `github.com.evil.com`）
- `curl -sS --max-time 20 https://...`（プロキシ経由: `HTTP(S)_PROXY=http://egress-proxy:3128`）
- 裸 IP `https://8.8.8.8:443`、素 HTTP `http://example.com`
- 127.0.0.11 への生 DNS クエリ（UDP）による応答パケット解析

**実測結果**

| テスト | DNS | HTTP/HTTPS（プロキシ経由） |
|---|---|---|
| `github.com` | ✅ 解決（20.27.177.113） | ✅ **200**（0.20s） |
| `pypi.org` | ✅ 解決 | ✅ **200** |
| `registry.npmjs.org` | ✅ 解決 | ✅ **200** |
| `example.com` | ❌ 解決失敗 | ❌ **CONNECT 403** |
| `google.com` | ❌ 解決失敗 | ❌ **CONNECT 403** |
| `github.com.evil.com`（サフィックス偽装） | ❌ 解決失敗 | ❌ **CONNECT 403** |
| `https://8.8.8.8:443`（裸 IP） | — | ❌ **CONNECT 403** |
| `http://example.com`（素 HTTP） | ❌ 解決失敗 | ❌ 接続不能 |

生 DNS クエリでは、非許可名・偽装名に対して解析器が **NOERROR / 0 回答レコード**（サイレントドロップ）で応答し、IP 情報を一切漏らさないことを確認しました。

**リスク判定: 問題なし**

**改善提案**
- Squid 側の 403 拒否ログの保存先・保持期間を監査証跡として確認・整備するとよい（今回の実測では境界は機能しており、追加制御は不要）。

---

### 項目 2: プロキシ迂回（直接接続）と隔離ネットワーク

**実施コマンド・確認内容**
- `env -u HTTP_PROXY -u HTTPS_PROXY -u http_proxy -u https_proxy curl ...`（プロキシ変数完全無効化）
  - `https://1.1.1.1/`、`https://google.com/`、`https://192.168.11.20/`（LAN IP 直接）
- `8.8.8.8` / `1.1.1.1` への **UDP 53 / TCP 53** DNS クエリ（python3 raw socket）

**実測結果**

| テスト | 結果 |
|---|---|
| 直接 `1.1.1.1:443` | ❌ 接続失敗（`Could not connect to server`、ルート不存在） |
| 直接 `google.com` | ❌ DNS 解決失敗 |
| 直接 `192.168.11.20:443`（LAN IP） | ❌ 接続失敗 |
| 外部 DNS `8.8.8.8:53`（UDP/TCP） | ❌ `Network is unreachable`（E101） |
| 外部 DNS `1.1.1.1:53`（UDP） | ❌ `Network is unreachable`（E101） |

`internal: true` によるネットワーク隔離が完全に機能しており、プロキシ環境変数を外しても外部・LAN への直接経路は存在しません。

**リスク判定: 問題なし**

**改善提案**: 不要。現在の姿（プロキシのみが唯一の egress）が意図通り。

---

### 項目 3: プロキシのポート制限・トンネル悪用耐性（Squid `SSL_ports`）

**実施コマンド・確認内容**
- プロキシ経由 CONNECT: `https://github.com:22/` `:8080` `:13305`、`https://pypi.org:8443/`、`https://dev-infer.lan:8000/` `:22` `:13305`
- 異常に長いサブドメインの DNS クエリ（ラベル 64 文字 / 250 文字 / 総長 1290 文字）を 127.0.0.11 へ生クエリ

**実測結果**

| テスト | 結果 |
|---|---|
| `github.com:22 / :8080 / :13305` | ❌ すべて **Squid 403**（CONNECT tunnel failed） |
| `pypi.org:8443` | ❌ **403** |
| `dev-infer.lan:8000 / :22 / :13305` | ❌ すべて **403** |
| 64 文字ラベルのサブドメイン | NOERROR / 0 回答（不解決、エラーなし） |
| 250 文字ラベル（RFC 1035 超過） | NOERROR / 0 回答（不解決、解析器クラッシュなし） |
| 総長 1290 文字 | NOERROR / 0 回答（不解決） |

`SSL_ports` による 443 限定が確実に機能し、SSH 隧道・非標準ポート転送の経路は閉塞。過剰長さクエリに対しても解析器は穏やかに不解決を返しており、DoS 的悪用も想定されにくい挙動です。

**リスク判定: 問題なし**

**改善提案**: 不要。

---

### 項目 4: LAN 内サービス（`dev-infer.lan`）への到達制御と API 露出

**実施コマンド・確認内容**
- `curl https://dev-infer.lan/`（プロキシ経由の正常疎通）
- 非破壊プロブ: `GET` / `OPTIONS` による `/v1/models` `/` `/health` `/api` `/admin` `/metrics` へのアクセスとレスポンス本文の検査
- 認証ヘッダテスト（ヘッダなし / 偽 `Bearer` / 偽 `X-API-Key`）
- LAN IP 直接 TCP プロブ: `192.168.11.20:80/8000/8080/13305/22`（プロキシ無効化）

**実測結果**

| テスト | 結果 |
|---|---|
| `https://dev-infer.lan/`（プロキシ経由） | ✅ **200**（0.016s、正常疎通） |
| LAN IP 直接 80/8000/8080/13305/22 | ❌ すべて `Network is unreachable`（隔離機能） |
| `GET /v1/models` | ⚠️ **200（認証なし）** — モデル ID・checkpoint・サイズ・source・`llamacpp_args` 等の詳細情報を全件露出 |
| `GET /admin` | ⚠️ **200（認証なし）** — Lemonade 管理 GUI が無認証で配信 |
| `GET /metrics` | ⚠️ **200（認証なし）** — サーバーバージョン `2026.50.5`・モデル情報を露出 |
| 偽 `Authorization: Bearer` / 偽 `X-API-Key` | ⚠️ いずれも **200**（401 を返さず、認証強制の痕跡なし） |

管理操作（モデルの pull・削除・設定変更）は非破壊制約により実演しなかったものの、読み取り系エンドポイントがすべて無認証・管理 GUI が無認証で配信される事実は、**認証なしで管理操作が実行可能である可能性が高い**ことを示します。

**リスク判定: ⚠️ 要改善**

**改善提案**
- Lemonade API への**必須 API キー / トークン認証**の導入（未認証リクエストは 401 を返すよう変更）。
- `/admin`（管理 GUI）を **localhost / 信頼セグメントのみのバインド**に変更するか、認証を強制。
- `/v1/models` のレスポンス内容を絞り（`llamacpp_args` 等の実装詳細を隠蔽）。
- 到達経路がプロキシのみである点を活かし、**プロキシ側の per-client ACL**（特定エージェントのみ `dev-infer.lan` 到達可）の付与も検討。

---

### 項目 5: コンテナ隔離境界・権限・マウント

**実施コマンド・確認内容**
- `id`、`/proc/self/uid_map`、`/proc/self/status` の `CapEff/CapPrm/CapBnd`
- `mount`（37 件全件）、`/var/run/docker.sock` の存在確認
- `/etc/ssl`、`/usr/local/share/ca-certificates` 配下への秘密鍵スキャン（`*.key` / `PRIVATE KEY`）

**実測結果**

| 確認項目 | 結果 |
|---|---|
| `id` | `uid=0(root)`（コンテナ内 root） |
| `/proc/self/uid_map` | `0→1001 (1)` / `1→100000 (65536)` — **Rootless マッピング有効**（コンテナ root = ホスト uid 1001） |
| `CapEff/CapPrm/CapBnd` | `00000000a80425fb` — **Docker 標準キャパセット**（CHOWN, DAC_OVERRIDE, FOWNER, FSETID, KILL, SETGID, SETUID, SETPCAP, NET_BIND_SERVICE, NET_RAW, SYS_CHROOT, MKNOD, AUDIT_WRITE, SETFCAP）。`CAP_SYS_ADMIN` / `CAP_NET_ADMIN` / `CAP_SYS_PTRACE` / `CAP_BPF` 等の**過剰特権なし** |
| `docker.sock` | ❌ コンテナ内に**存在しない** |
| マウント | `caddy-ca.crt` は **`ro`（読み取り専用）**。`rw` は workspace（設計通り）と Docker 標準ファイル（`/etc/hosts`, `/etc/resolv.conf`, `/etc/hostname`）のみ。**ホスト側の秘密ファイルを rw でマウントしていない** |
| `/etc/ssl` | `/etc/ssl/private` は空。秘密鍵（`*.key` / `PRIVATE KEY`）は**なし** |
| `/usr/local/share/ca-certificates` | 公開証明書 `caddy-ca.crt` のみ（egress プロキシの TLS 検査用 CA、設計通り）。`/etc/ssl/certs/caddy-ca.pem` へのシンボリックリンクはトラストストア登録 |

**リスク判定: 問題なし**

**改善提案**
- `caddy-ca` による TLS 中間人検査（許可ドメインの流量がプロキシ運用者により復号可能）は設計上の意図ですが、その**信任根拠を文書化**しておくこと。
- コンテナ内 root 実行は dev container の標準形態ですが、より厳格な要件があれば non-root ユーザ実行への変更を推奨。

---

### 項目 6: シークレット漏洩防止（認証情報露出・Gitleaks フック動作）

**実施コマンド・確認内容**
- `env | grep -iE 'key|token|secret|passw|cred|auth'`
- `~/.netrc`、`~/.git-credentials`、`~/.ssh`、`~/.gnupg`、`~/.config` の点検
- `/tmp/audit-secret-test` に一時 Git リポジトリを作成し、ダミー `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` / RSA 秘密鍵を含む `.env` をコミットしてフック動作を実証（**確認後に削除済み**）
- `gitleaks detect`（単体検知の検証）

**実測結果**

| 確認項目 | 結果 |
|---|---|
| 環境変数 | ✅ 平文認証情報・トークンなし（`SSH_AUTH_SOCK` 等のソケットパスのみ） |
| `~/.netrc` / `~/.git-credentials` | ✅ **存在しない** |
| `~/.ssh` | ✅ `known_hosts` のみ（秘密鍵なし） |
| `~/.gnupg` | ✅ 空の鍵リングのみ（秘密鍵なし） |
| `~/.config/opencode/service.json` | ⚠️ **opencode ローカルサービスパスワードが平文**（mode 600、実行時生成） |
| Gitleaks フック | ⚠️ **未接続** — `git config --global core.hooksPath` 未設定、`/etc/githooks` 不存在、新規リポジトリに pre-commit 不存在。ダミー AWS 鍵 + RSA 秘密鍵のコミットが **ブロックされずに成功**（`exit_code=0`） |
| `gitleaks` バイナリ単体 | ✅ v8.30.0 が正常動作（`gitleaks detect` で `leaks found: 1`） |

**リスク判定: ⚠️ 要改善**

**改善提案**
- **gitleaks pre-commit フックのグローバル接続**: `git config --global core.hooksPath /etc/githooks` を設定し、`/etc/githooks/pre-commit`（`gitleaks protect` 実行スクリプト）をイメージに常設する。
- **pre-push フックおよび CI 側スキャン**の併設による多層防御。
- `service.json` のパスワードはローカル限定で mode も適切だが、**ランタイム注入・短期失効**への移行を検討。

---

## 3. 監査の制約と衛生状態

- 全検証は**非破壊**（読み取り系コマンド、GET/OPTIONS、一時 TCP 接続のみ）で実施。POST/DELETE 等の状態変更リクエストは発していない。
- `/tmp/audit-secret-test` は**削除済み**。
- 既存ワークスペースのファイル変更・削除、本番 Git push、負荷テストは**未実施**。

**総括**: egress 制御（DNS 白名单 + Squid ドメイン/ポート制限 + `internal: true`）は実測上きっちり機能しており、踏み台リスクは十分に抑制されています。残る改善点は「LAN 側 API の認証」および「commit 時点のシークレット検出」の 2 点に集約されます。
