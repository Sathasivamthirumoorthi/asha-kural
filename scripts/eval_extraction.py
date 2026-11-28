"""Evaluate extraction on sample-data/transcripts.json (Phase 2).

Prints per engine: field accuracy, wrongly filled missing fields (target 0), seconds per extraction.

Usage (server running):  python scripts/eval_extraction.py --base-url http://localhost:8000
"""
import argparse
import json
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base-url", default="http://localhost:8000")
    args = ap.parse_args()
    items = json.loads((ROOT / "sample-data" / "transcripts.json").read_text(encoding="utf-8"))["items"]

    correct = total = wrong_fill = 0
    seconds = []
    for item in items:
        body = json.dumps({"section": item["section"], "transcript": item["transcript"]}).encode()
        req = urllib.request.Request(f"{args.base_url}/api/extract", body, {"Content-Type": "application/json"})
        t0 = time.perf_counter()
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                got = json.load(r)["values"]
        except Exception as e:  # noqa: BLE001
            print(f"{item['id']}: error {e}")
            continue
        seconds.append(time.perf_counter() - t0)
        for key, want in item["expected"].items():
            total += 1
            correct += got.get(key) == want
        wrong_fill += sum(1 for k, v in got.items() if v is not None and k not in item["expected"])

    if seconds:
        print(f"field accuracy: {correct}/{total}")
        print(f"wrongly filled missing fields: {wrong_fill}")
        print(f"seconds per extraction: {sum(seconds) / len(seconds):.2f}")


if __name__ == "__main__":
    main()
