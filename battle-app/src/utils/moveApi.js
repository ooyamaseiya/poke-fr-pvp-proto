// ===== Step 3: 技マスタ（演出レシピ）取得・キャッシュモジュール =====
// GET /api/moves から技マスタを一度だけ取得してキャッシュし、
// 技名（moveName）から演出レシピ（fxLayers / fxColorType / fxDurationMs /
// sfxAttackId / sfxHitId）を同期的に参照できる。
//
// 後方互換性：
//   - サーバー未起動・オフライン（fetch 失敗）の場合も例外を投げず、
//     空キャッシュにして getMoveRecipe は null を返す。
//   - 未登録の技名も null を返す（従来の自動エフェクト・SE へフォールバック）。

let cache = null;
let inFlight = null;

/**
 * 技マスタを GET /api/moves から取得・キャッシュする。
 * 初回呼び出し時のみ fetch を発行し、以降はキャッシュを返す。
 * 失敗（オフライン・サーバー未起動）時は空配列をキャッシュして静かに無視する。
 * @returns {Promise<Array>} キャッシュされた技マスタ配列（失敗時は []）
 */
export async function loadMoveMaster() {
  if (inFlight) return inFlight;
  inFlight = (async () => {
    try {
      const res = await fetch("/api/moves");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      cache = Array.isArray(data) ? data : [];
    } catch (e) {
      // オフライン・サーバー未起動・APIエラー：例外を投げず空キャッシュ
      cache = [];
    } finally {
      inFlight = null;
    }
    return cache;
  })();
  return inFlight;
}

/**
 * 技名から演出レシピを同期的に参照する。
 * 技マスタ未登録・未接続（キャッシュ未生成）の場合は null を返し、
 * 呼び出し側は従来の自動エフェクト・SE へフォールバックする。
 * @param {string} [moveName] 技名（例: ふぶき）
 * @returns {null | { fxColorType, fxLayers, fxDurationMs, sfxAttackId, sfxHitId }}
 */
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
    sfxAttackId: typeof hit.sfxAttackId === "string" ? hit.sfxAttackId : "",
    sfxHitId: typeof hit.sfxHitId === "string" ? hit.sfxHitId : "",
  };
}
