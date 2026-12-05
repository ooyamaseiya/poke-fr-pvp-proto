import { useCallback, useEffect, useRef, useState } from "react";
import "./CameraScanModal.css";

// カメラ撮影モーダル（Step B-1 / B-2：独立UIコンポーネント）
// 背面カメラ（優先）を起動して映像を表示し、定期フレームを外部判定関数
// onFrame(canvas) に渡す。ピックのうらめんを検出（連続2回）したら
// 自動でキャプチャし、JPEG Data URL を onCapture に返す。
//
// クロップ仕様（Step B-2）：
//   - 推論用   ：ガイド枠領域を 224×224 にスケーリングして描画（ONNX推論用）
//   - 送信用   ：元カメラ映像解像度（sw × sh）のままガイド枠領域を切り抜く
// ONNX推論・サーバー送信の呼び出し自体は親コンポーネント側の責任（Step B-2）。

const FRAME_INTERVAL_MS = 250; // 定期フレーム取得間隔（ms）
const DETECTION_CONFIRM_COUNT = 2; // 連続検出回数（誤検知・ブレ防止）
const INFERENCE_SIZE = 224; // 推論用 canvas のサイズ（モデル入力の解像度）
const GUIDE_WIDTH_RATIO = 0.55; // ガイド枠の幅（ビューファインダーに対する比例）
const GUIDE_HEIGHT_RATIO = 0.75; // ガイド枠の高さ（ビューファインダーに対する比例）
// CSS（CameraScanModal.css の .camera-scan-modal-guide）の width: 55%; height: 75% と一致

/**
 * object-fit: cover によるトリミングを考慮し、見た目のガイド枠（中央・幅55%×高さ75%）に
 * 対応する元カメラ映像（videoWidth × videoHeight）上の矩形 (sx, sy, sw, sh) を算出する。
 */
function getGuideCropRect(
  videoEl,
  guideWidthRatio = GUIDE_WIDTH_RATIO,
  guideHeightRatio = GUIDE_HEIGHT_RATIO,
) {
  const vw = videoEl.videoWidth;
  const vh = videoEl.videoHeight;
  const cw = videoEl.clientWidth;
  const ch = videoEl.clientHeight;

  const videoAspect = vw / vh;
  const containerAspect = cw / ch;

  // object-fit: cover で実際に画面に見えている元映像の範囲
  let visibleW = vw;
  let visibleH = vh;
  let offsetX = 0;
  let offsetY = 0;

  if (videoAspect > containerAspect) {
    // 映像の方が横長 → 左右がトリミングされている
    visibleW = vh * containerAspect;
    offsetX = (vw - visibleW) / 2;
  } else {
    // 映像の方が縦長 → 上下がトリミングされている
    visibleH = vw / containerAspect;
    offsetY = (vh - visibleH) / 2;
  }

  // 見えている範囲の中央（guideWidthRatio × guideHeightRatio）を切り出す
  const sw = Math.round(visibleW * guideWidthRatio);
  const sh = Math.round(visibleH * guideHeightRatio);
  const sx = Math.round(offsetX + (visibleW - sw) / 2);
  const sy = Math.round(offsetY + (visibleH - sh) / 2);

  return { sx, sy, sw, sh };
}

