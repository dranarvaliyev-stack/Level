"""Sew each garment, drape it on the body in every pose, and save the result.

    python drape.py tee polo ...      (no arguments: everything)
"""
import ctypes, os, sys, time
import numpy as np
from scipy.spatial import cKDTree
import body as BD
import pattern as PT

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.environ.get('DRAPE_OUT', '/tmp/drape')
LIB = ctypes.CDLL(os.environ.get('DRAPE_SOLVER', OUT + '/solver.so'))
D = np.ctypeslib.ndpointer(np.float64, flags='C')
I = np.ctypeslib.ndpointer(np.int32, flags='C')
c_i, c_d = ctypes.c_int, ctypes.c_double
LIB.cloth_step.argtypes = [c_i, D, D, D, c_i, I, D, D, c_i, I, D, D, c_i, I, D, D, D, D, D, D, c_d, c_i, c_d, c_d, c_d]

BASE = dict(hc=27.5, nw=8.6, sx=22.6, sd=4.4, ad=24, len=72, fd=9.6, bd=2.2, cap=12.5, sl=22, cuff=37)
S = lambda **k: {**BASE, **k}
SPECS = {
    # bend: bending compliance (higher is limper); thick: gap to the skin, cm
    'tee': S(neck='rib', nb=2.1, bend=8.8e-05, thick=.35),
    'polo': S(hc=27, neck='polo', nw=8.7, fd=10.2, bd=2.4, sl=22.5, cuff=34, cuffrib=(2.6, .93), bend=6.4e-05, thick=.4),
    'long': S(neck='rib', nb=2.1, sl=61, cuff=21, cuffrib=(5.5, .84), bend=8e-05, thick=.35),
    'rugby': S(hc=29, len=73, neck='polo', nw=8.7, fd=10.2, bd=2.4, sl=61.5, cuff=23, cuffrib=(6, .82), bend=3.6e-05, thick=.5),
    'shirt': S(hc=28.8, sx=22.8, len=78, neck='shirt', nw=8.5, fd=10.0, bd=2.2, tail=7, sl=61.5, cuff=27, cuffband=(6.5, .84), waist=.9,
               bend=2.8e-05, thick=.35),
    'sweater': S(hc=29, len=69, neck='rib', nb=2.6, sl=61.5, cuff=24, cuffrib=(7, .76), hemrib=(6.5, .88), ad=25, cap=11.5, bend=2e-05, thick=.75),
    'quarterzip': S(hc=28.8, len=69, neck='stand', nb=6.0, nw=8.9, fd=9.6, sl=61.5, cuff=24, cuffrib=(6, .78), hemrib=(5, .9), ad=25, cap=11.5,
                    bend=2e-05, thick=.65),
    'jacket': S(hc=31, len=71, neck='stand', nb=5.2, nw=9.2, fd=9.6, sx=23.2, sl=62.5, cuff=27, cuffband=(4, .9), ad=26, cap=11.5, bend=8.8e-06, thick=.95),
    'bomber': S(hc=31, len=68, neck='stand', nb=4.4, nw=9.2, fd=9.8, sx=23.2, sl=62.5, cuff=26, cuffrib=(6.5, .74), hemrib=(6.5, .82), ad=26, cap=11.5,
                bend=8.8e-06, thick=.95),
}

A_POSE = ([.76, -.65, .0], [.74, -.66, .10])


class Body:
    def __init__(self):
        V, F, W, J = BD.build()
        M = BD.pose(J, *A_POSE, *[[-a[0], a[1], a[2]] for a in A_POSE])
        self.V0 = BD.skin(V, W, M)
        def mv(p, b): return (M[BD.BI[b]] @ np.append(p, 1))[:3]
        self.J = dict(J)
        for s in 'LR':
            self.J['sh' + s] = mv(J['sh' + s], 'cla' + s)
            self.J['el' + s] = mv(J['el' + s], 'ua' + s)
            self.J['wr' + s] = mv(J['wr' + s], 'fa' + s)
        self.F0, self.W0 = F, W
        self.V, self.F, self.W = BD.subdivide(self.V0, F, W, 1)
        # Round off the subdivided surface a little.
        nb = neighbours(len(self.V), self.F)
        for _ in range(2): self.V = self.V * .5 + (nb @ self.V) * .5
        B = BD.BI
        self.arm = self.W[:, [B['uaL'], B['faL'], B['haL'], B['uaR'], B['faR'], B['haR']]].sum(1)
        self.side = np.sign(self.V[:, 0])

    def posed(self, M):
        P = BD.skin(self.V, self.W, M)
        return P, BD.normals(P, self.F)


