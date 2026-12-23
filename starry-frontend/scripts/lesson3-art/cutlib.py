"""把一张绘本原画拆成「能动的角色 + 补全的背景」。只依赖 numpy 和 Pillow。"""
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

def spline(pts, n=10):
    P = np.array(pts, float); m = len(P); out = []
    for i in range(m):
        p0, p1, p2, p3 = P[(i-1) % m], P[i], P[(i+1) % m], P[(i+2) % m]
        for k in range(n):
            t = k/n; t2, t3 = t*t, t*t*t
            out.append(.5*((2*p1)+(-p0+p2)*t+(2*p0-5*p1+4*p2-p3)*t2+(-p0+3*p1-3*p2+p3)*t3))
    return np.array(out)

def poly_mask(polys, W, H, smooth=True):
    im = Image.new('L', (W, H), 0); d = ImageDraw.Draw(im)
    for p in polys:
        q = spline(p) if smooth and len(p) > 3 else np.array(p, float)
        d.polygon([(x*W/1000, y*H/1000) for x, y in q], fill=255)
    return np.asarray(im) > 127

def _morph(m, r, grow):
    im = Image.fromarray((m*255).astype('uint8'))
    F = ImageFilter.MaxFilter if grow else ImageFilter.MinFilter
    k = int(round(r))
    while k > 0:
        s = min(k, 3); im = im.filter(F(2*s+1)); k -= s
        if k > 0 or True:
            im = im.filter(ImageFilter.GaussianBlur(1.1)).point(lambda v: 255 if v > 127 else 0)
    return np.asarray(im) > 127
def dilate(m, r): return _morph(m, r, True) if r > 0 else m
def erode(m, r): return _morph(m, r, False) if r > 0 else m

def box(a, r):
    a = np.pad(a, ((r+1, r), (r+1, r)) + (((0, 0),) if a.ndim == 3 else ()), mode='edge')
    c = a.cumsum(0).cumsum(1); k = 2*r+1
    return (c[k:, k:]-c[:-k, k:]-c[k:, :-k]+c[:-k, :-k])/(k*k)

def guided(I, p, r, eps):
    mI, mp = box(I, r), box(p, r); cov = box(I*p[..., None], r)-mI*mp[..., None]
    var = np.empty(I.shape[:2]+(3, 3))
    for a in range(3):
        for b in range(a, 3): var[..., a, b] = var[..., b, a] = box(I[..., a]*I[..., b], r)-mI[..., a]*mI[..., b]
    var += np.eye(3)*eps
    A = np.linalg.solve(var, cov[..., None])[..., 0]; B = mp-(A*mI).sum(-1)
    return (box(A, r)*I).sum(-1)+box(B, r)

def lab(rgb):
    c = np.where(rgb > .04045, ((rgb+.055)/1.055)**2.4, rgb/12.92)
    M = np.array([[.4124, .3576, .1805], [.2126, .7152, .0722], [.0193, .1192, .9505]])
    x = c@M.T/np.array([.95047, 1, 1.08883]); f = np.where(x > .008856, np.cbrt(x), 7.787*x+16/116)
    return np.stack([116*f[..., 1]-16, 500*(f[..., 0]-f[..., 1]), 200*(f[..., 1]-f[..., 2])], -1)

def kmeans(X, k, it=12, seed=0):
    r = np.random.default_rng(seed)
    if len(X) > 9000: X = X[r.choice(len(X), 9000, False)]
    k = min(k, len(X)); C = X[r.choice(len(X), k, False)].copy()
    for _ in range(it):
        d = ((X[:, None]-C[None])**2).sum(-1); a = d.argmin(1)
        for j in range(k):
            s = a == j
            if s.any(): C[j] = X[s].mean(0)
    return C

