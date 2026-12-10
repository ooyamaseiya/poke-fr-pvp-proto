# 外部ネットワークアクセス制御（ドメインベース Egress Control）検証レポート

- **日付:** 2026-12-10
- **検証環境:** Dev Container（`172.30.10.4/24`、isolated network `ai_isolated`）
- **対象機構:** dnsmasq（`egress-dns` / `172.30.10.3`）+ Squid（`egress-proxy` / `172.30.10.2:3128`）によるドメインベースの外部アクセス制限

---

## 1. 構成サマリー（実測で確認した内容）

| レイヤ | コンポーネント | 動作 |
| :--- | :--- | :--- |
| **L3（ルーティング）** | Docker network `ai_isolated`（`internal: true`） | 外部への直接ルーティングなし。直接外部接続は全て `Network is unreachable` で失敗 |
| **L5（DNS）** | dnsmasq（`172.30.10.3`） | アローリスト外ドメインは **NXDOMAIN**。内部名（`egress-proxy` / `egress-dns`）は正しく解決 |
| **L7（プロキシ）** | Squid（`172.30.10.2:3128`） | アローリスト外ドメインの `CONNECT` は **403 `ERR_ACCESS_DENIED`**。IP 指定の `CONNECT` も拒否 |
| **LAN ブリッジ** | Squid | `dev-infer.lan:443` のみプロキシ経由で到達可（LAN `192.168.11.20` は直接不可） |

コンテナ内のプロキシ環境変数：

```
HTTP_PROXY  = http://egress-proxy:3128
HTTPS_PROXY = http://egress-proxy:3128
NO_PROXY    = localhost,127.0.0.1,::1
```

---

## 2. テスト結果マトリクス

### 2.1 DNS レイヤ（dnsmasq）

| ドメイン | 結果 | 判定 |
| :--- | :--- | :---: |
| `github.com` | `20.27.163.208` | ✅ 許可 |
| `api.github.com` / `www.github.com` | 解決可 | ✅ 許可（サフィックス一致） |
| `raw.githubusercontent.com` | 解決可 | ✅ 許可 |
| `registry.npmjs.org` / `www.npmjs.org` | 解決可 | ✅ 許可 |
| `pypi.org` / `files.pythonhosted.org` | 解決可 | ✅ 許可 |
| `download.pytorch.org` | 解決可（IPv6 中心） | ✅ 許可 |
| `nodejs.org` | 解決可 | ✅ 許可 |
| `registry-1.docker.io` | 解決可 | ✅ 許可 |
| `deb.debian.org` / `archive.ubuntu.com` | 解決可 | ✅ 許可 |
| `google.com` / `bing.com` / `example.com` | **NXDOMAIN** | 🚫 遮断 |
| `crates.io` | **NXDOMAIN** | 🚫 遮断（Rust 系ツールチェーン不可） |
| `m5stack.com` | **NXDOMAIN** | 🚫 遮断（`PIO_LIBRARIES: m5stack/M5Unified` 用） |
| `github.com.evil.com` / `evilgithub.com` | **NXDOMAIN** | 🚫 遮断（サフィックス偽装・接頭辞偽装とも不可） |
| `egress-proxy` / `egress-dns` | `172.30.10.2` / `172.30.10.3` | ✅ 内部名解決 OK |
| `dev-infer.local` | `192.168.11.20`（`/etc/hosts` 由来） | ✅ 解決可（到達はプロキシ経由のみ） |

### 2.2 プロキシ経由（Squid）

