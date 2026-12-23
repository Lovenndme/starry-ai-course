"""补背景的三种定向手法: 铺底色纹理(flat)、画线和色块(lines/shapes)、借旁边的画面当起点(clone)。"""
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from cutlib import poly_mask, dilate, erode, box

def _down(a, w):
    h, W = w.shape; h2, W2 = (h+1)//2, (W+1)//2; p = np.pad(a*w[..., None], ((0, h2*2-h), (0, W2*2-W), (0, 0))); q = np.pad(w, ((0, h2*2-h), (0, W2*2-W)))
    s = p.reshape(h2, 2, W2, 2, -1).sum((1, 3)); v = q.reshape(h2, 2, W2, 2).sum((1, 3)); return s/np.maximum(v, 1e-9)[..., None], np.minimum(v, 1.)
def _up(a, h, w):
    return np.stack([np.asarray(Image.fromarray(a[..., i].astype('float32')).resize((w, h), Image.BICUBIC)) for i in range(a.shape[-1])], -1)
def pullpush(a, w):
    """把已知处(w=1)的值平滑铺满整张图。"""
    if min(w.shape) <= 2 or w.min() > .999: 
        m = (a*w[..., None]).sum((0, 1))/max(w.sum(), 1e-9); return np.where(w[..., None] > 0, a, m)
    c, cw = _down(a, w); f = pullpush(c, cw); u = _up(f, *w.shape); return a*w[..., None]+u*(1-w[..., None])

