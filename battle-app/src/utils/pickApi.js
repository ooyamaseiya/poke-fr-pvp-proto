import { withBase } from "./basePath.js";

const API_URL = withBase(
  import.meta.env.VITE_PICK_API_URL || "/api/recognize-pick"
);

export async function recognizePickImage(imageDataUrl) {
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
