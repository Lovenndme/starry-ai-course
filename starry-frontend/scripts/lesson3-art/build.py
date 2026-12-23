"""读场景配置, 拆角色、补背景, 产出 scene 目录 (bg/orig/角色图/meta.json) 和核对图。用法: build.py 配置.py 输出目录 [场景名…]"""
import sys, os, json, time, runpy; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from multiprocessing import Pool
from cutlib import *
from fillkit import directed, degutter, color, _noise
import lids

def stroke_mask(strokes, W, H, k=1.):
    im = Image.new('L', (W, H), 0); d = ImageDraw.Draw(im)
    for pts, w in strokes:
        q = [(x*W/1000, y*H/1000) for x, y in pts]; ww = max(1, round(w*k)); d.line(q, fill=255, width=ww, joint='curve')
        for x, y in q: d.ellipse([x-ww/2, y-ww/2, x+ww/2, y+ww/2], fill=255)
    return np.asarray(im) > 127

def save(a, al, col, d, W, H, U):
    ky = H/W; ys, xs = np.where(al > .01); pad = 6
    x0, x1, y0, y1 = max(xs.min()-pad, 0), min(xs.max()+pad, W), max(ys.min()-pad, 0), min(ys.max()+pad, H)
    rgba = np.dstack([col, al])[y0:y1, x0:x1]
    Image.fromarray((np.clip(rgba, 0, 1)*255+.5).astype('uint8'), 'RGBA').save(os.path.join(d, a['id']+'.webp'), quality=88, method=6, exact=True, alpha_quality=95)
    e = {k: a[k] for k in ('id', 'name', 'kind', 'aliases', 'z', 'noFlip', 'faces', 'hang', 'attach', 'amb', 'hue', 'born', 'life') if k in a}
    e['box'] = [round(x0*1000/W, 2), round(y0*1000/W, 2), round((x1-x0)*1000/W, 2), round((y1-y0)*1000/W, 2)]
    e['foot'] = U(a['foot']) if 'foot' in a else [round((x0+x1)*500/W, 1), round(y1*1000/W, 1)]
    s = lids.make(a, al, col, d, W, H, U)
    if s: e['shut'] = s
    e['joints'] = [dict(j, a=U(j['a']), b=U(j['b'])) for j in a.get('joints', [])]
    if a.get('eyes'): e['eyes'] = [[q[0], round(q[1]*ky, 1), q[2], q[3]] for q in a['eyes']]
    if a.get('mouth'): q = a['mouth']; e['mouth'] = [q[0], round(q[1]*ky, 1), q[2], q[3]]
    if a.get('wave'): e['wave'] = [U(q) for q in a['wave']]
    if a.get('shift'):   # 把角色整体挪个位置、缩放一下 (绕着 foot), 图不用重抠
        k, (fx, fy) = a['shift'], e['foot']; s = k.get('scale', 1); P2 = lambda q: [round(fx+(q[0]-fx)*s+k['dx'], 1), round(fy+(q[1]-fy)*s+k['dy'], 1)]
        e['box'] = P2(e['box'][:2])+[round(v*s, 2) for v in e['box'][2:]]; e['foot'] = P2([fx, fy])
        if 'shut' in e: e['shut'] = P2(e['shut'][:2])+[round(v*s, 2) for v in e['shut'][2:]]
        for j in e['joints']: j.update(a=P2(j['a']), b=P2(j['b']), r=j['r']*s)
        for q in e.get('eyes', [])+([e['mouth']] if 'mouth' in e else []): q[:2] = P2(q[:2]); q[2] *= s; q[3] *= s
        if 'wave' in e: e['wave'] = [P2(q) for q in e['wave']]
    return e

