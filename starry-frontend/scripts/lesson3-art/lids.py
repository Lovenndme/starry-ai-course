"""大眼睛闭上的样子: 找出眼白和眼珠的像素, 按周围的皮毛补平, 再画一道弯弯的眼线。每个角色出两小块贴片: 笑着闭 / 睡着闭。"""
import os
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from cutlib import dilate, erode, box, inpaint
from fillkit import pullpush

def _grow(seed, ok, n=80):
    m = seed & ok
    for _ in range(n):
        q = dilate(m, 1) & ok
        if (q == m).all(): break
        m = q
    return m
def _blur(m, r): return np.asarray(Image.fromarray((np.clip(m, 0, 1)*255).astype('uint8')).filter(ImageFilter.GaussianBlur(r)), float)/255

def make(a, al, col, d, W, H, U):
    """al/col 是整张画大小的透明度和颜色。返回写进 meta 的 {'box': 贴片位置}, 并把两张贴片存盘。"""
    eyes = [e for e in a.get('eyes', [])]
    if not eyes or not (a['kind'] == 'vehicle' or max(e[3] for e in eyes) >= 15) or a.get('noLids'): return None
    k = W/1000; ky = H/1000; E = [(e[0]*k, e[1]*ky, e[2]*k, e[3]*k) for e in eyes]; R = max(max(e[2], e[3]) for e in E)
    x0 = int(max(0, min(e[0] for e in E)-R*3)); x1 = int(min(W, max(e[0] for e in E)+R*3)); y0 = int(max(0, min(e[1] for e in E)-R*3)); y1 = int(min(H, max(e[1] for e in E)+R*3))
    c = col[y0:y1, x0:x1].copy(); A = al[y0:y1, x0:x1]; h, w = A.shape; yy, xx = np.mgrid[0:h, 0:w]; solid = A > .9; holes = np.zeros((h, w), bool); dark = []
    ell = lambda e, s: ((xx+x0-e[0])/(e[2]*s))**2+((yy+y0-e[1])/(e[3]*s))**2 < 1
    mouth = np.zeros((h, w), bool)
    if a.get('mouth'): m = a['mouth']; mouth = ell((m[0]*k, m[1]*ky, m[2]*k, m[3]*k), 1.25)
    for e in E:
        ring = ell(e, 2.1) & ~ell(e, 1.45) & solid & ~mouth; lum = c.mean(-1); sat = c.max(-1)-c.min(-1)
        skin = ring & (lum > .2); base = np.median(c[skin], 0) if skin.any() else c[solid].mean(0)
        white = (c.min(-1) > .72) & (sat < .2) & (np.abs(c-base).max(-1) > .1); black = lum < .3
        core = ell(e, 1.02) & solid; reach = ell(e, 1.42) & solid & ~mouth
        m = core | _grow(core, reach & (white | black)); holes |= dilate(m, 3) & solid; px = c[core]; dark.append(px[np.argsort(px.mean(-1))[:max(6, len(px)//25)]].mean(0))
    fur = a.get('fur')
    if fur: full = inpaint(c, holes, avoid=mouth | (A < .95), seed=3)
    else:
        kn = (solid & ~holes & ~dilate(holes, 1) & ~mouth & (c.mean(-1) > .22)).astype(float); low = pullpush(c, kn); low = np.where(holes[..., None], low, c); low = np.where(holes[..., None], box(low, 4), c)
        g = c-box(c, 3); amp = np.median(np.abs(g[solid & ~dilate(holes, 4)]).mean(-1)); n = np.random.default_rng(5).normal(0, 1, (h, w)); n = box(n, 1); full = low+(n/n.std()*min(amp, .02)*1.2)[..., None]*holes[..., None]
    soft = _blur(dilate(holes, 1).astype(float), 1.2)*(A > .02); base = c*(1-soft[..., None])+full*soft[..., None]
    ang = 0.
    if len(E) > 1: p, q = sorted(E)[:2]; ang = np.arctan2(q[1]-p[1], q[0]-p[0])*.6
    z = 4; name = []
    for i, smile in enumerate((True, False)):
        ink = Image.new('L', (w*z, h*z), 0); dr = ImageDraw.Draw(ink)
        for e in E:
            rx, ry = e[2]*.74, e[3]*(.62 if smile else .46); th = np.linspace(np.pi*1.06, np.pi*1.94, 40) if smile else np.linspace(np.pi*.07, np.pi*.93, 40); oy = e[3]*(.3 if smile else -.04)
            X, Y = np.cos(th)*rx, np.sin(th)*ry+oy; P = [((e[0]-x0+u*np.cos(ang)-v*np.sin(ang))*z, (e[1]-y0+u*np.sin(ang)+v*np.cos(ang))*z) for u, v in zip(X, Y)]
            for j, (px, py) in enumerate(P): r = max(1.5, min(e[2], e[3])*.1)*z*(.62+.38*np.sin(np.pi*j/39)); dr.ellipse([px-r, py-r, px+r, py+r], fill=255)
            dr.line(P, fill=255, width=int(max(1.5, min(e[2], e[3])*.1)*z*1.5), joint='curve')
        t = np.asarray(ink.resize((w, h), Image.LANCZOS), float)/255; tone = np.clip(np.mean(dark, 0)*.9, 0, 1); im = base*(1-t[..., None])+tone*t[..., None]; cover = np.maximum(soft, t)*A
        Image.fromarray((np.clip(np.dstack([im, np.where(cover > .003, cover, 0)]), 0, 1)*255+.5).astype('uint8'), 'RGBA').save(os.path.join(d, f"{a['id']}.shut{i}.webp"), quality=88, method=6, exact=True, alpha_quality=95)
    return [round(x0/k, 2), round(y0/k, 2), round(w/k, 2), round(h/k, 2)]