export default function CameraScanModal({
  isOpen,
  onCapture,
  onClose,
  onFrame,
  isSubmitting,
  statusMessage,
}) {
  const videoRef = useRef(null);
  const inferenceCanvasRef = useRef(null); // 推論用 canvas（固定 224×224）
  const captureCanvasRef = useRef(null); // 送信用 canvas（元映像解像度 sw × sh）
  const streamRef = useRef(null);
  const captureLockRef = useRef(false);
  const detectCountRef = useRef(0);

  const [cameraError, setCameraError] = useState(null);
  const [videoReady, setVideoReady] = useState(false);
  // 推論ループ開始のゲート：映像サイズ（videoWidth>0）が確定したタイミングで true
  const [isCameraReady, setIsCameraReady] = useState(false);
  const [detectState, setDetectState] = useState("SCANNING"); // "SCANNING" | "DETECTED"

  // デバッグオーバーレイ（確率スコア＆224×224クロップ可視化）
  const [showDebug, setShowDebug] = useState(true); // 開発中にすぐ確認できるよう初期値 true
  const [debugInfo, setDebugInfo] = useState({
    score: null, // number | null（直近の推論スコア 0.0〜1.0）
    isDetected: false, // boolean（直近の判定結果）
    consecutiveCount: 0, // number（現在の連続検出回数）
    cropRect: null, // { sx, sy, sw, sh, vw, vh } | null
  });
  const debugCanvasRef = useRef(null); // 224×224 クロップ確認用 canvas

  // 親がインライン関数で渡す場合でも、ループ内は常に最新を参照できるように保持
  const onFrameRef = useRef(onFrame);
  const onCaptureRef = useRef(onCapture);
  onFrameRef.current = onFrame;
  onCaptureRef.current = onCapture;

  // showDebug の最新値を ref で保持（トグル操作でループを再構築しない）
  const showDebugRef = useRef(showDebug);
  showDebugRef.current = showDebug;

  // カメラの起動（isOpen: true）と安全な停止（isOpen: false / アンマント）
  useEffect(() => {
    if (!isOpen) return undefined;

    let cancelled = false;
    const startCamera = async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } },
          audio: false,
        });
        if (cancelled) {
          // 取得中にモーダルが閉じられた場合は即座にトラックを停止
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      } catch (err) {
        setCameraError(
          "カメラを きどうできませんでした。カメラの きょかを かくにんしてね！"
        );
      }
    };

    startCamera();

    return () => {
      cancelled = true;
      const stream = streamRef.current;
      if (stream) {
        stream.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
    };
  }, [isOpen]);

  // isOpen が false になったとき、状態をリセットする
  useEffect(() => {
    if (!isOpen) {
      setCameraError(null);
      setVideoReady(false);
      setIsCameraReady(false);
      setDetectState("SCANNING");
      setDebugInfo({
        score: null,
        isDetected: false,
        consecutiveCount: 0,
        cropRect: null,
      });
      detectCountRef.current = 0;
      captureLockRef.current = false;
    }
  }, [isOpen]);

  // 推論用 canvas にガイド枠領域を 224×224 にスケーリングして描画
  // 映像が未準備なら null を返し、成功時はクロップ矩形 { sx, sy, sw, sh } を返す
  const drawInferenceFrame = useCallback(() => {
    const video = videoRef.current;
    const canvas = inferenceCanvasRef.current;
    if (
      !video ||
      !canvas ||
      video.videoWidth === 0 ||
      video.videoHeight === 0
    ) {
      return null;
    }

    const { sx, sy, sw, sh } = getGuideCropRect(video);
    if (sw <= 0 || sh <= 0) return null;

    canvas.width = INFERENCE_SIZE;
    canvas.height = INFERENCE_SIZE;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(video, sx, sy, sw, sh, 0, 0, INFERENCE_SIZE, INFERENCE_SIZE);
    return { sx, sy, sw, sh };
  }, []);

  // 高解像度送信用：送信用 canvas を sw × sh（元映像解像度）に設定し、
  // ガイド枠領域をそのまま切り抜いて JPEG Data URL を onCapture に返す
  const captureHighRes = useCallback(() => {
    const video = videoRef.current;
    const canvas = captureCanvasRef.current;
    if (
      !video ||
      !canvas ||
      video.videoWidth === 0 ||
      video.videoHeight === 0
    ) {
      return;
    }

    const { sx, sy, sw, sh } = getGuideCropRect(video);
    if (sw <= 0 || sh <= 0) return;

    canvas.width = sw;
    canvas.height = sh;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, sx, sy, sw, sh, 0, 0, sw, sh);

    onCaptureRef.current?.(canvas.toDataURL("image/jpeg", 0.92));
  }, []);

  // 定期フレーム取得と自動キャプチャ（onFrame が渡された場合のみ有効）
  // 修正：setInterval + isProcessing ガード。
  // 旧実装は「映像未準備(drawInferenceFrame→null)で tick が即 return」するため、
  // 最初の 1 回のフレーム取得がスキップされるとループが二度と復活せず
  // 自動推論が起動しない問題があった。setInterval にすることで
  // 映像が準備できるまで間隔を維持したまま継続し、準備完了後に必ず推論が走らせる。
  useEffect(() => {
    if (!isOpen || !isCameraReady || !onFrame || isSubmitting) return undefined;

    let cancelled = false;
    let isProcessing = false;

    const tick = async () => {
      if (cancelled || isProcessing) return;
      const videoEl = videoRef.current;
      // 映像がまだ再生・準備できていない間は即 return（setInterval が継続するので再開される）
      if (!videoEl || videoEl.readyState < 2 || videoEl.videoWidth === 0) return;

      isProcessing = true;
      try {
        // 1. ガイド枠を 224×224 の inferenceCanvas へクロップ描画
        const crop = drawInferenceFrame();
        if (!crop) return; // 映像未準備（稀）

        // 2. showDebug が true なら debugCanvasRef.current へコピー描画
        if (showDebugRef.current && debugCanvasRef.current) {
          const dCtx = debugCanvasRef.current.getContext("2d");
          if (dCtx) {
            dCtx.clearRect(0, 0, INFERENCE_SIZE, INFERENCE_SIZE);
            dCtx.drawImage(inferenceCanvasRef.current, 0, 0);
          }
        }

        // 3. ONNX 推論実行
        const result = await onFrameRef.current(inferenceCanvasRef.current);
        if (cancelled) return;

        // onFrame の戻り値は boolean または { isDetected: boolean, score?: number } の両方に対応
        const detected =
          typeof result === "boolean" ? result : !!result?.isDetected;
        const score =
          typeof result === "object" &&
          result !== null &&
          typeof result.score === "number"
            ? result.score
            : null;

        // 4. 判定結果の反映・連続検出カウント
        if (detected) {
          detectCountRef.current += 1;
          setDetectState("DETECTED");
          if (detectCountRef.current >= DETECTION_CONFIRM_COUNT) {
            // 2回連続で検出された：その時点のフレームを自動キャプチャ（高解像度）
            detectCountRef.current = 0;
            if (captureLockRef.current) return; // 多重送信防止（ロック中）
            captureLockRef.current = true;
            captureHighRes();
            // ロックは onFrame が false を返す（検出状態がリセットされる）時点まで保持
          }
        } else {
          detectCountRef.current = 0;
          setDetectState("SCANNING");
          captureLockRef.current = false;
        }

        // 5. デバッグ：確率スコア・判定結果・連続検出回数・クロップ座標を反映
        setDebugInfo({
          score,
          isDetected: detected,
          consecutiveCount: detectCountRef.current,
          cropRect: {
            sx: crop.sx,
            sy: crop.sy,
            sw: crop.sw,
            sh: crop.sh,
            vw: videoEl.videoWidth,
            vh: videoEl.videoHeight,
          },
        });
      } catch (err) {
        console.error("[CameraScanModal auto-detect error]", err);
      } finally {
        isProcessing = false;
      }
    };

    const timerId = window.setInterval(tick, FRAME_INTERVAL_MS);

    return () => {
      cancelled = true;
      window.clearInterval(timerId);
    };
  }, [isOpen, isCameraReady, onFrame, isSubmitting, drawInferenceFrame, captureHighRes]);

  // 手動キャプチャ（ボタン押下）：高解像度クロップを送信用画像にする
  const handleManualCapture = () => {
    if (captureLockRef.current || isSubmitting) return;
    if (!drawInferenceFrame()) return; // 映像未準備なら無視
    captureHighRes();
  };

  if (!isOpen) return null;

  const canCapture = !cameraError && videoReady && !isSubmitting;

  // ステータス表示：statusMessage が優先。なければ状態に応じて表示
  const statusText =
    statusMessage ??
    (isSubmitting
      ? "サーバーへ そうしんちゅう..."
      : detectState === "DETECTED"
        ? "ピックを はっけん！ そのまま まってね！"
        : "わくに ピックの うらめんを あわせてね！");

  // ガイド枠の状態連動クラス
  const guideClass = isSubmitting
    ? "camera-scan-modal-guide camera-scan-modal-guide-submitting"
    : detectState === "DETECTED"
      ? "camera-scan-modal-guide camera-scan-modal-guide-detected"
      : "camera-scan-modal-guide camera-scan-modal-guide-scanning";

  return (
    <div className="camera-scan-modal">
      <div className="camera-scan-modal-window">
        <header className="camera-scan-modal-header">
          <h1 className="camera-scan-modal-title">
            ピックの うらめんを スキャン
          </h1>
          <p className="camera-scan-modal-status">{statusText}</p>
        </header>

        <div className="camera-scan-modal-viewfinder">
          <video
            ref={videoRef}
            className="camera-scan-modal-video"
            autoPlay
            playsInline
            muted
            onPlaying={() => {
              // 再生開始＝映像サイズが確定したタイミング。
              // videoWidth > 0 の確認と同時に関数化ゲート(isCameraReady)を有効化し、
              // 自動推論ループが安全に起動できる状態にする。
              const width = videoRef.current?.videoWidth ?? 0;
              setVideoReady(width > 0);
              setIsCameraReady(width > 0);
            }}
          />
          {!cameraError ? <div className={guideClass} aria-hidden="true" /> : null}
          {isSubmitting && !cameraError ? (
            <div className="camera-scan-modal-submit-overlay" aria-hidden="true" />
          ) : null}
          {cameraError ? (
            <p className="camera-scan-modal-error">{cameraError}</p>
          ) : null}

          {/* デバッグ：ON/OFF トグルボタン（右上） */}
          <button
            type="button"
            className="camera-scan-modal-debug-toggle"
            data-sfx="click"
            onClick={() => setShowDebug((prev) => !prev)}
          >
            DBG: {showDebug ? "ON" : "OFF"}
          </button>

          {/* デバッグパネル（確率スコア＆224×224クロップ可視化） */}
          {showDebug ? (
            <div className="camera-scan-modal-debug-panel">
              <canvas
                ref={debugCanvasRef}
                width={224}
                height={224}
                style={{
                  width: "96px",
                  height: "96px",
                  display: "block",
                  border: debugInfo.isDetected
                    ? "2px solid #00ff88"
                    : "2px solid #ff5555",
                  marginBottom: "4px",
                }}
              />
              <div>
                {debugInfo.score === null
                  ? "Score: --"
                  : `Score: ${debugInfo.score.toFixed(3)} (${(debugInfo.score * 100).toFixed(1)}%)`}
              </div>
              <div
                style={{
                  color: debugInfo.isDetected ? "#00ff88" : "#ff5555",
                }}
              >
                {`Detect: ${debugInfo.isDetected ? "OK" : "NG"} (連続: ${debugInfo.consecutiveCount})`}
              </div>
              {debugInfo.cropRect ? (
                <div>
                  {`Video: ${debugInfo.cropRect.vw}x${debugInfo.cropRect.vh} / Crop: ${debugInfo.cropRect.sw}x${debugInfo.cropRect.sh} (${debugInfo.cropRect.sx},${debugInfo.cropRect.sy})`}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="camera-scan-modal-actions">
          <button
            type="button"
            className="camera-scan-modal-button camera-scan-modal-button-main"
            data-sfx="confirm"
            onClick={handleManualCapture}
            disabled={!canCapture}
          >
            しゅどうで さつえい
          </button>
          <button
            type="button"
            className="camera-scan-modal-button camera-scan-modal-button-sub"
            data-sfx="cancel"
            onClick={() => onClose?.()}
          >
            とじる
          </button>
        </div>

        {/* 推論用 canvas（非表示・固定 224×224） */}
        <canvas
          ref={inferenceCanvasRef}
          className="camera-scan-modal-canvas"
          aria-hidden="true"
        />
        {/* 高解像度送信用 canvas（非表示・元映像解像度 sw × sh） */}
        <canvas
          ref={captureCanvasRef}
          className="camera-scan-modal-canvas"
          aria-hidden="true"
        />
      </div>
    </div>
  );
}
