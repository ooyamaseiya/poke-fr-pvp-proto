import * as ort from "onnxruntime-web";

// ONNX推論ヘルパー（Step B-2）
// モデル: public/models/pick_detector.onnx
//   入力:  [1, 3, 224, 224] float32 / RGB / NCHW、値域 0.0〜1.0（pixel / 255.0 のみ）
//   出力:  [1, 1] float32、sigmoid適用済み確率値（0.0〜1.0）
//   タスク: 2クラス画像分類（ガイド枠内にピック裏面が適切に収まっているか）

const MODEL_URL = `${import.meta.env.BASE_URL}models/pick_detector.onnx`;
const MODEL_SIZE = 224;

// シングルトン：セッションをモジュールスコープでキャッシュし、多重ロードを防ぐ
let session = null;
let sessionPromise = null;

/**
 * モデルを読み込む（1回だけ）。読み込み中・読み込み済みの重複ロードを防ぐ。
 * @returns {Promise<ort.InferenceSession>}
 */
export async function loadPickDetectorModel() {
  if (session) return session;
  if (!sessionPromise) {
    sessionPromise = ort.InferenceSession.create(MODEL_URL, {
      executionProviders: ["wasm"],
    })
      .then((s) => {
        session = s;
        return s;
      })
      .catch((err) => {
        sessionPromise = null; // 失敗時は次の呼び目で再試行できるようにリセット
        throw err;
      });
  }
  return sessionPromise;
}

/**
 * 224×224 に描画済みの canvas を受け取り、ピック裏面検出を実行する。
 * @param {HTMLCanvasElement} canvas224 - 224×224 に描画済みのキャンバス
 * @param {number} [threshold=0.85] - 検出判定閾値
 * @returns {Promise<{isDetected: boolean, score: number}>}
 */
export async function detectPickBack(canvas224, threshold = 0.85) {
  const session = await loadPickDetectorModel();

  const width = 224;
  const height = 224;
  const channelSize = width * height;
  const ctx = canvas224.getContext("2d");
  if (!ctx) {
    throw new Error("推論用 canvas からコンテキストを取得できません");
  }
  const imageData = ctx.getImageData(0, 0, 224, 224).data;

  // RGBA → NCHW float32（1〜255 を 0.0〜1.0 に変換のみ。ImageNet正規化はモデル側）
  const floatData = new Float32Array(3 * channelSize);
  for (let i = 0; i < channelSize; i++) {
    const r = imageData[i * 4] / 255.0;
    const g = imageData[i * 4 + 1] / 255.0;
    const b = imageData[i * 4 + 2] / 255.0;
    floatData[i] = r;
    floatData[channelSize + i] = g;
    floatData[2 * channelSize + i] = b;
  }

  const inputTensor = new ort.Tensor("float32", floatData, [1, 3, 224, 224]);

  // モデル側のノード名に依存しない安全な入出力名取得
  const inputName = session.inputNames[0];
  const outputName = session.outputNames[0];

  const results = await session.run({ [inputName]: inputTensor });
  const score = Number(results[outputName].data[0]);

  return { isDetected: score >= threshold, score };
}
