"""
ocr_server/app.py

FastAPI inference server for Frienda Pick orientation classification + RapidOCR (hybrid).

Pipeline:
  Stage 1: ONNX orientation model (frienda_orient_cls.onnx) -> rotate to upright
  Stage 2: RapidOCR hybrid (Japanese + English, parallel) -> extract text from upright image
            - ocr_jp: ポケモン名・技名用 (lang="jp")
            - ocr_en: HP・こうげき等の数値・英字用 (lang="en")

Endpoints:
  GET  /health      -> { "status": "ok", "orient_model_loaded": bool,
                          "ocr_jp_loaded": bool, "ocr_en_loaded": bool }
  POST /extract     -> { "orientation": {...}, "texts": [..., "lang": "jp"|"en"] }
  POST /ocr-upright -> { "texts": [..., "lang": "jp"|"en"] }
                        (upright image only, no orientation model needed)

Run:
  uvicorn ocr_server.app:app --host 127.0.0.1 --port 8001
"""

import logging
import os
import re
import time
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager
from pathlib import Path

import numpy as np
import cv2
from fastapi import FastAPI, UploadFile
from fastapi.responses import JSONResponse, Response

logger = logging.getLogger("ocr_server")
logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(name)s] %(levelname)s: %(message)s")

# ---------------------------------------------------------------------------
# Globals (populated at startup)
# ---------------------------------------------------------------------------
orient_session: "object | None" = None  # onnxruntime.InferenceSession
ocr_jp: "object | None" = None          # rapidocr RapidOCR instance (Japanese model)
ocr_en: "object | None" = None          # rapidocr RapidOCR instance (English model), None if unavailable


# ---------------------------------------------------------------------------
# Lifecycle
# ---------------------------------------------------------------------------
# RapidOCR の det は limit_side_len まで min 辺をスケールするため、
# 既定 736 だと縦長ピック画像が 736x1766 まで拡大されて推論が重い。
# 448 に下げるだけで検出件数は同等（rec は元画像座標にマップされるため）。
# ONNX セッションのスレッド数は全コアデフォルトだと 2 エンジンの並列で
# 競合して逆に遅くなるため、min(4, コア数) を既定にする。
def _ocr_engine_params(lang_type: str) -> dict:
    intra = int(os.environ.get("OCR_ORT_THREADS", min(4, os.cpu_count() or 4)))
    return {
        "Rec.lang_type": lang_type,
        "Det.limit_side_len": int(os.environ.get("OCR_DET_LIMIT_SIDE_LEN", 448)),
        "EngineConfig.onnxruntime.intra_op_num_threads": intra,
        "EngineConfig.onnxruntime.inter_op_num_threads": 1,
    }


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Load models exactly once at startup."""
    global orient_session, ocr_jp, ocr_en

    # --- Stage 1: ONNX orientation model ---
    model_path = Path(os.environ.get("ORIENT_MODEL_PATH", "models/frienda_orient_cls.onnx"))
    if not model_path.is_absolute():
        # Resolve relative to the ocr_server/ directory (where app.py lives)
        model_path = (Path(__file__).resolve().parent / model_path)

    if model_path.exists():
        import onnxruntime as ort

        # 224x224 の小モデルのため全コア並列は不要（他推論との競合を避ける）
        opts = ort.SessionOptions()
        opts.intra_op_num_threads = 2
        opts.inter_op_num_threads = 1
        orient_session = ort.InferenceSession(
            str(model_path),
            providers=["CPUExecutionProvider"],
            sess_options=opts,
        )
        logger.info("ONNX orientation model loaded from %s", model_path)
    else:
        logger.warning(
            "ONNX orientation model NOT found at %s – /extract will return 503.",
            model_path,
        )
        orient_session = None

    # --- Stage 2: RapidOCR hybrid (Japanese + English) ---
    # Load both language models once and keep them resident in memory.
    try:
        from rapidocr import RapidOCR, LangRec
    except Exception:
        LangRec = None
        logger.warning("LangRec unavailable – falling back to default RapidOCR() for ocr_jp")

    if LangRec is not None:
        # 日本語モデル（ポケモン名・技名用）
        try:
            ocr_jp = RapidOCR(params=_ocr_engine_params(LangRec.JAPAN))
            logger.info("RapidOCR initialised with LangRec.JAPAN (ocr_jp)")
        except Exception:
            # Fallback for rapidocr versions whose constructor rejects params
            logger.warning(
                "RapidOCR(params={'Rec.lang_type': LangRec.JAPAN}) failed "
                "– falling back to default RapidOCR() for ocr_jp"
            )
            ocr_jp = RapidOCR()

        # 英語モデル（HP・こうげき等の数値・英字用）
        # 旧バージョンの rapidocr で LangRec.EN がない場合は None（JP のみフォールバック）
        try:
            ocr_en = RapidOCR(params=_ocr_engine_params(LangRec.EN))
            logger.info("RapidOCR initialised with LangRec.EN (ocr_en)")
        except Exception:
            logger.warning("LangRec.EN unavailable – ocr_en disabled (JP-only fallback)")
            ocr_en = None
    else:
        ocr_jp = RapidOCR()
        ocr_en = None

    yield


app = FastAPI(lifespan=lifespan)


@app.get("/favicon.ico", include_in_schema=False)
async def favicon():
    """Suppress the browser's automatic favicon.ico request (no icon is served)."""
    return Response(status_code=204, media_type="image/x-icon")


