class Z:
    """把放大图上的像素坐标换回原图的 0-1000 坐标。"""
    def __init__(s, crop, size, W): s.c, s.s, s.W = crop, size, W
    def p(s, q): x0, y0, x1, y1 = s.c; return [round(x0+q[0]*(x1-x0)/s.s[0], 2), round(y0+q[1]*(y1-y0)/s.s[1], 2)]
    def P(s, *v): return [s.p((v[i], v[i+1])) for i in range(0, len(v), 2)]
    def st(s, w, *v): return [s.P(*v), w*(s.c[2]-s.c[0])/1000*s.W/s.s[0]]
    def j(s, id, ax, ay, bx, by, r, k='rigid', **o): return dict(id=id, a=s.p((ax, ay)), b=s.p((bx, by)), r=round(r*(s.c[2]-s.c[0])/s.s[0], 1), k=k, **o)
