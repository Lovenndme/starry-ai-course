"""闭眼图的精修: lids.py 自动做的不够干净时, 在这里照着放大图标出眼睛的准确形状, 重做这一只。
用法: lids_fine.py out目录 [场景:角色 …]   (先跑 build.py; 坐标和 meta.json 一致, 用 eyegrid.py 看)

e     每只眼睛 (cx, cy, rx, ry[, 歪几度]), 要把眼白、眼珠、描边全盖住
glass 眼睛画在车窗上: 只在这个多边形里补, 车窗的边不动
cut   眼睛不是椭圆时, 用多边形把要擦的地方圈准 (这只眼睛就不按 e 擦了)
line  闭眼线另外摆位置: 第几只眼 → (cx, cy, rx, ry, 歪几度)
wipe  和眼睛连在一起的眉毛 (折线, 粗细), 一起擦掉
fur   有毛: 从身上找一块同色的毛, 搬过来盖住
keep  不能碰的: 折线(要粗细) / 多边形 / 椭圆
tol   和底色差多少以内算同一片皮毛
"""
import sys, os, json
import numpy as np
from PIL import Image, ImageDraw
from cutlib import dilate, box
from fillkit import pullpush
from lids import _blur

BEAK1 = [(266,775),(270,765),(276,757),(283,754.5),(291,757),(300,762),(296,766),(292,770),(292,785),(288,800),(279,799),(271,788)]
BEAK2 = [(284,749.4),(286,745.3),(290,742),(294.8,741.4),(299.5,742.9),(303,745.3),(302.5,750.6),(301.3,759),(299.5,766),(296,769.5),(291.8,768.4),(287,762.4),(284.7,755.3)]
BEAK3 = [(556,579),(563,572),(571,568.5),(579,574),(583,585),(581,598),(573,608),(566,603),(562,592)]
BEAK4 = [(253.3,448.6),(256.5,442.3),(260.4,439.4),(266.7,440.4),(269.5,442.3),(267.5,448.6),(266.7,458),(264.3,460),(260.4,458),(258,453.3)]
FINE = {
  'race-1:yellow': dict(e=[(501,681,26,27),(548,667,25,27)], w=.6, keep=[([(521,636),(527,632.5),(534,632.5),(541,636.5)], 5)], glass=[(447,715),(446,698),(450,680),(458,662),(469,649),(484,640),(502,636),(520,637),(537,642),(551,648.5),(562,659),(571,673),(579,689),(560,694),(530,702),(500,710),(470,716)]),
  'race-2:yellow': dict(e=[(396,690,29,30),(432,673,25,27)], w=.55, keep=[([(406,656),(410,650),(416,648.5),(421,650),(425,653)], 5)], glass=[(340,736),(340,715),(344,693),(352,675),(363,662),(378,652),(396,646),(414,646.5),(430,652),(443,661),(453,675),(462,690),(468,699),(440,708),(405,719),(370,731),(347,738)]),
  'race-3:yellow': dict(e=[(459,756,24,25),(490,738,20,26)], w=.6, wipe=[([(421,752),(432,749),(441,744),(447,737),(451,728),(452,723)], 8)], keep=[([(463,722),(465,714),(472,709.5),(480,710),(484,712.5)], 5.5)], glass=[(416,783),(416,765),(420,745),(429,728),(441,718),(456,713),(474,712),(489,716),(500,725),(510,739),(518,752),(500,761),(470,774),(440,784),(424,786)]),
  'race-1:orange': dict(e=[(215,729.5,31,18.5),(288.5,697.5,24.5,26)], wipe=[([(185,725),(193,718),(205,714.5),(219,713.5),(232,716.5),(243,724)], 5)]),
  'race-2:teal': dict(e=[(139.7,735,26,27),(221.5,709,24,23)], keep=[([(110,719),(124,716),(138,707.5),(145,697),(145.5,689)], 4), ([(185,676),(191,683),(204,688.3),(216,686),(224,678)], 3.6)]),
  'race-2:orange': dict(e=[(717.5,743,43,45),(804,697.5,39.5,38)], wipe=[([(672,720),(676,708),(686,700),(700,696.5),(714,696)], 9)], keep=[(797,771,34,42)]),
  'race-3:teal': dict(e=[(749.5,788,25,25.5),(829.5,766,24,24)], keep=[([(728,764),(733,755),(742,754),(752,758),(760,760)], 6)]),
  'race-3:orange': dict(e=[(216,805,27,26),(286.5,786,27,25.5)], wipe=[([(189,793),(198,796),(211,796),(225,789.5),(236,779)], 9), ([(258,770),(268,766),(280,759),(292,752)], 13)]),
  'race-4:orange': dict(e=[(195,690,23,22),(244.5,667.5,21.5,22.5)], wipe=[([(171,681.5),(190,678),(211,674)], 5.5)], keep=[(230,702,15,11), ([(225,650),(229,644.5),(235,642),(241,644)], 4)]),
  'race-5:orange': dict(e=[(183.5,756,28.5,30),(240,728,28.5,29.5)], keep=[([(206,702),(212,697),(219,694.5),(227,697)], 6)], wipe=[([(153,740.5),(163,737.5),(171,731),(176,722),(178,714.5)], 7)]),
  'race-4:teal': dict(e=[(760,551.5,19.5,20),(816,531.5,17,18.5,-10)], keep=[([(739,534),(741,526),(746,521),(754,520)], 4), ([(794.5,514.5),(798,509.5),(805,507.5),(813,510)], 3.5), [(777,556),(790,555),(800,552),(808,547),(810,556),(806,567),(799,574),(790,573),(782,566)]]),
  'race-5:teal': dict(e=[(655,768,24,24),(738,748,21,21.5)], wipe=[([(629,766),(632,758),(640,750)], 4)], keep=[([(631,748),(636,740),(645,735),(656,736)], 4), (756,769,9,6), [(686,773),(697,772),(707,768),(714,763),(719,766),(716,778),(709,791),(700,792),(691,786)]]),
  'color-5:gulu': dict(fur=1, e=[(385,541,52,49),(485,514,30,42)], cut={1: [(452,482),(460,472),(475,471),(493,476),(509,486),(521,502),(528,523),(530,546),(522,557),(506,557),(488,549),(470,534),(457,514),(451,495)]}, line={1: (490,514,21,26,10)}, keep=[([(327,512),(332,493),(343,482),(365,478)], 6), ([(450,458),(462,456),(475,460),(487,468)], 6), (372,599,28,17), (536,554,12.5,14), [(428,574),(445,574),(465,574),(485,565),(503,557),(508,573),(503,597),(492,622),(470,634),(445,624),(432,600)]], tol=.24),
  'color-1:gulu': dict(fur=1, e=[(490,590,55,57),(616,564,39,61,-20)], tol=.24),
  'color-2:gulu': dict(fur=1, e=[(459.5,559.5,27,23.5),(518,536,21,13,20)], cut={1: [(498,531),(501,523.5),(508,522),(515,525),(525,528),(533,535),(537,543),(534,549),(526,548.5),(516,546),(506,542),(500,537)]}, line={1: (515,537,12,9.5,18)}, keep=[(455,590,17,9)], tol=.24),
  'color-3:gulu': dict(fur=1, e=[(286,586,44,46),(367,560,29,39,-22)], wipe=[([(338,527),(348,523.5),(360,526),(372,532)], 5)], cut={1: [(335,533),(341,526),(352,526),(364,531),(376,540),(386,551),(394,566),(399,580),(399,592),(391,597),(380,595),(367,590),(354,580),(343,567),(337,550)]}, line={1: (368,561,17,23,10)}, keep=[(278,645,23,14),(360,628,33,33)], tol=.24),
  'color-1:jiu': dict(fur=1, e=[(232.5,768.5,30.5,30),(291,750,14,21,-28)], cut={1: [(276,746),(274.5,737),(277,731),(284,732),(292,736),(299,743),(304,751),(307,759),(309.5,767),(309.5,776),(305,780),(300,778),(296,771),(297,764),(284,752),(279,749)]}, line={1: (288,746.5,8,10,20)}, keep=[BEAK1], tol=.26),
  'color-2:jiu': dict(fur=1, e=[(265,748,16.5,14.5),(299.5,738.5,8,13,-35)], cut={1: [(288.5,731),(290.5,727),(296,727),(302,730),(306,737),(309,744),(308.5,749),(305,749),(303,745),(299,742),(294,740),(290,738)]}, line={1: (298.2,735.5,5,6.5,28)}, keep=[BEAK2], tol=.2),
  'color-3:jiu': dict(fur=1, e=[(601.5,575,25,27),(555.5,562,11.5,18,18)], wipe=[([(598,544.5),(607,548.5),(615,556),(621,567),(623,578),(622,586)], 4.5)], keep=[BEAK3], tol=.2),
  'color-4:jiu': dict(fur=1, e=[(237.5,445,14,14.5),(262.5,433.5,9,8,30)], wipe=[([(255,425),(258,428)], 4)], cut={1: [(253.5,425),(257,424),(263,427.5),(268,433),(271.5,439),(271.5,442),(267,441.5),(262,440),(257.5,438),(254.5,433)]}, line={1: (261.3,433.5,5,6,22)}, keep=[BEAK4], tol=.2),
  'dino-2:bunny': dict(e=[(749.5,655.8,11.5,15.5,15),(820,672.3,12.5,17.5,8)], tol=.12),
}

