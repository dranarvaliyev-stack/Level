"""Photograph the garments with Cycles, for the shop's product pictures.

    python shoot.py <texture dir> <out dir> <view,view> product-id ...

Reads the same packed files the website uses, so what you see is what you wear.
"""
import base64, json, os, re, sys
import numpy as np, bpy
from mathutils import Vector
import body as BD, drape as DR

DATA = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'js', 'data')
TY = {'i16': np.int16, 'u16': np.uint16, 'u8': np.uint8, 'i8': np.int8, 'f32': np.float32}
VIEWS = {'front': 12, 'turn': 52, 'back': 192, 'side': 88}


def load(name):
    s = open(f'{DATA}/{name}.js').read()
    i = s.index('{meta:') + 6; j = s.index(',data:"')
    meta = json.loads(s[i:j]); buf = base64.b64decode(s[j + 7:s.rindex('"')])
    a = {k: np.frombuffer(buf, TY[t], n, o) for k, (t, o, n) in meta['arrays'].items()}
    n = meta['points']
    a['rest'] = a['p'].reshape(n, 3) / meta['pos'] + [0, 100, 0]
    a['W'] = np.zeros((n, len(meta['bones'])))
    np.add.at(a['W'], (np.repeat(np.arange(n), 4), a['bi']), a['bw'] / 255.)
    if 'd' in a: a['d'] = a['d'].reshape(-1, n, 3) / meta['del_']
    return meta, a


def bones(M):
    from export import GB
    return np.stack([M[BD.BI[b]] for b in GB])


def posed(meta, a, J, mix):
    """mix: {pose: weight}; the arms are placed by blending the same way."""
    u = sum(np.array(DR.unit(DR.A_POSE[0] if k == 'rest' else BD.POSES[k][0])) * w for k, w in mix.items())
    f = sum(np.array(DR.unit(DR.A_POSE[1] if k == 'rest' else BD.POSES[k][1])) * w for k, w in mix.items())
    m = lambda v: [-v[0], v[1], v[2]]
    M = bones(BD.pose(J, u, f, m(u), m(f)))
    X = a['rest'].copy()
    if 'd' in a:
        for k, w in mix.items():
            if k != 'rest': X += a['d'][meta['poses'].index(k)] * w
    return BD.skin(X, a['W'], M)


def garment_object(meta, a, X, mat, name='g', thick=1.):
    src, off, sg = a['src'].astype(int), a['off'], a['sg']
    T = a['t'].reshape(-1, 3).astype(int)
    first = sg[T].min(1) > 0
    main = first & (off[T] == 0).all(1)
    # Smooth normals of the cloth itself, to give the folded edges their depth.
    N = BD.normals(X, src[T[main]])
    P = X[src] + N[src] * (off[:, None] / 200. * thick)
    key = src * 1000 + (off.astype(int) + 200) * 2 + (sg < 0)
    u, idx, inv = np.unique(key, return_index=True, return_inverse=True)
    V = P[idx]; F = inv.reshape(-1)[T]
    ok = (F[:, 0] != F[:, 1]) & (F[:, 1] != F[:, 2]) & (F[:, 0] != F[:, 2]); F = F[ok]; T = T[ok]
    me = bpy.data.meshes.new(name)
    me.from_pydata((V[:, [0, 2, 1]] * [1, -1, 1] * .01).tolist(), [], F.tolist()); me.update()
    me.polygons.foreach_set('use_smooth', [True] * len(F))
    uv = me.uv_layers.new(name='uv'); q = a['uv'].reshape(-1, 2) / 65535.
    uv.data.foreach_set('uv', np.c_[q[T.ravel(), 0], 1 - q[T.ravel(), 1]].ravel())
    o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o); me.materials.append(mat)
    m = o.modifiers.new('s', 'SUBSURF'); m.levels = 0; m.render_levels = 1; m.uv_smooth = 'NONE'
    return o