# ---------------------------------------------------------------------------
# Stage 1: orientation prediction + rotation
# ---------------------------------------------------------------------------
def predict_orientation(bgr_img: np.ndarray) -> np.ndarray:
    """Run the ONNX orientation model and return the probability vector [4].

    Args:
        bgr_img: BGR OpenCV image (np.ndarray).

    Returns:
        np.ndarray of shape [4] with softmax probabilities.
    """
    # Preprocessing (strict spec)
    rgb = cv2.cvtColor(bgr_img, cv2.COLOR_BGR2RGB)
    resized = cv2.resize(rgb, (224, 224), interpolation=cv2.INTER_LINEAR)
    float_img = resized.astype(np.float32) / 255.0
    nchw = float_img.transpose(2, 0, 1)[np.newaxis, :, :, :]  # [1, 3, 224, 224]

    # ONNX inference
    input_name = orient_session.get_inputs()[0].name
    output_name = orient_session.get_outputs()[0].name
    outputs = orient_session.run([output_name], {input_name: nchw})
    return outputs[0][0]  # [4] softmax probabilities


def rotate_to_upright(bgr_img: np.ndarray, class_idx: int) -> np.ndarray:
    """Rotate the image so it is upright based on the predicted class.

    class 0 = upright (0°)       -> no rotation
    class 1 = rotated 90° CW     -> rotate 90° CCW
    class 2 = rotated 180°       -> rotate 180°
    class 3 = rotated 270° CW    -> rotate 90° CW
    """
    if class_idx == 0:
        return bgr_img
    elif class_idx == 1:
        return cv2.rotate(bgr_img, cv2.ROTATE_90_COUNTERCLOCKWISE)
    elif class_idx == 2:
        return cv2.rotate(bgr_img, cv2.ROTATE_180)
    elif class_idx == 3:
        return cv2.rotate(bgr_img, cv2.ROTATE_90_CLOCKWISE)
    else:
        raise ValueError(f"Unexpected orientation class: {class_idx}")


