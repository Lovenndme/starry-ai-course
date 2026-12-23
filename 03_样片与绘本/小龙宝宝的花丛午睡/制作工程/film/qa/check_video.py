"""Check a finished file against film.json. Requires Python 3, ffprobe and ffmpeg."""
import argparse
import json
import subprocess
import sys
import math
import array
from fractions import Fraction
from pathlib import Path

def media(*args):
    return subprocess.check_output(args)

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("video")
    ap.add_argument("--spec", default="film.json")
    ap.add_argument("--width", type=int, help="preview width, defaults to final spec")
    args = ap.parse_args()
    film = json.loads(Path(args.spec).read_text(encoding="utf-8"))
    w = args.width or film["width"]
    h = math.floor(w * film["height"] / film["width"] / 2 + 0.5) * 2
    n, fps = film["frames"], film["fps"]
    duration = n / fps
    report = {}
    failures = []
    def check(condition, message):
        if not condition:
            failures.append(message)
    def probe(*opts):
        return json.loads(media("ffprobe","-v","error",*opts,"-of","json",args.video))
    meta = probe("-show_streams","-show_format")
    v = next(s for s in meta["streams"] if s["codec_type"]=="video")
    audio = [s for s in meta["streams"] if s["codec_type"]=="audio"]
    check((v["width"],v["height"])==(w,h),"size")
    check(Fraction(v["avg_frame_rate"])==fps,"fps")
    length = float(meta["format"]["duration"])
    check(abs(length-duration) <= 1/fps+0.001, "duration")
    report.update(size=[v["width"],v["height"]],fps=v["avg_frame_rate"],seconds=length)
    times = probe("-select_streams","v:0","-show_frames","-show_entries","frame=best_effort_timestamp_time")["frames"]
    pts = [float(s["best_effort_timestamp_time"]) for s in times]
    errors = [j for j,t in enumerate(pts) if abs(t-j/fps) > max(.000002, .01/fps)]
    check(not errors, "PTS")
    base = ["ffmpeg","-v","error","-xerror","-i",args.video]
    gray = media(*base,"-map","0:v:0","-vf","scale=96:54","-vsync","0","-pix_fmt","gray","-f","rawvideo","-")
    size=96*54
    count=len(gray)//size
    check(len(gray)==size*n and len(pts)==n,"frames")
    previous=None
    still=[]
    flat=[]
    for j in range(count):
        img=gray[j*size:(j+1)*size]
        if max(img)-min(img)<6:
            flat.append(j)
        if img==previous:
            if still and still[-1][1]==j-1:
                still[-1][1]=j
            else:
                still.append([j-1,j])
        previous=img
    report.update(decoded=count,timing_errors=errors,review_uniform_frames=flat,review_equal_luma_ranges=still)
    check(bool(audio),"missing_audio")
    if audio:
        samples=array.array("f",media(*base,"-map","0:a:0","-ac","1","-ar","16000","-f","f32le","-"))
        if sys.byteorder!="little":
            samples.byteswap()
        peak=max(map(abs,samples),default=0)
        report.update(mono_peak=round(peak,5),decoded_audio_seconds=round(len(samples)/16000,4))
        check(math.isfinite(peak) and peak>0.00001,"silent_or_invalid_audio")
        check(abs(len(samples)/16000-duration)<max(.05,1/fps),"audio_length")
    report["failures"]=failures
    print(json.dumps(report,ensure_ascii=False,indent=2))
    return 1 if failures else 0

if __name__=="__main__":
    sys.exit(main())