def segment(rgb, inner, outer, hard_bg=None, cs=9., ps=55., lam=.16, it=260, K=44):
    """inner=一定是角色, outer=可能是角色的最大范围; 其余是背景。返回 0-1 软蒙版。"""
    H, W = inner.shape; ys, xs = np.where(outer); m = 40
    y0, y1, x0, x1 = max(ys.min()-m, 0), min(ys.max()+m, H), max(xs.min()-m, 0), min(xs.max()+m, W)
    I = rgb[y0:y1, x0:x1]; fg = inner[y0:y1, x0:x1]; bg = ~outer[y0:y1, x0:x1]
    if hard_bg is not None: bg = bg | hard_bg[y0:y1, x0:x1]; fg = fg & ~bg
    L = lab(I); yy, xx = np.mgrid[0:I.shape[0], 0:I.shape[1]]
    F = np.concatenate([L/cs, xx[..., None]/ps, yy[..., None]/ps], -1)
    nearF = fg & dilate(~fg & ~bg, 34); nearB = bg & dilate(~fg & ~bg, 26)
    if nearF.sum() < 50: nearF = fg
    cf, cb = kmeans(F[nearF], K), kmeans(F[nearB], K, seed=1)
    unk = ~fg & ~bg; U = F[unk]
    def nd(C):
        o = np.full(len(U), 1e9)
        for c in C: o = np.minimum(o, ((U-c)**2).sum(-1))
        return o
    D = np.zeros(I.shape[:2]); D[unk] = np.clip(nd(cf)-nd(cb), -14, 14)
    gx = np.zeros_like(L); gy = np.zeros_like(L); gx[:, :-1] = L[:, 1:]-L[:, :-1]; gy[:-1] = L[1:]-L[:-1]
    wx = np.exp(-(gx**2).sum(-1)/160)+.03; wy = np.exp(-(gy**2).sum(-1)/160)+.03
    u = np.where(fg, 1., np.where(bg, 0., np.where(D < 0, 1., 0.))); ub = u.copy()
    px = np.zeros_like(u); py = np.zeros_like(u); tau = sig = .35
    for _ in range(it):
        px[:, :-1] += sig*(ub[:, 1:]-ub[:, :-1]); py[:-1] += sig*(ub[1:]-ub[:-1])
        px = np.clip(px, -wx, wx); py = np.clip(py, -wy, wy)
        dv = px.copy(); dv[:, 1:] -= px[:, :-1]; dv += py; dv[1:] -= py[:-1]
        n = np.clip(u+tau*(dv-lam*D), 0, 1); n[fg] = 1; n[bg] = 0; ub = 2*n-u; u = n
    b = u > .5
    # 只留和 inner 连着的部分, 并补上小洞
    b = _connected(b, fg); b = ~_connected(~b, bg | (~dilate(b, 6)))
    a = np.clip(guided(I, b.astype(float), 4, 6e-4), 0, 1)
    a = np.where(erode(b, 4), 1, np.where(~dilate(b, 4), 0, a)); a = np.clip((a-.08)/.84, 0, 1)
    out = np.zeros((H, W)); out[y0:y1, x0:x1] = a
    return out

def _connected(b, seed):
    s = seed & b
    while True:
        n = s.copy()
        for ax in (0, 1):
            for _ in range(1):
                n |= np.roll(n, 1, ax) | np.roll(n, -1, ax)
        n &= b
        # 用整行整列快速蔓延
        for ax in (0, 1):
            n = _sweep(n, b, ax)
        if (n == s).all(): return s
        s = n
def _sweep(s, b, ax):
    s2 = np.moveaxis(s, ax, 0).copy(); b2 = np.moveaxis(b, ax, 0)
    for i in range(1, len(s2)): s2[i] |= s2[i-1] & b2[i]
    for i in range(len(s2)-2, -1, -1): s2[i] |= s2[i+1] & b2[i]
    return np.moveaxis(s2, 0, ax)

def decontaminate(rgb, a):
    """边缘半透明处换成角色自己的颜色, 免得带出一圈背景色。"""
    sure = (a > .97).astype(float); C = rgb*sure[..., None]; out = rgb.copy(); done = a > .97
    for r in (2, 4, 8, 16):
        w = box(sure, r); c = box(C, r); ok = (w > 1e-3) & ~done & (a > 0)
        out[ok] = c[ok]/w[ok][:, None]; done |= ok
    k = np.clip((a-.6)/.37, 0, 1)[..., None]  # 接近实心处保留原画细节
    return out*(1-k)+rgb*k

