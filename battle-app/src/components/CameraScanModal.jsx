import { useCallback, useEffect, useRef, useState } from "react";
import { useI18n } from "../i18n/i18n.jsx";
import "./CameraScanModal.css";

// カメラ撮影モーダル：クロップは推論用 224×224 / 送信用は元カメラ映像解像度（ガイド枠領域）

const FRAME_INTERVAL_MS = 250;
const DETECTION_CONFIRM_COUNT = 2;
const INFERENCE_SIZE = 224;
const GUIDE_WIDTH_RATIO = 0.55;
const GUIDE_HEIGHT_RATIO = 0.75;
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

  let visibleW = vw;
  let visibleH = vh;
  let offsetX = 0;
  let offsetY = 0;

  if (videoAspect > containerAspect) {
    visibleW = vh * containerAspect;
    offsetX = (vw - visibleW) / 2;
  } else {
    visibleH = vw / containerAspect;
    offsetY = (vh - visibleH) / 2;
  }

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
  const { t } = useI18n();
  const videoRef = useRef(null);
  const inferenceCanvasRef = useRef(null);
  const captureCanvasRef = useRef(null);
  const streamRef = useRef(null);
  const captureLockRef = useRef(false);
  const detectCountRef = useRef(0);

  const [cameraError, setCameraError] = useState(null);
  const [videoReady, setVideoReady] = useState(false);
  const [isCameraReady, setIsCameraReady] = useState(false);
  const [detectState, setDetectState] = useState("SCANNING");

  // デバッグオーバーレイ（確率スコア＆224×224クロップ可視化）
  const [showDebug, setShowDebug] = useState(true);
  const [debugInfo, setDebugInfo] = useState({
    score: null,
    isDetected: false,
    consecutiveCount: 0,
    cropRect: null,
  });
  const debugCanvasRef = useRef(null);

  // 親がインライン関数で渡す場合でも、ループ内は常に最新を参照できるように保持
  const onFrameRef = useRef(onFrame);
  const onCaptureRef = useRef(onCapture);
  onFrameRef.current = onFrame;
  onCaptureRef.current = onCapture;

  // トグル操作でループを再構築しない
  const showDebugRef = useRef(showDebug);
  showDebugRef.current = showDebug;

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
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      } catch (err) {
        setCameraError(t("camera.cameraError"));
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

  // setInterval + isProcessing ガード：映像未準備で tick がスキップされても
  // 間隔を維持したまま継続し、準備完了後に必ず推論が走る
  useEffect(() => {
    if (!isOpen || !isCameraReady || !onFrame || isSubmitting) return undefined;

    let cancelled = false;
    let isProcessing = false;

    const tick = async () => {
      if (cancelled || isProcessing) return;
      const videoEl = videoRef.current;
      if (!videoEl || videoEl.readyState < 2 || videoEl.videoWidth === 0) return;

      isProcessing = true;
      try {
        const crop = drawInferenceFrame();
        if (!crop) return;

        if (showDebugRef.current && debugCanvasRef.current) {
          const dCtx = debugCanvasRef.current.getContext("2d");
          if (dCtx) {
            dCtx.clearRect(0, 0, INFERENCE_SIZE, INFERENCE_SIZE);
            dCtx.drawImage(inferenceCanvasRef.current, 0, 0);
          }
        }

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

        if (detected) {
          detectCountRef.current += 1;
          setDetectState("DETECTED");
          if (detectCountRef.current >= DETECTION_CONFIRM_COUNT) {
            detectCountRef.current = 0;
            if (captureLockRef.current) return;
            captureLockRef.current = true;
            captureHighRes();
            // ロックは検出がリセットされる（onFrame が false を返す）まで保持
          }
        } else {
          detectCountRef.current = 0;
          setDetectState("SCANNING");
          captureLockRef.current = false;
        }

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

  const handleManualCapture = () => {
    if (captureLockRef.current || isSubmitting) return;
    if (!drawInferenceFrame()) return;
    captureHighRes();
  };

  if (!isOpen) return null;

  const canCapture = !cameraError && videoReady && !isSubmitting;

  const statusText =
    statusMessage ??
    (isSubmitting
      ? t("camera.statusSubmitting")
      : detectState === "DETECTED"
        ? t("camera.statusDetected")
        : t("camera.statusScanning"));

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
            {t("camera.title")}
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

          <button
            type="button"
            className="camera-scan-modal-debug-toggle"
            data-sfx="click"
            onClick={() => setShowDebug((prev) => !prev)}
          >
            DBG: {showDebug ? "ON" : "OFF"}
          </button>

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
            {t("camera.manualCaptureBtn")}
          </button>
          <button
            type="button"
            className="camera-scan-modal-button camera-scan-modal-button-sub"
            data-sfx="cancel"
            onClick={() => onClose?.()}
          >
            {t("camera.closeBtn")}
          </button>
        </div>

        <canvas
          ref={inferenceCanvasRef}
          className="camera-scan-modal-canvas"
          aria-hidden="true"
        />
        <canvas
          ref={captureCanvasRef}
          className="camera-scan-modal-canvas"
          aria-hidden="true"
        />
      </div>
    </div>
  );
}