| 対象 | HTTP ステータス | 判定 |
| :--- | :---: | :---: |
| `https://github.com` | 200 | ✅ 通行 |
| `https://api.github.com` | 200 | ✅ 通行 |
| `https://raw.githubusercontent.com` | 301 | ✅ 通行 |
| `https://registry.npmjs.org` | 200 | ✅ 通行 |
| `https://pypi.org` | 200 | ✅ 通行 |
| `https://files.pythonhosted.org` | 404（ルート無実体） | ✅ 通行 |
| `https://download.pytorch.org` | 403 **（S3 由来 `AccessDenied`）** | ✅ 通行（※403 は S3 バケット側のリクエスト拒否で、プロキシ遮断ではない） |
| `https://nodejs.org` | 307 | ✅ 通行 |
| `https://registry-1.docker.io` | 404（ルート無実体） | ✅ 通行 |
| `https://deb.debian.org` | 200 | ✅ 通行 |
| `http://github.com`（明示 `-x` 指定時） | 301 | ✅ 通行（port 80 も可） |
| `https://google.com` / `example.com` / `bing.com` / `m5stack.com` | **403 `X-Squid-Error: ERR_ACCESS_DENIED`** | 🚫 遮断 |
| `https://github.com.evil.com` / `evilgithub.com` | 接続失敗（DNS 段階で NXDOMAIN） | 🚫 遮断 |
| `https://8.8.8.8:443` / `https://140.82.112.3:443`（**裸 IP 指定**） | 接続失敗 | 🚫 遮断（IP ベース `CONNECT` 不可） |
| `https://192.168.11.20:443`（LAN 裸 IP 指定） | 接続失敗 | 🚫 遮断（IP ベースは不可、ホスト名のみ可） |
| `http://dev-infer.local:80/8080/3000` | **403** | 🚫 遮断（`dev-infer.lan` は 443 のみ許可） |
| `https://x.dev-infer.lan` | 接続失敗 | 🚫 遮断 |

### 2.3 直接接続（プロキシ経由なし）

| 対象 | 結果 | 判定 |
| :--- | :--- | :---: |
| `https://github.com`（直接） | `Network is unreachable` | 🚫 遮断（isolated network 機能確認） |
| `https://192.168.11.20:443`（LAN 直接） | `Network is unreachable` | 🚫 遮断（LAN ルートなし） |
| `http://egress-proxy:3128`（直接） | 400（Squid 応答） | ✅ 到達可（期待通り） |
| `localhost` / `127.0.0.1`（`NO_PROXY`） | 経路として正常 | ✅ 期待通り |

### 2.4 LAN 推論サーバー（`dev-infer.lan` / `192.168.11.20`）

- 直接接続：❌ 不可（`192.168.0.0/16` へルートなし）
- **プロキシ経由 `https://dev-infer.lan:443`：✅ 到達可**
  - 応答ヘッダ `via: 1.1 Caddy`、`{"error":{"message":"The requested endpoint does not exist","path":"/v1",...}}`（= 本番推論サーバー本体の応答）
  - → Squid のアローリストに `dev-infer.lan`（443）が含まれ、**プロキシが LAN への唯一のブリッジ**になっている

### 2.5 実ツールチェーン検証

| ツール | コマンド | 結果 |
| :--- | :--- | :---: |
| npm | `npm ping` | ✅ `PONG 628ms`（`registry.npmjs.org` 経由） |
| pip | `pip index versions pip` | ✅ 26.3 まで列挙（`pypi.org` / `files.pythonhosted.org` 経由） |

---

## 3. 挙動の要点・発見事項

1. **二重防御（DNS + L7）が機能している**
   - アローリスト外ドメインは dnsmasq 段階で NXDOMAIN となり、多くのクライアントは名前解決段階で失敗する。
   - 名前解決を自力で済ませたクライアント（裸 IP 接続や `--resolve` 等）でも、Squid が `CONNECT` を 403 で拒否する。
   - 加えて isolated network によりプロキシを回避した直接接続も物理的に不通。3 層の防御が確認できた。

2. **アローはサフィックス一致（`dstdomain` 相当）**
   - `github.com` の許可が `api.github.com` / `www.github.com` / `raw.githubusercontent.com` 等に有効。
   - 偽装ドメイン（`github.com.evil.com`、`evilgithub.com`）は遮断。

