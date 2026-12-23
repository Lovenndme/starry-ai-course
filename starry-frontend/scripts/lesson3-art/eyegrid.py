"""把角色的眼睛放大, 画上坐标格, 用来标补画的范围。用法: eyegrid.py out目录 输出.jpg 场景:角色 …"""
import sys, json, os
import numpy as np
from PIL import Image, ImageDraw, ImageFont
out, dst, names = sys.argv[1], sys.argv[2], sys.argv[3:]
cells = []; F = ImageFont.truetype('C:/Windows/Fonts/arial.ttf', 13)
for n in names:
    sc, who, *pick = n.split(':'); m = json.load(open(os.path.join(out, sc, 'meta.json'), encoding='utf-8')); a = next(x for x in m['actors'] if x['id'] == who)
    im = Image.open(os.path.join(out, sc, who+'.webp')).convert('RGBA'); k = im.width/a['box'][2]; E = sorted(a['eyes'], key=lambda e: e[0]); E = [E[int(pick[0])]] if pick else E; R = max(max(e[2], e[3]) for e in E)
    x0, x1 = min(e[0] for e in E)-R*2.3, max(e[0] for e in E)+R*2.3; y0, y1 = min(e[1] for e in E)-R*2.1, max(e[1] for e in E)+R*2.1
    z = 620/(x1-x0); w, h = 620, int((y1-y0)*z); bg = Image.new('RGBA', im.size, (200, 200, 210, 255)); bg.alpha_composite(im)
    c = bg.transform((w, h), Image.AFFINE, (k/z, 0, (x0-a['box'][0])*k, 0, k/z, (y0-a['box'][1])*k), Image.BICUBIC).convert('RGB'); d = ImageDraw.Draw(c)
    st = 5 if x1-x0 < 90 else 10 if x1-x0 < 260 else 20
    for v in range(int(x0//st+1)*st, int(x1)+1, st): X = (v-x0)*z; d.line([X, 0, X, h], fill=(255, 0, 90) if v % 50 == 0 else (120, 120, 140), width=1); d.text((X+2, 2), str(v), fill=(200, 0, 60), font=F)
    for v in range(int(y0//st+1)*st, int(y1)+1, st): Y = (v-y0)*z; d.line([0, Y, w, Y], fill=(255, 0, 90) if v % 50 == 0 else (120, 120, 140), width=1); d.text((2, Y+1), str(v), fill=(200, 0, 60), font=F)
    for e in E: d.ellipse([(e[0]-e[2]-x0)*z, (e[1]-e[3]-y0)*z, (e[0]+e[2]-x0)*z, (e[1]+e[3]-y0)*z], outline=(0, 60, 255), width=2)
    if a.get('mouth'): e = a['mouth']; d.ellipse([(e[0]-e[2]-x0)*z, (e[1]-e[3]-y0)*z, (e[0]+e[2]-x0)*z, (e[1]+e[3]-y0)*z], outline=(0, 160, 0), width=2)
    d.text((8, h-20), n, fill=(0, 0, 0), font=F); cells.append(c)
C = 3; rows = [cells[i:i+C] for i in range(0, len(cells), C)]; H = [max(c.height for c in r)+4 for r in rows]
o = Image.new('RGB', (C*624, sum(H)), 'white'); y = 0
for r, hh in zip(rows, H):
    for i, c in enumerate(r): o.paste(c, (i*624, y))
    y += hh
o.save(dst, quality=90); print(o.size)
