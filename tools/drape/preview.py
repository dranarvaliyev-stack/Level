"""Render draped garments with Cycles, to look at them while tuning."""
import sys, os
import numpy as np, bpy
import drape as DR, body as BD


COL = (.10, .16, .30)


def mesh(name, V, F, col, rough=.8, smooth=True):
    me = bpy.data.meshes.new(name)
    me.from_pydata(V[:, [0, 2, 1]] * [1, -1, 1] * .01, [], F.tolist()); me.update()
    if smooth: me.polygons.foreach_set('use_smooth', [True] * len(F))
    o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o)
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*col, 1); b.inputs['Roughness'].default_value = rough
    me.materials.append(m)
    return o


def shoot(out, items, yaw=0, size=(620, 760), z=1.17, ortho=1.02, spp=24):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    for a in items: mesh(*a)
    sc = bpy.context.scene
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
    w.node_tree.nodes['Background'].inputs[0].default_value = (.8, .85, .9, 1); w.node_tree.nodes['Background'].inputs[1].default_value = .55
    l = bpy.data.objects.new('k', bpy.data.lights.new('k', 'AREA')); l.data.energy = 130; l.data.size = 1.2
    y = np.radians(yaw)
    R = lambda x, yy, zz: (x * np.cos(y) - yy * np.sin(y), x * np.sin(y) + yy * np.cos(y), zz)
    l.location = R(-2.2, -1.6, 2.6); sc.collection.objects.link(l)
    from mathutils import Vector
    l.rotation_euler = (Vector((0, 0, 1.2)) - Vector(l.location)).to_track_quat('-Z', 'Y').to_euler()
    c = bpy.data.objects.new('c', bpy.data.cameras.new('c')); c.data.type = 'ORTHO'; c.data.ortho_scale = ortho
    c.location = R(0, -4, z); c.rotation_euler = (np.pi / 2, 0, y); sc.collection.objects.link(c); sc.camera = c
    sc.render.engine = 'CYCLES'; sc.cycles.samples = spp; sc.cycles.use_denoising = True; sc.cycles.device = 'CPU'
    sc.render.resolution_x, sc.render.resolution_y = size; sc.render.filepath = out
    sc.view_settings.view_transform = 'Standard'
    bpy.ops.render.render(write_still=True)


if __name__ == '__main__':
    from PIL import Image
    B = DR.Body()
    name = sys.argv[1]; views = sys.argv[2].split(','); out = sys.argv[3]
    z = np.load(f'{DR.OUT}/{name}.npz')
    ims = []
    for v in views:
        ps, yaw = v.split(':')
        X = z['rest'] if ps == 'rest' else z['poses'][list(z['pose_names']).index(ps)]
        P, _ = B.posed(DR.pose_of(B.J, ps))
        f = z['r2s'][z['T']]
        shoot(out + '.tmp.png', [('body', P, B.F, (.5, .42, .36), .6), ('g', X, z['r2s'][z['T']], COL)] + ([('f', (z['frest'] if ps == 'rest' else z['fposes'][list(z['pose_names']).index(ps)]), z['fT'], COL)] if 'frest' in z else []), float(yaw), ortho=1.02 if ps in ('rest', 'down', 'bend', 'front') else 1.3)
        ims.append(Image.open(out + '.tmp.png').convert('RGB'))
    W = Image.new('RGB', (sum(i.width for i in ims), ims[0].height)); x = 0
    for i in ims: W.paste(i, (x, 0)); x += i.width
    W.save(out)
