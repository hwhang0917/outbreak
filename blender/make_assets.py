# Builds Outbreak's low-poly props in Blender and exports one .glb each to assets/.
# Run headless from the repo folder:
#   blender --background --factory-startup --python-expr "ROOT='$PWD'; exec(open(ROOT + '/blender/make_assets.py').read())"
#
# Conventions: 1 unit = 1 cell; the origin is the bottom centre of a 1 x 1 footprint;
# the front faces Blender -Y (+Z in Three.js); colour is a vertex colour, no textures,
# no materials. Budget: under 150 triangles a prop (12 a box).

import json
import os
import struct
import bpy
import bmesh

SCENE = 'OutbreakAssets'
OUT = os.path.join(ROOT, 'assets')  # noqa: F821 (ROOT comes from the caller; missing, this fails loudly)
SHEET = os.path.join(ROOT, 'blender', 'sheet.png')  # noqa: F821
SPACING = 1.6

WOOD = '#7a4a1e'
WOOD_LIGHT = '#c8a06a'
STEEL = '#8a9099'
DARK = '#2b2b2e'
LINEN = '#f2efe6'
BLANKET = '#3f7dff'
FRIDGE = '#7fd0ff'
STOCK = '#8ee04a'
RACK = '#e8c547'
WARD = '#d8ddd0'
MEDIC = '#3ddc6a'
LAMP = '#ffc46e'
# The figure is white and grey: the game tints each one by who they are.
WHITE = '#ffffff'
SHADE = '#b8b8b8'

