"""The body the clothes are fitted on.

Builds an average adult male from MakeHuman's CC0 base mesh and targets,
collapses its rig to the few bones a webcam can track, and poses it.
Units are centimetres; +x is the wearer's left, +y up, +z forward.
"""
import json, os, sys
import numpy as np

MH = os.environ.get('MAKEHUMAN', '/home/user/makehumancommunity/makehuman') + '/makehuman/data'

BONES = ['pelvis', 'spine1', 'spine2', 'chest', 'neck', 'head',
         'claL', 'uaL', 'faL', 'haL', 'claR', 'uaR', 'faR', 'haR', 'legL', 'legR']
BI = {b: i for i, b in enumerate(BONES)}


def collapse(name):
    s = 'L' if name.endswith('.L') else 'R' if name.endswith('.R') else ''
    n = name.split('.')[0]
    if n.startswith('spine05') or n == 'root' or n == 'pelvis': return 'pelvis'
    if n == 'spine04': return 'spine1'
    if n == 'spine03': return 'spine2'
    if n in ('spine02', 'spine01', 'breast'): return 'chest'
    if n.startswith('neck'): return 'neck'
    if n in ('clavicle', 'shoulder01'): return 'cla' + s
    if n.startswith('upperarm'): return 'ua' + s
    if n.startswith('lowerarm'): return 'fa' + s
    if n.startswith(('wrist', 'finger', 'metacarpal')): return 'ha' + s
    if n.startswith(('upperleg', 'lowerleg', 'foot', 'toe')): return 'leg' + s
    return 'head'


def load_base():
    v, faces, grp = [], [], ''
    keep = False
    for line in open(MH + '/3dobjs/base.obj'):
        if line.startswith('v '):
            v.append([float(x) for x in line.split()[1:4]])
        elif line.startswith('g '):
            grp = line.split()[1]
        elif line.startswith('f ') and grp == 'body':
            faces.append([int(p.split('/')[0]) - 1 for p in line.split()[1:]])
    return np.array(v), faces


def target(name, n):
    d = np.zeros((n, 3))
    for line in open(f'{MH}/targets/{name}.target'):
        if line.startswith('#') or not line.strip(): continue
        i, x, y, z = line.split()
        d[int(i)] = float(x), float(y), float(z)
    return d


def build():
    v, quads = load_base()
    n = len(v)
    m = 'macrodetails/'
    for t, w in [(m + 'caucasian-male-young', .34), (m + 'african-male-young', .33), (m + 'asian-male-young', .33),
                 (m + 'universal-male-young-averagemuscle-averageweight', .75),
                 (m + 'universal-male-young-maxmuscle-averageweight', .25),
                 (m + 'proportions/male-young-averagemuscle-averageweight-idealproportions', .6),
                 (m + 'height/male-young-averagemuscle-averageweight-maxheight', .12)]:
        v = v + w * target(t, n)
    v = v * 10.0  # decimetres to centimetres
    rig = json.load(open(MH + '/rigs/default.mhskel'))
    J = {k: v[idx].mean(0) for k, idx in rig['joints'].items()}
    head = lambda b: J[rig['bones'][b]['head']]
    tail = lambda b: J[rig['bones'][b]['tail']]
    W = np.zeros((n, len(BONES)))
    for b, lst in json.load(open(MH + '/rigs/default_weights.mhw'))['weights'].items():
        k = BI[collapse(b)]
        for i, w in lst: W[i, k] += w
    used = np.unique(np.concatenate([np.array(q) for q in quads]))
    remap = -np.ones(n, int); remap[used] = np.arange(len(used))
    tris = []
    for q in quads:
        q = [remap[i] for i in q]
        tris.append([q[0], q[1], q[2]])
        if len(q) == 4: tris.append([q[0], q[2], q[3]])
    V = v[used]; W = W[used]
    W /= np.maximum(W.sum(1, keepdims=True), 1e-9)
    # Bring the floor to zero.
    floor = V[:, 1].min(); V[:, 1] -= floor
    joints = {
        'pelvis': head('upperleg01.L') * .5 + head('upperleg01.R') * .5,
        'hipL': head('upperleg01.L'), 'hipR': head('upperleg01.R'),
        'spine1': head('spine04'), 'spine2': head('spine03'), 'chest': head('spine02'),
        'neck': head('neck01'), 'head': head('head'),
        'claL': head('clavicle.L'), 'claR': head('clavicle.R'),
        'shL': head('upperarm01.L'), 'shR': head('upperarm01.R'),
        'elL': head('lowerarm01.L'), 'elR': head('lowerarm01.R'),
        'wrL': head('wrist.L'), 'wrR': head('wrist.R'),
    }
    for k in joints:
        joints[k] = joints[k].copy(); joints[k][1] -= floor
    return V, np.array(tris), W, joints