def complete(rgb, al, a, prior, no, W, H):
    """角色被前面的东西挡住的那一块: 按完整轮廓补出来, 免得前面的东西一动就露馅。"""
    col = decontaminate(rgb, al)
    for cx, cy, rx, ry, deg, c in a.get('under', []):   # 轮子这类被烟尘咬掉一口的圆形零件
        yy, xx = np.mgrid[0:H, 0:W]; th = np.deg2rad(deg); dx, dy = xx-cx*W/1000, yy-cy*H/1000; u, v = dx*np.cos(th)+dy*np.sin(th), -dx*np.sin(th)+dy*np.cos(th)
        e = np.clip((1-np.sqrt((u/(rx*W/1000))**2+(v/(ry*H/1000))**2))*min(rx*W, ry*H)/1000+.5, 0, 1); n = al+e*(1-al); c = color(rgb, c, W, H)
        col = (col*al[..., None]+c*(e*(1-al))[..., None])/np.maximum(n, 1e-6)[..., None]; al = n
    if a.get('full'):
        F = poly_mask(a['polys'], W, H, a.get('smooth', True)); R = F & dilate(prior, 3) & (al < .9)
        if no is not None: R &= ~no
        if R.sum() > 60:
            ys, xs = np.where(R | (al > .5)); y0, y1, x0, x1 = max(ys.min()-30, 0), min(ys.max()+30, H), max(xs.min()-30, 0), min(xs.max()+30, W); s = np.s_[y0:y1, x0:x1]
            f = inpaint(col[s], R[s], avoid=~(erode(al > .97, 2)[s]), top=420); col = col.copy(); col[s] = np.where(R[s][..., None], f, col[s])
            for q, c in a.get('mend', []):
                m = np.asarray(Image.fromarray((poly_mask([q], W, H)*255).astype('uint8')).filter(ImageFilter.GaussianBlur(1.2)), float)/255*R; col = col*(1-m[..., None])+color(rgb, c, W, H)*m[..., None]
            al = np.maximum(al, np.asarray(Image.fromarray((R*255).astype('uint8')).filter(ImageFilter.GaussianBlur(.9)), float)/255)
    return al, col

def stick(bg, q, W, H):
    """补好的背景上还有生硬的接缝时, 从原画里剪一丛花木贴上去盖住: p=剪的范围, src=剪的那块的定位点, at=贴到哪里。"""
    m = np.asarray(Image.fromarray((poly_mask([q['p']], W, H)*255).astype('uint8')).filter(ImageFilter.GaussianBlur(1.1)), float)/255; yy, xx = np.mgrid[0:H, 0:W]; (ax, ay), (bx, by), k = q['at'], q['src'], 1/q.get('scale', 1.)
    sx, sy = bx*W/1000+(xx-ax*W/1000)*k*(-1 if q.get('flip') else 1), by*H/1000+(yy-ay*H/1000)*k; ok = (sx > 0) & (sx < W-1.01) & (sy > 0) & (sy < H-1.01); x0, y0 = np.clip(np.floor(sx).astype(int), 0, W-2), np.clip(np.floor(sy).astype(int), 0, H-2); fx, fy = np.clip(sx-x0, 0, 1)[..., None], np.clip(sy-y0, 0, 1)[..., None]
    A = np.dstack([bg, m]); v = (A[y0, x0]*(1-fx)+A[y0, x0+1]*fx)*(1-fy)+(A[y0+1, x0]*(1-fx)+A[y0+1, x0+1]*fx)*fy; al = (v[..., 3]*ok)[..., None]; return bg*(1-al)+v[..., :3]*al

