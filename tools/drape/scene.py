"""The lookbook picture: three mannequins, dressed, in one studio set.

    python scene.py <texture dir> <out.png> <samples> [scale]
"""
import json, sys
import numpy as np, bpy
import body as BD, drape as DR
from shoot import load, posed, garment_object, cloth_material, plain, area, engine, camera

tex, out, spp = sys.argv[1], sys.argv[2], int(sys.argv[3])
k = float(sys.argv[4]) if len(sys.argv) > 4 else 1
CAST = [
    ('rugby-navy-green', -.86, .10, 24, {'bend': .55, 'down': .45}),
    ('stone-harrington', 0, -.22, -6, {'down': .85, 'rest': .15}),
    ('cricket-cable', .88, .10, -28, {'down': .5, 'rest': .5}),
]
plist = {p['id']: p for p in json.load(open(f'{tex}/list.json'))}
J = DR.Body().J
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = engine(int(2200 * k), int(1100 * k), spp, transparent=False, world=.2)
sc.render.threads = 1
form = plain('form', (.42, .39, .35), .5, .1); trousers = plain('trousers', (.028, .034, .042), .9, .3)
bm, ba = load('body')
F = ba['t'].reshape(-1, 3).astype(int); N = ba['n'].reshape(-1, 3) / 127.
for pid, x, y, yaw, mix in CAST:
    p = plist[pid]; meta, a = load(p['file'])
    X = posed(meta, a, J, mix)
    g = garment_object(meta, a, X, cloth_material(p, tex), pid)
    b = dict(ba); b['rest'] = ba['rest'] - N * (a['cover'][:, None] / 100.)
    leg = (ba['W'][:, bm['bones'].index('pelvis')] > .5) & (ba['rest'][:, 1] < 102)
    b['rest'] = b['rest'] + N * (leg * .9 * np.clip(1 - a['cover'] / 24., 0, 1))[:, None]
    V = posed(bm, b, J, mix)
    me = bpy.data.meshes.new('b'); me.from_pydata((V[:, [0, 2, 1]] * [1, -1, 1] * .01).tolist(), [], F.tolist()); me.update()
    me.polygons.foreach_set('use_smooth', [True] * len(F)); me.materials.append(form); me.materials.append(trousers)
    me.polygons.foreach_set('material_index', leg[F].all(1).astype(np.int32))
    o = bpy.data.objects.new('b', me); bpy.context.collection.objects.link(o)
    m = o.modifiers.new('s', 'SUBSURF'); m.levels = 0; m.render_levels = 1
    for q in (g, o): q.location = (x, y, 0); q.rotation_euler = (0, 0, np.radians(yaw))
# A painted sweep, curving from floor to wall.
bg = plain('bg', (.13, .20, .27), .95)
n = 40; P = []
for i in range(n + 1):
    t = i / n
    if t < .3: P.append((-5 + t / .3 * 6.2, 0))
    elif t < .6: q = (t - .3) / .3 * np.pi / 2; P.append((1.2 + np.sin(q) * 1.2, 1.2 - np.cos(q) * 1.2))
    else: P.append((2.4, 1.2 + (t - .6) / .4 * 5))
V = [(x, y, z) for y, z in P for x in (-9, 9)]
me = bpy.data.meshes.new('sweep'); me.from_pydata(V, [], [(2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2) for i in range(n)]); me.polygons.foreach_set('use_smooth', [True] * n); me.materials.append(bg)
bpy.context.collection.objects.link(bpy.data.objects.new('sweep', me))
area((-3.4, -2.6, 3.4), (0, 0, 1.2), 1.2, 150, (1, .955, .89)); area((3.6, -3.2, 1.6), (0, 0, 1.2), 2.2, 22, (.88, .94, 1)); area((2.4, 1.7, 3.2), (0, 0, 1.3), 1., 60)
camera((0, -6.2, 1.42), (0, 0, 1.385), lens=85)
sc.render.filepath = out; bpy.ops.render.render(write_still=True)