# ---------------------------------------------------------------------------
# Stage 2: RapidOCR hybrid (Japanese + English, parallel)
# ---------------------------------------------------------------------------
def _normalise_rapidocr_result(result) -> list[dict]:
    """Normalise RapidOCR output to a list of {text, score, box} dicts.

    Handles both:
      - New rapidocr: RapidOCROutput object with .boxes, .txts, .scores
      - Old rapidocr: tuple (res, _), where res is a list of [box, text, score]

    Returns [] safely when RapidOCR detected nothing (boxes/txts/scores are
    None or empty). Avoids implicit truthiness on np.ndarray values.
    """
    if result is None:
        return []

    def _convert_item(box, text, score) -> dict | None:
        """Build one entry dict, or None if the item should be skipped."""
        if text is None:
            return None
        text = str(text).strip()
        if not text:
            return None
        entry = {
            "text": text,
            "score": round(float(score), 4) if score is not None else 0.0,
        }
        if box is not None:
            entry["box"] = [[int(round(p[0])), int(round(p[1]))] for p in box]
        return entry

    def _convert_items(items) -> list[dict]:
        entries: list[dict] = []
        for item in items:
            box, text, score = item[0], item[1], item[2]
            entry = _convert_item(box, text, score)
            if entry is not None:
                entries.append(entry)
        return entries

    # --- New API: RapidOCROutput object ---
    if hasattr(result, "boxes") and hasattr(result, "txts") and hasattr(result, "scores"):
        boxes = getattr(result, "boxes", None)
        txts = getattr(result, "txts", None)
        scores = getattr(result, "scores", None)
        # Explicit checks: boxes/txts/scores may be None (no detections) or
        # np.ndarray (implicit truthiness raises ValueError).
        if boxes is None or len(boxes) == 0:
            return []
        if txts is None or len(txts) == 0:
            return []
        if scores is None or len(scores) == 0:
            return []
        entries: list[dict] = []
        for box, text, score in zip(boxes, txts, scores):
            entry = _convert_item(box, text, score)
            if entry is not None:
                entries.append(entry)
        return entries

    # --- Old API: tuple (res, _) ---
    if isinstance(result, tuple) and len(result) >= 2:
        items = result[0]
        if items is None or len(items) == 0:
            return []
        return _convert_items(items)

    # --- Fallback: result is already a list of [box, text, score] ---
    if isinstance(result, list):
        if len(result) == 0:
            return []
        return _convert_items(result)

    return []


def _run_ocr_with_lang(engine, bgr_img: np.ndarray, lang: str) -> list[dict]:
    """Run a single RapidOCR engine and tag every normalised entry with `lang`."""
    raw = engine(bgr_img)
    entries = _normalise_rapidocr_result(raw)
    for entry in entries:
        entry["lang"] = lang
    return entries


def run_hybrid_ocr(bgr_img: np.ndarray) -> list[dict]:
    """Run ocr_jp and ocr_en in parallel on an upright BGR image and merge.

    Role-partitioned merge:
      - ocr_jp (Japanese): keep all non-empty text entries (lang="jp").
        数字のみのテキストも安全のため残す（lang で区別可能）。
      - ocr_en (English): keep only entries containing at least one [0-9A-Za-z]
        character (lang="en"). This drops garbage the English model produced
        by mis-reading Japanese text as symbols.

    Returns a single merged list of {text, score, lang, box} entries.
    """
    with ThreadPoolExecutor(max_workers=2) as executor:
        jp_future = executor.submit(_run_ocr_with_lang, ocr_jp, bgr_img, "jp")
        en_future = (
            executor.submit(_run_ocr_with_lang, ocr_en, bgr_img, "en")
            if ocr_en is not None
            else None
        )
        jp_entries = jp_future.result()
        en_entries = en_future.result() if en_future is not None else []

    # JP side: non-empty text only (empties already stripped by normalisation).
    jp_texts = [e for e in jp_entries if e["text"]]
    # EN side: only entries containing at least one digit/letter.
    en_texts = [e for e in en_entries if re.search(r"[0-9A-Za-z]", e["text"])]
    return jp_texts + en_texts


# ---------------------------------------------------------------------------
# Image decoding helper
# ---------------------------------------------------------------------------
def decode_image(data: bytes) -> np.ndarray | None:
    """Decode image bytes into a BGR np.ndarray. Returns None on failure."""
    try:
        arr = np.frombuffer(data, dtype=np.uint8)
        bgr = cv2.imdecode(arr, cv2.IMREAD_COLOR)
        return bgr
    except Exception:
        return None


