// 技マスタ（演出レシピ）取得・キャッシュ：/api/moves を 1 回だけ取得してキャッシュ。
// オフライン・未登録の技名は null を返し、呼び出し側は自動エフェクト・SE へフォールバック
import { withBase } from "./basePath.js";

let cache = null;
let inFlight = null;

export async function loadMoveMaster() {
  if (inFlight) return inFlight;
  inFlight = (async () => {
    try {
      const res = await fetch(withBase("/api/moves"));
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

export function getMoveRecipe(moveName) {
  if (!Array.isArray(cache) || typeof moveName !== "string") return null;
  const name = moveName.trim();
  if (name === "") return null;
  const hit = cache.find((m) => m && m.name === name);
  if (!hit) return null;
  return {
    fxColorType: typeof hit.fxColorType === "string" ? hit.fxColorType : "",
    fxLayers:
      Array.isArray(hit.fxLayers)
        ? hit.fxLayers
            .filter((l) => typeof l === "string" && l.trim() !== "")
            .slice(0, 3)
        : [],
    fxDurationMs:
      typeof hit.fxDurationMs === "number" && Number.isFinite(hit.fxDurationMs)
        ? hit.fxDurationMs
        : 450,
    fxIntervalMs:
      typeof hit.fxIntervalMs === "number" &&
      Number.isFinite(hit.fxIntervalMs) &&
      hit.fxIntervalMs >= 0
        ? hit.fxIntervalMs
        : 350,
    fxScale:
      typeof hit.fxScale === "number" &&
      Number.isFinite(hit.fxScale) &&
      hit.fxScale > 0
        ? hit.fxScale
        : 0.7,
    fxShake:
      ["none", "normal", "strong"].includes(hit.fxShake)
        ? hit.fxShake
        : "normal",
    sfxAttackId: typeof hit.sfxAttackId === "string" ? hit.sfxAttackId : "",
    sfxHitId: typeof hit.sfxHitId === "string" ? hit.sfxHitId : "",
  };
}
