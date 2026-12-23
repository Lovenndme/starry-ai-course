"""Make a silent old-left / new-right motion proof from aligned local videos."""
import argparse
import json
import subprocess
from fractions import Fraction
from pathlib import Path


def spec(path):
    if not path.is_file():
        raise ValueError(f"Missing local video {path}")
    info = json.loads(subprocess.check_output([
        "ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
        "stream=width,height,avg_frame_rate,nb_frames", "-of", "json", str(path.resolve())
    ]))["streams"][0]
    return (info["width"], info["height"], Fraction(info["avg_frame_rate"]),
            int(info.get("nb_frames") or 0))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("old", "new", "output"):
        parser.add_argument(key, type=Path)
    parser.add_argument("ranges", nargs="+", help="start:end, zero-based and inclusive")
    args = parser.parse_args()
    a, b = spec(args.old), spec(args.new)
    w, h, fps, n = a
    if a != b or n <= 0 or fps <= 0:
        parser.error("Use aligned constant-rate videos with equal dimensions, frame rate and known count")
    if args.output.suffix.lower() != ".mp4" or args.output.exists():
        parser.error("Choose a new .mp4 output path")
    intervals = []
    for item in args.ranges:
        try:
            first, last = map(int, item.split(":"))
        except ValueError:
            parser.error("Expected start:end")
        if not (0 <= first <= last < n) or (intervals and intervals[-1][1] >= first):
            parser.error("Use disjoint ranges in increasing order within the video")
        intervals.append((first, last))
    expected = sum(j - i + 1 for i, j in intervals)
    expr = "+".join(f"between(n,{i},{j})" for i,j in intervals)
    size = min(768, w) // 2 * 2
    height = 2 * round(size * h / w / 2)
    pair = ";".join(
        f"[{i}:v:0]select='{expr}',setpts=N/({fps}*TB),scale={size}:{height},setsar=1[v{i}]"
        for i in (0,1))
    pair += ";[v0][v1]hstack=inputs=2:shortest=1,drawbox=x=iw/2-1:y=0:w=2:h=ih:c=white:t=fill[out]"
    subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-n", "-i", str(args.old.resolve()),
                    "-i", str(args.new.resolve()), "-filter_complex", pair, "-map", "[out]",
                    "-an", "-c:v", "libx264", "-preset", "veryfast", "-crf", "17",
                    "-pix_fmt", "yuv420p", "-r", str(fps), "-movflags", "+faststart",
                    str(args.output.resolve())], check=True)
    if spec(args.output) != (2*size, height, fps, expected):
        raise ValueError("Comparison output failed validation. Check source timing")
    print(f"Old on left, new on right. {expected} frames at {fps} fps. Silent.")


if __name__ == "__main__":
    main()
