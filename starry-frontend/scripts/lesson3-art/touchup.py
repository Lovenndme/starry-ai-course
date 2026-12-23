"""补好的背景再修一遍: 自动补出来的地方有接缝、有糊掉的, 在这里从原画里剪干净的一块盖上去, 或者把接缝抹匀。
用法: touchup.py 配置.py out目录 [场景…]   (先跑 build.py; 第一次会把 bg.webp 存成 bg0.webp, 以后都从它改起)

坐标都是画的宽 = 1000 (和 meta.json、gridcrop.py 一致)。默认只改补出来的地方, 原画露着的地方不动 (over=True 才动)。
stick   剪一块贴过去: p 剪的范围, src 定位点, at 贴到哪里, scale, flip
tile    把一小条 s 铺满 p: d 是铺的起止, x / y 各选 fit(拉到一样长) 或 tile(来回镜像接下去)
heal    接缝两边颜色不一样: a→b 是接缝, 把色差往两边各 r 抹开
smooth  一小块脏东西: 用四周的颜色盖掉
soft    纹理太重: 糊一点, k 是留多少原来的纹理
line    补画一条: pts 折线, w 粗细, c 颜色 (取画上某一点的颜色, 或 #rrggbb)
"""
import sys, os, json, runpy, shutil
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from cutlib import dilate, box
from fillkit import pullpush

def _g(a, r): return np.asarray(Image.fromarray((np.clip(a, 0, 1)*255).astype('uint8')).filter(ImageFilter.GaussianBlur(r)), float)/255
def _gc(a, r):
    for _ in range(3): a = box(a, max(1, round(r)))
    return a