def rot_between(a, b):
    a = a / np.linalg.norm(a); b = b / np.linalg.norm(b)
    c = np.cross(a, b); d = a @ b
    if d < -0.9999: raise ValueError('opposite')
    K = np.array([[0, -c[2], c[1]], [c[2], 0, -c[0]], [-c[1], c[0], 0]])
    return np.eye(3) + K + K @ K / (1 + d)


def axis_rot(ax, ang):
    ax = np.array(ax, float); ax /= np.linalg.norm(ax)
    K = np.array([[0, -ax[2], ax[1]], [ax[2], 0, -ax[0]], [-ax[1], ax[0], 0]])
    return np.eye(3) + np.sin(ang) * K + (1 - np.cos(ang)) * K @ K


def pose(J, upL=None, foL=None, upR=None, foR=None, twist=0.0, bend=0.0):
    """Bone transforms (4x4, rest to posed) for arm directions given in chest space.

    Directions are unit-ish vectors for the wearer's left arm; the right arm
    takes them mirrored. None keeps the rest direction.
    """
    M = {b: np.eye(4) for b in BONES}

    def about(R, p, q=None):
        A = np.eye(4); A[:3, :3] = R; A[:3, 3] = (p if q is None else q) - R @ p
        return A
    ch = about(axis_rot([1, 0, 0], bend) @ axis_rot([0, 1, 0], twist), J['spine1'])
    for i, (b, t) in enumerate([('spine1', .33), ('spine2', .66), ('chest', 1), ('neck', 1), ('head', 1)]):
        M[b] = about(axis_rot([1, 0, 0], bend * t) @ axis_rot([0, 1, 0], twist * t), J['spine1'])
    for s, up, fo in (('L', upL, foL), ('R', upR, foR)):
        sh, el, wr = J['sh' + s], J['el' + s], J['wr' + s]
        r1, r2 = el - sh, wr - el
        up = r1 if up is None else np.array(up, float)
        # The collarbone lifts as the arm rises past level.
        lift = np.clip((up / np.linalg.norm(up))[1] - (r1 / np.linalg.norm(r1))[1], -.4, 1.6) * .28
        fw = np.clip((up / np.linalg.norm(up))[2], -.3, 1) * .22
        sgn = 1 if s == 'L' else -1
        Rc = axis_rot([0, 0, 1], sgn * lift) @ axis_rot([0, 1, 0], -sgn * fw)
        C = ch @ about(Rc, J['cla' + s])
        M['cla' + s] = C
        Ru = rot_between(r1, up)
        shp = (C @ np.append(sh, 1))[:3]
        U = np.eye(4); U[:3, :3] = ch[:3, :3] @ Ru; U[:3, 3] = shp - U[:3, :3] @ sh
        M['ua' + s] = U
        fo = Ru @ r2 if fo is None else np.array(fo, float)
        Rf = rot_between(Ru @ r2, fo) @ Ru
        elp = (U @ np.append(el, 1))[:3]
        Fm = np.eye(4); Fm[:3, :3] = ch[:3, :3] @ Rf; Fm[:3, 3] = elp - Fm[:3, :3] @ el
        M['fa' + s] = Fm; M['ha' + s] = Fm
    return np.stack([M[b] for b in BONES])


def skin(V, W, M):
    B = np.einsum('vb,bij->vij', W, M)
    return np.einsum('vij,vj->vi', B[:, :3, :3], V) + B[:, :3, 3]


def unskin(V, W, M):
    B = np.einsum('vb,bij->vij', W, M)
    return np.linalg.solve(B[:, :3, :3], (V - B[:, :3, 3])[..., None])[..., 0]


def normals(V, F):
    n = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]])
    N = np.zeros_like(V)
    for k in range(3): np.add.at(N, F[:, k], n)
    return N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-12)


def subdivide(V, F, W, it=1):
    for _ in range(it):
        E = np.sort(np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]]), axis=1)
        U, inv = np.unique(E, axis=0, return_inverse=True); inv = inv.reshape(-1)
        n, m = len(V), len(F)
        V2 = np.concatenate([V, V[U].mean(1)]); W = np.concatenate([W, W[U].mean(1)])
        a, b, c = n + inv[:m], n + inv[m:2 * m], n + inv[2 * m:]
        F = np.concatenate([np.c_[F[:, 0], a, c], np.c_[a, F[:, 1], b], np.c_[c, b, F[:, 2]], np.c_[a, b, c]])
        V = V2
    return V, F, W


# The arm poses the cloth is draped in, for the wearer's left arm.
# Each entry: upper-arm direction, forearm direction.
POSES = {
    'down': ([.17, -1, -.02], [.10, -1, .16]),
    'side': ([1, -.06, 0], [1, -.02, .06]),
    'up': ([.45, 1, .05], [.12, 1, .10]),
    'front': ([.22, -.12, 1], [.05, -.02, 1]),
    'bend': ([.20, -1, .02], [-.10, .10, 1]),
}

if __name__ == '__main__':
    V, F, W, J = build()
    print(len(V), len(F), 'height', V[:, 1].max())
    for k, p in J.items(): print(k, p.round(1))