def cloth_material(p, tex, relief=1.):
    m = bpy.data.materials.new(p['id']); m.use_nodes = True
    nt = m.node_tree; b = nt.nodes['Principled BSDF']
    c = nt.nodes.new('ShaderNodeTexImage'); c.image = bpy.data.images.load(f"{tex}/{p['id']}.color.jpg")
    h = nt.nodes.new('ShaderNodeTexImage'); h.image = bpy.data.images.load(f"{tex}/{p['id']}.height.png"); h.image.colorspace_settings.name = 'Non-Color'
    bp = nt.nodes.new('ShaderNodeBump'); bp.inputs['Distance'].default_value = .0036; bp.inputs['Strength'].default_value = .9 * relief
    nt.links.new(c.outputs[0], b.inputs['Base Color']); nt.links.new(h.outputs[0], bp.inputs['Height']); nt.links.new(bp.outputs[0], b.inputs['Normal'])
    b.inputs['Roughness'].default_value = p['rough']
    lum = sum(int(p['color'][i:i + 2], 16) for i in (1, 3, 5)) / 765
    b.inputs['Sheen Weight'].default_value = min(.5, p['sheen'] * .35 + .12 * (1 - lum))
    b.inputs['Sheen Roughness'].default_value = .45
    b.inputs['Specular IOR Level'].default_value = .22 if p['rough'] > .8 else .5
    return m


def plain(name, col, rough=.6, sheen=0.):
    m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*col, 1); b.inputs['Roughness'].default_value = rough; b.inputs['Sheen Weight'].default_value = sheen
    return m


def area(loc, target, size, energy, col=(1, 1, 1), size_y=None):
    l = bpy.data.objects.new('l', bpy.data.lights.new('l', 'AREA')); l.data.energy = energy; l.data.size = size; l.data.color = col
    if size_y: l.data.shape = 'RECTANGLE'; l.data.size_y = size_y
    l.location = loc; l.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    bpy.context.collection.objects.link(l); return l


def engine(w, h, spp, transparent=True, world=.26):
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = spp; sc.cycles.use_denoising = True
    sc.cycles.max_bounces = 4; sc.cycles.use_adaptive_sampling = True; sc.cycles.adaptive_threshold = .06
    sc.render.resolution_x, sc.render.resolution_y = w, h; sc.render.film_transparent = transparent
    sc.view_settings.view_transform = 'Standard'; sc.render.image_settings.file_format = 'PNG'
    sc.render.image_settings.color_mode = 'RGBA' if transparent else 'RGB'
    sc.render.threads_mode = 'FIXED'; sc.render.threads = int(os.environ.get('THREADS', '2'))
    wd = bpy.data.worlds.new('w'); sc.world = wd; wd.use_nodes = True
    wd.node_tree.nodes['Background'].inputs[0].default_value = (.95, .97, 1, 1); wd.node_tree.nodes['Background'].inputs[1].default_value = world
    return sc


def camera(loc, target, lens=None, ortho=None):
    c = bpy.data.objects.new('c', bpy.data.cameras.new('c')); c.location = loc
    c.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    if ortho: c.data.type = 'ORTHO'; c.data.ortho_scale = ortho
    if lens: c.data.lens = lens
    bpy.context.collection.objects.link(c); bpy.context.scene.camera = c; return c


if __name__ == '__main__':
    from PIL import Image
    tex, out, views, ids = sys.argv[1], sys.argv[2], sys.argv[3].split(','), sys.argv[4:]
    os.makedirs(out, exist_ok=True)
    plist = {p['id']: p for p in json.load(open(f'{tex}/list.json'))}
    J = DR.Body().J
    SIZE = 720
    for pid in ids:
        todo = [v for v in views if not os.path.exists(f'{out}/{pid}-{v}.webp')]
        if not todo: continue
        p = plist[pid]; meta, a = load(p['file'])
        bpy.ops.wm.read_factory_settings(use_empty=True)
        sc = engine(SIZE, SIZE, 20)
        X = posed(meta, a, J, {'down': .8, 'rest': .2})
        o = garment_object(meta, a, X, cloth_material(p, tex))
        zc = (X[:, 1].min() + X[:, 1].max()) / 200
        o.location = (0, 0, -zc)
        area((-2.3, -1.15, 1.35), (0, 0, 0), 1.0, 78, (1, .975, .94)); area((1.6, -2.6, .5), (0, 0, 0), 1.8, 17, (.93, .96, 1)); area((1.6, 1.7, 1.2), (0, 0, .15), .9, 34)
        camera((0, -4.2, .12), (0, 0, 0), lens=168)
        for v in todo:
            o.rotation_euler = (0, 0, np.radians(-VIEWS[v] if v != 'back' else VIEWS[v]))
            tmp = f'{out}/{pid}-{v}.png'; sc.render.filepath = tmp
            bpy.ops.render.render(write_still=True)
            Image.open(tmp).save(f'{out}/{pid}-{v}.webp', quality=84, method=6); os.remove(tmp)
        print('shot', pid, flush=True)
