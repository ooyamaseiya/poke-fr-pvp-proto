// 認識サーバー送信クライアント（Step B-2）
// 高解像度にクロップされたピック画像（JPEG Data URL）をサーバーへPOSTする。

const API_URL = import.meta.env.VITE_PICK_API_URL || "/api/recognize-pick";

/**
 * ピック画像（JPEG Data URL）を認識サーバーへ送信する。
 * @param {string} imageDataUrl - JPEG Data URL（canvas.toDataURL("image/jpeg", ...) の戻り値）
 * @returns {Promise<object>} レスポンスJSON（例: { pokemonId, name, confidence }）
 */
export async function recognizePickImage(imageDataUrl) {
  // Data URL を Blob に変換
  const blob = await fetch(imageDataUrl).then((r) => r.blob());

  const formData = new FormData();
  formData.append("image", blob, "pick.jpg");

  const response = await fetch(API_URL, {
    method: "POST",
    body: formData,
  });

  if (!response.ok) {
    throw new Error(
      `ピック認識サーバーから正常なレスポンスが戻りませんでした（HTTP ${response.status}）`
    );
  }

  return response.json();
}