# Each prop is a list of boxes: (x0, y0, z0, x1, y1, z1, colour).
PROPS = {
    'prop-bed': [
        (-0.40, -0.45, 0.00, 0.40, 0.45, 0.18, WOOD),
        (-0.36, -0.42, 0.18, 0.36, 0.42, 0.28, LINEN),
        (-0.37, -0.43, 0.28, 0.37, 0.10, 0.32, BLANKET),
        (-0.24, 0.20, 0.28, 0.24, 0.40, 0.35, LINEN),
        (-0.40, 0.42, 0.00, 0.40, 0.48, 0.50, WOOD),
    ],
    'prop-ward': [
        (-0.36, -0.45, 0.22, 0.36, 0.45, 0.28, STEEL),
        (-0.34, -0.43, 0.28, 0.34, 0.43, 0.36, WARD),
        (-0.35, -0.44, 0.36, 0.35, 0.05, 0.39, MEDIC),
        (-0.22, 0.20, 0.36, 0.22, 0.40, 0.42, LINEN),
        (-0.36, 0.43, 0.00, 0.36, 0.47, 0.60, STEEL),
        (-0.36, -0.47, 0.00, 0.36, -0.43, 0.45, STEEL),
    ],
    'prop-fridge': [
        (-0.30, -0.28, 0.00, 0.30, 0.30, 0.90, FRIDGE),
        (-0.30, -0.30, 0.56, 0.30, -0.28, 0.59, DARK),
        (0.20, -0.33, 0.30, 0.24, -0.28, 0.50, STEEL),
        (0.20, -0.33, 0.64, 0.24, -0.28, 0.80, STEEL),
    ],
    'prop-desk': [
        (-0.44, -0.30, 0.38, 0.44, 0.30, 0.44, WOOD_LIGHT),
        (-0.42, -0.28, 0.00, -0.36, -0.22, 0.38, WOOD),
        (0.36, -0.28, 0.00, 0.42, -0.22, 0.38, WOOD),
        (-0.42, 0.22, 0.00, -0.36, 0.28, 0.38, WOOD),
        (0.36, 0.22, 0.00, 0.42, 0.28, 0.38, WOOD),
        (-0.04, 0.10, 0.44, 0.04, 0.16, 0.52, DARK),
        (-0.20, 0.08, 0.52, 0.20, 0.12, 0.76, DARK),
    ],
    'prop-counter': [
        (-0.48, -0.25, 0.00, 0.48, 0.25, 0.46, WOOD),
        (-0.50, -0.28, 0.46, 0.50, 0.28, 0.52, WOOD_LIGHT),
        (0.16, -0.12, 0.52, 0.40, 0.12, 0.66, DARK),
    ],
    'prop-shelf': [
        (-0.46, -0.20, 0.00, -0.42, 0.20, 0.95, STEEL),
        (0.42, -0.20, 0.00, 0.46, 0.20, 0.95, STEEL),
        (-0.42, -0.20, 0.10, 0.42, 0.20, 0.14, STEEL),
        (-0.42, -0.20, 0.42, 0.42, 0.20, 0.46, STEEL),
        (-0.42, -0.20, 0.74, 0.42, 0.20, 0.78, STEEL),
        (-0.38, -0.16, 0.14, 0.38, 0.16, 0.30, STOCK),
        (-0.38, -0.16, 0.46, 0.30, 0.16, 0.62, STOCK),
        (-0.38, -0.16, 0.78, 0.10, 0.16, 0.92, STOCK),
    ],
    'prop-cell': [
        (-0.46, -0.46, 0.00, -0.40, -0.40, 0.90, STEEL),
        (0.40, -0.46, 0.00, 0.46, -0.40, 0.90, STEEL),
        (-0.46, 0.40, 0.00, -0.40, 0.46, 0.90, STEEL),
        (0.40, 0.40, 0.00, 0.46, 0.46, 0.90, STEEL),
        (-0.46, -0.46, 0.90, 0.46, -0.40, 0.96, DARK),
        (-0.46, 0.40, 0.90, 0.46, 0.46, 0.96, DARK),
        (-0.46, -0.40, 0.90, -0.40, 0.40, 0.96, DARK),
        (0.40, -0.40, 0.90, 0.46, 0.40, 0.96, DARK),
        (-0.03, -0.45, 0.00, 0.03, -0.41, 0.90, STEEL),
        (-0.03, 0.41, 0.00, 0.03, 0.45, 0.90, STEEL),
        (-0.45, -0.03, 0.00, -0.41, 0.03, 0.90, STEEL),
        (0.41, -0.03, 0.00, 0.45, 0.03, 0.90, STEEL),
    ],
    'prop-rack': [
        (-0.46, 0.10, 0.00, 0.46, 0.20, 0.95, RACK),
        (-0.46, -0.20, 0.00, 0.46, 0.20, 0.10, RACK),
        (-0.32, -0.06, 0.10, -0.24, 0.10, 0.85, DARK),
        (-0.04, -0.06, 0.10, 0.04, 0.10, 0.85, DARK),
        (0.24, -0.06, 0.10, 0.32, 0.10, 0.85, DARK),
    ],
    'figure': [
        (-0.12, -0.08, 0.00, 0.12, 0.08, 0.30, SHADE),
        (-0.16, -0.10, 0.30, 0.16, 0.10, 0.62, WHITE),
        (-0.10, -0.10, 0.62, 0.10, 0.10, 0.82, WHITE),
    ],
    'street-lamp': [
        (-0.10, -0.10, 0.00, 0.10, 0.10, 0.10, DARK),
        (-0.04, -0.04, 0.10, 0.04, 0.04, 1.80, DARK),
        (-0.04, -0.34, 1.74, 0.04, -0.04, 1.80, DARK),
        (-0.10, -0.42, 1.66, 0.10, -0.22, 1.74, LAMP),
    ],
}


def linear(hex_colour):
    """'#rrggbb' (sRGB) as the linear RGBA a colour attribute holds."""
    def channel(i):
        c = int(hex_colour[i:i + 2], 16) / 255
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return (channel(1), channel(3), channel(5), 1.0)


def make(name, boxes):
    bm = bmesh.new()
    colours = []
    for x0, y0, z0, x1, y1, z1, colour in boxes:
        v = [bm.verts.new((x, y, z)) for z in (z0, z1) for y in (y0, y1) for x in (x0, x1)]
        for a, b, c, d in ((0, 2, 3, 1), (4, 5, 7, 6), (0, 1, 5, 4), (2, 6, 7, 3), (0, 4, 6, 2), (1, 3, 7, 5)):
            bm.faces.new((v[a], v[b], v[c], v[d]))
            colours.append(linear(colour))
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    attribute = mesh.color_attributes.new('Color', 'FLOAT_COLOR', 'CORNER')
    for polygon in mesh.polygons:
        for loop in polygon.loop_indices:
            attribute.data[loop].color = colours[polygon.index]
    return bpy.data.objects.new(name, mesh)


