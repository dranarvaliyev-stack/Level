"""Pack the draped garments and the display body into js/data/*.js.

    python export.py body tee polo ...     (no arguments: everything)
"""
import base64, json, os, sys
import numpy as np
from scipy.spatial import cKDTree
import body as BD, drape as DR

DST = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'js', 'data')
GB = ['pelvis', 'spine1', 'spine2', 'chest', 'claL', 'uaL', 'faL', 'claR', 'uaR', 'faR', 'neck', 'head', 'haL', 'haR']
POS = 200.0     # stored units per cm, positions (y stored minus 100 cm)
DEL = 400.0     # stored units per cm, pose offsets


def pack(name, meta, arrays):
    os.makedirs(DST, exist_ok=True)
    buf, lay = b'', {}
    for k, a in arrays.items():
        while len(buf) % 4: buf += b'\0'
        t = {'int16': 'i16', 'uint16': 'u16', 'uint8': 'u8', 'int8': 'i8', 'float32': 'f32'}[a.dtype.name]
        lay[k] = [t, len(buf), int(a.size)]
        buf += np.ascontiguousarray(a).tobytes()
    meta['arrays'] = lay
    s = '(window.Level=window.Level||{}).drape=Level.drape||{};\nLevel.drape[%s]={meta:%s,data:"%s"};\n' % (
        json.dumps(name), json.dumps(meta, separators=(',', ':')), base64.b64encode(buf).decode())
    open(f'{DST}/{name}.js', 'w').write(s)
    print(name, 'packed', len(s) // 1024, 'KB', flush=True)


def top4(W):
    k = np.argsort(-W, axis=1)[:, :4]
    w = np.take_along_axis(W, k, 1); w = w / w.sum(1, keepdims=True)
    q = np.round(w * 255).astype(int); q[:, 0] += 255 - q.sum(1)
    full = np.zeros_like(W); np.put_along_axis(full, k, q / 255.0, 1)
    return k.astype(np.uint8), q.astype(np.uint8), full


def to_gb(W16):
    return np.stack([W16[:, BD.BI[b]] + (W16[:, BD.BI['legL']] + W16[:, BD.BI['legR']] if b == 'pelvis' else 0) for b in GB], 1)


def bones_gb(M):
    return np.stack([M[BD.BI[b]] for b in GB])


def fib(n):
    i = np.arange(n) + .5; ph = np.arccos(1 - 2 * i / n); th = np.pi * (1 + 5 ** .5) * i
    return np.c_[np.cos(th) * np.sin(ph), np.cos(ph), np.sin(th) * np.sin(ph)]


def occlusion(P, N, V, F, rays=40, reach=14.):
    from mathutils.bvhtree import BVHTree
    from mathutils import Vector
    t = BVHTree.FromPolygons(V.tolist(), F.tolist(), epsilon=0)
    D = fib(rays * 2); out = np.zeros(len(P))
    for i in range(len(P)):
        n = N[i]; o = Vector(P[i] + n * .35); s = w = 0.
        for d in D:
            c = d @ n
            if c <= .05: continue
            w += c
            h = t.ray_cast(o, Vector(d), reach)
            if h[0] is not None: s += c * (1 - .6 * h[3] / reach)
        out[i] = 1 - s / w
    return out


def garment(name, B, BO):
    z = np.load(f'{DR.OUT}/{name}.npz', allow_pickle=True)
    n = len(z['rest']); names = [str(s) for s in z['names']]
    has_fall = 'frest' in z
    U = np.concatenate([z['rest'], z['frest']]) if has_fall else z['rest']
    Wg = to_gb(np.concatenate([z['W'], z['fW']]) if has_fall else z['W'])
    idx, wq, Wf = top4(Wg)
    # Pose offsets, measured before skinning so they add to the rest shape.
    poses = []
    for k, nm in enumerate(z['pose_names']):
        X = np.concatenate([z['poses'][k], z['fposes'][k]]) if has_fall else z['poses'][k]
        poses.append(BD.unskin(X, Wf, bones_gb(DR.pose_of(B.J, str(nm)))) - U)
    poses = np.stack(poses); poses = np.clip(poses, -30, 30)

    src, uv, pan, T = z['r2s'].copy(), z['uv'].copy(), z['panel'].copy(), z['T'].copy()
    if has_fall:
        k = len(src); names.append('fall')
        src = np.r_[src, n + np.arange(len(z['frest']))]; uv = np.r_[uv, z['fuv']]
        pan = np.r_[pan, np.full(len(z['fuv']), len(names) - 1)]; T = np.r_[T, z['fT'] + k]

    # Lay the pieces out on one cloth. Both sleeves are cut from the same piece.
    box = {}
    for i, nm in enumerate(names):
        q = uv[pan == i]; box[nm] = [*q.min(0), *q.max(0)]
    G = 1.0
    fw = box['front'][2] - box['front'][0]; bw = box['back'][2] - box['back'][0]
    fh = max(box['front'][3] - box['front'][1], box['back'][3] - box['back'][1])
    at = {'front': (G, G), 'back': (2 * G + fw, G)}
    sw = box['sleeveL'][2] - box['sleeveL'][0]; sh = box['sleeveL'][3] - box['sleeveL'][1]
    at['sleeveL'] = at['sleeveR'] = (G, 2 * G + fh)
    x = 2 * G + sw; y = 2 * G + fh; wid = max(3 * G + fw + bw, 3 * G + sw + max(box[k][2] - box[k][0] for k in ('band', 'fall') if k in box))
    for k in ('band', 'fall'):
        if k in box: at[k] = (x, y); y += box[k][3] - box[k][1] + G
    hei = max(3 * G + fh + sh, y)
    at_uv = np.zeros_like(uv)
    for i, nm in enumerate(names):
        m = pan == i; b = box[nm]
        at_uv[m, 0] = at[nm][0] + uv[m, 0] - b[0]; at_uv[m, 1] = at[nm][1] + b[3] - uv[m, 1]
    panels = {nm: {'x': round(at[nm][0] - box[nm][0], 3), 'y': round(at[nm][1] + box[nm][3], 3), 'box': [round(float(v), 2) for v in box[nm]]} for nm in names}
    # Outlines, for topstitching that follows the cut edges.
    import pattern as PT
    g = DR.Garment.__new__(DR.Garment); g.name, g.sp, g.B = name, DR.SPECS[name], B
    g.place = lambda: None; g.sew()
    for nm in ('front', 'back', 'sleeveL'):
        p = g.P[nm]
        panels[nm]['segs'] = {s: np.round(p.P[ix], 2).tolist() for s, ix in p.idx.items()}

    # Turned edges: every raw edge is folded in, so cloth has thickness.
    S = src[T]
    cnt = {}
    for t, s in zip(T, S):
        for a, b in ((0, 1), (1, 2), (2, 0)): cnt.setdefault((min(s[a], s[b]), max(s[a], s[b])), []).append((t[a], t[b], t[3 - a - b]))
    adj = {}
    for (a, b) in cnt: adj.setdefault(a, set()).add(b); adj.setdefault(b, set()).add(a)
    edge = {s for (a, b), l in cnt.items() if len(l) == 1 for s in (a, b)}
    th = {'tee': .16, 'long': .16, 'polo': .2, 'shirt': .13, 'rugby': .28, 'sweater': .42, 'quarterzip': .36, 'jacket': .4, 'bomber': .45}[name]
    off = np.zeros(len(src)); sg = np.ones(len(src))
    ext_src, ext_uv, ext_pan, ext_off, ext_sg, ext_T, made = [], [], [], [], [], [], {}
    base = len(src)

    def add(s, r, o, g_):
        ext_src.append(s); ext_uv.append(at_uv[r]); ext_pan.append(pan[r]); ext_off.append(o); ext_sg.append(g_)
        return base + len(ext_src) - 1

    def rim(r):
        s = src[r]
        if (s, pan[r]) in made: return made[s, pan[r]]
        inn = [q for q in adj[s] if q not in edge] or list(adj[s])
        far = {q for p in inn for q in adj[p] if q not in edge and q not in inn} or set(inn)
        far = min(far, key=lambda q: -np.linalg.norm(U[q] - U[s]) + 1.5 * abs(np.linalg.norm(U[q] - U[s]) - 1.8) * 2)
        made[s, pan[r]] = (add(s, r, 0., 1.), add(s, r, -th, -1.), add(far, r, -min(.62, th * 1.5 + .22), -1.))
        return made[s, pan[r]]
    for l in cnt.values():
        if len(l) != 1: continue
        a, b, _ = l[0]
        A, C = rim(a), rim(b)
        # Outer face runs a→b; the fold continues round the edge to the inside.
        ext_T += [[b, a, A[1]], [b, A[1], C[1]], [C[1], A[1], A[2]], [C[1], A[2], C[2]]]
    src = np.r_[src, ext_src].astype(int); at_uv = np.r_[at_uv, np.array(ext_uv)]; off = np.r_[off, ext_off]; sg = np.r_[sg, ext_sg]; pan = np.r_[pan, ext_pan]
    T = np.r_[T, np.array(ext_T, int)]

    # How far each point hangs off the body decides how freely it swings.
    P, N = B.posed(DR.pose_of(B.J, 'rest'))
    d, k = cKDTree(P).query(U); loose = np.clip((np.einsum('ij,ij->i', U - P[k], N[k]) - .6) / 5, 0, 1)
    drop = np.clip((130 - U[:, 1]) / 45, 0, 1)
    loose = np.clip(loose * .7 + drop * .35, 0, 1)
    nb = np.zeros_like(loose); c = np.zeros_like(loose)
    for _ in range(6):
        nb[:] = 0; c[:] = 0
        for a, b in ((0, 1), (1, 2), (2, 0)):
            np.add.at(nb, S[:, a], loose[S[:, b]]); np.add.at(c, S[:, a], 1); np.add.at(nb, S[:, b], loose[S[:, a]]); np.add.at(c, S[:, b], 1)
        loose = .5 * loose + .5 * nb / np.maximum(c, 1)

    # Soft shadow in every pose.
    ao = []
    Fg = S
    for nm in ['rest'] + [str(s) for s in z['pose_names']]:
        M = bones_gb(DR.pose_of(B.J, nm))
        X = BD.skin(U + (0 if nm == 'rest' else poses[[str(s) for s in z['pose_names']].index(nm)]), Wf, M)
        Pb = BD.skin(BO['V'] - BO['N'] * .8, BO['W'], M)
        a = occlusion(X, BD.normals(X, Fg), np.r_[X, Pb], np.r_[Fg, BO['F'] + len(X)])
        q = np.zeros_like(a); c = np.zeros_like(a)
        for u, v in ((0, 1), (1, 2), (2, 0)):
            np.add.at(q, S[:, u], a[S[:, v]]); np.add.at(c, S[:, u], 1); np.add.at(q, S[:, v], a[S[:, u]]); np.add.at(c, S[:, v], 1)
        ao.append(.5 * a + .5 * q / np.maximum(c, 1))
    ao = np.stack(ao)

    # Which parts of the body the garment hides.
    dd, k = cKDTree(U).query(BO['V']); Ng = BD.normals(U, Fg)
    cover = ((np.einsum('ij,ij->i', U[k] - BO['V'], BO['N']) > -.4) & (dd < 7))
    e = np.array(sorted(q for q in edge if q < len(z['rest']))); de, _ = cKDTree(U[e]).query(BO['V'])
    # Millimetres/10 to pull the hidden skin in, fading out toward every opening.
    t = np.clip((de - .8) / 11, 0, 1); cover = cover * 80 * t * t * (3 - 2 * t)
    Q = U.copy(); Q[:, 1] -= 100
    pack(name, dict(verts=len(src), points=len(U), bones=GB, poses=[str(s) for s in z['pose_names']], pos=POS, del_=DEL, size=[round(wid, 2), round(hei, 2)],
                    panels=panels, names=names, hps=round(float(z['hps']), 2), thick=th, spec={k: v for k, v in DR.SPECS[name].items() if k not in ('bend', 'thick')}),
         dict(p=np.round(Q * POS).astype(np.int16), bi=idx, bw=wq, d=np.round(poses * DEL).astype(np.int16), ao=np.round(np.clip(ao, 0, 1) * 255).astype(np.uint8),
              loose=np.round(loose * 255).astype(np.uint8), src=src.astype(np.uint16), off=np.round(off * 200).astype(np.int8), sg=sg.astype(np.int8),
              pan=pan.astype(np.uint8), uv=np.round(at_uv / [wid, hei] * 65535).astype(np.uint16), t=T.astype(np.uint16), cover=np.round(cover).astype(np.uint8)))


def display_body(B):
    """A closed, faceless shop mannequin made from the fitting body."""
    import bpy
    cache = f'{DR.OUT}/body.npz'
    if os.path.exists(cache) and 'body' not in sys.argv: return dict(np.load(cache))
    bpy.ops.wm.read_factory_settings(use_empty=True)
    keep = B.V[:, 1] > 36
    F = B.F[keep[B.F].all(1)]
    me = bpy.data.meshes.new('b'); me.from_pydata(B.V.tolist(), [], B.F.tolist()); me.update()
    o = bpy.data.objects.new('b', me); bpy.context.collection.objects.link(o); bpy.context.view_layer.objects.active = o; o.select_set(True)
    m = o.modifiers.new('r', 'REMESH'); m.mode = 'VOXEL'; m.voxel_size = .62; m.use_smooth_shade = True
    bpy.ops.object.modifier_apply(modifier='r')
    V = np.array([v.co for v in o.data.vertices]); quads = np.array([list(p.vertices)[:4] for p in o.data.polygons if len(p.vertices) == 4])
    F = np.r_[quads[:, [0, 1, 2]], quads[:, [0, 2, 3]]]
    # Biggest connected shell only (drops the eye and mouth pockets).
    from scipy.sparse import coo_matrix; from scipy.sparse.csgraph import connected_components
    _, lab = connected_components(coo_matrix((np.ones(len(F)), (F[:, 0], F[:, 1])), (len(V), len(V))) + coo_matrix((np.ones(len(F)), (F[:, 1], F[:, 2])), (len(V), len(V))), directed=False)
    big = np.bincount(lab).argmax(); keep = lab == big
    keep &= V[:, 1] > 36
    F = F[keep[F].all(1)]; u, inv = np.unique(F, return_inverse=True); V = V[u]; F = inv.reshape(-1, 3)
    L = DR.neighbours(len(V), F)
    head = np.clip((V[:, 1] - B.J['head'][1] + 2) / 5, 0, 1) * (np.abs(V[:, 0]) < 14)
    chin = V[:, 1] > 150
    for it in range(260):
        k = (head * .5)[:, None] if it % 2 == 0 else (-head * .47)[:, None]
        V = V + k * (L @ V - V)
    # Features off: a further plain smooth across the face, then a light one everywhere.
    for it in range(60): V = V + (head * .45)[:, None] * (L @ V - V)
    for it in range(6): V = V + (.5 if it % 2 == 0 else -.52) * (L @ V - V)
    import fast_simplification
    V, F = fast_simplification.simplify(V.astype(np.float32), F.astype(np.int32), target_count=17000)
    V = V.astype(float); F = F.astype(int)
    N = BD.normals(V, F)
    d, k = cKDTree(B.V).query(V, k=6); w = 1 / (d + .2); w /= w.sum(1, keepdims=True)
    W = to_gb((B.W[k] * w[..., None]).sum(1))
    if (N * (V - V.mean(0))).sum() < 0: F = F[:, [0, 2, 1]]; N = -N
    idx, wq, Wf = top4(W)
    out = dict(V=V, F=F, N=N, W=Wf, idx=idx, wq=wq)
    np.savez(cache, **out)
    Q = V.copy(); Q[:, 1] -= 100
    pack('body', dict(points=len(V), bones=GB, pos=POS, joints={k: np.round(v, 3).tolist() for k, v in B.J.items()},
                      dirs={k: [np.round(np.array(a) / np.linalg.norm(a), 4).tolist() for a in v] for k, v in {'rest': DR.A_POSE, **BD.POSES}.items()}),
         dict(p=np.round(Q * POS).astype(np.int16), n=np.round(N * 127).astype(np.int8), bi=idx, bw=wq, t=F.astype(np.uint16)))
    return out


if __name__ == '__main__':
    B = DR.Body()
    BO = display_body(B)
    for nm in [a for a in sys.argv[1:] if a != 'body'] or ([] if 'body' in sys.argv else list(DR.SPECS)): garment(nm, B, BO)
