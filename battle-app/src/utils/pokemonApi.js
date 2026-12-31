// ポケモンマスタ取得・キャッシュ：/api/pokemons を 1 回だけ取得してキャッシュ。
// オフライン・DB 未登録は空配列を返し、呼び出し側（EntryScreen）は UI 側でフォールバック
import { withBase } from "./basePath.js";

let cache = null;
let inFlight = null;

export async function loadPokemonMaster() {
  if (inFlight) return inFlight;
  inFlight = (async () => {
    try {
      const res = await fetch(withBase("/api/pokemons"));
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      cache = Array.isArray(data) ? data : [];
    } catch (e) {
      cache = [];
    } finally {
      inFlight = null;
    }
    return cache;
  })();
  return inFlight;
}

export function getPokemonMaster() {
  return Array.isArray(cache) ? cache : [];
}
