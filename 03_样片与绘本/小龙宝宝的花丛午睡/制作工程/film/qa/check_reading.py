"""Check a single Chinese subtitle track before rendering. Timing flags invite review."""
import argparse
import json
import math
import unicodedata
from pathlib import Path

def number(value):
    return type(value) in (float, int) and math.isfinite(value)

def review(data, cps):
    seconds = data['seconds']
    rows = data['captions']
    if not number(seconds) or seconds <= 0 or not isinstance(rows, list):
        raise ValueError("Expected positive seconds and a captions list")
    issues, previous = [], 0
    for i, row in enumerate(rows, 1):
        if not isinstance(row, list) or len(row) < 4:
            raise ValueError(f"Caption {i} needs start, end, speaker and text")
        start, end, speaker, text = row[:4]
        if not (number(start) and number(end) and previous <= start < end <= seconds
                and isinstance(speaker, str) and isinstance(text, str) and text.strip()):
            raise ValueError(f"Caption {i} invalid, overlapping, out of order or out of bounds")
        previous = end
        count = sum(not ch.isspace() and not unicodedata.category(ch).startswith('P') for ch in text)
        duration = end - start
        if count > cps * duration or duration < 1:
            issues.append(dict(line=i, start=start, duration=round(duration,3),
                               chars=count, text=text))
    return dict(seconds=seconds, captions=len(rows), review=issues)

if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("timeline", nargs="?", default="timeline.json")
    parser.add_argument("--cps", type=float, default=6)
    args = parser.parse_args()
    if not number(args.cps) or args.cps <= 0:
        parser.error("--cps must be positive")
    try:
        data = json.loads(Path(args.timeline).read_text(encoding='utf-8'))
        print(json.dumps(review(data, args.cps), ensure_ascii=False, indent=2))
    except (ValueError, OSError, TypeError, KeyError) as exc:
        parser.error(str(exc))
