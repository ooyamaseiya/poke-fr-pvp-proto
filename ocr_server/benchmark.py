#!/usr/bin/env python3
"""
ocr_server/benchmark.py

POST /extract ・ /ocr-upright のレイテンシを測るベンチマークスクリプト。
標準ライブラリのみ（urllib）で動作する。

Usage:
    python ocr_server/benchmark.py path/to/sample_pick.jpg
    python ocr_server/benchmark.py path/to/sample_pick.jpg --endpoint /ocr-upright
    python ocr_server/benchmark.py path/to/sample_pick.jpg --iterations 20 --concurrency 4
    python ocr_server/benchmark.py path/to/sample_pick.jpg --base-url http://127.0.0.1:8001
"""

import argparse
import json
import statistics
import sys
import time
import urllib.request
import urllib.error
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path


def build_multipart(body: bytes, filename: str) -> tuple[bytes, str]:
    boundary = "----OcrBenchBoundary9f2e1c"
    header = (
        f"--{boundary}\r\n"
        f'Content-Disposition: form-data; name="image"; filename="{filename}"\r\n'
        f"Content-Type: application/octet-stream\r\n"
        f"\r\n"
    )
    footer = f"\r\n--{boundary}--\r\n"
    body_bytes = header.encode("utf-8") + body + footer.encode("utf-8")
    content_type = f"multipart/form-data; boundary={boundary}"
    return body_bytes, content_type


def post_once(base_url: str, endpoint: str, body: bytes, content_type: str) -> float:
    req = urllib.request.Request(
        f"{base_url}{endpoint}",
        data=body,
        headers={"Content-Type": content_type},
        method="POST",
    )
    t0 = time.monotonic()
    with urllib.request.urlopen(req, timeout=60) as resp:
        resp.read()
    return (time.monotonic() - t0) * 1000.0


def main() -> None:
    parser = argparse.ArgumentParser(description="ocr_server latency benchmark")
    parser.add_argument("image", help="ベンチマーク用の画像パス")
    parser.add_argument("--base-url", default="http://127.0.0.1:8001")
    parser.add_argument("--endpoint", default="/extract", choices=["/extract", "/ocr-upright"])
    parser.add_argument("--iterations", type=int, default=10)
    parser.add_argument("--concurrency", type=int, default=1)
    parser.add_argument("--warmup", type=int, default=1)
    args = parser.parse_args()

    image_path = Path(args.image)
    if not image_path.is_file():
        print(f"Error: file not found: {image_path}")
        sys.exit(1)

    body = image_path.read_bytes()
    payload, content_type = build_multipart(body, image_path.name)

    try:
        for _ in range(max(0, args.warmup)):
            post_once(args.base_url, args.endpoint, payload, content_type)
    except urllib.error.URLError as e:
        print(f"Connection error (is the server running at {args.base_url}?): {e.reason}")
        sys.exit(1)

    def _worker() -> list[float]:
        latencies: list[float] = []
        for _ in range(args.iterations):
            try:
                latencies.append(post_once(args.base_url, args.endpoint, payload, content_type))
            except urllib.error.HTTPError as e:
                print(f"HTTP {e.code}: {e.read().decode(errors='replace')}")
                sys.exit(1)
        return latencies

    if args.concurrency == 1:
        all_latencies = _worker()
    else:
        with ThreadPoolExecutor(max_workers=args.concurrency) as executor:
            futures = [executor.submit(_worker) for _ in range(args.concurrency)]
            all_latencies = [lat for fut in futures for lat in fut.result()]

    all_latencies.sort()
    n = len(all_latencies)

    def pct(p: float) -> float:
        idx = min(n - 1, int(round((p / 100.0) * (n - 1))))
        return all_latencies[idx]

    print(f"endpoint:      {args.endpoint}")
    print(f"image:         {image_path} ({len(body)} bytes)")
    print(f"requests:      {n} (concurrency {args.concurrency})")
    print(f"min:           {all_latencies[0]:.1f} ms")
    print(f"p50:           {pct(50):.1f} ms")
    print(f"p95:           {pct(95):.1f} ms")
    print(f"max:           {all_latencies[-1]:.1f} ms")
    print(f"mean:          {statistics.mean(all_latencies):.1f} ms")


if __name__ == "__main__":
    main()