def one(job):
    name, sc, out = job; t0 = time.time(); d = os.path.join(out, name); os.makedirs(d, exist_ok=True)
    im = Image.open(sc['src']).convert('RGB')
    if sc.get('size') and max(im.size) > sc['size']:
        s = sc['size']/max(im.size); im = im.resize((round(im.width*s), round(im.height*s)), Image.LANCZOS)
    W, H = im.size; rgb = np.asarray(im, np.float64)/255; ky = H/W; U = lambda p: [round(p[0], 1), round(p[1]*ky, 1)]
    if sc.get('gutter'): rgb = degutter(rgb, *sc['gutter']); im = Image.fromarray((np.clip(rgb, 0, 1)*255+.5).astype('uint8'))
    hole = poly_mask(sc['shadow'], W, H, False) if sc.get('shadow') else np.zeros((H, W), bool)
    acts, alphas, cols = [], {}, {}; prior = np.zeros((H, W), bool)
    for a in sorted(sc.get('actors', []), key=lambda a: -a.get('z', 10)):   # 从最前面的角色开始切
        if a.get('raw'):   # 整片特效(彩虹): 不抠边, 只按范围柔边取下来, 原位盖回去和原画一样
            al = np.asarray(Image.fromarray((poly_mask(a['polys'], W, H)*255).astype('uint8')).filter(ImageFilter.GaussianBlur(a['raw'])), float)/255*(~prior)
            hole |= dilate(al > .004, 2); fx = a; col = rgb; alphas[a['id']] = al; acts.append(save(a, al, col, d, W, H, U)); continue
        m = poly_mask(a['polys'], W, H, a.get('smooth', True)) if a.get('polys') else np.zeros((H, W), bool)
        band = a.get('band', 9); inner, outer = erode(m, band), dilate(m, a.get('grow', band))
        if a.get('strokes'): outer |= stroke_mask(a['strokes'], W, H, 1.35); inner |= stroke_mask(a['strokes'], W, H, .35)
        if a.get('core'): inner |= stroke_mask(a['core'], W, H, 1.)
        no = poly_mask(a['nots'], W, H, False) if a.get('nots') else None
        block = prior.copy()
        if no is not None: block |= no
        al = segment(rgb, inner & ~block, outer & ~block, hard_bg=block, cs=a.get('cs', 9.), ps=a.get('ps', 55.), lam=a.get('lam', .16))
        for f in a.get('feather', []):   # 柔化收边: [x,y,半径,方向dx,dy]
            yy, xx = np.mgrid[0:H, 0:W]; t = ((xx-f[0]*W/1000)*f[3]+(yy-f[1]*H/1000)*f[4])/f[2]; al = al*np.clip(1-t, 0, 1)
        if not a.get('keep'): hole |= dilate(al > .02, a.get('halo', 6))
        cut = al > .5; al, col = complete(rgb, al, a, prior, no, W, H)
        prior |= cut; alphas[a['id']] = al; cols[a['id']] = col; acts.append(save(a, al, col, d, W, H, U))
    meta = {k: sc[k] for k in ('title',) if k in sc}; meta['w'] = 1000; meta['h'] = round(1000*ky, 1)
    v = sc.get('view'); meta['view'] = v
    meta['actors'] = acts[::-1]
    meta['soft'] = [dict(s, at=U(s['at']), **({'to': U(s['to'])} if 'to' in s else {})) for s in sc.get('soft', [])]
    if sc.get('ground'): meta['ground'] = [U(q) for q in sc['ground']]
    if sc.get('groups'): meta['groups'] = [dict(g, at=[U(q) for q in g['at']]) for g in sc['groups']]
    if sc.get('own'): meta['own'] = sc['own']
    if sc.get('tint'): meta['tint'] = [[*U(q[:2]), q[2], q[3]*ky, q[4]] for q in sc['tint']]
    im.resize((min(W, 900), round(min(W, 900)*ky)), Image.LANCZOS).save(os.path.join(d, 'orig.webp'), quality=82, method=6)
    lab = None
    if sc.get('regions'):
        lab = np.zeros((H, W), 'uint8')
        for i, p in enumerate(sc['regions']): lab[poly_mask([p], W, H, False)] = i+1
    if os.environ.get('META'):   # 只改了关节、眼睛这类数据时, 不必重补背景
        json.dump(meta, open(os.path.join(d, 'meta.json'), 'w', encoding='utf8'), ensure_ascii=False); return name, 'meta'
    if hole.any() and not sc.get('nobg'):
        base, left = directed(rgb, hole, sc)
        ini = [(poly_mask([c['p']], W, H, False), c['d'][0]*W/1000, c['d'][1]*H/1000) for c in sc.get('clone', [])]
        bg = base if not left.any() else inpaint(base, left, labels=lab, init=ini, avoid=poly_mask(sc['avoid'], W, H, False) if sc.get('avoid') else None, seed=sc.get('seed', 0))
    else: bg = rgb
    if sc.get('extend'):   # 把中间一段草地向两头镜像接长, 接口处慢慢过渡
        y0, y1, x0, x1 = [int(v*s/1000) for v, s in zip(sc['extend'], (H, H, W, W))]; b = bg[y0:y1].copy(); paper = np.median(bg[y0:y1, :int(W*.12)].reshape(-1, 3), 0); xs = np.arange(W); f = int(W*.05)
        idx = np.where(xs < x0+f, 2*(x0+f)-xs, np.where(xs > x1-f, 2*(x1-f)-xs, xs)); idx = np.clip(np.where(idx > x1-f, 2*(x1-f)-idx, np.where(idx < x0+f, 2*(x0+f)-idx, idx)), 0, W-1)
        m = b[:, idx]; k = np.clip(np.maximum((x0+f-xs)/f, (xs-x1+f)/f), 0, 1)[None, :, None]; b = b*(1-k)+m*k
        row = box(np.repeat(bg[y0-26:y0-6].mean(0)[None], 3, 0), 20)[1][None]; low = bg[y1+2:y1+8].mean((0, 1)) if y1+8 < H else paper; q = np.linspace(0, 1, y1-y0)[:, None, None]; base = row*(1-q)+low*q+_noise(rgb, sc['grain'], W, H, 9)[y0:y1]   # 没长草的地方还是纸的颜色
        gr = np.clip(((b.max(-1)-b.min(-1))-(base.max(-1)-base.min(-1))-.015)/.05+np.clip((.86-b.mean(-1))/.06, 0, 1), 0, 1)[..., None]; b = base*(1-gr)+b*gr
        yy = np.linspace(0, 1, y1-y0)[:, None, None]; v = np.clip(np.minimum(yy/.12, 1), 0, 1); bg = bg.copy(); bg[y0:y1] = bg[y0:y1]*(1-v)+b*v
    for q in sc.get('stick', []): bg = stick(bg, q, W, H)
    Image.fromarray((np.clip(bg, 0, 1)*255+.5).astype('uint8')).save(os.path.join(d, 'bg.webp'), quality=86, method=6)
    json.dump(meta, open(os.path.join(d, 'meta.json'), 'w', encoding='utf8'), ensure_ascii=False)
    # 核对图: 左=补好的背景, 右=角色贴在洋红底上
    g = np.zeros((H, W, 3))+[.93, .3, .75]
    for e in meta['actors']:
        al = alphas[e['id']]; g = g*(1-al[..., None])+cols.get(e['id'], rgb)*al[..., None]
    sh = Image.new('RGB', (W*2, H)); sh.paste(Image.fromarray((np.clip(bg, 0, 1)*255).astype('uint8')), (0, 0)); sh.paste(Image.fromarray((np.clip(g, 0, 1)*255).astype('uint8')), (W, 0))
    dr = ImageDraw.Draw(sh)
    for e in meta['actors']:
        for j in e['joints']:
            a, b = [(W+p[0]*W/1000, p[1]*W/1000) for p in (j['a'], j['b'])]; dr.line([a, b], fill=(0, 255, 255), width=3); dr.ellipse([a[0]-6, a[1]-6, a[0]+6, a[1]+6], outline=(255, 255, 0), width=3)
    sh.resize((1500, round(1500*H/(2*W))), Image.LANCZOS).save(os.path.join(out, name+'.check.jpg'), quality=86)
    return name, round(time.time()-t0, 1)

if __name__ == '__main__':
    cfg = runpy.run_path(sys.argv[1])['SCENES']; out = sys.argv[2]; only = sys.argv[3:]
    jobs = [(k, v, out) for k, v in cfg.items() if not only or k in only]
    os.environ.setdefault('OPENBLAS_NUM_THREADS', '2')
    with Pool(min(8, len(jobs))) as p:
        for r in p.imap_unordered(one, jobs): print(r, flush=True)
