"""Photograph the hats and glasses.   python extras.py <parts.json> <out dir> <id> ..."""
import json, os, sys
import numpy as np, bpy
from PIL import Image
from shoot import engine, area, camera

parts, out, ids = json.load(open(sys.argv[1])), sys.argv[2], sys.argv[3:]
for pid in ids or parts:
    if os.path.exists(f'{out}/{pid}-front.webp') and not ids: continue
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = engine(720, 720, 64, world=.3)
    root = bpy.data.objects.new('r', None); bpy.context.collection.objects.link(root)
    pts = []
    for i, q in enumerate(parts[pid]['parts']):
        P = np.array(q['pos']).reshape(-1, 3); F = np.array(q['idx']).reshape(-1, 3); C = np.array(q['col']).reshape(-1, 3); m = q['mat']
        pts.append(P)
        me = bpy.data.meshes.new('m'); me.from_pydata((P[:, [0, 2, 1]] * [1, -1, 1] * .01).tolist(), [], F.tolist()); me.update()
        me.polygons.foreach_set('use_smooth', [True] * len(F))
        at = me.color_attributes.new('c', 'FLOAT_COLOR', 'POINT'); at.data.foreach_set('color', np.c_[C, np.ones(len(C))].ravel())
        mt = bpy.data.materials.new('m'); mt.use_nodes = True; nt = mt.node_tree; b = nt.nodes['Principled BSDF']
        a = nt.nodes.new('ShaderNodeVertexColor'); a.layer_name = 'c'; nt.links.new(a.outputs[0], b.inputs['Base Color'])
        b.inputs['Roughness'].default_value = m['rough']; b.inputs['Metallic'].default_value = m['metal']; b.inputs['Alpha'].default_value = m.get('opacity', 1)
        b.inputs['Coat Weight'].default_value = m.get('coat', 0); b.inputs['Sheen Weight'].default_value = m.get('sheen', 0) * .3
        if m.get('sheen'):
            n = nt.nodes.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = 900; bp = nt.nodes.new('ShaderNodeBump'); bp.inputs['Distance'].default_value = .0006
            nt.links.new(n.outputs[0], bp.inputs['Height']); nt.links.new(bp.outputs[0], b.inputs['Normal'])
        me.materials.append(mt); o = bpy.data.objects.new('m', me); o.parent = root; bpy.context.collection.objects.link(o)
    P = np.concatenate(pts); lo, hi = P.min(0), P.max(0); c = (lo + hi) / 200
    glasses = parts[pid]['slot'] == 'eyewear'
    for o in bpy.context.collection.objects:
        if o.parent == root: o.location = (-c[0], c[2], -c[1])
    root.rotation_euler = (np.radians(6 if glasses else 8), 0, np.radians(-28 if glasses else -32))
    r = np.linalg.norm(hi - lo) / 100
    k = r / .3
    area((-1.1 * k, -.8 * k, 1.2 * k), (0, 0, 0), .7 * k, 21 * k * k); area((1.2 * k, -1.2 * k, .3 * k), (0, 0, 0), .8 * k, 7 * k * k); area((.4 * k, 1.1 * k, .9 * k), (0, 0, 0), .6 * k, 11 * k * k)
    camera((0, -3, .35), (0, 0, 0), lens=36 * 3 / (r * (0.97 if glasses else 0.86)))
    f = f'{out}/{pid}-front.png'; sc.render.filepath = f; bpy.ops.render.render(write_still=True)
    Image.open(f).save(f.replace('.png', '.webp'), quality=86, method=6); os.remove(f); print('shot', pid, flush=True)
