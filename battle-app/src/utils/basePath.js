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
