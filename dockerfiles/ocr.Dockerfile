FROM python:3.12-slim

# onnxruntime/opencv-headless 実行に必須の共有ライブラリ（OpenMP の libgomp1、glib）。
# curl は healthcheck の疎通確認用。
RUN apt-get update \
    && apt-get install -y --no-install-recommends libglib2.0-0 libgomp1 curl \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# requirements.txt を先に固定してレイヤーキャッシュ効率化
COPY ocr_server/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt

COPY ocr_server/ /app/

# 0.0.0.0 を必須：127.0.0.1 だとこのコンテナ自身のみバインドされ、
# 別コンテナの battle-server から接続できなくなる。
CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8001"]