# ---------------------------------------------------------------------------
# Debug: latest-input / latest-upright image saving
# ---------------------------------------------------------------------------
def _debug_save_enabled() -> bool:
    """Debug image saving is enabled unless DEBUG_OCR_SAVE_IMAGES is "0"/"false"."""
    val = os.environ.get("DEBUG_OCR_SAVE_IMAGES", "").strip().lower()
    return val not in ("0", "false")


def save_debug_images(bgr_img: np.ndarray, upright_img: np.ndarray) -> list[str]:
    """Save the latest input + upright images to ocr_server/debug_last/.

    Both files are overwritten on every call (same fixed filenames). Returns
    the repo-relative display paths when saved, or [] when disabled / on
    failure. Never raises: every error is swallowed so the /extract handler
    is never interrupted by a debug-save problem.
    """
    if not _debug_save_enabled():
        return []

    debug_dir = Path(__file__).resolve().parent / "debug_last"
    input_path = debug_dir / "last_input.jpg"
    upright_path = debug_dir / "last_upright.jpg"

    try:
        debug_dir.mkdir(parents=True, exist_ok=True)
        cv2.imwrite(str(input_path), bgr_img)
        cv2.imwrite(str(upright_path), upright_img)
    except Exception as exc:  # never let debug saving break the handler
        logger.warning("Failed to save debug images: %s", exc)
        return []

    return [
        "ocr_server/debug_last/last_input.jpg",
        "ocr_server/debug_last/last_upright.jpg",
    ]


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------
@app.get("/health")
async def health():
    return {
        "status": "ok",
        "orient_model_loaded": orient_session is not None,
        "ocr_jp_loaded": ocr_jp is not None,
        "ocr_en_loaded": ocr_en is not None,
    }


