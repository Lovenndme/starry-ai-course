"""把一张图的一块放大, 画上千分坐标格。用法: gridcrop.py 图 x0 y0 x1 y1 步长 输出 [宽]"""
import sys
from PIL import Image, ImageDraw, ImageFont
f, x0, y0, x1, y1, st, out = sys.argv[1], *map(float, sys.argv[2:7]), sys.argv[7]; w = int(sys.argv[8]) if len(sys.argv) > 8 else 1400
im = Image.open(f).convert('RGB'); k = im.width/1000; z = w/(x1-x0); h = int((y1-y0)*z); c = im.transform((w, h), Image.AFFINE, (k/z, 0, x0*k, 0, k/z, y0*k), Image.BICUBIC); d = ImageDraw.Draw(c); F = ImageFont.truetype('C:/Windows/Fonts/arial.ttf', 14)
v = int(x0//st+1)*st
while v < x1: X = (v-x0)*z; d.line([X, 0, X, h], fill=(255, 0, 90) if v % (st*5) == 0 else (90, 90, 120), width=1); d.text((X+2, 2), f'{v:g}', fill=(200, 0, 60), font=F); v += st
v = int(y0//st+1)*st
while v < y1: Y = (v-y0)*z; d.line([0, Y, w, Y], fill=(255, 0, 90) if v % (st*5) == 0 else (90, 90, 120), width=1); d.text((2, Y+1), f'{v:g}', fill=(200, 0, 60), font=F); v += st
c.save(out, quality=88); print(c.size)