def patch(full, bad, M, x0, y0):
    """在整张角色图里找一个挪动量, 让要补的洞 M 挪过去以后盖住的几乎全是干净的毛。返回 (挪过来的颜色, 干净不干净)。"""
    H, W = bad.shape; h, w = M.shape; F = lambda a: np.fft.rfft2(a, (H+h, W+w)); n = np.fft.irfft2(F(bad.astype(float))*np.conj(F(M.astype(float))), (H+h, W+w))
    yy, xx = np.mgrid[0:H-h+1, 0:W-w+1]; near = np.hypot(yy-y0, xx-x0)/max(H, W); sc = n[:H-h+1, :W-w+1]/M.sum()+near*.12; j, i = np.unravel_index(sc.argmin(), sc.shape); return full[j:j+h, i:i+w, :3], ~bad[j:j+h, i:i+w]

def make(im, bx, o):
    """im 是角色图, bx 是它在画里的位置。返回 (贴片位置, 笑着闭, 睡着闭)。"""
    k = im.width/bx[2]; full = np.asarray(im, float)/255; P = lambda x, y: ((x-bx[0])*k, (y-bx[1])*k); E = []
    for e in o['e']: x, y = P(e[0], e[1]); E.append((x, y, e[2]*k, e[3]*k, np.deg2rad(e[4] if len(e) > 4 else 0)))
    R = max(max(e[2], e[3]) for e in E); m = R*2
    x0, x1 = int(max(0, min(e[0] for e in E)-m)), int(min(im.width, max(e[0] for e in E)+m)); y0, y1 = int(max(0, min(e[1] for e in E)-m)), int(min(im.height, max(e[1] for e in E)+m))
    c, A = full[y0:y1, x0:x1, :3].copy(), full[y0:y1, x0:x1, 3]; h, w = A.shape; yy, xx = np.mgrid[0:h, 0:w]; Z = 4
    def ell(e): dx, dy, t = xx+x0-e[0], yy+y0-e[1], e[4]; return ((dx*np.cos(t)+dy*np.sin(t))/e[2])**2+((-dx*np.sin(t)+dy*np.cos(t))/e[3])**2 < 1
    def ink(draw):
        q = Image.new('L', (w*Z, h*Z), 0); draw(ImageDraw.Draw(q), lambda pts: [((X-x0)*Z, (Y-y0)*Z) for X, Y in (P(*p) for p in pts)]); return np.asarray(q.resize((w, h), Image.BOX), float)/255
    def line(pts, wd):
        def draw(d, T):
            q = T(pts); r = wd*k*Z/2; d.line(q, fill=255, width=int(r*2), joint='curve')
            for X, Y in q: d.ellipse([X-r, Y-r, X+r, Y+r], fill=255)
        return ink(draw) > .5
    poly = lambda pts: ink(lambda d, T: d.polygon(T(pts), fill=255)) > .5
    keep = np.zeros((h, w), bool)
    for q in o.get('keep', []): keep |= line(*q) if isinstance(q, tuple) and isinstance(q[0], list) else poly(q) if isinstance(q, list) else ell((*P(q[0], q[1]), q[2]*k, q[3]*k, 0))
    glass = poly(o['glass']) if o.get('glass') else np.ones((h, w), bool); seen = A > .02; solid = A > .9; hole = np.zeros((h, w), bool)
    parts = [ell(e) for e in E]
    for i, q in o.get('cut', {}).items(): parts[i] = poly(q)
    for q in parts: hole |= q
    for q in o.get('wipe', []): hole |= line(*q)
    hole &= seen & ~keep & glass; near = dilate(hole, int(R*.9)) & solid & glass & ~keep & ~dilate(hole, 2)
    dark = [c[ell(e) & solid].reshape(-1, 3) for e in E]; dark = np.mean([p[np.argsort(p.mean(-1))[:max(6, len(p)//25)]].mean(0) for p in dark if len(p)], 0)
    fur = np.median(c[near], 0)                       # 底色: 眼睛周围最多的那种颜色
    for _ in range(4): fur = np.median(c[near & (np.abs(c-fur).max(-1) < o.get('tol', .13))], 0)
    free = solid & glass & ~keep & ~dilate(hole, 2); r = 5 if o.get('fur') else 0; g = box(free.astype(float), r)   # 毛一丝一丝深浅不同, 先糊一糊再比颜色
    same = free & (np.abs(box(c*free[..., None], r)/np.maximum(g, .05)[..., None]-fur).max(-1) < o.get('tol', .13)); same &= box(same.astype(float), 2) > .75
    ok = same & near; r = max(2, int(R*.12)); g = box(ok.astype(float), r); smooth = np.where((g > .02)[..., None], box(c*ok[..., None], r)/np.maximum(g, .02)[..., None], c)
    v = np.where(ok, 1., np.where(hole, .004, 0.)); low = pullpush(np.where(ok[..., None], smooth, fur), v); low = np.where(hole[..., None] | ~ok[..., None], low, smooth); low = box(low, max(1, int(R*.1)))
    b = max(3, int(R*(.5 if o.get('fur') else .16))); d0 = c-box(c, b); lim = np.percentile(np.abs(d0[same]), 97); flat = same & (box(same.astype(float), 3) > .99)
    if o.get('fur'):   # 毛: 搬一块真的毛过来, 只借它一丝一丝的纹路, 深浅还按眼睛周围的来
        fr, fa = full[..., :3], full[..., 3] > .9; g = box(fa.astype(float), 5); bad = ~fa | (np.abs(box(fr*fa[..., None], 5)/np.maximum(g, .05)[..., None]-fur).max(-1) > o.get('tol', .13)); bad[y0:y1, x0:x1] |= hole | keep; bad = dilate(bad, 2); tex = np.zeros_like(c)
        for q in parts+[line(*q) for q in o.get('wipe', [])]:
            q = dilate(q & hole, 3); ys, xs = np.where(q); s = np.s_[ys.min():ys.max()+1, xs.min():xs.max()+1]; t, good = patch(full, bad, q[s], x0+xs.min(), y0+ys.min()); g = _blur(good.astype(float), 2)[..., None]*good[..., None]
            m = np.where(good[..., None], t, fur); m = (m-box(m, b))*g; tex[s] = np.where(q[s][..., None], m, tex[s])
        tex = np.clip(tex, -lim*1.4, lim*1.4)
    else: n = np.random.default_rng(3).normal(0, 1, (h, w)); n = box(n, 1); tex = (n/n.std()*min(.02, np.std((c-box(c, 1)).mean(-1)[flat]) if flat.any() else 0))[..., None]   # 车漆、玻璃: 只留一点纸纹
    fill = low+tex
    soft = _blur(dilate(hole, 1).astype(float), 1.1)*seen*np.maximum(~keep, 0)*(1 if not o.get('glass') else _blur(glass.astype(float), .8)); base = c*(1-soft[..., None])+fill*soft[..., None]
    p, q = sorted(E, key=lambda e: e[0])[:2]; ang = np.arctan2(q[1]-p[1], q[0]-p[0])*.6; out = []
    for smile in (True, False):
        im2 = Image.new('L', (w*Z, h*Z), 0); d = ImageDraw.Draw(im2)
        for i, e in enumerate(E):
            a = ang
            if i in o.get('line', {}): L = o['line'][i]; e = (*P(L[0], L[1]), L[2]*k/.7, L[3]*k, 0); a = np.deg2rad(L[4])
            rx, ry = e[2]*o.get('w', .7), e[3]*(.58 if smile else .42); th = np.linspace(np.pi*1.06, np.pi*1.94, 40) if smile else np.linspace(np.pi*.07, np.pi*.93, 40); oy = e[3]*(.3 if smile else -.04); tk = max(1.5, min(e[2], e[3])*.1)
            X, Y = np.cos(th)*rx, np.sin(th)*ry+oy; pts = [((e[0]-x0+u*np.cos(a)-v*np.sin(a))*Z, (e[1]-y0+u*np.sin(a)+v*np.cos(a))*Z) for u, v in zip(X, Y)]
            for j, (px, py) in enumerate(pts): rr = tk*Z*(.62+.38*np.sin(np.pi*j/39)); d.ellipse([px-rr, py-rr, px+rr, py+rr], fill=255)
            d.line(pts, fill=255, width=int(tk*Z*1.5), joint='curve')
        t = np.asarray(im2.resize((w, h), Image.LANCZOS), float)/255*np.where(keep, 0, 1); tone = np.clip(dark*.9, 0, 1); rgb = base*(1-t[..., None])+tone*t[..., None]; cover = np.maximum(soft, t)*A
        out.append(Image.fromarray((np.clip(np.dstack([rgb, np.where(cover > .003, cover, 0)]), 0, 1)*255+.5).astype('uint8'), 'RGBA'))
    return [round(bx[0]+x0/k, 2), round(bx[1]+y0/k, 2), round(w/k, 2), round(h/k, 2)], *out

def scene(job):   # 一个场景一个进程, 免得几个角色抢着改同一份 meta.json
    out, sc, whos = job; f = os.path.join(out, sc, 'meta.json'); m = json.load(open(f, encoding='utf-8')); log = []
    for who in whos:
        o = FINE[f'{sc}:{who}']; a = next(x for x in m['actors'] if x['id'] == who); d = os.path.join(out, sc, who)
        a['shut'], *pics = make(Image.open(d+'.webp').convert('RGBA'), a['box'], o); log.append(f'{sc}:{who} {a["shut"]}')
        for i, p in enumerate(pics): p.save(f'{d}.shut{i}.webp', quality=90, method=6, exact=True, alpha_quality=95)
        if len(o['e']) > len(a.get('eyes', [])): a['eyes'] = [[round(e[0], 1), round(e[1], 1), e[2], e[3]] for e in o['e']]
    json.dump(m, open(f, 'w', encoding='utf-8'), ensure_ascii=False); return log

if __name__ == '__main__':
    from multiprocessing import Pool
    out, only = sys.argv[1], sys.argv[2:]; g = {}
    for n in FINE:
        if not only or n in only: g.setdefault(n.split(':')[0], []).append(n.split(':')[1])
    with Pool(4) as p:
        for log in p.imap(scene, [(out, sc, w) for sc, w in g.items()]): print('\n'.join(log))