def neighbours(n, F):
    from scipy.sparse import coo_matrix, diags
    e = np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]])
    e = np.concatenate([e, e[:, ::-1]])
    A = coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), (n, n)).tocsr()
    A.data[:] = 1
    return diags(1 / np.maximum(np.asarray(A.sum(1)).ravel(), 1)) @ A


def unit(v):
    return np.array(v, float) / np.linalg.norm(v)


def blend_dirs(a, b, t):
    v = np.array(a, float) / np.linalg.norm(a) * (1 - t) + np.array(b, float) / np.linalg.norm(b) * t
    return v / np.linalg.norm(v)


def pose_of(J, name, t=1.0):
    d = A_POSE if name == 'rest' else BD.POSES[name]
    u, f = blend_dirs(A_POSE[0], d[0], t), blend_dirs(A_POSE[1], d[1], t)
    m = lambda a: [-a[0], a[1], a[2]]
    return BD.pose(J, u, f, m(u), m(f))


class Garment:
    def __init__(self, name, B):
        self.name, self.sp, self.B = name, SPECS[name], B
        self.sew()

    def sew(self):
        sp, J = self.sp, self.B.J
        fr, bk = PT.torso(sp, False), PT.torso(sp, True)
        L = {k: PT.length(c) for k, c in fr}
        Lb = {k: PT.length(c) for k, c in bk}
        H = PT.H
        cnt = {k: int(round((L[k] + Lb[k]) / 2 / H)) for k in ('sideL', 'armL', 'shL')}
        for k in ('side', 'arm', 'sh'): cnt[k + 'R'] = cnt[k + 'L']
        nf, nbk = int(round(L['neck'] / H / 2)) * 2, int(round(Lb['neck'] / H / 2)) * 2
        self.nf, self.nbk = nf, nbk
        P = {'front': PT.Panel('front', fr, {**cnt, 'neck': nf}), 'back': PT.Panel('back', bk, {**cnt, 'neck': nbk})}
        w, sl = PT.sleeve(sp, L['armL'] + Lb['armL'])
        self.sw = w
        n_s = int(round(PT.length(dict(sl)['sf']) / H))
        for s in 'LR':
            P['sleeve' + s] = PT.Panel('sleeve' + s, sl, {'capF': cnt['armL'], 'capB': cnt['armL'], 'sf': n_s, 'sb': n_s})
        # Neckband: a strip as long as the neckline, a little shorter so it hugs.
        if sp['neck'] in ('rib', 'stand', 'polo', 'shirt'):
            nl = L['neck'] + Lb['neck']
            bh = {'rib': sp.get('nb', 2), 'stand': sp.get('nb', 6), 'polo': 3.0, 'shirt': 3.4}[sp['neck']]
            top = {'rib': .90, 'stand': .93, 'polo': .90, 'shirt': .91}[sp['neck']]
            self.band = (nl, bh, top)
            nn = nf + nbk
            rows = max(2, int(round(bh / (H * .8))))
            X = np.linspace(0, nl, nn + 1)
            pts, tr = [], []
            for r in range(rows + 1):
                k = 1 + (top - 1) * r / rows
                k *= .97
                pts.append(np.c_[(X - nl / 2) * k, np.full(nn + 1, bh * r / rows)])
            for r in range(rows):
                for c in range(nn):
                    a, b, d, e = r * (nn + 1) + c, r * (nn + 1) + c + 1, (r + 1) * (nn + 1) + c, (r + 1) * (nn + 1) + c + 1
                    tr += [[a, b, e], [a, e, d]] if (r + c) % 2 else [[a, b, d], [b, e, d]]
            band = type('P', (), {})()
            band.name, band.P, band.T, band.rows, band.nn = 'band', np.concatenate(pts), np.array(tr), rows, nn
            P['band'] = band
        self.P = P
        off, k = {}, 0
        for nm, p in P.items(): off[nm] = k; k += len(p.P)
        N = k
        par = np.arange(N)

        def find(a):
            while par[a] != a: par[a] = par[par[a]]; a = par[a]
            return a

        def weld(pa, sa, pb, sb, rev=True):
            A = [off[pa] + i for i in P[pa].idx[sa]]; Bb = [off[pb] + i for i in P[pb].idx[sb]]
            if rev: Bb = Bb[::-1]
            assert len(A) == len(Bb), (pa, sa, len(A), len(Bb))
            for a, b in zip(A, Bb): par[find(a)] = find(b)
        for s in ('sideL', 'sideR', 'shL', 'shR'): weld('front', s, 'back', s, False)
        # Armholes run up from the underarm; caps run underarm→top (front) and top→underarm (back).
        weld('front', 'armL', 'sleeveL', 'capF', False); weld('back', 'armL', 'sleeveL', 'capB', True)
        weld('front', 'armR', 'sleeveR', 'capF', True); weld('back', 'armR', 'sleeveR', 'capB', False)
        for s in 'LR': weld('sleeve' + s, 'sf', 'sleeve' + s, 'sb', True)
        if 'band' in P:
            # Start at the centre back, round the wearer's left to the front.
            nfI = [off['front'] + i for i in P['front'].idx['neck']]  # left shoulder → right shoulder
            nbI = [off['back'] + i for i in P['back'].idx['neck']]
            h = nbk // 2
            loop = nbI[h::-1] + nfI[1:] + nbI[::-1][1:h + 1]
            o = off['band']; nn = P['band'].nn
            assert len(loop) == nn + 1, (len(loop), nn)
            for c in range(nn + 1): par[find(o + c)] = find(loop[c])
            for r in range(P['band'].rows + 1): par[find(o + r * (nn + 1))] = find(o + r * (nn + 1) + nn)
        root = np.array([find(i) for i in range(N)])
        uq, self.r2s = np.unique(root, return_inverse=True)
        self.n = len(uq)
        self.panel = np.concatenate([np.full(len(p.P), i) for i, p in enumerate(P.values())])
        self.names = list(P)
        self.uv = np.concatenate([p.P for p in P.values()])
        self.off = off
        self.T = np.concatenate([p.T + off[nm] for nm, p in P.items()])
        # Rest lengths; ribbed zones are cut to the same width but pull in.
        RP = self.uv.copy()
        def pull(sel, y0, k, soft=1.2):
            y = self.uv[sel, 1]
            t = np.clip((y0 + soft - y) / soft, 0, 1)
            RP[sel, 0] = self.uv[sel, 0] * (1 + (k - 1) * t)
        tor = self.panel <= 1
        slv = (self.panel == 2) | (self.panel == 3)
        if sp.get('hemrib'): pull(tor, -sp['len'] + sp['hemrib'][0], sp['hemrib'][1])
        for key in ('cuffrib', 'cuffband'):
            if sp.get(key): pull(slv, -sp['sl'] + sp[key][0], sp[key][1])
        self.RP = RP
        T, s = self.T, self.r2s
        ed = {}
        for t in T:
            for a, b, c in ((t[0], t[1], t[2]), (t[1], t[2], t[0]), (t[2], t[0], t[1])):
                ed.setdefault((min(s[a], s[b]), max(s[a], s[b])), []).append((a, b, c))
        e, Lr, bp, bL, bk_ = [], [], [], [], []
        band_i = self.names.index('band') if 'band' in P else -9
        stiffp = np.zeros(self.n)
        for (i, j), ls in ed.items():
            if i == j: continue
            e.append((i, j)); Lr.append(np.mean([np.linalg.norm(RP[a] - RP[b]) for a, b, _ in ls]))
            if len(ls) == 2:
                h = 0; al = []
                for a, b, c in ls:
                    if s[a] != i: a, b = b, a
                    u = RP[b] - RP[a]; l = np.linalg.norm(u); u = u / l
                    q = RP[c] - RP[a]
                    al.append((q @ u, abs(q[0] * u[1] - q[1] * u[0])))
                d = np.hypot(al[0][0] - al[1][0], al[0][1] + al[1][1])
                p, q = s[ls[0][2]], s[ls[1][2]]
                if p == q: continue
                bp.append((p, q)); bL.append(d)
                pn = [self.panel[ls[0][0]], self.panel[ls[1][0]]]
                k = 1.
                y = [self.uv[ls[0][0]][1], self.uv[ls[1][0]][1]]
                if pn[0] != pn[1]: k = .5  # a seam allowance is stiffer
                if pn[0] == band_i and pn[1] == band_i: k = .06 if sp['neck'] != 'rib' else .4
                if pn[0] in (2, 3) and sp.get('cuffband') and min(y) < -sp['sl'] + sp['cuffband'][0]: k = .08
                if pn[0] in (2, 3) and sp.get('cuffrib') and min(y) < -sp['sl'] + sp['cuffrib'][0]: k = .35
                if pn[0] in (0, 1) and sp.get('hemrib') and min(y) < -sp['len'] + sp['hemrib'][0]: k = .35
                if sp['neck'] in ('shirt', 'polo') or 'jacket' in self.name or self.name == 'bomber':
                    x = abs(self.uv[ls[0][0]][0])
                    full = sp['neck'] == 'shirt' or self.name in ('jacket', 'bomber')
                    if pn[0] == 0 and pn[1] == 0 and x < 1.8 and (full or y[0] > -sp['fd'] - 15): k *= .15
                bk_.append(k)
        self.e = np.array(e, np.int32); self.Le = np.array(Lr); self.b = np.array(bp, np.int32); self.Lb = np.array(bL)
        self.cb = sp['bend'] * np.array(bk_)
        self.ce = np.full(len(e), 1.2e-8 if sp['neck'] == 'shirt' or 'jacket' in self.name else 6e-8)
        rng = np.random.default_rng(1)
        o = rng.permutation(len(self.e)); self.e, self.Le, self.ce = self.e[o].copy(), self.Le[o], self.ce[o]
        o = rng.permutation(len(self.b)); self.b, self.Lb, self.cb = self.b[o].copy(), self.Lb[o], self.cb[o]
        self.simT = s[T]
        self.issl = np.zeros(self.n, bool); self.issl[s[slv]] = True
        self.issl[s[tor]] = False
        self.isband = np.zeros(self.n, bool)
        if band_i >= 0: self.isband[s[self.panel == band_i]] = True
        A = neighbours(self.n, self.simT); self.Lap = A
        R2 = (A > 0).astype(float); self.near = ((R2 @ R2) + R2).tocsr(); self.near.data[:] = 1
        self.place()

    def place(self):
        sp, B, J = self.sp, self.B, self.B.J
        X = np.zeros((len(self.uv), 3))
        V = B.V
        m = (np.abs(V[:, 0] - sp['nw'] - 1.5) < 1) & (B.arm < .3) & (V[:, 1] > 140)
        top = V[m]; hps = top[:, 1].max() + 1.6
        zs = top[np.argmax(top[:, 1]), 2]
        self.hps = hps
        zc = 2.4
        for i, nm in enumerate(self.names):
            sel = self.panel == i
            x, y = self.uv[sel].T
            if nm in ('front', 'back'):
                sgn = 1 if nm == 'front' else -1
                hw = np.array([np.abs(x[np.abs(y - q) < 1.5]).max() for q in y])
                th = np.clip(x / hw, -1, 1) * np.pi / 2
                a = hw * 2 / np.pi / .865 * 1.03
                ys = np.where(np.abs(x) < sp['nw'], 0, -(np.abs(x) - sp['nw']) / (sp['sx'] - sp['nw']) * sp['sd'])
                t = np.clip((y + sp['ad']) / (ys + sp['ad']), 0, 1)
                k = t * t * (3 - 2 * t)
                xx = a * np.sin(th) * (1 - k) + x * k
                b = a * .73 + 1.0
                zz = np.where(t > 0, b * np.sqrt(np.clip(1 - t ** 2, 0, 1)) * np.sqrt(np.clip(1 - (x / (hw * 1.05)) ** 2 * (1 - k), 0, 1)), b * np.cos(th))
                X[sel] = np.c_[xx, hps + y + .3, sgn * zz + zc * (1 - k) + zs * k]
            elif nm.startswith('sleeve'):
                s = nm[-1]; sg = 1 if s == 'L' else -1
                sh, el, wr = J['sh' + s], J['el' + s], J['wr' + s]
                d1 = (el - sh) / np.linalg.norm(el - sh); d2 = (wr - el) / np.linalg.norm(wr - el)
                l1 = np.linalg.norm(el - sh)
                yy = -y - 1.0
                c = np.where(yy[:, None] < l1, sh + d1 * yy[:, None], el + d2 * (yy[:, None] - l1))
                hw = np.array([np.abs(x[np.abs(y - q) < 1.5]).max() if q < -sp['cap'] else self.sw / 2 for q in y])
                r = np.maximum(hw * 2 / (2 * np.pi), 5.0)
                ph = x / hw * np.pi
                up = np.cross([0, 0, 1], d1) * 1.; up = up if up[1] > 0 else -up
                X[sel] = c + r[:, None] * (np.cos(ph)[:, None] * up + np.sin(ph)[:, None] * np.array([0, 0, 1.]))
            else:
                X[sel] = np.nan
        P = np.zeros((self.n, 3)); c = np.zeros(self.n)
        ok = ~np.isnan(X[:, 0])
        np.add.at(P, self.r2s[ok], X[ok]); np.add.at(c, self.r2s[ok], 1)
        P[c > 0] /= c[c > 0, None]
        if 'band' in self.names:
            b = self.P['band']; o = self.off['band']; nn = b.nn
            base = self.r2s[o + np.arange(nn + 1)]
            cen = P[base].mean(0)
            for r in range(1, b.rows + 1):
                q = P[base] + np.array([0, self.band[1] * r / b.rows, 0]) + (cen - P[base]) * [.03 * r, 0, .03 * r]
                P[self.r2s[o + r * (nn + 1) + np.arange(nn + 1)]] = q
        self.X = P + np.random.default_rng(7).normal(0, .06, P.shape)
        self.V = np.zeros_like(P)
        self.w = np.ones(self.n)

    def run(self, poses, sub=14, dt=1 / 60, g=980., damp=1.5, mu=.35, verbose=False, stretch_in=False):
        """poses: a list of bone-matrix sets, one per frame."""
        B = self.B
        th0 = self.sp['thick']
        prev = None
        free = np.where(B.arm < .7)[0]
        for f, M in enumerate(poses):
            P, N = B.posed(M)
            vel = np.zeros_like(P) if prev is None else (P - prev) / dt
            prev = P
            pp = np.zeros((self.n, 3)); nn = np.zeros((self.n, 3)); pv = np.zeros((self.n, 3))
            for sel, ids in ((~self.issl, free), (self.issl, np.arange(len(P)))):
                q = self.X[sel]
                dd, k = cKDTree(P[ids]).query(q, k=4)
                k = ids[k]
                wt = 1 / (dd ** 2 + .05); wt /= wt.sum(1, keepdims=True)
                # Only blend neighbours that face the same way as the closest one.
                wt *= (np.einsum('ijk,ik->ij', N[k], N[k[:, 0]]) > .5); wt /= wt.sum(1, keepdims=True)
                pp[sel] = (P[k] * wt[..., None]).sum(1)
                a = (N[k] * wt[..., None]).sum(1); nn[sel] = a / np.linalg.norm(a, axis=1, keepdims=True)
                pv[sel] = (vel[k] * wt[..., None]).sum(1)
            # Far from the skin, or hidden behind another part: leave it alone.
            thick = np.full(self.n, th0); thick[self.isband] = th0 * .8
            dd = np.einsum('ij,ij->i', self.X - pp, nn)
            thick[dd < -5] = -1
            pr = cKDTree(self.X).query_pairs(1.0, output_type='ndarray')
            if len(pr):
                near = np.asarray(self.near[pr[:, 0], pr[:, 1]]).ravel() > 0
                pr = pr[~near]
            pr = np.ascontiguousarray(pr, np.int32)
            ns = len(pr); LS = np.full(max(ns, 1), .95); cs = np.full(max(ns, 1), 1e-6)
            Le = self.Le
            LIB.cloth_step(self.n, self.X, self.V, self.w, len(self.e), self.e, Le, self.ce, len(self.b), self.b, self.Lb, self.cb,
                           ns, pr if ns else np.zeros((1, 2), np.int32), LS, cs, pp, nn, pv, thick, dt, sub, g if f > 12 or not stretch_in else 0., damp, mu)
            if stretch_in and f < 25: self.V *= .3
            if not np.isfinite(self.X).all(): raise RuntimeError('blew up at %d' % f)
            if verbose and f % 40 == 0: print(f, 'speed', np.linalg.norm(self.V, axis=1).mean().round(2), 'pairs', ns, flush=True)

    def drape(self, verbose=False):
        J = self.B.J
        rest = pose_of(J, 'rest')
        self.run([rest] * 200, damp=3, verbose=verbose, stretch_in=True)
        self.run([rest] * 90, damp=9)
        self.rest = self.X.copy()
        self.weights()
        self.posed = {}
        for nm in BD.POSES:
            self.X = self.rest.copy(); self.V[:] = 0
            fr = [pose_of(J, nm, 0.5 - 0.5 * np.cos(np.pi * t)) for t in np.linspace(0, 1, 45)]
            self.run(fr + [fr[-1]] * 60, damp=3)
            self.run([fr[-1]] * 60, damp=9)
            self.posed[nm] = self.X.copy()
            if verbose: print('pose', nm, flush=True)
        self.X = self.rest.copy()
        self.orient()

    def orient(self):
        # Wind every panel so its normals point away from the body.
        P, N = self.B.posed(pose_of(self.B.J, 'rest'))
        X = self.rest[self.r2s]
        fn = np.cross(X[self.T[:, 1]] - X[self.T[:, 0]], X[self.T[:, 2]] - X[self.T[:, 0]])
        c = X[self.T].mean(1)
        d = (fn * N[cKDTree(P).query(c)[1]]).sum(1)
        for i in range(len(self.names)):
            m = self.panel[self.T[:, 0]] == i
            if d[m].sum() < 0: self.T[m] = self.T[m][:, [0, 2, 1]]

    def weights(self):
        B = self.B; b = BD.BI
        W = np.zeros((self.n, len(BD.BONES)))
        src = B.W.copy()
        for a, c in (('neck', 'chest'), ('head', 'chest'), ('haL', 'faL'), ('haR', 'faR'), ('legL', 'pelvis'), ('legR', 'pelvis')):
            src[:, b[c]] += src[:, b[a]]; src[:, b[a]] = 0
        for sel, ids in ((~self.issl, np.where(B.arm < .7)[0]), (self.issl, np.arange(len(B.V)))):
            d, k = cKDTree(B.V[ids]).query(self.rest[sel], k=12)
            wt = 1 / (d + .5) ** 2; wt /= wt.sum(1, keepdims=True)
            W[sel] = (src[ids[k]] * wt[..., None]).sum(1)
        for _ in range(12): W = W * .5 + (self.Lap @ W) * .5
        self.W = W / W.sum(1, keepdims=True)

    def fall(self, X):
        """The turned-down part of a collar, laid over the stand and shoulders."""
        b = self.P['band']; o = self.off['band']; nn = b.nn
        S = X[self.r2s]; N = BD.normals(S, self.T)
        # Seam vertices are split between panels: share their normals.
        A = np.zeros_like(X); np.add.at(A, self.r2s, N); A /= np.maximum(np.linalg.norm(A, axis=1, keepdims=True), 1e-9)
        for _ in range(6): A = A * .4 + (self.Lap @ A) * .6
        A /= np.linalg.norm(A, axis=1, keepdims=True)
        body_ = np.where(~self.issl)[0]
        tree = cKDTree(X[body_])
        top = X[self.r2s[o + b.rows * (nn + 1) + np.arange(nn + 1)]][:-1]
        cf = (self.nbk // 2 + self.nf // 2) % nn
        order = (cf + np.arange(nn + 1)) % nn        # centre front, round the back, to centre front
        T = top[order]
        d = np.r_[0, np.cumsum(np.linalg.norm(np.diff(T, axis=0), axis=1))]
        shirt = self.sp['neck'] == 'shirt'
        gap = .55 if shirt else .35
        m = self.fm = getattr(self, 'fm', None) or int(round(d[-1] / .8 / 2)) * 2
        q = np.linspace(gap, d[-1] - gap, m + 1)
        T = np.stack([np.interp(q, d, T[:, k]) for k in range(3)], 1)
        cen = T.mean(0)
        out = T - cen; out[:, 1] = 0; out /= np.linalg.norm(out, axis=1, keepdims=True)
        up = np.array([0, 1., 0])
        s = np.minimum(q - q[0], q[-1] - q) / (q[-1] - q[0])      # 0 at the points, .5 at the back
        e = np.clip(1 - s / .30, 0, 1); e = e * e * (3 - 2 * e)
        wd = (4.7 if shirt else 4.6) + (3.0 if shirt else 2.4) * e
        side = np.sign(np.arange(m + 1) - m / 2)[:, None] * np.array([1., 0, 0])
        side *= np.sign((T[m // 4] - cen)[0]) * -1
        rows = 9
        th = .42 if shirt else .5
        P = [T - out * .02 + up * .0, T + out * .28 + up * .22, T + out * .62 - up * .05]
        cur = P[-1].copy(); vel = -up + out * .1
        for r in range(rows):
            ds = (wd / rows)[:, None]
            dd, k = tree.query(cur, k=10); k = body_[k]
            w = 1 / (dd ** 2 + .3); w /= w.sum(1, keepdims=True)
            nrm = (A[k] * w[..., None]).sum(1); nrm /= np.linalg.norm(nrm, axis=1, keepdims=True)
            pt = (X[k] * w[..., None]).sum(1)
            want = -up * 1. + out * .35 + side * (e * (.55 if shirt else .42))[:, None]
            t = want - (want * nrm).sum(1, keepdims=True) * nrm
            t /= np.linalg.norm(t, axis=1, keepdims=True)
            vel = vel * .45 + t * .55; vel /= np.linalg.norm(vel, axis=1, keepdims=True)
            cur = cur + vel * ds
            h = ((cur - pt) * nrm).sum(1)
            lift = np.maximum(th + .25 * np.sin(np.pi * min(1, r / rows)) - h, 0)
            cur = cur + nrm * lift[:, None]
            c2 = cur.copy(); c2[1:-1] = cur[1:-1] * .5 + (cur[:-2] + cur[2:]) * .25; cur = c2
            P.append(cur.copy())
        P = np.stack(P)                               # rows x cols x 3
        for _ in range(3):
            Q = P.copy()
            Q[2:-1, 1:-1] = P[2:-1, 1:-1] * .5 + (P[1:-2, 1:-1] + P[3:, 1:-1] + P[2:-1, :-2] + P[2:-1, 2:]) * .125
            P = Q
        R_, C_ = P.shape[:2]
        self.fshape = (R_, C_)
        v = np.r_[0, np.cumsum(np.full(R_ - 1, 1.))] / (R_ - 1)
        self.fuv = np.stack([np.tile(q - q.mean(), (R_, 1)), v[:, None] * -wd[None]], 2).reshape(-1, 2)
        a = np.arange((R_ - 1) * C_).reshape(R_ - 1, C_)[:, :-1].ravel()
        T_ = np.concatenate([np.c_[a, a + C_, a + 1], np.c_[a + 1, a + C_, a + C_ + 1]])
        P = P.reshape(-1, 3)
        # Wind it so the visible side faces out.
        fn = np.cross(P[T_[:, 1]] - P[T_[:, 0]], P[T_[:, 2]] - P[T_[:, 0]])
        if (fn * (P[T_].mean(1) - cen)).sum() < 0: T_ = T_[:, [0, 2, 1]]
        self.fT = T_
        return P

    def save(self):
        os.makedirs(OUT, exist_ok=True)
        fall = {}
        if self.sp['neck'] in ('polo', 'shirt'):
            fr = self.fall(self.rest)
            fp = np.stack([self.fall(self.posed[k]) for k in BD.POSES])
            d, k = cKDTree(self.rest).query(fr, k=8); w = 1 / (d + .3); w /= w.sum(1, keepdims=True)
            fall = dict(frest=fr, fposes=fp, fT=self.fT, fuv=self.fuv, fW=(self.W[k] * w[..., None]).sum(1), fshape=self.fshape)
        np.savez(f'{OUT}/{self.name}.npz', uv=self.uv, panel=self.panel, names=self.names, T=self.T, r2s=self.r2s, rest=self.rest, W=self.W,
                 poses=np.stack([self.posed[k] for k in BD.POSES]), pose_names=list(BD.POSES), band=getattr(self, 'band', (0, 0, 0)),
                 band_shape=(self.P['band'].rows, self.P['band'].nn) if 'band' in self.P else (0, 0), hps=self.hps, sw=self.sw,
                 off=[self.off[n] for n in self.names], **fall)


if __name__ == '__main__':
    B = Body()
    for nm in sys.argv[1:] or SPECS:
        t = time.time()
        G = Garment(nm, B)
        print(nm, G.n, 'particles', len(G.T), 'triangles', flush=True)
        raw = f'{OUT}/{nm}.raw.npz'
        if '-f' in os.environ.get('DRAPE_FLAGS', ''):      # finish only: reuse the last simulation
            z = np.load(raw)
            G.rest = z['rest']; G.posed = dict(zip(BD.POSES, z['poses'])); G.weights(); G.orient()
        else:
            G.drape(verbose='-v' in os.environ.get('DRAPE_FLAGS', ''))
            np.savez(raw, rest=G.rest, poses=np.stack([G.posed[k] for k in BD.POSES]))
        G.save()
        print(nm, 'done in', round(time.time() - t), 's', flush=True)