OFF = [(dy, dx) for dy in range(-3, 4) for dx in range(-3, 4)]
def _level(I, hole, S, rng, em, pm, src_ok, tie, G=None):
    H, W = hole.shape; T = dilate(hole, 3); T[:3] = T[-3:] = False; T[:, :3] = T[:, -3:] = False
    ty, tx = np.where(T)
    if not len(ty): return I, (np.zeros((H, W), int), np.zeros((H, W), int)) if S is None else S
    inT = -np.ones((H, W), int); inT[ty, tx] = np.arange(len(ty))
    good = src_ok.copy(); good[:3] = good[-3:] = False; good[:, :3] = good[:, -3:] = False
    gy, gx = np.where(good)
    if S is None:
        k = rng.integers(0, len(gy), len(ty)); sy, sx = gy[k], gx[k]
    else:
        sy, sx = np.clip(S[0][ty, tx], 3, H-4), np.clip(S[1][ty, tx], 3, W-4); bad = ~good[sy, sx]
        k = rng.integers(0, len(gy), bad.sum()); sy[bad], sx[bad] = gy[k], gx[k]
    flat = None
    def cost(a, b):
        c = np.zeros(len(ty), np.float32)
        for dy, dx in OFF:
            d = I[ty+dy, tx+dx]-I[a+dy, b+dx]; c += (d*d).sum(-1)
            if G is not None: c += .22*(G[ty+dy, tx+dx] != G[a+dy, b+dx])
        return c + tie*((a-ty)**2+(b-tx)**2)
    full = np.zeros((H, W), int), np.zeros((H, W), int)
    for e in range(em):
        c = cost(sy, sx)
        for p in range(pm):
            full[0][ty, tx] = sy; full[1][ty, tx] = sx
            for st in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                for mul in ((1, 5) if p % 2 == 0 else (2, 1)):
                    ny, nx = np.clip(ty+st[0]*mul, 0, H-1), np.clip(tx+st[1]*mul, 0, W-1); ok = inT[ny, nx] >= 0
                    a = np.where(ok, full[0][ny, nx]-st[0]*mul, sy); b = np.where(ok, full[1][ny, nx]-st[1]*mul, sx)
                    a = np.clip(a, 3, H-4); b = np.clip(b, 3, W-4); v = good[a, b]; a = np.where(v, a, sy); b = np.where(v, b, sx)
                    c2 = cost(a, b); w = c2 < c; sy = np.where(w, a, sy); sx = np.where(w, b, sx); c = np.where(w, c2, c)
            r = max(H, W)/2
            while r >= 2:
                a = np.clip(sy+(rng.uniform(-r, r, len(ty))).astype(int), 3, H-4); b = np.clip(sx+(rng.uniform(-r, r, len(ty))).astype(int), 3, W-4)
                v = good[a, b]; a = np.where(v, a, sy); b = np.where(v, b, sx)
                c2 = cost(a, b); w = c2 < c; sy = np.where(w, a, sy); sx = np.where(w, b, sx); c = np.where(w, c2, c); r /= 3
        s2 = np.percentile(c, 75)+1e-6; w = np.exp(-c/(2*s2)).astype(np.float32)+1e-4
        acc = np.zeros((H, W, 3), np.float32); ws = np.zeros((H, W), np.float32)
        for dy, dx in OFF:
            acc[ty+dy, tx+dx] += I[sy+dy, sx+dx]*w[:, None]; ws[ty+dy, tx+dx] += w
        h = hole & (ws > 0); I[h] = acc[h]/ws[h][:, None]
    full[0][:] = 0; full[1][:] = 0; full[0][ty, tx] = sy; full[1][ty, tx] = sx
    return I, full

