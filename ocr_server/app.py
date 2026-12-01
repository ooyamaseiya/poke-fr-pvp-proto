"""
ocr_server/app.py

FastAPI inference server for Frienda Pick orientation classification + RapidOCR.

Pipeline:
  Stage 1: ONNX orientation model (frienda_orient_cls.onnx) -> rotate to upright
  Stage 2: RapidOCR (Japanese) -> extract text from upright image

Endpoints:
  GET  /health      -> { "status": "ok", "orient_model_loaded": bool }
  POST /extract     -> { "orientation": {...}, "texts": [...] }
  POST /ocr-upright -> { "texts": [...] }   (upright image only, no orientation model needed)

Run:
  uvicorn ocr_server.app:app --host 127.0.0.1 --port 8001
"""

import logging
import os
from contextlib import asynccontextmanager
from pathlib import Path

import numpy as np
import cv2
from fastapi import FastAPI, File, UploadFile
from fastapi.responses import JSONResponse

logger = logging.getLogger("ocr_server")
logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(name)s] %(levelname)s: %(message)s")

# ---------------------------------------------------------------------------
# Globals (populated at startup)
# ---------------------------------------------------------------------------
orient_session: "object | None" = None  # onnxruntime.InferenceSession
ocr_engine: "object | None" = None       # rapidocr RapidOCR instance


# ---------------------------------------------------------------------------
# Lifecycle
# ---------------------------------------------------------------------------
@asynccontextmanager
async def lifespan(app: FastAPI):
    """Load models exactly once at startup."""
    global orient_session, ocr_engine

    # --- Stage 1: ONNX orientation model ---
    model_path = Path(os.environ.get("ORIENT_MODEL_PATH", "models/frienda_orient_cls.onnx"))
    if not model_path.is_absolute():
        # Resolve relative to the ocr_server/ directory (where app.py lives)
        model_path = (Path(__file__).resolve().parent / model_path)

    if model_path.exists():
        import onnxruntime as ort
        orient_session = ort.InferenceSession(
            str(model_path),
            providers=["CPUExecutionProvider"],
        )
        logger.info("ONNX orientation model loaded from %s", model_path)
    else:
        logger.warning(
            "ONNX orientation model NOT found at %s – /extract will return 503.",
            model_path,
        )
        orient_session = None

    # --- Stage 2: RapidOCR (Japanese) ---
    try:
        from rapidocr import RapidOCR, LangRec
        ocr_engine = RapidOCR(params={"Rec.lang_type": LangRec.JAPAN})
        logger.info("RapidOCR initialised with LangRec.JAPAN")
    except Exception:
        # Fallback for older rapidocr versions without LangRec
        logger.warning("LangRec unavailable – falling back to default RapidOCR()")
        from rapidocr import RapidOCR
        ocr_engine = RapidOCR()

    yield


app = FastAPI(lifespan=lifespan)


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
# Stage 2: RapidOCR
# ---------------------------------------------------------------------------
def _normalise_rapidocr_result(result) -> list[dict]:
    """Normalise RapidOCR output to a list of {text, score, box} dicts.

    Handles both:
      - New rapidocr: RapidOCROutput object with .boxes, .txts, .scores
      - Old rapidocr: tuple (res, _), where res is a list of [box, text, score]
    """
    entries: list[dict] = []

    # --- New API: RapidOCROutput object ---
    if hasattr(result, "boxes") and hasattr(result, "txts") and hasattr(result, "scores"):
        for box, text, score in zip(result.boxes, result.txts, result.scores):
            text = str(text).strip()
            if not text:
                continue
            entries.append({
                "text": text,
                "score": round(float(score), 4),
                "box": [[int(round(p[0])), int(round(p[1]))] for p in box],
            })
        return entries

    # --- Old API: tuple (res, _) ---
    if isinstance(result, tuple) and len(result) >= 2:
        res = result[0]
        if res is None:
            return entries
        for item in res:
            # item is [box, text, score]
            box, text, score = item[0], item[1], item[2]
            text = str(text).strip()
            if not text:
                continue
            entries.append({
                "text": text,
                "score": round(float(score), 4),
                "box": [[int(round(p[0])), int(round(p[1]))] for p in box],
            })
        return entries

    # --- Fallback: result is already a list of [box, text, score] ---
    if isinstance(result, list):
        for item in result:
            box, text, score = item[0], item[1], item[2]
            text = str(text).strip()
            if not text:
                continue
            entries.append({
                "text": text,
                "score": round(float(score), 4),
                "box": [[int(round(p[0])), int(round(p[1]))] for p in box],
            })
        return entries

    return entries


def run_ocr(bgr_img: np.ndarray) -> list[dict]:
    """Run RapidOCR on an upright BGR image and return normalised text entries."""
    raw = ocr_engine(bgr_img)
    return _normalise_rapidocr_result(raw)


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
# Endpoints
# ---------------------------------------------------------------------------
@app.get("/health")
async def health():
    return {
        "status": "ok",
        "orient_model_loaded": orient_session is not None,
    }


@app.post("/extract")
async def extract(image: UploadFile = File(...)):
    """Accept a multipart/form-data upload with an `image` field.

    Returns orientation + OCR text results as JSON.
    """
    # --- Decode image ---
    data = await image.read()
    bgr_img = decode_image(data)
    if bgr_img is None:
        return JSONResponse(status_code=400, content={"detail": "Failed to decode image"})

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

    # --- Stage 2: OCR with fallback logic ---
    if top1_prob >= 0.70:
        # Single OCR pass
        upright = rotate_to_upright(bgr_img, top1_cls)
        texts = run_ocr(upright)
        fallback_used = False
        predicted_class = top1_cls
        confidence = round(top1_prob, 4)
    else:
        # Fallback: OCR on both top-1 and top-2 candidates
        upright1 = rotate_to_upright(bgr_img, top1_cls)
        texts1 = run_ocr(upright1)

        upright2 = rotate_to_upright(bgr_img, top2_cls)
        texts2 = run_ocr(upright2)

        # Evaluation: (text_count, avg_score)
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
        elif eval2 > eval1:
            predicted_class = top2_cls
            texts = texts2
            confidence = round(top2_prob, 4)
        else:
            predicted_class = top1_cls
            texts = texts1
            confidence = round(top1_prob, 4)

        fallback_used = True

    return {
        "orientation": {
            "predicted_class": predicted_class,
            "confidence": confidence,
            "fallback_used": fallback_used,
        },
        "texts": texts,
    }


@app.post("/ocr-upright")
async def ocr_upright(image: UploadFile = File(...)):
    """Accept a multipart/form-data upload with an `image` field.

    Runs OCR on an already-upright image only (orientation model NOT required).
    Returns a list of {text, score, box} entries as JSON.
    """
    # --- Decode image ---
    data = await image.read()
    bgr_img = decode_image(data)
    if bgr_img is None:
        return JSONResponse(status_code=400, content={"detail": "Failed to decode image"})

    # --- OCR only (Stage 1 orientation is skipped) ---
    if ocr_engine is None:
        return JSONResponse(
            status_code=503,
            content={"detail": "OCR engine not loaded"},
        )

    texts = run_ocr(bgr_img)
    return {"texts": texts}


if __name__ == "__main__":
    import uvicorn

    port = int(os.environ.get("OCR_PORT", "8001"))
    uvicorn.run(app, host="127.0.0.1", port=port)