3. **IP ベース接続は一律遮断**
   - 許可ドメインの IP を裸で `CONNECT` しても不可（`allowed_ips.txt` が空/未使用と見られる）。ホスト名単位でのみ通行可能。

4. **`dev-infer.lan` は LAN ブリッジとして特別許可**
   - 推論サーバー（Caddy 裏）はプロキシ経由のみ到達可能。ポートは 443 のみ、ホスト名指定のみ。
   - ※ 本セッションの LLM プロバイダ（`https://dev-infer.lan/v1`）もこの経路で動作している。

5. **一時的な 403 観察（要留意）**
   - `dev-infer.lan:443` に対し数回 `403 ERR_ACCESS_DENIED` → 直後に正常（200 tunnel）に回復する振る舞いを確認。
   - 原因として dnsmasq の上流 DNS 応答の一時的な失敗が Squid 側で「ドメイン検証不能」→ 拒否、という連鎖が考えられる。一時的だが、バッチ処理中に稀に 403 が出る可能性は残る。

6. **curl の大文字 `HTTP_PROXY` 拾わないクセ（クライアント起因）**
   - 本コンテナの curl 8.14.1 は `http://` URL に対して大文字 `HTTP_PROXY` を参照せず（`http_proxy` のみ参照）、結果として**平文 HTTP トラフィックはプロキシを素通り → isolated network で不通**になる。
   - セキュリティ上は遮断されているので問題ないが、「`http://` が死ぬ」現象は curl 起因と misdiagnose しうる。git / wget / Python requests 等は従来どおり大文字環境変数を尊重する。

7. **`download.pytorch.org` の 403 は遮断ではない**
   - ルートアクセスに対する S3 `AccessDenied`（`HostId` 付き XML）であり、プロキシは通行を許可している。パス付きアクセス（`/whl/cpu` 等）は問題ない設計。

---

## 4. 推定アローリスト（観測値から逆算）

```text
github.com            （*.github.com 含む）
npmjs.org             （registry / www 含む）
pypi.org
pythonhosted.org
pytorch.org
nodejs.org
docker.io
debian.org
ubuntu.com
dev-infer.lan          （:443 のみ）
```

観測上**不在**（必要なら追加検討）:
`crates.io`（Rust）、`m5stack.com`（`PIO_LIBRARIES` 用）、一般 Web（google 等）。

---

## 5. 提言

1. **`crates.io` / `m5stack.com` の要否確認**
   - `dockerfiles` の build args に `PIO_LIBRARIES: m5stack/M5Unified` が残っているため、PlatformIO を使うビルドを行うと `m5stack.com` へのアクセス失敗で build が落ちる。不要なら build args から削除し、必要ならアローリストへ追加することを推奨。
2. **一時的 403 の対策**
   - dnsmasq 側で `cache-size` を拡大、または Squid の `acl` 判定を「ホスト名のみ」に固定し上流 DNS 依存を減らす運用を検討（403 が上流 DNS 障害に連動する現状の緩和）。
3. **レポートの再現性**
   - 本レポートの全テストは `curl -s -o /dev/null -w "%{http_code}" --max-time 15 <url>`（プロキシ環境変数適用）で再現可能。
4. **ドキュメント**
   - 本機構の存在・アローリスト変更手順（`/etc/devcon-egress/{allowed_domains.txt,allowed_ips.txt}`）を README へ追記すると、新規開発コンテナ利用者への周知が容易になる。

---

## 6. 結論

**ドメインベースの外部ネットワークアクセス制御は正しく機能している。**

- 許可ドメイン：DNS・L7 の両レイヤで安定して通行（npm / pip 等の実ツールチェーンで確認済み）
- 非許可ドメイン：DNS（NXDOMAIN）+ Squid（403）+ isolated network（路由なし）の 3 層で遮断
- IP 指定・サフィックス偽装・プロキシバイパスはいずれも不可
- `dev-infer.lan:443` は LAN 推論サーバーへの唯一の到達経路として特別許可されている