def inpaint(rgb, hole, avoid=None, seed=0, top=560, labels=None, init=()):
    """多尺度找相似小块, 把角色挪走后露出的洞补成合理的背景。"""
    rng = np.random.default_rng(seed); H, W = hole.shape; src = ~hole if avoid is None else ~(hole | avoid)
    sizes = []; s = min(1., top/max(H, W)); base = s
    while max(H, W)*s >= 46: sizes.append(s); s *= .55
    sizes = sizes[::-1]; S = None; I = None
    for i, s in enumerate(sizes):
        h, w = round(H*s), round(W*s)
        A = np.asarray(Image.fromarray((np.where(hole[..., None], 0, rgb)*255).astype('uint8')).resize((w, h), Image.BOX), np.float32)/255
        cov = np.asarray(Image.fromarray(((~hole)*255).astype('uint8')).resize((w, h), Image.BOX), np.float32)/255
        A = A/np.maximum(cov, 1e-3)[..., None]; hl = cov < .75
        ok = np.asarray(Image.fromarray((src*255).astype('uint8')).resize((w, h), Image.BOX)) > 250; ok = erode(ok, 3)
        G = None if labels is None else np.asarray(Image.fromarray(labels.astype('uint8')).resize((w, h), Image.NEAREST)).astype(int)
        if I is None and G is not None:
            A = A.copy(); yy, xx = np.mgrid[0:h, 0:w]
            for g in np.unique(G[hl]):
                z = hl & (G == g); kn = ok & (G == g)
                if kn.sum() < 4: kn = ok
                ky, kx = np.where(kn); zy, zx = np.where(z)
                d2 = (zy[:, None]-ky[None])**2+(zx[:, None]-kx[None])**2; q = np.exp(-d2/(2*(max(h, w)*.12)**2))+1e-9
                A[zy, zx] = (q@A[ky, kx])/q.sum(1, keepdims=True)
            A = A.astype(np.float32)
        elif I is None:
            fill = A.copy(); m = (~hl).astype(np.float32); cur = A*m[..., None]
            for r in (1, 2, 4, 8, 16, 24):
                bw = box(m, r); bc = box(cur, r); z = hl & (bw > 1e-3); f2 = fill.copy(); f2[z] = bc[z]/bw[z][:, None]; fill = np.where((hl & (m == 0) & z)[..., None], f2, fill)
            A = np.where(hl[..., None], fill, A).astype(np.float32)
        else:
            up = np.asarray(Image.fromarray((np.clip(I, 0, 1)*255).astype('uint8')).resize((w, h), Image.BICUBIC), np.float32)/255
            A = np.where(hl[..., None], up, A)
            ph, pw = S[0].shape; yy, xx = np.mgrid[0:h, 0:w]; py, px = np.minimum((yy*ph/h).astype(int), ph-1), np.minimum((xx*pw/w).astype(int), pw-1)
            S = (np.round(yy+(S[0][py, px]-py)*h/ph).astype(int), np.round(xx+(S[1][py, px]-px)*w/pw).astype(int))
        if i == 0 and init:
            sy, sx = rng.integers(3, h-3, (h, w)), rng.integers(3, w-3, (h, w)); yy, xx = np.mgrid[0:h, 0:w]
            for m, dx, dy in init:
                q = np.asarray(Image.fromarray((m*255).astype('uint8')).resize((w, h), Image.NEAREST)) > 127
                a, b = np.clip(np.round(yy+dy*s).astype(int), 0, h-1), np.clip(np.round(xx+dx*s).astype(int), 0, w-1); v = q & hl & ok[a, b]
                A[v] = A[a[v], b[v]]; sy[v], sx[v] = a[v], b[v]
            S = (sy, sx)
        em, pm = (8, 5) if i == 0 else (5, 4) if i < len(sizes)-1 else (3, 3)
        I, S = _level(A.astype(np.float32), hl, S, rng, em, pm, ok, 2e-6*(560/max(h, w))**2, G)
    if base < 1:  # 回到原尺寸: 按找到的对应关系直接搬原画像素
        h, w = I.shape[:2]; yy, xx = np.mgrid[0:H, 0:W]; py, px = np.minimum((yy*h/H).astype(int), h-1), np.minimum((xx*w/W).astype(int), w-1)
        up = np.asarray(Image.fromarray((np.clip(I, 0, 1)*255).astype('uint8')).resize((W, H), Image.BICUBIC), np.float32)/255
        A = np.where(hole[..., None], up, rgb).astype(np.float32)
        S = (np.round(yy+(S[0][py, px]-py)*H/h).astype(int), np.round(xx+(S[1][py, px]-px)*W/w).astype(int))
        ok = erode(src, 3); A, S = _level(A, hole, S, rng, 2, 1, ok, 1e-7, None if labels is None else labels.astype(int))
        I = A
    return np.where(hole[..., None], I, rgb)
