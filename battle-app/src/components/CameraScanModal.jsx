import { useCallback, useEffect, useRef, useState } from "react";
import "./CameraScanModal.css";

// カメラ撮影モーダル（Step B-1：独立UIコンポーネント）
// 背面カメラ（優先）を起動して映像を表示し、定期フレームを外部判定関数
// onFrame(canvas) に渡す。ピックのうらめんを検出（連続2回）したら
// 自動でキャプチャし、JPEG Data URL を onCapture に返す。
// ONNX推論・サーバー送信は親コンポーネント側の責任（Step B-2）。
const FRAME_INTERVAL_MS = 250; // 定期フレーム取得間隔（ms）
const DETECTION_CONFIRM_COUNT = 2; // 連続検出回数（誤検知・ブレ防止）
const MAX_SIDE = 640; // キャプチャ画像の長辺最大ピクセル

export default function CameraScanModal({
  isOpen,
  onCapture,
  onClose,
  onFrame,
  isSubmitting,
  statusMessage,
}) {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const timerRef = useRef(null);
  const captureLockRef = useRef(false);
  const detectCountRef = useRef(0);

  const [cameraError, setCameraError] = useState(null);
  const [videoReady, setVideoReady] = useState(false);
  const [detectState, setDetectState] = useState("SCANNING"); // "SCANNING" | "DETECTED"

  // 親がインライン関数で渡す場合でも、ループ内は常に最新を参照できるように保持
  const onFrameRef = useRef(onFrame);
  const onCaptureRef = useRef(onCapture);
  onFrameRef.current = onFrame;
  onCaptureRef.current = onCapture;

  // カメラの起動（isOpen: true）と安全な停止（isOpen: false / アンマウント）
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
      setDetectState("SCANNING");
      detectCountRef.current = 0;
      captureLockRef.current = false;
    }
  }, [isOpen]);

  // 現在の映像フレームを非表示の canvas に描画（長辺最大640px・アスペクト比維持）
  const drawVideoToCanvas = useCallback(() => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (
      !video ||
      !canvas ||
      video.videoWidth === 0 ||
      video.videoHeight === 0
    ) {
      return false;
    }

    const { videoWidth: width, videoHeight: height } = video;
    let drawWidth = width;
    let drawHeight = height;
    if (width >= height) {
      drawWidth = MAX_SIDE;
      drawHeight = Math.round((MAX_SIDE / width) * height);
    } else {
      drawHeight = MAX_SIDE;
      drawWidth = Math.round((MAX_SIDE / height) * width);
    }

    canvas.width = drawWidth;
    canvas.height = drawHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return false;
    ctx.drawImage(video, 0, 0, drawWidth, drawHeight);
    return true;
  }, []);

  // 定期フレーム取得と自動キャプチャ（onFrame が渡された場合のみ有効）
  useEffect(() => {
    if (!isOpen || !onFrame || isSubmitting) return undefined;

    let active = true;
    const tick = async () => {
      if (!active) return;
      if (!drawVideoToCanvas()) return; // 映像未準備ならスキップ

      let detected = false;
      try {
        detected = await onFrameRef.current(canvasRef.current);
      } catch (err) {
        detected = false; // 判定関数が例外を投げても画面がクラッシュしない
      }
      if (!active) return;

      if (detected) {
        detectCountRef.current += 1;
        setDetectState("DETECTED");
        if (detectCountRef.current >= DETECTION_CONFIRM_COUNT) {
          // 2回連続で検出された：その時点のフレームを自動キャプチャ
          detectCountRef.current = 0;
          if (captureLockRef.current) return; // 多重送信防止（ロック中）
          captureLockRef.current = true;
          const canvas = canvasRef.current;
          if (canvas) {
            onCaptureRef.current?.(canvas.toDataURL("image/jpeg", 0.85));
          }
          // ロックは onFrame が false を返す（検出状態がリセットされる）時点まで保持
        }
      } else {
        detectCountRef.current = 0;
        setDetectState("SCANNING");
        captureLockRef.current = false;
      }

      // 前回の await が完了した上で次のフレームを予約（setInterval ではなく setTimeout）
      if (active) {
        timerRef.current = setTimeout(tick, FRAME_INTERVAL_MS);
      }
    };

    timerRef.current = setTimeout(tick, FRAME_INTERVAL_MS);

    return () => {
      active = false;
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = null;
    };
  }, [isOpen, onFrame, isSubmitting, drawVideoToCanvas]);

  // 手動キャプチャ（ボタン押下）
  const handleManualCapture = () => {
    if (captureLockRef.current || isSubmitting) return;
    if (!drawVideoToCanvas()) return;
    const canvas = canvasRef.current;
    if (canvas) {
      onCaptureRef.current?.(canvas.toDataURL("image/jpeg", 0.85));
    }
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
              setVideoReady(videoRef.current?.videoWidth > 0);
            }}
          />
          {!cameraError ? <div className={guideClass} aria-hidden="true" /> : null}
          {isSubmitting && !cameraError ? (
            <div className="camera-scan-modal-submit-overlay" aria-hidden="true" />
          ) : null}
          {cameraError ? (
            <p className="camera-scan-modal-error">{cameraError}</p>
          ) : null}
        </div>

        <div className="camera-scan-modal-actions">
          <button
            type="button"
            className="camera-scan-modal-button camera-scan-modal-button-main"
            onClick={handleManualCapture}
            disabled={!canCapture}
          >
            しゅどうで さつえい
          </button>
          <button
            type="button"
            className="camera-scan-modal-button camera-scan-modal-button-sub"
            onClick={() => onClose?.()}
          >
            とじる
          </button>
        </div>

        {/* 撮影用（非表示）キャンバス */}
        <canvas
          ref={canvasRef}
          className="camera-scan-modal-canvas"
          aria-hidden="true"
        />
      </div>
    </div>
  );
}