class Pic:
    def __init__(s, bg, orig):
        s.v = np.asarray(bg.convert('RGB'), float)/255; s.H, s.W = s.v.shape[:2]; s.k = s.W/1000; s.o = np.asarray(orig.convert('RGB').resize((s.W, s.H), Image.LANCZOS), float)/255
        d = _gc(np.abs(s.v-s.o), 1.6).max(-1) > .045; s.hole = dilate(box(d.astype(float), 3) > .35, 6); s.yy, s.xx = np.mgrid[0:s.H, 0:s.W]; s.rng = np.random.default_rng(7)
    def poly(s, p, r=1.):
        im = Image.new('L', (s.W, s.H)); ImageDraw.Draw(im).polygon([(x*s.k, y*s.k) for x, y in p], fill=255); return np.asarray(im.filter(ImageFilter.GaussianBlur(r)), float)/255
    def on(s, a, q): return a if q.get('over') else a*_g(s.hole, 1.2)
    def grab(s, sx, sy, A):
        x0, y0 = np.clip(np.floor(sx).astype(int), 0, s.W-2), np.clip(np.floor(sy).astype(int), 0, s.H-2); fx, fy = np.clip(sx-x0, 0, 1)[..., None], np.clip(sy-y0, 0, 1)[..., None]
        return (A[y0, x0]*(1-fx)+A[y0, x0+1]*fx)*(1-fy)+(A[y0+1, x0]*(1-fx)+A[y0+1, x0+1]*fx)*fy
    def put(s, c, a): s.v = s.v*(1-a[..., None])+c*a[..., None]
    def stick(s, q):
        A = np.dstack([s.o if q.get('orig', True) else s.v, s.poly(q['p'], q.get('blur', 1.))]); (ax, ay), (bx, by) = q['at'], q['src']; k = q.get('scale', 1.); kx, ky = k if isinstance(k, tuple) else (k, k)
        sx, sy = bx*s.k+(s.xx-ax*s.k)/kx*(-1 if q.get('flip') else 1), by*s.k+(s.yy-ay*s.k)/ky; ok = (sx > 0) & (sx < s.W-1.01) & (sy > 0) & (sy < s.H-1.01); v = s.grab(sx, sy, A); s.put(v[..., :3]*q.get('gain', 1.), s.on(v[..., 3]*ok, q))
    def tile(s, q):
        x0, y0, x1, y1 = [v*s.k for v in q['s']]; X0, Y0, X1, Y1 = [v*s.k for v in q['d']]
        def m(p, D0, D1, a, b, how):
            if how == 'fit': return a+(p-D0)/(D1-D0)*(b-a)
            t = np.mod(p-D0, 2*(b-a)); return a+np.minimum(t, 2*(b-a)-t)
        v = s.grab(m(s.xx, X0, X1, x0, x1, q.get('x', 'tile')), m(s.yy, Y0, Y1, y0, y1, q.get('y', 'fit')), s.o); s.put(np.clip(v*q.get('gain', 1.)+s.grain(q.get('grain', 0)), 0, 1), s.on(s.poly(q['p'], q.get('blur', 1.)), q))
    def grain(s, k): n = s.rng.normal(0, 1, (s.H, s.W)); n = box(n, 1); return (n/n.std()*k)[..., None]
    def heal(s, q):
        (x0, y0), (x1, y1), r = q['a'], q['b'], q.get('r', 40)*s.k; up = abs(x1-x0) < abs(y1-y0); V = s.v if up else s.v.transpose(1, 0, 2); c, a, b = (round(x0*s.k), round(min(y0, y1)*s.k), round(max(y0, y1)*s.k)) if up else (round(y0*s.k), round(min(x0, x1)*s.k), round(max(x0, x1)*s.k)); V = V.copy(); w = max(4, int(r*.3))
        d = V[:, c+2:c+2+w].mean(1)-V[:, c-2-w:c-2].mean(1); d = np.stack([box(np.repeat(d[:, i:i+1], 3, 1), 7)[:, 1] for i in range(3)], -1); t = np.arange(V.shape[1])-c; f = np.where(t < 0, .5, -.5)*np.clip(1-np.abs(t)/r, 0, 1)**1.5
        n = np.arange(V.shape[0]); g = np.clip(np.minimum(n-a, b-n)/(8*s.k)+1, 0, 1); V = V+d[:, None]*f[None, :, None]*g[:, None, None]; V = V if up else V.transpose(1, 0, 2); m = s.on(np.ones((s.H, s.W)), dict(over=q.get('over', True))); s.put(np.clip(V, 0, 1), m)
    def smooth(s, q):
        a = s.poly(q['p'], 1.4); m = a > .02; ys, xs = np.where(dilate(m, 14)); c = np.s_[ys.min():ys.max()+1, xs.min():xs.max()+1]; low = pullpush(_gc(s.v, 2)[c], (~dilate(m, 2)[c]).astype(float)); low = _gc(low, 2); out = s.v.copy(); out[c] = np.clip(low+s.grain(q.get('grain', .012))[c], 0, 1); s.put(out, a)
    def color(s, c):
        if isinstance(c, str): return np.array([int(c[i:i+2], 16) for i in (1, 3, 5)])/255
        x, y = round(c[0]*s.k), round(c[1]*s.k); return np.median(s.o[y-3:y+4, x-3:x+4].reshape(-1, 3), 0)
    def line(s, q):
        K = 3; im = Image.new('L', (s.W*K, s.H*K)); d = ImageDraw.Draw(im); P = [(x*s.k*K, y*s.k*K) for x, y in q['pts']]; w = q['w']*s.k*K; d.line(P, fill=255, width=round(w), joint='curve')
        for x, y in P[1:-1]: d.ellipse([x-w/2, y-w/2, x+w/2, y+w/2], fill=255)
        s.put(np.clip(s.color(q['c'])+s.grain(q.get('grain', .006)), 0, 1), s.on(np.asarray(im.resize((s.W, s.H), Image.BOX), float)/255, q))
    def face(s, q): s.put(np.clip(s.color(q['c'])+s.grain(q.get('grain', .006)), 0, 1), s.on(s.poly(q['p'], .7), q))
    def soft(s, q): s.put(np.clip(_gc(s.v, q.get('r', 5)*s.k)*(1-q.get('k', .35))+s.v*q.get('k', .35)+s.grain(q.get('grain', .008)), 0, 1), s.on(s.poly(q['p'], 3), q))

def run(sc, ops, out):
    d = os.path.join(out, sc); raw = os.path.join(d, 'bg0.webp')
    if not os.path.exists(raw): shutil.copy(os.path.join(d, 'bg.webp'), raw)
    p = Pic(Image.open(raw), Image.open(os.path.join(d, 'orig.webp')))
    for how, q in ops: getattr(p, how)(q)
    Image.fromarray((np.clip(p.v, 0, 1)*255+.5).astype('uint8')).save(os.path.join(d, 'bg.webp'), quality=88, method=6)
    if os.environ.get('MASK'): Image.fromarray((p.hole*255).astype('uint8')).save(os.path.join(d, 'hole.png'))

if __name__ == '__main__':
    cfg = runpy.run_path(sys.argv[1])['TOUCH']
    for sc, ops in cfg.items():
        if len(sys.argv) < 4 or sc in sys.argv[3:]: run(sc, ops, sys.argv[2]); print(sc, len(ops))