def write_glb(obj, path):
    """The mesh as a .glb: flat triangles with a position, a normal and a colour a corner.

    ponytail: written by hand because this Blender's glTF add-on needs numpy, which the
    system Python lacks; with numpy installed, bpy.ops.export_scene.gltf does the same.
    """
    mesh = obj.data
    mesh.calc_loop_triangles()
    colour = mesh.color_attributes['Color'].data
    yup = lambda v: (v[0], v[2], -v[1])  # Blender's Z up to glTF's Y up
    positions, normals, colours = [], [], []
    for triangle in mesh.loop_triangles:
        for loop, vertex in zip(triangle.loops, triangle.vertices):
            positions.append(yup(mesh.vertices[vertex].co))
            normals.append(yup(triangle.normal))
            colours.append(tuple(colour[loop].color))
    count = len(positions)
    chunks = [b''.join(struct.pack('<%df' % len(row), *row) for row in rows) for rows in (positions, normals, colours)]
    views, offset = [], 0
    for chunk in chunks:
        views.append({'buffer': 0, 'byteOffset': offset, 'byteLength': len(chunk), 'target': 34962})
        offset += len(chunk)
    axis = lambda i: [p[i] for p in positions]
    document = {
        'asset': {'version': '2.0', 'generator': 'outbreak make_assets.py'},
        'scene': 0, 'scenes': [{'nodes': [0]}], 'nodes': [{'mesh': 0, 'name': obj.name}],
        'meshes': [{'name': obj.name, 'primitives': [{'attributes': {'POSITION': 0, 'NORMAL': 1, 'COLOR_0': 2}}]}],
        'buffers': [{'byteLength': offset}], 'bufferViews': views,
        'accessors': [
            {'bufferView': 0, 'componentType': 5126, 'count': count, 'type': 'VEC3',
             'min': [min(axis(i)) for i in range(3)], 'max': [max(axis(i)) for i in range(3)]},
            {'bufferView': 1, 'componentType': 5126, 'count': count, 'type': 'VEC3'},
            {'bufferView': 2, 'componentType': 5126, 'count': count, 'type': 'VEC4'},
        ],
    }
    text = json.dumps(document, separators=(',', ':')).encode()
    text += b' ' * (-len(text) % 4)
    binary = b''.join(chunks)
    with open(path, 'wb') as out:
        out.write(struct.pack('<4sII', b'glTF', 2, 12 + 8 + len(text) + 8 + len(binary)))
        out.write(struct.pack('<I4s', len(text), b'JSON') + text)
        out.write(struct.pack('<I4s', len(binary), b'BIN\0') + binary)


def fresh_scene():
    old = bpy.data.scenes.get(SCENE)
    if old:
        for obj in list(old.objects):
            bpy.data.objects.remove(obj, do_unlink=True)
        bpy.data.scenes.remove(old)
    return bpy.data.scenes.new(SCENE)


def sheet(scene, count):
    """One picture of every prop from the game's angle, to check them by eye."""
    width = count * SPACING
    camera = bpy.data.objects.new('SheetCamera', bpy.data.cameras.new('SheetCamera'))
    camera.data.type = 'ORTHO'
    camera.data.ortho_scale = width * 0.8
    camera.location = (width / 2 - SPACING / 2 + 10, -10, 10 + 0.5)
    camera.rotation_euler = (0.9553166, 0, 0.7853982)  # the isometric pitch and a quarter-eighth yaw
    scene.collection.objects.link(camera)
    scene.camera = camera
    scene.render.engine = 'BLENDER_WORKBENCH'
    scene.display.shading.light = 'STUDIO'
    scene.display.shading.color_type = 'VERTEX'
    scene.render.resolution_x = 1600
    scene.render.resolution_y = 700
    scene.render.filepath = SHEET
    bpy.ops.render.render(write_still=True, scene=scene.name)


def run():
    os.makedirs(OUT, exist_ok=True)
    scene = fresh_scene()
    report = {}
    objects = []
    for i, (name, boxes) in enumerate(PROPS.items()):
        obj = make(name, boxes)
        scene.collection.objects.link(obj)
        objects.append(obj)
        write_glb(obj, os.path.join(OUT, name + '.glb'))
        report[name] = len(boxes) * 12
    for i, obj in enumerate(objects):
        obj.location.x = i * SPACING
    sheet(scene, len(objects))
    return report


result = run()
