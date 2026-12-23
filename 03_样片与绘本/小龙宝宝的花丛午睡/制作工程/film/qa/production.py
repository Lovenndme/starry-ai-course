"""Run inside a trusted film copy. Timing includes human edits since 'start'."""
import argparse, json, os, subprocess, sys, time
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor

def run(*args):
    subprocess.run(list(map(str, args)), check=True)

def main():
    ap=argparse.ArgumentParser()
    ap.add_argument('stage',choices=['start','preview','finish','status'])
    ap.add_argument('--jobs',choices=[1,2],type=int,default=1)
    ap.add_argument('--width',type=int,default=640,help='preview width')
    ap.add_argument('--player',action='store_true',help='also run Playwright on finish')
    a=ap.parse_args()
    out=Path('out')
    out.mkdir(exist_ok=True)
    journal=out/'production.jsonl'
    qa=Path(__file__).resolve().parent
    now=time.time()
    if a.stage=='start':
        epoch=now
    elif journal.exists():
        epoch=json.loads(journal.read_text().splitlines()[-1])['started']
    else:
        epoch=None
    def record(step,status,seconds=None):
        row=dict(started=epoch,stage=a.stage,step=step,status=status,seconds=seconds,
                 elapsed=round(time.time()-epoch,2) if epoch is not None else None)
        line=json.dumps(row)
        with journal.open('a') as fp: print(line,file=fp)
        print(line,flush=True)
    if a.stage in ('status','start'):
        record('clock','measured' if epoch else 'no start time')
        return
    def timed(label,fn):
        t=time.monotonic()
        try: fn()
        except BaseException:
            record(label,'failed',round(time.monotonic()-t,2))
            raise
        record(label,'ok',round(time.monotonic()-t,2))
    cfg=json.loads(Path('film.json').read_text())
    n=cfg['frames']
    width=a.width if a.stage=='preview' else cfg['width']
    def build(*args):run('node','build.cjs',*args)
    def paint():
        jobs=min(n,a.jobs)
        with ThreadPoolExecutor(jobs) as pool:
            workers=[pool.submit(build,'range',width,n*j//jobs,n*(j+1)//jobs,1) for j in range(jobs)]
            for item in workers: item.result()
    if cfg.get('motionChecks'):
        timed('trace',lambda:build('trace'))
        timed('motion',lambda:run('node',qa/'check_motion.cjs'))
    timed('draw-or-reuse',paint)
    timed('encode',lambda:build('video',width))
    timed('decode',lambda:run(sys.executable,qa/'check_video.py',out/f'movie-{width}.mp4','--width',width))
    if cfg.get('shots'): timed('shots',lambda:build('shots',width))
    if a.stage=='finish':
        timed('html',lambda:build('web'))
        if a.player: timed('player',lambda:run('node',qa/'check_player.cjs'))
    record('automated steps','ok')
if __name__=='__main__': main()