@app.post("/extract")
def extract(image: UploadFile):
    """Accept a multipart/form-data upload with an `image` field.

    Returns orientation + OCR text results as JSON.

    同期的 def エンドポイント：ブロッキング推論をイベントループ上で実行せず
    FastAPI のスレッドプールにオフロードして並行リクエストを直列化しない。
    """
    t_start = time.monotonic()

    # --- Decode image ---
    data = image.file.read()
    bgr_img = decode_image(data)
    if bgr_img is None:
        return JSONResponse(status_code=400, content={"detail": "Failed to decode image"})
    t_decode = time.monotonic()

    # --- Check orientation model ---
    if orient_session is None:
        return JSONResponse(
            status_code=503,
            content={"detail": "Orientation model not loaded (frienda_orient_cls.onnx missing)"},
        )

    # --- Stage 1: predict orientation (single ONNX inference) ---
    probs = predict_orientation(bgr_img)  # [4]

    sorted_idx = np.argsort(probs)[::-1]
    top1_cls = int(sorted_idx[0])
    top1_prob = float(probs[sorted_idx[0]])
    top2_cls = int(sorted_idx[1])
    top2_prob = float(probs[sorted_idx[1]])
    t_orient = time.monotonic()

    # --- Stage 2: hybrid OCR with fallback logic ---
    if top1_prob >= 0.70:
        # Single OCR pass
        upright = rotate_to_upright(bgr_img, top1_cls)
        texts = run_hybrid_ocr(upright)
        fallback_used = False
        predicted_class = top1_cls
        confidence = round(top1_prob, 4)
    else:
        # Fallback: hybrid OCR on both top-1 and top-2 candidates
        upright1 = rotate_to_upright(bgr_img, top1_cls)
        texts1 = run_hybrid_ocr(upright1)

        upright2 = rotate_to_upright(bgr_img, top2_cls)
        texts2 = run_hybrid_ocr(upright2)

        # Evaluation: (text_count, avg_score) over the full merged texts list
        def _eval(texts: list[dict]) -> tuple[int, float]:
            if not texts:
                return (0, 0.0)
            avg = sum(t["score"] for t in texts) / len(texts)
            return (len(texts), avg)

        eval1 = _eval(texts1)
        eval2 = _eval(texts2)

        if eval1 == (0, 0.0) and eval2 == (0, 0.0):
            # Both empty -> pick top1
            predicted_class = top1_cls
            texts = texts1
            confidence = round(top1_prob, 4)
            upright = upright1
        elif eval2 > eval1:
            predicted_class = top2_cls
            texts = texts2
            confidence = round(top2_prob, 4)
            upright = upright2
        else:
            predicted_class = top1_cls
            texts = texts1
            confidence = round(top1_prob, 4)
            upright = upright1

        fallback_used = True
    t_ocr = time.monotonic()

    # --- Debug: save latest images + emit a per-request console log block ---
    saved_debug_paths = save_debug_images(bgr_img, upright)
    t_debug = time.monotonic()

    def _ms(t_end: float, t_begin: float) -> str:
        return f"{(t_end - t_begin) * 1000:.1f}ms"

    log_lines = [
        "================ [OCR /extract] ================",
        f"Input image: {bgr_img.shape[1]}x{bgr_img.shape[0]} ({len(data)} bytes)",
        f"Orientation: predicted_class={predicted_class}, "
        f"confidence={confidence:.4f}, fallback_used={fallback_used}",
        f"  probs: [{', '.join(f'{p:.3f}' for p in probs)}]",
        f"Timing: decode={_ms(t_decode, t_start)} orient={_ms(t_orient, t_decode)} "
        f"ocr={_ms(t_ocr, t_orient)} debug_save={_ms(t_debug, t_ocr)} "
        f"total={_ms(time.monotonic(), t_start)}",
    ]
    if saved_debug_paths:
        log_lines.append(f"Saved debug images: {', '.join(saved_debug_paths)}")
    if texts:
        log_lines.append(f"Extracted texts ({len(texts)} items):")
        for t in texts:
            log_lines.append(f'  - [{t["lang"]}:{t["score"]:.4f}] "{t["text"]}"')
    else:
        log_lines.append("Extracted texts (0 items): (none)")
    log_lines.append("================================================")
    print("\n".join(log_lines), flush=True)

    return {
        "orientation": {
            "predicted_class": predicted_class,
            "confidence": confidence,
            "fallback_used": fallback_used,
        },
        "texts": texts,
    }


@app.post("/ocr-upright")
def ocr_upright(image: UploadFile):
    """Accept a multipart/form-data upload with an `image` field.

    Runs hybrid OCR (JP + EN in parallel) on an already-upright image only
    (orientation model NOT required).
    Returns a list of {text, score, lang, box} entries as JSON.

    同期的 def エンドポイント：ブロッキング推論をスレッドプールへオフロードする。
    """
    t_start = time.monotonic()

    # --- Decode image ---
    data = image.file.read()
    bgr_img = decode_image(data)
    if bgr_img is None:
        return JSONResponse(status_code=400, content={"detail": "Failed to decode image"})
    t_decode = time.monotonic()

    # --- Hybrid OCR only (Stage 1 orientation is skipped) ---
    if ocr_jp is None:
        return JSONResponse(
            status_code=503,
            content={"detail": "OCR engine not loaded"},
        )

    texts = run_hybrid_ocr(bgr_img)

    logger.info(
        "[OCR /ocr-upright] input=%dx%d (%d bytes) decode=%.1fms ocr=%.1fms total=%.1fms texts=%d",
        bgr_img.shape[1], bgr_img.shape[0], len(data),
        (t_decode - t_start) * 1000,
        (time.monotonic() - t_decode) * 1000,
        (time.monotonic() - t_start) * 1000,
        len(texts),
    )
    return {"texts": texts}


if __name__ == "__main__":
    import uvicorn

    port = int(os.environ.get("OCR_PORT", "8001"))
    uvicorn.run(app, host="127.0.0.1", port=port)
