"""Inspect a prop in a local rendered clip. Requires Python 3, Pillow, FFmpeg and ffprobe."""
import argparse
import json
from pathlib import Path
import subprocess as sp
from PIL import Image, ImageChops, ImageDraw


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('film', type=Path)
    ap.add_argument('out', type=Path, help='new directory')
    ap.add_argument('--frames', type=int, nargs=2, required=True,
                    metavar=('FIRST', 'LAST'), help='zero-based, inclusive')
    ap.add_argument('--box', type=int, nargs=4, required=True, metavar=('X','Y','W','H'),
                    help='decoded pixel coordinates, upper left origin')
    ap.add_argument('--rgb', type=int, nargs=4, metavar=('R','G','B','TOL'),
                    help='optional sample and per-channel tolerance, 0..255')
    a = ap.parse_args()
    start, end = a.frames
    x, y, w, h = a.box
    if not a.film.is_file() or start < 0 or end < start or a.out.exists():
        ap.error('Use an existing local film, ordered frames >= 0 and a fresh output path')
    if a.rgb and not all(0 <= z <= 255 for z in a.rgb):
        ap.error('RGB and tolerance must be in 0..255')
    film = str(a.film.resolve())
    info = json.loads(sp.check_output(['ffprobe','-v','error','-select_streams','v:0',
        '-show_entries','stream=width,height','-of','json',film]))['streams']
    if not info or min(x,y)<0 or min(w,h)<1 or x+w>info[0]['width'] or y+h>info[0]['height']:
        ap.error('No video or box outside decoded frame')
    a.out.mkdir(parents=True)
    # Decode in presentation order. Keep original pixel resolution for the count.
    vf = f'trim=start_frame={start}:end_frame={end+1},crop={w}:{h}:{x}:{y}:exact=1,format=rgb24'
    cmd = ['ffmpeg','-nostdin','-v','error','-xerror','-noautorotate','-i',film,
           '-map','0:v:0','-vf',vf,'-vsync','0','-f','rawvideo','-pix_fmt','rgb24','-']
    records = []
    with sp.Popen(cmd, stdout=sp.PIPE) as proc:
        try:
            for i in range(start,end+1):
                data = proc.stdout.read(w*h*3)
                if len(data)!=w*h*3:
                    raise SystemExit(f'Incomplete at frame {i}. Discard partial sheets.')
                frame = Image.frombytes('RGB',(w,h),data)
                row = {'frame':i}
                if a.rgb:
                    diff = ImageChops.difference(frame,Image.new('RGB',(w,h),tuple(a.rgb[:3])))
                    r,g,b = diff.split()
                    hist = ImageChops.lighter(ImageChops.lighter(r,g),b).histogram()
                    row['matching_pixels'] = sum(hist[:a.rgb[3]+1])
                j = (i-start)%40
                if j==0:
                    page = f'frames-{i:06d}.png'
                    sheet = Image.new('RGB',(1200,202*min(8,(end-i+5)//5)), '#192332')
                    pen = ImageDraw.Draw(sheet)
                row['sheet'] = page
                records.append(row)
                frame.thumbnail((236,178))
                left, top = j%5*240, j//5*202
                sheet.paste(frame,(left+(240-frame.width)//2,top+(178-frame.height)//2))
                label = f'#{i}' + (f"   {row['matching_pixels']} px" if a.rgb else '')
                pen.text((left+6,top+180),label,fill='white')
                if j==39 or i==end:
                    sheet.save(a.out/page)
            if proc.stdout.read(1) or proc.wait()!=0:
                raise SystemExit('Unexpected frame count or decoder error')
        finally:
            if proc.poll() is None:
                proc.kill()
    report = dict(film=a.film.name,box=a.box,rgb=a.rgb,frames=records)
    (a.out/'index.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
    print(f'{len(records)} frames. Inspect sheets visually. Counts alone do not diagnose a defect.')
    if a.rgb:
        counts = [r['matching_pixels'] for r in records]
        print(f'Matching pixels: {min(counts)}..{max(counts)}. Peak at frame {start+counts.index(max(counts))}.')


if __name__ == '__main__':
    main()
