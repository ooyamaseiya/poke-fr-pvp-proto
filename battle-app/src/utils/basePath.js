// public/ 配下のルート相対パスを BASE_URL 配下（/poke-fr-pvp/...）へ解決する。
// 外部 URL（http/https/data/blob）やプロトコル相対 URL はそのまま返す
export function withBase(path) {
  if (typeof path !== "string" || path === "") return path;
  if (/^(https?:|data:|blob:|\/\/)/.test(path)) return path;
  const base = import.meta.env.BASE_URL;
  // 既に BASE_URL 配下の絶対パスならそのまま返す。
  // クライアント（EntryScreen）で一度前缀済み sprite をサーバーが
  // roomState に返して normalizeState が再び withBase を掛けたとき、
  // /poke-fr-pvp/poke-fr-pvp/... の二重パスになり画像が 404（「？」表示）する
  if (base !== "/" && path.startsWith(base)) return path;
  return `${base}${path.replace(/^\/+/, "")}`;
}

// /picks/ 配下のスプライトは外部 RustFS（HTTPS）へ移行済み。
// VITE_PICKS_BASE_URL 未設定時はローカル /picks/ をフォールバックし、
// E2E テスト・ローカル開発の参照先を壊さないため。
// 絶対 URL（https:// 等）が渡された場合は二重変換しないため。
export function resolvePickUrl(path) {
  if (typeof path !== "string" || path === "") return path;
  if (/^(https?:|data:|blob:|\/\/)/.test(path)) return path;
  const picksBase = (import.meta.env.VITE_PICKS_BASE_URL || "").replace(
    /\/+$/,
    "",
  );
  if (picksBase && path.startsWith("/picks/")) {
    return `${picksBase}/${path.slice("/picks/".length)}`;
  }
  return withBase(path);
}