def _px(b, W, H): return [int(round(v)) for v in (b[0]*W/1000, b[1]*H/1000, b[2]*W/1000, b[3]*H/1000)]
def _tile(res, H, W, seed):
    """从样本里随机取小块, 柔边叠起来铺满: 有质感, 又看不出重复的花纹。"""
    h, w = res.shape[:2]; r = np.random.default_rng(seed); ph, pw = min(h, 90), min(w, 150); wy = np.sin(np.pi*(np.arange(ph)+.5)/ph)**1.2; wx = np.sin(np.pi*(np.arange(pw)+.5)/pw)**1.2; win = np.outer(wy, wx)[..., None]
    out = np.zeros((H+ph, W+pw, 3)); q = np.zeros((H+ph, W+pw, 1))
    for y in range(0, H+ph//2, max(ph//3, 1)):
        for x in range(0, W+pw//2, max(pw//3, 1)):
            oy, ox = r.integers(0, h-ph+1), r.integers(0, w-pw+1); yy, xx = min(y+int(r.integers(0, ph//6+1)), H), min(x+int(r.integers(0, pw//6+1)), W); s = res[oy:oy+ph, ox:ox+pw]
            if r.random() < .5: s = s[:, ::-1]
            out[yy:yy+ph, xx:xx+pw] += s*win; q[yy:yy+ph, xx:xx+pw] += win**2
    return (out/np.sqrt(np.maximum(q, 1e-3)))[ph//2:ph//2+H, pw//2:pw//2+W]
def _grain(rgb, b, W, H):
    x0, y0, x1, y1 = _px(b, W, H); p = rgb[y0:y1, x0:x1]; r = max(4, min(p.shape[:2])//6); return p-box(p, r)

def _noise(rgb, b, W, H, seed):
    """按样本处的颗粒感强弱, 生成不带图案的纸纹。"""
    g = _grain(rgb, b, W, H); s = np.median(np.abs(g.mean(-1)))*1.48; r = np.random.default_rng(seed)
    n = r.normal(0, 1, (H, W)); a = n-box(n, 1); q = box(r.normal(0, 1, (H, W)), 2); m = a/a.std()*.45+q/q.std()*.8; return np.clip(m, -2.5, 2.5)[..., None]*min(s, .03)

def color(rgb, c, W, H):
    if isinstance(c, str): return np.array([int(c[i:i+2], 16) for i in (1, 3, 5)])/255
    x, y = round(c[0]*W/1000), round(c[1]*H/1000); return np.median(rgb[y-3:y+4, x-3:x+4].reshape(-1, 3), 0)

def directed(rgb, hole, sc, seed=0):
    """返回 (处理后的图, 还没补的洞, PatchMatch 起点列表)。"""
    H, W = hole.shape; out = rgb.copy(); left = hole.copy(); grain = _noise(rgb, sc['grain'], W, H, seed+5) if sc.get('grain') else None
    for q in sc.get('stamp', []):   # 直接搬一块画面过来: 可左右翻、缩小、蒙一层远处的淡色
        m = poly_mask([q['p']], W, H, False); yy, xx = np.mgrid[0:H, 0:W]; (ax, ay), (bx, by) = q['at'], q['src']; k = 1/q.get('scale', 1.)
        sx = bx*W/1000+(xx-ax*W/1000)*k*(-1 if q.get('flip') else 1); sy = by*H/1000+(yy-ay*H/1000)*k; ok = (sx > 0) & (sx < W-1.01) & (sy > 0) & (sy < H-1.01) & m & left
        x0, y0 = np.floor(sx).astype(int), np.floor(sy).astype(int); x0c, y0c = np.clip(x0, 0, W-2), np.clip(y0, 0, H-2); fx, fy = (sx-x0)[..., None], (sy-y0)[..., None]
        v = (rgb[y0c, x0c]*(1-fx)+rgb[y0c, x0c+1]*fx)*(1-fy)+(rgb[y0c+1, x0c]*(1-fx)+rgb[y0c+1, x0c+1]*fx)*fy
        clean = ~hole[np.clip(np.round(sy).astype(int), 0, H-1), np.clip(np.round(sx).astype(int), 0, W-1)]; ok &= clean
        if q.get('haze'): c, h = q['haze']; v = v*(1-h)+color(rgb, c, W, H)*h
        out[ok] = v[ok]; left &= ~ok
    for i, f in enumerate(sc.get('flat', [])):
        m = poly_mask([f['p']], W, H, False); z = m & left; known = m & ~dilate(hole, 2)
        if known.any(): known &= np.abs(rgb-np.median(rgb[known], 0)).max(-1) < f.get('tol', .14)   # 不让白线、花朵带偏底色
        if f.get('from'): known &= poly_mask([f['from']], W, H, False)
        if f.get('c') is not None: low = np.zeros((H, W, 3))+color(rgb, f['c'], W, H)
        elif f.get('pts'):   # 给几个点的颜色, 中间平滑过渡 (墙面从亮到暗)
            yy, xx = np.mgrid[0:H, 0:W]; sw = 0; low = np.zeros((H, W, 3))
            for x, y, c in f['pts']: w = 1/(((xx-x*W/1000)*f.get('wide', .35))**2+(yy-y*H/1000)**2+30)**1.6; low += w[..., None]*color(rgb, c, W, H); sw = sw+w
            low /= sw[..., None]
        else:
            s = 4; k = known[::s, ::s].astype(float); lowk = pullpush(rgb[::s, ::s], k); lowk = np.stack([np.asarray(Image.fromarray(lowk[..., j].astype('float32')).filter(ImageFilter.BoxBlur(0)) if 0 else lowk[..., j]) for j in range(3)], -1)
            lowk = box(lowk, 3); low = _up(lowk, H, W)
        g = _tile(_grain(rgb, f['tex'], W, H), H, W, seed+i) if f.get('tex') else grain; low = low+(g if g is not None else 0)*f.get('amp', 1.)
        out[z] = low[z]; left &= ~z
    def paint(mask, col):
        nonlocal out, left
        a = mask*np.asarray(Image.fromarray((dilate(hole, 1)*255).astype('uint8')).filter(ImageFilter.GaussianBlur(.8)), float)/255
        t = grain if grain is not None else 0; out = out*(1-a[..., None])+(col+t)*a[..., None]; left &= ~(mask > .5)
    K = 3
    for s in sc.get('shapes', []):
        im = Image.new('L', (W*K, H*K), 0); d = ImageDraw.Draw(im)
        if s.get('c0'): cx, cy, r = s['c0'][0]*W*K/1000, s['c0'][1]*H*K/1000, s['c0'][2]*W*K/1000; d.ellipse([cx-r, cy-r, cx+r, cy+r], fill=255)
        else: d.polygon([(x*W*K/1000, y*H*K/1000) for x, y in s['p']], fill=255)
        if s.get('below'): d.rectangle([0, s['below']*H*K/1000, W*K, H*K], fill=0)
        paint(np.asarray(im.resize((W, H), Image.BOX), float)/255, color(rgb, s['c'], W, H))
    for pts, w, c in sc.get('lines', []):
        im = Image.new('L', (W*K, H*K), 0); d = ImageDraw.Draw(im); P = np.array(pts, float); n = len(P); ws = w if isinstance(w, (list, tuple)) else [w]*n
        for i in range(n-1):
            p0, p1, p2, p3 = P[max(i-1, 0)], P[i], P[i+1], P[min(i+2, n-1)]
            m = max(40, int(np.hypot(*(p2-p1))*3))   # 线段越长取点越密, 免得画成一串珠子
            for k in range(m):
                t = k/m; q = .5*((2*p1)+(-p0+p2)*t+(2*p0-5*p1+4*p2-p3)*t*t+(-p0+3*p1-3*p2+p3)*t**3); r = (ws[i]*(1-t)+ws[i+1]*t)*W*K/2000; x, y = q[0]*W*K/1000, q[1]*H*K/1000; d.ellipse([x-r, y-r, x+r, y+r], fill=255)
        paint(np.asarray(im.resize((W, H), Image.BOX), float)/255, color(rgb, c, W, H))
    return out, left

def degutter(rgb, x0, x1):
    """去掉跨页插画中缝的暗影。"""
    H, W = rgb.shape[:2]; a, b = round(x0*W/1000), round(x1*W/1000); out = rgb.copy(); L = box(rgb, 0) if 0 else rgb
    prof = np.asarray(Image.fromarray(L.mean(-1).astype('float32')).filter(ImageFilter.BoxBlur(0))); k = 60
    pad = np.pad(prof, ((k, k), (0, 0)), mode='edge'); c = np.cumsum(np.vstack([np.zeros((1, W)), pad]), 0); sm = (c[2*k:][:H]-c[:-2*k][:H])/(2*k)
    l, r = sm[:, a-14:a].mean(1), sm[:, b:b+14].mean(1); t = np.linspace(0, 1, b-a)[None]; want = l[:, None]*(1-t)+r[:, None]*t; g = np.clip(want/np.maximum(sm[:, a:b], 1e-3), .9, 1.9); w = np.sin(np.linspace(0, np.pi, b-a))[None]**.35
    out[:, a:b] = np.clip(rgb[:, a:b]*(1+(g-1)*w)[..., None], 0, 1); return out
