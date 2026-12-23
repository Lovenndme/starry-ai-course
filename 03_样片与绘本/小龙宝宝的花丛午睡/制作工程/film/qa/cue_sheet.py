"""Inspect a short zero-based CFR film around selected events. Python 3 + FFmpeg."""
import argparse
from array import array
from fractions import Fraction
import json
import math
from pathlib import Path
import subprocess
import sys
import wave


def read(*args):
    return subprocess.check_output(args)


def audio_clip(video, path, mid):
    # Half a second on each side. Do not collapse out-of-phase stereo to mono.
    start = max(0, mid - .5)
    rate = 24000
    raw = read("ffmpeg", "-v", "error", "-i", video, "-ss", f"{start:.8f}",
               "-t", f"{mid + .5 - start:.8f}", "-map", "0:a:0", "-ar", str(rate),
               "-ac", "2", "-f", "s16le", "-")
    if not raw:
        return {"status": "no_samples_in_window"}
    with wave.open(str(path), "wb") as out:
        out.setparams((2, 2, rate, 0, "NONE", "NONE"))
        out.writeframes(raw)
    samples = array("h", raw)
    if sys.byteorder != "little":
        samples.byteswap()
    levels = []
    step = 2 * rate // 10
    for i in range(0, len(samples), step):
        buf = samples[i:i + step]
        power = sum(x*x for x in buf) / (len(buf)*32768**2)
        levels.append({"start_s": round(start + i / (2*rate), 5),
                       "rms_dbfs": round(10*math.log10(power), 2) if power else "-inf"})
    return {"status": "decoded", "file": path.name, "windows": levels}


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("film", type=Path)
    ap.add_argument("out", type=Path, help="new directory")
    ap.add_argument("seconds", nargs="+", type=float)
    args = ap.parse_args()
    if not args.film.is_file():
        ap.error("Expected a local film")
    video = str(args.film.resolve())
    meta = json.loads(read("ffprobe", "-v", "error", "-show_streams", "-of", "json", video))
    stream = next((s for s in meta["streams"] if s["codec_type"] == "video"), None)
    if stream is None:
        ap.error("Missing video")
    has_audio = any(s["codec_type"] == "audio" for s in meta["streams"])
    # Count actual decoded frames; frame indices and tile order both start at zero.
    times = json.loads(read("ffprobe", "-v", "error", "-select_streams", "v:0",
                            "-show_frames", "-show_entries", "frame=best_effort_timestamp_time",
                            "-of", "json", video))["frames"]
    fps = float(Fraction(stream["avg_frame_rate"]))
    count = len(times)
    if not count or fps <= 0 or any(
        abs(float(f.get("best_effort_timestamp_time", "-1")) - i/fps) > .001
        for i, f in enumerate(times)
    ):
        ap.error("Expected a zero-based constant frame rate video")
    if any(not 0 <= x < count/fps for x in args.seconds):
        ap.error("Cue outside video duration")
    if args.out.exists():
        ap.error("Choose a new output directory")
    args.out.mkdir(parents=True)
    records = []
    for i, cue in enumerate(args.seconds):
        center = min(count-1, math.floor(cue*fps + .5))
        seq = [min(count-1, max(0, center+j)) for j in range(-4, 5)]
        stem = f"{i+1:02d}-f{center:05d}"
        png = args.out / (stem+".png")
        filters = (f"trim=start_frame={seq[0]}:end_frame={seq[-1]+1},setpts=PTS-STARTPTS,"
                   "scale=480:-2,"
                   f"tpad=start_mode=clone:start={max(0,4-center)}:"
                   f"stop_mode=clone:stop={max(0,center+5-count)},tile=3x3:padding=3")
        subprocess.run(["ffmpeg", "-v", "error", "-xerror", "-i", video, "-map", "0:v:0",
                        "-vf", filters, "-frames:v", "1", "-update", "1", str(png)], check=True)
        if not png.is_file() or not png.stat().st_size:
            raise RuntimeError("Empty sheet")
        sound = (audio_clip(video, args.out/(stem+".wav"), center/fps)
                 if has_audio else {"status": "no_audio_stream"})
        records.append(dict(seconds=cue, center=center, frames=seq, file=png.name, audio=sound))
    index = args.out / "index.json"
    index.write_text(json.dumps(dict(fps=fps, events=records), indent=2), encoding="utf-8")
    print(index)


if __name__ == "__main__":
    main()
