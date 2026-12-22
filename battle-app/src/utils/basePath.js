// public/ 配下のルート相対パスを BASE_URL 配下（/poke-fr-pvp/...）へ解決する。
// 外部 URL（http/https/data/blob）やプロトコル相対 URL はそのまま返す
export function withBase(path) {
  if (typeof path !== "string" || path === "") return path;
  if (/^(https?:|data:|blob:|\/\/)/.test(path)) return path;
  return `${import.meta.env.BASE_URL}${path.replace(/^\/+/, "")}`;
}
