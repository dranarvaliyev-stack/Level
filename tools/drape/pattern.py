"""Flat pattern pieces, cut in centimetres and triangulated ready for sewing."""
import numpy as np
from scipy.spatial import Delaunay

H = 1.15  # cloth mesh spacing


def bez(p0, p1, p2, p3, n=200):
    t = np.linspace(0, 1, n)[:, None]
    p0, p1, p2, p3 = map(np.array, (p0, p1, p2, p3))
    return (1 - t) ** 3 * p0 + 3 * (1 - t) ** 2 * t * p1 + 3 * (1 - t) * t * t * p2 + t ** 3 * p3


def line(a, b):
    return np.array([a, b], float)


def length(c):
    return np.linalg.norm(np.diff(c, axis=0), axis=1).sum()


def sample(c, n):
    d = np.r_[0, np.cumsum(np.linalg.norm(np.diff(c, axis=0), axis=1))]
    s = np.linspace(0, d[-1], n + 1)
    return np.c_[np.interp(s, d, c[:, 0]), np.interp(s, d, c[:, 1])]


class Panel:
    """segs: ordered (name, curve) running anticlockwise around the piece."""

    def __init__(self, name, segs, counts=None):
        self.name = name
        self.segs = segs
        counts = counts or {}
        pts, self.idx = [], {}
        k = 0
        self.n = {}
        for nm, c in segs:
            n = counts.get(nm) or max(2, int(round(length(c) / H)))
            self.n[nm] = n
            pts.append(sample(c, n)[:-1])
            self.idx[nm] = list(range(k, k + n + 1))
            k += n
        self.nb = k
        self.idx[segs[-1][0]][-1] = 0
        B = np.concatenate(pts)
        self.B = B
        self.fill()

    def fill(self):
        B = self.B
        from poly import inside, edge_dist
        lo, hi = B.min(0), B.max(0)
        rows = []
        dy = H * np.sqrt(3) / 2
        for r, y in enumerate(np.arange(lo[1] + dy * .5, hi[1], dy)):
            # Symmetric about the centre line so the drape has no built-in bias.
            m = int((hi[0] - lo[0]) / H) + 2
            xs = (np.arange(-m, m + 1) + (.5 if r % 2 else 0)) * H
            rows.append(np.c_[xs, np.full(len(xs), y)])
        P = np.concatenate(rows)
        P = P[inside(P, B)]
        P = P[edge_dist(P, B) > H * .62]
        self.P = np.concatenate([B, P])
        T = Delaunay(self.P).simplices
        c = self.P[T].mean(1)
        T = T[inside(c, B)]
        a = self.P[T]
        ar = (a[:, 1, 0] - a[:, 0, 0]) * (a[:, 2, 1] - a[:, 0, 1]) - (a[:, 2, 0] - a[:, 0, 0]) * (a[:, 1, 1] - a[:, 0, 1])
        T = T[np.abs(ar) > .02]
        ar = ar[np.abs(ar) > .02]
        T[ar < 0] = T[ar < 0][:, [0, 2, 1]]
        self.T = T


def torso(sp, back):
    """Front or back body panel. y = 0 at the high point of the shoulder."""
    hc, nw, sx, sd, ad, L = sp['hc'], sp['nw'], sp['sx'], sp['sd'], sp['ad'], sp['len']
    drop = sp['bd'] if back else sp['fd']
    hh = sp.get('hh', hc - .3)
    wx = hc - sp.get('waist', .6)
    curve = sp.get('tail', 0)
    ax = sx - (1.6 if back else 2.6)
    arm = np.concatenate([bez((hc, -ad), (hc - 3.2, -ad + .15), (ax - .2, -ad + 3.8), (ax, -ad + 10))[:-1],
                          bez((ax, -ad + 10), (ax + .1, -ad + 14), (sx - .5, -sd - 5), (sx, -sd))])
    neckR = bez((nw, 0), (nw - (.6 if back else .4), -drop * (.9 if back else .62)), (nw * (.62 if back else .55), -drop), (0, -drop))
    mir = lambda c: (c * [-1, 1])[::-1]
    neck = np.concatenate([neckR[:-1], mir(neckR)])
    if curve:
        q = L + (2 if back else 0)
        hR = bez((0, -q), (hh * .55, -q), (hh * .72, -q + curve * .25), (hh, -q + curve + (2 if back else 0)))
        hem = np.concatenate([mir(hR)[:-1], hR])
        hy = -L + curve
    else:
        hem = line((-hh, -L), (hh, -L)); hy = -L
    side = bez((hh, hy), (hh, hy + 12), (wx, -ad - 24), (wx, -ad - 16))
    side = np.concatenate([side[:-1], bez((wx, -ad - 16), (wx, -ad - 8), (hc, -ad - 6), (hc, -ad))])
    sh = line((sx, -sd), (nw, 0))
    return [('hem', hem), ('sideL', side), ('armL', arm), ('shL', sh), ('neck', neck),
            ('shR', mir(sh)), ('armR', mir(arm)), ('sideR', mir(side))]


def sleeve(sp, arm_len):
    """Set-in sleeve; x runs back (-) to front (+), y = 0 at the top of the cap."""
    ch, L, cu = sp['cap'], sp['sl'], sp['cuff']
    target = arm_len * sp.get('ease', 1.015)

    def cap(w):
        r = bez((w / 2, -ch), (w * .33, -ch + .4), (w * .30, -.1), (0, 0))
        return r
    lo, hi = 20., 70.
    for _ in range(60):
        w = (lo + hi) / 2
        if 2 * length(cap(w)) < target: lo = w
        else: hi = w
    r = cap(w)
    l = (r * [-1, 1])[::-1]
    hem = line((-cu / 2, -L), (cu / 2, -L))
    sf = bez((cu / 2, -L), (cu / 2 + (w - cu) * .12, -L + (L - ch) * .33), (w / 2 - (w - cu) * .12, -ch - (L - ch) * .33), (w / 2, -ch))
    sb = (sf * [-1, 1])[::-1]
    return w, [('hem', hem), ('sf', sf), ('capF', r), ('capB', l), ('sb', sb)]
