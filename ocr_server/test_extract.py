#!/usr/bin/env python3
"""
ocr_server/test_extract.py

Single-file test script for POST http://127.0.0.1:8001/extract.

Usage:
    python ocr_server/test_extract.py path/to/sample_pick.jpg

Uses only the standard library (urllib) to avoid extra dependencies.
"""

import json
import sys
import urllib.request
import urllib.error
from pathlib import Path

HOST = "127.0.0.1"
PORT = 8001
URL = f"http://{HOST}:{PORT}/extract"


def build_multipart(body: bytes, filename: str) -> tuple[bytes, str]:
    """Build a multipart/form-data body with a single 'image' field."""
    boundary = "----OcrTestBoundary7d3f9a2b"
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


def main() -> None:
    if len(sys.argv) < 2:
        print(f"Usage: python {sys.argv[0]} <image_path>")
        sys.exit(1)

    image_path = Path(sys.argv[1])
    if not image_path.exists():
        print(f"Error: file not found: {image_path}")
        sys.exit(1)

    data = image_path.read_bytes()
    body, content_type = build_multipart(data, image_path.name)

    req = urllib.request.Request(
        URL,
        data=body,
        headers={"Content-Type": content_type},
        method="POST",
    )

    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            status = resp.status
            payload = resp.read().decode("utf-8")
    except urllib.error.HTTPError as e:
        print(f"HTTP {e.code}: {e.read().decode('utf-8', errors='replace')}")
        sys.exit(1)
    except urllib.error.URLError as e:
        print(f"Connection error: {e.reason}")
        sys.exit(1)

    print(f"HTTP {status}")
    try:
        result = json.loads(payload)
        print(json.dumps(result, ensure_ascii=False, indent=2))
    except json.JSONDecodeError:
        print(payload)


if __name__ == "__main__":
    main()
