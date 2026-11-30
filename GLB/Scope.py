# ============================================================================
# Optics & Scopes Modular Pack — High-Detail Blender Generator (Single-Run Batch GLB)
# Compatible with Three.js / CustomWeapons.js / Gunsmith3D.js pipeline
#
# Coordinate System (Blender -> glTF +Y Up -> core.rotation.y = Math.PI/2):
#   +X = Forward (Objective / Muzzle) | -X = Rear (Ocular / Eye)
#   +Z = Up | -Z = Down (Picatinny Rail Clamp Base at Z = 0)
#   -Y = Right (Windage Turret) | +Y = Left (Parallax / QD Lever)
# Scale: 1 Blender Unit = 1 Meter
# ============================================================================

import bpy
import bmesh
import math
import os
import numpy as np
from mathutils import Vector, Matrix

# ----------------------------------------------------------------------------
# CONFIGURATION (รันครั้งเดียว Export ครบทุกไฟล์ .glb อัตโนมัติ)
# ----------------------------------------------------------------------------
CLEAR_SCENE = True               # True = ล้างวัตถุเดิมในฉากก่อนสร้างใหม่
EXPORT_GLBS = True               # True = Export ไฟล์ .glb ทั้ง 24 ไฟล์อัตโนมัติในรอบเดียว
EXPORT_DIR  = "//GLB"            # โฟลเดอร์ปลายทาง (จะสร้างโฟลเดอร์ AUG/ และ Scope/ ข้างใน)

# ----------------------------------------------------------------------------
# SCENE & COLLECTION HELPERS (รองรับ Blender 3.6 - 5.x)
# ----------------------------------------------------------------------------
def clear_all():
    if bpy.context.object and bpy.context.object.mode != 'OBJECT':
        bpy.ops.object.mode_set(mode='OBJECT')
    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    for col in list(bpy.data.collections):
        bpy.data.collections.remove(col)
    for mesh in list(bpy.data.meshes):
        if mesh.users == 0:
            bpy.data.meshes.remove(mesh)
    for mat in list(bpy.data.materials):
        if mat.users == 0:
            bpy.data.materials.remove(mat)
    for img in list(bpy.data.images):
        if img.users == 0:
            bpy.data.images.remove(img)
    for act in list(bpy.data.actions):
        if act.users == 0:
            bpy.data.actions.remove(act)

def get_collection(name, parent=None):
    col = bpy.data.collections.get(name)
    if col is None:
        col = bpy.data.collections.new(name)
        if parent is None:
            bpy.context.scene.collection.children.link(col)
        else:
            parent.children.link(col)
    return col

def link_obj(obj, col):
    for c in list(obj.users_collection):
        c.objects.unlink(obj)
    col.objects.link(obj)
    return obj

def make_empty(name, parent, col, loc=(0, 0, 0), rot=(0, 0, 0), size=0.016):
    emp = bpy.data.objects.new(name, None)
    emp.empty_display_type = 'PLAIN_AXES'
    emp.empty_display_size = size
    emp.location = loc
    emp.rotation_euler = rot
    link_obj(emp, col)
    if parent:
        emp.parent = parent
    return emp

# ----------------------------------------------------------------------------
# PACKED TEXTURES + PBR MATERIALS (ฝังภาพ PNG ลงในไฟล์ .glb จริง)
# ----------------------------------------------------------------------------
def set_bsdf(bsdf, names, value):
    for n in names:
        if n in bsdf.inputs:
            bsdf.inputs[n].default_value = value
            return bsdf.inputs[n]
    return None

def get_bsdf_input(bsdf, names):
    for n in names:
        if n in bsdf.inputs:
            return bsdf.inputs[n]
    return None

def set_blend_mode(mat):
    if hasattr(mat, 'blend_method'):
        mat.blend_method = 'BLEND'
    if hasattr(mat, 'shadow_method'):
        mat.shadow_method = 'NONE'
    if hasattr(mat, 'surface_render_method'):
        mat.surface_render_method = 'BLENDED'
    mat.use_backface_culling = False

def pack_image(name, rgba, colorspace='sRGB'):
    h, w, _ = rgba.shape
    img = bpy.data.images.new(name, width=w, height=h, alpha=True)
    img.colorspace_settings.name = colorspace
    img.pixels.foreach_set(np.clip(rgba, 0.0, 1.0).astype(np.float32).ravel())
    img.update()
    try:
        img.pack()
    except Exception:
        pass
    return img

FONT_5X7 = {
    '0': ["01110","10001","10011","10101","11001","10001","01110"],
    '1': ["00100","01100","00100","00100","00100","00100","01110"],
    '2': ["01110","10001","00001","00110","01000","10000","11111"],
    '3': ["11110","00001","00001","01110","00001","00001","11110"],
    '4': ["00010","00110","01010","10010","11111","00010","00010"],
    '5': ["11111","10000","11110","00001","00001","10001","01110"],
    '6': ["01110","10000","11110","10001","10001","10001","01110"],
    '7': ["11111","00001","00010","00100","01000","01000","01000"],
    '8': ["01110","10001","10001","01110","10001","10001","01110"],
    '9': ["01110","10001","10001","01111","00001","00001","01110"],
    'X': ["10001","01010","00100","00100","00100","01010","10001"],
    'U': ["10001","10001","10001","10001","10001","10001","01110"],
    'P': ["11110","10001","10001","11110","10000","10000","10000"],
    'M': ["10001","11011","10101","10001","10001","10001","10001"],
    'I': ["01110","00100","00100","00100","00100","00100","01110"],
    'L': ["10000","10000","10000","10000","10000","10000","11111"],
    ' ': ["00000","00000","00000","00000","00000","00000","00000"],
}

def stamp_text(arr, text, x0, y0, scale=2, color=(0.95, 0.96, 0.98, 1.0)):
    h, w, _ = arr.shape
    cx = x0
    for ch in text.upper():
        bmp = FONT_5X7.get(ch)
        if bmp:
            for ry, row in enumerate(bmp):
                for rx, bit in enumerate(row):
                    if bit == '1':
                        px0, py0 = cx + rx * scale, y0 + (6 - ry) * scale
                        px1, py1 = min(w, px0 + scale), min(h, py0 + scale)
                        if px1 > 0 and py1 > 0:
                            arr[max(0, py0):py1, max(0, px0):px1] = color
        cx += 6 * scale

def make_metal_pbr(name, base_rgb, metallic=0.88, roughness=0.34, grain=0.04, knurl=False):
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    rng = np.random.default_rng(abs(hash(name)) % (2**31))
    s = 256
    yy, xx = np.mgrid[0:s, 0:s]
    noise = rng.normal(0.0, grain, (s, s))
    streak = rng.normal(0.0, grain * 0.45, (s, 1))
    val = np.clip(1.0 + noise + streak, 0.75, 1.18)

    albedo = np.ones((s, s, 4), dtype=np.float32)
    for c in range(3):
        albedo[..., c] = np.clip(base_rgb[c] * val, 0.0, 1.0)

    r_map = np.clip(roughness + noise * 1.2, 0.14, 0.88)
    b_map = np.clip(0.5 + noise * 2.0, 0.0, 1.0)
    if knurl:
        p = np.minimum(np.abs(np.sin((xx + yy) * 0.36)), np.abs(np.sin((xx - yy) * 0.36)))
        b_map = np.clip(0.16 + p * 0.84, 0.0, 1.0)
        r_map = np.clip(roughness + (1.0 - p) * 0.24, 0.14, 0.90)
        for c in range(3):
            albedo[..., c] *= (0.76 + 0.26 * p)

    rough = np.ones((s, s, 4), dtype=np.float32); rough[..., 0] = rough[..., 1] = rough[..., 2] = r_map
    bump  = np.ones((s, s, 4), dtype=np.float32); bump[..., 0]  = bump[..., 1]  = bump[..., 2]  = b_map

    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get('Principled BSDF')
    set_bsdf(bsdf, ['Metallic'], metallic)

    ta = nt.nodes.new('ShaderNodeTexImage'); ta.image = pack_image(f"{name}_Col", albedo, 'sRGB')
    tr = nt.nodes.new('ShaderNodeTexImage'); tr.image = pack_image(f"{name}_Rgh", rough,  'Non-Color')
    tb = nt.nodes.new('ShaderNodeTexImage'); tb.image = pack_image(f"{name}_Bmp", bump,   'Non-Color')
    bn = nt.nodes.new('ShaderNodeBump')
    bn.inputs['Strength'].default_value = 0.28 if knurl else 0.08
    bn.inputs['Distance'].default_value = 0.0015

    nt.links.new(ta.outputs['Color'], bsdf.inputs['Base Color'])
    nt.links.new(tr.outputs['Color'], bsdf.inputs['Roughness'])
    nt.links.new(tb.outputs['Color'], bn.inputs['Height'])
    nt.links.new(bn.outputs['Normal'], bsdf.inputs['Normal'])
    return mat

def make_scale_mat(name, labels, base_rgb=(0.06, 0.064, 0.072)):
    w, h = 512, 128
    arr = np.zeros((h, w, 4), dtype=np.float32)
    arr[..., 0], arr[..., 1], arr[..., 2], arr[..., 3] = base_rgb[0], base_rgb[1], base_rgb[2], 1.0
    for i in range(48):
        x = int((i / 48) * w)
        tall = 36 if i % 4 == 0 else 18
        arr[8:8 + tall, max(0, x - 1):min(w, x + 2)] = (0.88, 0.90, 0.94, 1.0)
    for idx, lbl in enumerate(labels):
        x = int(((idx + 0.35) / max(1, len(labels))) * w) % (w - 48)
        stamp_text(arr, lbl, x, 56, scale=3, color=(0.96, 0.80, 0.30, 1.0))

    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get('Principled BSDF')
    set_bsdf(bsdf, ['Metallic'], 0.72)
    set_bsdf(bsdf, ['Roughness'], 0.38)
    tex = nt.nodes.new('ShaderNodeTexImage')
    tex.image = pack_image(f"{name}_Scale", arr, 'sRGB')
    nt.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
    return mat

def make_lens_mat(name, tint_rgb=(0.12, 0.70, 0.60), center_alpha=0.05, edge_alpha=0.25):
    s = 256
    yy, xx = np.mgrid[0:s, 0:s]
    nx = (xx - s * 0.5) / (s * 0.5)
    ny = (yy - s * 0.5) / (s * 0.5)
    r = np.clip(np.hypot(nx, ny), 0.0, 1.0)
    glare = np.exp(-((nx - 0.35)**2 + (ny + 0.35)**2) / 0.14) * 0.14

    arr = np.zeros((s, s, 4), dtype=np.float32)
    for c in range(3):
        arr[..., c] = np.clip(tint_rgb[c] * (0.65 + 0.45 * r) + glare * 0.8, 0.0, 1.0)
    arr[..., 3] = np.clip(center_alpha + (r ** 2.6) * (edge_alpha - center_alpha) + glare, 0.03, 0.44)

    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    set_blend_mode(mat)
    nt = mat.node_tree
    bsdf = nt.nodes.get('Principled BSDF')
    set_bsdf(bsdf, ['Metallic'], 0.15)
    set_bsdf(bsdf, ['Roughness'], 0.05)
    set_bsdf(bsdf, ['IOR'], 1.52)
    tex = nt.nodes.new('ShaderNodeTexImage')
    tex.image = pack_image(f"{name}_Lens", arr, 'sRGB')
    nt.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
    nt.links.new(tex.outputs['Alpha'], bsdf.inputs['Alpha'])
    return mat

def make_reticle_mat(name, style='dot', glow_rgb=(1.0, 0.08, 0.05), emission_strength=4.5):
    s = 512
    yy, xx = np.mgrid[0:s, 0:s]
    nx = (xx - s * 0.5) / (s * 0.5)
    ny = (yy - s * 0.5) / (s * 0.5)
    r = np.hypot(nx, ny)
    ax, ay = np.abs(nx), np.abs(ny)

    glow = np.zeros((s, s), dtype=np.float32)
    black = np.zeros((s, s), dtype=np.float32)

    if style == 'dot':
        glow = np.clip(1.0 - np.maximum(0.0, r - 0.036) / 0.020, 0.0, 1.0)
        ring = np.exp(-((r - 0.28) / 0.016) ** 2) * ((ax > 0.07) | (ay > 0.07))
        glow = np.maximum(glow, ring * 0.72)
    elif style == 'holo':
        dot = np.clip(1.0 - np.maximum(0.0, r - 0.024) / 0.015, 0.0, 1.0)
        ring = np.exp(-((r - 0.34) / 0.014) ** 2)
        ticks = (((ax < 0.015) & (r > 0.28) & (r < 0.42)) | ((ay < 0.015) & (r > 0.28) & (r < 0.42))).astype(np.float32)
        glow = np.maximum(dot, np.maximum(ring, ticks))
    elif style == 'reflex':
        tri = ((ny < 0.14) & (ny > -0.14) & (ax < (0.14 - ny) * 0.78) & (ax > (0.14 - ny) * 0.48 - 0.03)).astype(np.float32)
        glow = np.maximum(tri, np.exp(-(r / 0.028) ** 2))
    elif style == 'okp7':
        chev = ((ny < 0.06) & (ny > -0.22) & (np.abs(ax - (-ny) * 0.9) < 0.022)).astype(np.float32)
        wings = ((ay < 0.016) & (ax > 0.22) & (ax < 0.48)).astype(np.float32)
        glow = np.maximum(chev, wings)
    elif style == 'prism':
        h_l = (ay < 0.009) & (ax > 0.15) & (ax < 0.90)
        v_l = (ax < 0.009) & (ny < -0.02) & (ny > -0.90)
        bdc = (ay % 0.11 < 0.010) & (ny < -0.12) & (ny > -0.58) & (ax < 0.08)
        black = (h_l | v_l | bdc).astype(np.float32)
        glow = np.maximum(np.exp(-(r / 0.024) ** 2), np.exp(-((r - 0.12) / 0.014) ** 2) * (ny > -0.06))
    elif style == 'mildot':
        fine = ((ay < 0.006) & (ax < 0.92)) | ((ax < 0.006) & (ay < 0.92))
        thick = ((ay < 0.020) & (ax > 0.56) & (ax < 0.92)) | ((ax < 0.020) & (ay > 0.56) & (ay < 0.92))
        dots = np.zeros_like(r, dtype=bool)
        for k in range(1, 5):
            d = k * 0.11
            dots |= (np.hypot(nx - d, ny) < 0.015) | (np.hypot(nx + d, ny) < 0.015) | (np.hypot(nx, ny - d) < 0.015) | (np.hypot(nx, ny + d) < 0.015)
        black = (fine | thick | dots).astype(np.float32)
        glow = np.exp(-(r / 0.020) ** 2) * 0.95
    elif style == 'elr':
        fine = ((ay < 0.005) & (ax < 0.94)) | ((ax < 0.005) & (ay < 0.94))
        tree = np.zeros_like(r, dtype=bool)
        for row in range(1, 7):
            yp, sp = -row * 0.10, row * 0.085
            tree |= (np.abs(ny - yp) < 0.005) & (ax < sp)
            for c_idx in range(-row, row + 1):
                tree |= np.hypot(nx - c_idx * 0.085, ny - yp) < 0.009
        black = (fine | tree).astype(np.float32)
        glow = np.exp(-(r / 0.016) ** 2)
    elif style == 'thermal':
        bracket = ((ax > 0.16) & (ax < 0.36) & (ay < 0.010)) | ((ay > 0.16) & (ay < 0.36) & (ax < 0.010))
        glow = np.maximum(bracket.astype(np.float32), np.exp(-(r / 0.022) ** 2))

    clip_mask = (r <= 0.96).astype(np.float32)
    col_arr = np.zeros((s, s, 4), dtype=np.float32)
    em_arr  = np.zeros((s, s, 4), dtype=np.float32)
    for c in range(3):
        col_arr[..., c] = glow_rgb[c] * glow + 0.02 * black * (1.0 - glow)
        em_arr[..., c]  = glow_rgb[c] * glow
    col_arr[..., 3] = np.clip(np.maximum(black, glow) * clip_mask, 0.0, 1.0)
    em_arr[..., 3]  = 1.0

    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    set_blend_mode(mat)
    nt = mat.node_tree
    bsdf = nt.nodes.get('Principled BSDF')
    set_bsdf(bsdf, ['Roughness'], 0.2)

    tc = nt.nodes.new('ShaderNodeTexImage'); tc.image = pack_image(f"{name}_Col", col_arr, 'sRGB')
    te = nt.nodes.new('ShaderNodeTexImage'); te.image = pack_image(f"{name}_Em",  em_arr,  'sRGB')
    nt.links.new(tc.outputs['Color'], bsdf.inputs['Base Color'])
    nt.links.new(tc.outputs['Alpha'], bsdf.inputs['Alpha'])
    em_sock = get_bsdf_input(bsdf, ['Emission Color', 'Emission'])
    if em_sock is not None:
        nt.links.new(te.outputs['Color'], em_sock)
    set_bsdf(bsdf, ['Emission Strength'], emission_strength)
    return mat

def create_materials():
    return {
        # เลี่ยงสี 0x1b1f27 / 0x3b4a33 ที่ hideHands() ใน Gunsmith3D.js ใช้ซ่อนมือ
        'anodized':  make_metal_pbr('Optic_AnodizedBlack', (0.052, 0.055, 0.063), metallic=0.88, roughness=0.35),
        'gunmetal':  make_metal_pbr('Optic_Gunmetal',      (0.115, 0.125, 0.145), metallic=0.90, roughness=0.29),
        'fde_tan':   make_metal_pbr('Optic_FDE_Tan',       (0.40,  0.31,  0.22),  metallic=0.35, roughness=0.50),
        'od_green':  make_metal_pbr('Optic_OD_Green',      (0.15,  0.21,  0.14),  metallic=0.40, roughness=0.48),
        'knurl':     make_metal_pbr('Optic_KnurlBlack',    (0.045, 0.048, 0.056), metallic=0.76, roughness=0.44, knurl=True),
        'steel':     make_metal_pbr('Optic_SteelScrew',    (0.45,  0.48,  0.52),  metallic=0.95, roughness=0.22),
        'zoom_ring': make_scale_mat('Optic_ZoomScale',     ['1X', '2X', '4X', '6X', '8X', '12X', '24X']),
        'turret':    make_scale_mat('Optic_TurretScale',   ['0', '2', '4', '6', '8', 'UP', 'MIL']),
        'lens_rd':   make_lens_mat('Optic_LensRedDot',     (0.12, 0.72, 0.58), center_alpha=0.05, edge_alpha=0.22),
        'lens_sc':   make_lens_mat('Optic_LensScope',      (0.14, 0.46, 0.78), center_alpha=0.045, edge_alpha=0.25),
        'lens_th':   make_lens_mat('Optic_LensThermal',    (0.55, 0.42, 0.16), center_alpha=0.14, edge_alpha=0.34),
        'fiber_red': make_reticle_mat('Optic_FiberRed',    'dot',    (1.0, 0.18, 0.04), 3.0),
        'ret_dot':   make_reticle_mat('Optic_RetDot',      'dot',    (1.0, 0.08, 0.05), 5.0),
        'ret_holo':  make_reticle_mat('Optic_RetHolo',     'holo',   (1.0, 0.10, 0.06), 5.0),
        'ret_ref':   make_reticle_mat('Optic_RetReflex',   'reflex', (0.15, 1.0, 0.25), 5.0),
        'ret_okp7':  make_reticle_mat('Optic_RetOKP7',     'okp7',   (0.10, 1.0, 0.35), 5.0),
        'ret_prism': make_reticle_mat('Optic_RetPrism',    'prism',  (1.0, 0.14, 0.05), 4.0),
        'ret_mil':   make_reticle_mat('Optic_RetMilDot',   'mildot', (1.0, 0.12, 0.06), 3.5),
        'ret_elr':   make_reticle_mat('Optic_RetELR',      'elr',    (1.0, 0.15, 0.06), 3.5),
        'ret_th':    make_reticle_mat('Optic_RetThermal',  'thermal',(0.20, 0.92, 1.0), 4.5),
    }

# ----------------------------------------------------------------------------
# BMESH HARD-SURFACE BUILDER UTILITIES (เหมือนสคริปต์ P90 + ท่อกลวงส่องผ่านได้)
# ----------------------------------------------------------------------------
def finish_mesh(bm, name, mat, col, parent=None, loc=(0, 0, 0), rot=(0, 0, 0),
                bevel_width=0.00035, bevel_segs=2, split_angle_deg=36):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name + '_Mesh')
    bm.to_mesh(mesh)
    bm.free()

    for poly in mesh.polygons:
        poly.use_smooth = True

    obj = bpy.data.objects.new(name, mesh)
    obj.location = loc
    obj.rotation_euler = rot
    if mat:
        obj.data.materials.append(mat)
    link_obj(obj, col)
    if parent:
        obj.parent = parent

    if bevel_width > 0:
        bev = obj.modifiers.new(name='Bevel', type='BEVEL')
        bev.width = bevel_width
        bev.segments = bevel_segs
        bev.limit_method = 'ANGLE'
        bev.angle_limit = math.radians(32.0)
        bev.harden_normals = False
        bev.use_clamp_overlap = True

    if split_angle_deg > 0:
        es = obj.modifiers.new(name='EdgeSplit', type='EDGE_SPLIT')
        es.split_angle = math.radians(split_angle_deg)
        es.use_edge_angle = True

    return obj

def ensure_box_uv(bm):
    uv_layer = bm.loops.layers.uv.verify()
    for f in bm.faces:
        n = f.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for lp in f.loops:
            co = lp.vert.co
            if ax >= ay and ax >= az:
                lp[uv_layer].uv = (co.y * 8.0 + 0.5, co.z * 8.0 + 0.5)
            elif ay >= ax and ay >= az:
                lp[uv_layer].uv = (co.x * 8.0 + 0.5, co.z * 8.0 + 0.5)
            else:
                lp[uv_layer].uv = (co.x * 8.0 + 0.5, co.y * 8.0 + 0.5)

def bm_add_box(bm, center, size):
    sx, sy, sz = size
    cx, cy, cz = center
    mat = Matrix.Translation((cx, cy, cz)) @ Matrix.Diagonal((sx, sy, sz, 1.0))
    bmesh.ops.create_cube(bm, size=1.0, matrix=mat)

def bm_add_cyl(bm, p0, p1, radius, segs=24, axis='X'):
    length = abs(p1 - p0)
    mid = 0.5 * (p0 + p1)
    if axis == 'X':
        mat = Matrix.Translation((mid, 0.0, 0.0)) @ Matrix.Rotation(math.pi * 0.5, 4, 'Y')
    elif axis == 'Y':
        mat = Matrix.Translation((0.0, mid, 0.0)) @ Matrix.Rotation(-math.pi * 0.5, 4, 'X')
    else:
        mat = Matrix.Translation((0.0, 0.0, mid))
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segs, radius1=radius, radius2=radius, depth=length, matrix=mat)

def bm_add_revolved_x(bm, profile_xr, segs=32, cz=0.0):
    uv_layer = bm.loops.layers.uv.verify()
    n_pts = len(profile_xr)
    rings = []
    for s in range(segs):
        a = (2.0 * math.pi * s) / segs
        cy, sz = math.sin(a), math.cos(a)
        rings.append([bm.verts.new((x, r * cy, cz + r * sz)) for (x, r) in profile_xr])
    for s in range(segs):
        ns = (s + 1) % segs
        u0, u1 = s / segs, (s + 1) / segs
        for p in range(n_pts):
            np_i = (p + 1) % n_pts
            try:
                f = bm.faces.new((rings[s][p], rings[ns][p], rings[ns][np_i], rings[s][np_i]))
                v0, v1 = p / n_pts, (p + 1) / n_pts
                f.loops[0][uv_layer].uv = (u0, v0)
                f.loops[1][uv_layer].uv = (u1, v0)
                f.loops[2][uv_layer].uv = (u1, v1)
                f.loops[3][uv_layer].uv = (u0, v1)
            except ValueError:
                pass

def make_hollow_hood(name, outer_w, outer_h, inner_w, inner_h, length, corner_r, mat, col, parent, loc=(0, 0, 0)):
    def rr_pts(w, h, r, pc=4):
        hw, hh = w * 0.5, h * 0.5
        r = min(r, hw * 0.8, hh * 0.8)
        pts = []
        for cx, cy, a0, a1 in (
            (hw - r, hh - r, 0.0, math.pi * 0.5),
            (-hw + r, hh - r, math.pi * 0.5, math.pi),
            (-hw + r, -hh + r, math.pi, math.pi * 1.5),
            (hw - r, -hh + r, math.pi * 1.5, math.pi * 2.0),
        ):
            for k in range(pc + 1):
                a = a0 + (a1 - a0) * (k / pc)
                pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
        return pts

    outer = rr_pts(outer_w, outer_h, corner_r)
    inner = rr_pts(inner_w, inner_h, max(0.001, corner_r - (outer_w - inner_w) * 0.5))
    n = len(outer)
    x0, x1 = -length * 0.5, length * 0.5

    bm = bmesh.new()
    uv = bm.loops.layers.uv.verify()
    vo0 = [bm.verts.new((x0, y, z)) for (y, z) in outer]
    vo1 = [bm.verts.new((x1, y, z)) for (y, z) in outer]
    vi0 = [bm.verts.new((x0, y, z)) for (y, z) in inner]
    vi1 = [bm.verts.new((x1, y, z)) for (y, z) in inner]

    for i in range(n):
        ni = (i + 1) % n
        u0, u1 = i / n, (i + 1) / n
        for q in ((vo0[i], vo0[ni], vo1[ni], vo1[i]), (vi1[i], vi1[ni], vi0[ni], vi0[i]),
                  (vo1[i], vo1[ni], vi1[ni], vi1[i]), (vi0[i], vi0[ni], vo0[ni], vo0[i])):
            f = bm.faces.new(q)
            f.loops[0][uv].uv = (u0, 0.0); f.loops[1][uv].uv = (u1, 0.0)
            f.loops[2][uv].uv = (u1, 1.0); f.loops[3][uv].uv = (u0, 1.0)

    return finish_mesh(bm, name, mat, col, parent=parent, loc=loc, bevel_width=0.00025)

def make_lens_disc(name, radius, mat, col, parent, loc=(0, 0, 0), tilt_y=0.0):
    bm = bmesh.new()
    uv = bm.loops.layers.uv.verify()
    segs = 28
    c = bm.verts.new((0.0, 0.0, 0.0))
    ring = [bm.verts.new((0.0, radius * math.cos(2 * math.pi * i / segs), radius * math.sin(2 * math.pi * i / segs))) for i in range(segs)]
    for i in range(segs):
        ni = (i + 1) % segs
        f = bm.faces.new((c, ring[i], ring[ni]))
        a0, a1 = 2 * math.pi * i / segs, 2 * math.pi * ni / segs
        f.loops[0][uv].uv = (0.5, 0.5)
        f.loops[1][uv].uv = (0.5 + 0.5 * math.cos(a0), 0.5 + 0.5 * math.sin(a0))
        f.loops[2][uv].uv = (0.5 + 0.5 * math.cos(a1), 0.5 + 0.5 * math.sin(a1))
    return finish_mesh(bm, name, mat, col, parent=parent, loc=loc, rot=(0.0, tilt_y, 0.0), bevel_width=0.0, split_angle_deg=0)

def make_reticle_plane(name, size, mat, col, parent, loc=(0, 0, 0)):
    h = size * 0.5
    bm = bmesh.new()
    uv = bm.loops.layers.uv.verify()
    v = [bm.verts.new((0.0, -h, -h)), bm.verts.new((0.0, h, -h)), bm.verts.new((0.0, h, h)), bm.verts.new((0.0, -h, h))]
    f = bm.faces.new(v)
    f.loops[0][uv].uv = (0.0, 0.0); f.loops[1][uv].uv = (1.0, 0.0)
    f.loops[2][uv].uv = (1.0, 1.0); f.loops[3][uv].uv = (0.0, 1.0)
    return finish_mesh(bm, name, mat, col, parent=parent, loc=loc, bevel_width=0.0, split_angle_deg=0)

# ----------------------------------------------------------------------------
# SHARED MOUNT & TURRET MODULES + ANIMATION NLA CLIP BUILDER (Anim_Zoom)
# ----------------------------------------------------------------------------
def add_rail_mount(root, length, top_z, mats, col, qd=True, dual_screw=False, body_mat=None):
    m = body_mat or mats['anodized']
    bm = bmesh.new()
    bm_add_box(bm, (0.0, 0.0, 0.004), (length, 0.028, 0.008))
    if top_z > 0.010:
        nh = top_z - 0.007
        bm_add_box(bm, (0.0, 0.0, 0.007 + nh * 0.5), (length * 0.72, 0.022, nh))
    ensure_box_uv(bm)
    finish_mesh(bm, f"{root.name}_Mount", m, col, parent=root)

    bm_c = bmesh.new()
    bm_add_box(bm_c, (0.0, 0.0155, 0.0045), (length * 0.88, 0.006, 0.011))
    if qd:
        bm_add_box(bm_c, (-length * 0.22, 0.020, 0.004), (0.026, 0.005, 0.009))
    ensure_box_uv(bm_c)
    finish_mesh(bm_c, f"{root.name}_Clamp", mats['gunmetal'], col, parent=root)

    bm_s = bmesh.new()
    if qd:
        bm_add_cyl(bm_s, -0.018, 0.018, 0.0045, 14, axis='Y')
        for f in bm_s.faces:
            for lp in f.loops:
                lp.vert.co.z += 0.004
    elif dual_screw:
        for sx in (-length * 0.30, length * 0.30):
            mat_t = Matrix.Translation((sx, 0.0, 0.004)) @ Matrix.Rotation(-math.pi * 0.5, 4, 'X')
            bmesh.ops.create_cone(bm_s, cap_ends=True, cap_tris=False, segments=12, radius1=0.0055, radius2=0.0055, depth=0.036, matrix=mat_t)
    ensure_box_uv(bm_s)
    finish_mesh(bm_s, f"{root.name}_Screws", mats['steel'], col, parent=root, bevel_width=0.00015)

def add_scope_rings(root, ring_xs, tube_r, opt_z, mats, col, body_mat=None):
    m = body_mat or mats['anodized']
    rr = tube_r + 0.0055
    for i, rx in enumerate(ring_xs):
        bm = bmesh.new()
        bm_add_revolved_x(bm, [(rx - 0.011, rr), (rx + 0.011, rr), (rx + 0.011, tube_r + 0.0004), (rx - 0.011, tube_r + 0.0004)], 24, cz=opt_z)
        leg_h = opt_z - rr + 0.004
        if leg_h > 0.003:
            bm_add_box(bm, (rx, 0.0, 0.006 + leg_h * 0.5), (0.022, 0.024, leg_h))
        finish_mesh(bm, f"{root.name}_Ring_{i}", m, col, parent=root)

    span = (ring_xs[-1] - ring_xs[0]) + 0.032
    mid = 0.5 * (ring_xs[0] + ring_xs[-1])
    bm_b = bmesh.new()
    bm_add_box(bm_b, (mid, 0.0, 0.0045), (span, 0.028, 0.009))
    bm_add_box(bm_b, (mid, 0.0155, 0.005), (span * 0.90, 0.006, 0.011))
    ensure_box_uv(bm_b)
    finish_mesh(bm_b, f"{root.name}_RailBase", m, col, parent=root)

def add_turrets(root, tube_r, opt_z, mats, col, tall=True, parallax=True):
    s = tube_r * 2.15
    bm_sad = bmesh.new()
    bm_add_box(bm_sad, (0.0, 0.0, opt_z), (s, s, s))
    ensure_box_uv(bm_sad)
    finish_mesh(bm_sad, f"{root.name}_Saddle", mats['gunmetal'], col, parent=root)

    tr, th = (0.011, 0.017) if tall else (0.009, 0.011)
    # Elevation & Windage drums (with MIL scale texture)
    bm_ew = bmesh.new()
    bmesh.ops.create_cone(bm_ew, cap_ends=True, cap_tris=False, segments=24, radius1=tr, radius2=tr, depth=th,
                          matrix=Matrix.Translation((0.0, 0.0, opt_z + s * 0.5 + 0.003 + th * 0.5)))
    bmesh.ops.create_cone(bm_ew, cap_ends=True, cap_tris=False, segments=24, radius1=tr * 0.95, radius2=tr * 0.95, depth=th * 0.9,
                          matrix=Matrix.Translation((0.0, -(s * 0.5 + th * 0.45), opt_z)) @ Matrix.Rotation(-math.pi * 0.5, 4, 'X'))
    ensure_box_uv(bm_ew)
    finish_mesh(bm_ew, f"{root.name}_Turrets", mats['turret'], col, parent=root, bevel_width=0.0002)

    if parallax:
        bm_p = bmesh.new()
        bmesh.ops.create_cone(bm_p, cap_ends=True, cap_tris=False, segments=22, radius1=tr * 0.98, radius2=tr * 0.98, depth=0.014,
                              matrix=Matrix.Rotation(-math.pi * 0.5, 4, 'X'))
        ensure_box_uv(bm_p)
        return finish_mesh(bm_p, f"{root.name}_Anim_ParallaxDial", mats['knurl'], col, parent=root, loc=(0.0, s * 0.5 + 0.007, opt_z), bevel_width=0.0002)
    return None

def assign_zoom_nla(obj, data_path, val_start, val_end):
    if obj is None:
        return
    if obj.animation_data is None:
        obj.animation_data_create()
    act = bpy.data.actions.new(name=f"{obj.name}_ZoomAct")
    act.use_fake_user = True
    obj.animation_data.action = act

    setattr(obj, data_path, val_start)
    obj.keyframe_insert(data_path=data_path, frame=1)
    setattr(obj, data_path, val_end)
    obj.keyframe_insert(data_path=data_path, frame=60)

    track = obj.animation_data.nla_tracks.new()
    track.name = 'Anim_Zoom'
    strip = track.strips.new('Anim_Zoom', 1, act)
    strip.name = 'Anim_Zoom'
    obj.animation_data.action = None
    setattr(obj, data_path, val_start)

# ----------------------------------------------------------------------------
# BUILDERS: 5 RED DOTS + ALL SCOPES
# ----------------------------------------------------------------------------
def build_reddot(spec, mats, col):
    rel_path, root_name, style = spec
    root = make_empty(root_name, None, col, size=0.022)
    ret_obj = None

    if style == 'tube':
        opt_z = 0.0375
        add_rail_mount(root, 0.056, opt_z - 0.017, mats, col, qd=True)
        bm = bmesh.new()
        bm_add_revolved_x(bm, [
            (-0.036, 0.0185), (-0.022, 0.0185), (-0.016, 0.0170), (0.014, 0.0170), (0.020, 0.0195), (0.038, 0.0195),
            (0.038, 0.0165), (0.022, 0.0165), (0.016, 0.0145), (-0.016, 0.0145), (-0.022, 0.0160), (-0.036, 0.0160)
        ], 32, cz=opt_z)
        finish_mesh(bm, f"{root_name}_Housing", mats['anodized'], col, parent=root)

        bm_d = bmesh.new()
        bm_add_cyl(bm_d, -0.007, 0.007, 0.0085, 18, axis='Y')
        ensure_box_uv(bm_d)
        dial = finish_mesh(bm_d, f"{root_name}_Anim_BrightnessDial", mats['knurl'], col, parent=root, loc=(0.004, -0.016, opt_z + 0.013))
        make_lens_disc(f"{root_name}_Lens", 0.0162, mats['lens_rd'], col, root, loc=(0.026, 0.0, opt_z), tilt_y=-0.08)
        ret_obj = make_reticle_plane('RedDot_Reticle', 0.020, mats['ret_dot'], col, root, loc=(0.0, 0.0, opt_z))
        make_empty(f"{root_name}_Socket_Reticle_Center", root, col, loc=(0.0, 0.0, opt_z))
        make_empty(f"{root_name}_Socket_ADS_Camera", root, col, loc=(-0.020, 0.0, opt_z))
        assign_zoom_nla(dial, 'rotation_euler', (0.0, 0.0, 0.0), (0.0, 1.6, 0.0))
        assign_zoom_nla(ret_obj, 'scale', (1.0, 1.0, 1.0), (1.0, 1.18, 1.18))

    elif style == 'holo':
        opt_z = 0.039
        add_rail_mount(root, 0.068, 0.015, mats, col, qd=True)
        bm_p = bmesh.new()
        bm_add_box(bm_p, (0.018, 0.0, 0.018), (0.040, 0.034, 0.018))
        ensure_box_uv(bm_p)
        finish_mesh(bm_p, f"{root_name}_BatteryPod", mats['anodized'], col, parent=root)
        make_hollow_hood(f"{root_name}_InnerFrame", 0.038, 0.034, 0.030, 0.026, 0.044, 0.004, mats['gunmetal'], col, root, loc=(-0.004, 0.0, opt_z))
        make_hollow_hood(f"{root_name}_OuterHood",  0.044, 0.040, 0.039, 0.035, 0.052, 0.005, mats['anodized'], col, root, loc=(-0.004, 0.0, opt_z))

        bm_d = bmesh.new()
        bm_add_cyl(bm_d, -0.003, 0.003, 0.0055, 14, axis='Y')
        ensure_box_uv(bm_d)
        dial = finish_mesh(bm_d, f"{root_name}_Anim_BrightnessDial", mats['steel'], col, parent=root, loc=(0.005, -0.021, opt_z - 0.005))
        make_lens_disc(f"{root_name}_Lens", 0.013, mats['lens_rd'], col, root, loc=(0.014, 0.0, opt_z), tilt_y=-0.05)
        ret_obj = make_reticle_plane('RedDot_Reticle', 0.024, mats['ret_holo'], col, root, loc=(-0.004, 0.0, opt_z))
        make_empty(f"{root_name}_Socket_Reticle_Center", root, col, loc=(-0.004, 0.0, opt_z))
        make_empty(f"{root_name}_Socket_ADS_Camera", root, col, loc=(-0.026, 0.0, opt_z))
        assign_zoom_nla(dial, 'rotation_euler', (0.0, 0.0, 0.0), (0.0, 1.8, 0.0))
        assign_zoom_nla(ret_obj, 'scale', (1.0, 1.0, 1.0), (1.0, 1.15, 1.15))

    elif style == 'reflex':
        opt_z = 0.034
        add_rail_mount(root, 0.048, 0.019, mats, col, qd=False, dual_screw=True, body_mat=mats['fde_tan'])
        bm_b = bmesh.new()
        bm_add_box(bm_b, (0.0, 0.0, 0.020), (0.046, 0.028, 0.007))
        ensure_box_uv(bm_b)
        finish_mesh(bm_b, f"{root_name}_Deck", mats['fde_tan'], col, parent=root)
        make_hollow_hood(f"{root_name}_Hood", 0.032, 0.026, 0.026, 0.021, 0.014, 0.007, mats['fde_tan'], col, root, loc=(0.010, 0.0, opt_z))

        bm_d = bmesh.new()
        bm_add_cyl(bm_d, -0.002, 0.002, 0.004, 12, axis='Y')
        ensure_box_uv(bm_d)
        dial = finish_mesh(bm_d, f"{root_name}_Anim_BrightnessDial", mats['steel'], col, parent=root, loc=(-0.008, 0.015, 0.021))
        make_lens_disc(f"{root_name}_Lens", 0.0115, mats['lens_rd'], col, root, loc=(0.012, 0.0, opt_z), tilt_y=-0.06)
        ret_obj = make_reticle_plane('RedDot_Reticle', 0.019, mats['ret_ref'], col, root, loc=(0.006, 0.0, opt_z))
        make_empty(f"{root_name}_Socket_Reticle_Center", root, col, loc=(0.006, 0.0, opt_z))
        make_empty(f"{root_name}_Socket_ADS_Camera", root, col, loc=(-0.016, 0.0, opt_z))
        assign_zoom_nla(dial, 'rotation_euler', (0.0, 0.0, 0.0), (0.0, 1.5, 0.0))
        assign_zoom_nla(ret_obj, 'scale', (1.0, 1.0, 1.0), (1.0, 1.18, 1.18))

    elif style == 'micro':
        opt_z = 0.039
        bm_r = bmesh.new()
        bm_add_box(bm_r, (0.0, 0.0, 0.0035), (0.044, 0.026, 0.007))
        bm_add_box(bm_r, ( 0.014, 0.0, 0.015), (0.011, 0.020, 0.018))
        bm_add_box(bm_r, (-0.014, 0.0, 0.015), (0.011, 0.020, 0.018))
        ensure_box_uv(bm_r)
        finish_mesh(bm_r, f"{root_name}_Riser", mats['anodized'], col, parent=root)

        bm_t = bmesh.new()
        bm_add_revolved_x(bm_t, [(-0.028, 0.0145), (0.028, 0.0145), (0.028, 0.0120), (-0.028, 0.0120)], 28, cz=opt_z)
        finish_mesh(bm_t, f"{root_name}_Tube", mats['anodized'], col, parent=root)

        bm_d = bmesh.new()
        bm_add_cyl(bm_d, -0.005, 0.005, 0.007, 14, axis='Y')
        ensure_box_uv(bm_d)
        dial = finish_mesh(bm_d, f"{root_name}_Anim_BrightnessDial", mats['knurl'], col, parent=root, loc=(-0.004, -0.014, opt_z - 0.006))
        make_lens_disc(f"{root_name}_Lens", 0.0118, mats['lens_rd'], col, root, loc=(0.022, 0.0, opt_z), tilt_y=-0.06)
        ret_obj = make_reticle_plane('RedDot_Reticle', 0.016, mats['ret_dot'], col, root, loc=(0.0, 0.0, opt_z))
        make_empty(f"{root_name}_Socket_Reticle_Center", root, col, loc=(0.0, 0.0, opt_z))
        make_empty(f"{root_name}_Socket_ADS_Camera", root, col, loc=(-0.018, 0.0, opt_z))
        assign_zoom_nla(dial, 'rotation_euler', (0.0, 0.0, 0.0), (0.0, 1.6, 0.0))
        assign_zoom_nla(ret_obj, 'scale', (1.0, 1.0, 1.0), (1.0, 1.15, 1.15))

    elif style == 'okp7':
        opt_z = 0.036
        add_rail_mount(root, 0.060, 0.015, mats, col, qd=True)
        bm_f = bmesh.new()
        # โครงเปิดโปร่งแบบ OKP-7 (เสาค้ำฝั่งซ้าย + หลังคาบางโค้งครอบเลนส์)
        bm_add_box(bm_f, (0.0, 0.0, 0.018), (0.056, 0.026, 0.007))
        bm_add_box(bm_f, (0.012, 0.015, opt_z - 0.006), (0.024, 0.004, 0.022))
        bm_add_box(bm_f, (0.012, 0.0, opt_z + 0.014), (0.022, 0.030, 0.003))
        ensure_box_uv(bm_f)
        finish_mesh(bm_f, f"{root_name}_OpenFrame", mats['gunmetal'], col, parent=root)

        bm_d = bmesh.new()
        bm_add_cyl(bm_d, -0.003, 0.003, 0.005, 14, axis='Y')
        ensure_box_uv(bm_d)
        dial = finish_mesh(bm_d, f"{root_name}_Anim_BrightnessDial", mats['steel'], col, parent=root, loc=(-0.015, 0.014, 0.018))
        make_lens_disc(f"{root_name}_Lens", 0.013, mats['lens_rd'], col, root, loc=(0.012, 0.0, opt_z), tilt_y=-0.04)
        ret_obj = make_reticle_plane('RedDot_Reticle', 0.021, mats['ret_okp7'], col, root, loc=(0.004, 0.0, opt_z))
        make_empty(f"{root_name}_Socket_Reticle_Center", root, col, loc=(0.004, 0.0, opt_z))
        make_empty(f"{root_name}_Socket_ADS_Camera", root, col, loc=(-0.020, 0.0, opt_z))
        assign_zoom_nla(dial, 'rotation_euler', (0.0, 0.0, 0.0), (0.0, 1.5, 0.0))

    return root, ret_obj

def build_scope(spec, mats, col):
    rel_path, root_name, kind, cfg = spec
    root = make_empty(root_name, None, col, size=0.022)
    L, r_main, r_obj, r_oc, opt_z = cfg['len'], cfg['tube_r'], cfg['obj_r'], cfg['oc_r'], cfg['opt_z']
    hx = L * 0.5
    body_mat = mats[cfg.get('body_mat', 'anodized')]

    if kind == 'thermal':
        add_rail_mount(root, 0.105, 0.016, mats, col, qd=True)
        bm = bmesh.new()
        bm_add_revolved_x(bm, [
            (-0.110, 0.021), (-0.065, 0.021), (-0.045, 0.025), (0.060, 0.025), (0.080, 0.029), (0.115, 0.029),
            (0.115, 0.025), (0.080, 0.025), (0.060, 0.021), (-0.045, 0.021), (-0.065, 0.018), (-0.110, 0.018)
        ], 32, cz=opt_z)
        finish_mesh(bm, f"{root_name}_CoreTube", mats['anodized'], col, parent=root)

        bm_ar = bmesh.new()
        bm_add_box(bm_ar, (0.010, 0.0, opt_z + 0.027), (0.110, 0.042, 0.012))
        bm_add_box(bm_ar, (0.010, 0.026, opt_z), (0.110, 0.010, 0.036))
        bm_add_box(bm_ar, (0.010, -0.026, opt_z), (0.110, 0.010, 0.036))
        ensure_box_uv(bm_ar)
        finish_mesh(bm_ar, f"{root_name}_Armor", mats['od_green'], col, parent=root)

        bm_zr = bmesh.new()
        bm_add_revolved_x(bm_zr, [(0.072, 0.0315), (0.092, 0.0315), (0.092, 0.0285), (0.072, 0.0285)], 32, cz=0.0)
        zoom_ring = finish_mesh(bm_zr, f"{root_name}_Anim_ZoomRing", mats['knurl'], col, parent=root, loc=(0.0, 0.0, opt_z))
        bm_tl = bmesh.new(); bm_add_box(bm_tl, (0.0, 0.0, 0.035), (0.008, 0.006, 0.010)); ensure_box_uv(bm_tl)
        finish_mesh(bm_tl, f"{root_name}_Anim_ThrowLever", mats['gunmetal'], col, parent=zoom_ring)

        bm_er = bmesh.new()
        bm_add_revolved_x(bm_er, [(-0.008, 0.020), (0.008, 0.020), (0.008, 0.017), (-0.008, 0.017)], 24, cz=0.0)
        erector = finish_mesh(bm_er, f"{root_name}_Anim_ZoomLens", mats['gunmetal'], col, parent=root, loc=(0.0, 0.0, opt_z))

        make_lens_disc(f"{root_name}_Lens_Obj", 0.0245, mats['lens_th'], col, root, loc=(0.105, 0.0, opt_z))
        make_lens_disc(f"{root_name}_Lens_Oc",  0.0175, mats['lens_sc'], col, root, loc=(-0.100, 0.0, opt_z))
        make_reticle_plane(f"{root_name}_Reticle", 0.036, mats['ret_th'], col, root, loc=(-0.015, 0.0, opt_z))
        make_empty(f"{root_name}_Socket_ADS_Camera", root, col, loc=(-0.040, 0.0, opt_z))

        assign_zoom_nla(zoom_ring, 'rotation_euler', (0.0, 0.0, 0.0), (2.1, 0.0, 0.0))
        assign_zoom_nla(erector,   'location',       (-0.02, 0.0, opt_z), (0.02, 0.0, opt_z))
        return root

    if kind == 'prism':
        add_rail_mount(root, L * 0.56, opt_z - r_main * 0.78, mats, col, qd=False, dual_screw=True, body_mat=body_mat)
        bm_h = bmesh.new()
        bm_add_revolved_x(bm_h, [
            (-hx, r_oc), (-hx * 0.45, r_oc), (-hx * 0.25, r_main), (hx * 0.35, r_main), (hx * 0.55, r_obj), (hx, r_obj),
            (hx, r_obj - 0.0032), (hx * 0.55, r_obj - 0.0035), (hx * 0.35, r_main - 0.0032),
            (-hx * 0.25, r_main - 0.0032), (-hx * 0.45, r_oc - 0.0030), (-hx, r_oc - 0.0030)
        ], 32, cz=opt_z)
        finish_mesh(bm_h, f"{root_name}_Housing", body_mat, col, parent=root)

        if cfg.get('fiber'):
            bm_f = bmesh.new(); bm_add_cyl(bm_f, -L * 0.16, L * 0.20, 0.0036, 12, axis='X')
            finish_mesh(bm_f, f"{root_name}_FiberOptic", mats['fiber_red'], col, parent=root, loc=(0.01, 0.0, opt_z + r_main + 0.008), bevel_width=0.0)
        p_dial = add_turrets(root, r_main, opt_z, mats, col, tall=False, parallax=False)
    else:
        add_scope_rings(root, [-hx * 0.28, hx * 0.28], r_main, opt_z, mats, col, body_mat=body_mat)
        x_front = hx + cfg.get('sunshade', 0.0)
        bm_h = bmesh.new()
        bm_add_revolved_x(bm_h, [
            (-hx, r_oc), (-hx * 0.52, r_oc), (-hx * 0.36, r_main), (hx * 0.38, r_main), (hx * 0.62, r_obj), (x_front, r_obj),
            (x_front, r_obj - 0.0032), (hx * 0.62, r_obj - 0.0035), (hx * 0.38, r_main - 0.0032),
            (hx * 0.10, r_main - 0.0032), (hx * 0.08, r_main - 0.0044), (hx * 0.06, r_main - 0.0032),
            (-hx * 0.36, r_main - 0.0032), (-hx * 0.52, r_oc - 0.0030), (-hx, r_oc - 0.0030)
        ], 36, cz=opt_z)
        finish_mesh(bm_h, f"{root_name}_Housing", body_mat, col, parent=root)
        p_dial = add_turrets(root, r_main, opt_z, mats, col, tall=cfg.get('tall_turret', True), parallax=cfg.get('parallax', True))
        if cfg.get('big_wheel') and p_dial:
            bm_w = bmesh.new(); bm_add_cyl(bm_w, -0.0035, 0.0035, r_main * 1.45, 28, axis='Y'); ensure_box_uv(bm_w)
            finish_mesh(bm_w, f"{root_name}_ParallaxWheel", mats['knurl'], col, parent=p_dial, loc=(0.0, 0.006, 0.0))

        if cfg.get('rangefinder_pod'):
            bm_rf = bmesh.new()
            bm_add_box(bm_rf, (hx * 0.45, -r_obj - 0.008, opt_z), (0.075, 0.022, 0.026))
            bm_add_box(bm_rf, (-hx * 0.30, 0.0, opt_z + r_main + 0.012), (0.038, 0.028, 0.012))
            ensure_box_uv(bm_rf)
            finish_mesh(bm_rf, f"{root_name}_RangefinderPod", mats['gunmetal'], col, parent=root)

    # วงแหวนซูม + คันโยก + เลนส์ภายใน (Animation Anim_Zoom)
    zr_x = -hx * (0.42 if kind == 'prism' else 0.48)
    bm_zr = bmesh.new()
    bm_add_revolved_x(bm_zr, [(zr_x - 0.011, r_oc + 0.0032), (zr_x + 0.011, r_oc + 0.0032), (zr_x + 0.011, r_oc + 0.0002), (zr_x - 0.011, r_oc + 0.0002)], 32, cz=0.0)
    zoom_ring = finish_mesh(bm_zr, f"{root_name}_Anim_ZoomRing", mats['zoom_ring'], col, parent=root, loc=(0.0, 0.0, opt_z))
    bm_tl = bmesh.new(); bm_add_box(bm_tl, (zr_x, 0.0, r_oc + 0.008), (0.007, 0.005, 0.014)); ensure_box_uv(bm_tl)
    finish_mesh(bm_tl, f"{root_name}_Anim_ThrowLever", mats['gunmetal'], col, parent=zoom_ring)

    bm_er = bmesh.new()
    bm_add_revolved_x(bm_er, [(-0.007, r_main - 0.0034), (0.007, r_main - 0.0034), (0.007, r_main - 0.0052), (-0.007, r_main - 0.0052)], 24, cz=0.0)
    erector = finish_mesh(bm_er, f"{root_name}_Anim_ZoomLens", mats['gunmetal'], col, parent=root, loc=(0.0, 0.0, opt_z))
    make_lens_disc(f"{root_name}_ZoomGlass", r_main - 0.0052, mats['lens_sc'], col, erector)

    make_lens_disc(f"{root_name}_Lens_Obj", r_obj - 0.0034, mats['lens_sc'], col, root, loc=(hx * 0.88, 0.0, opt_z))
    make_lens_disc(f"{root_name}_Lens_Oc",  r_oc  - 0.0032, mats['lens_sc'], col, root, loc=(-hx * 0.90, 0.0, opt_z))
    make_reticle_plane(f"{root_name}_Reticle", (r_main - 0.004) * 2.0, mats[cfg['ret']], col, root, loc=(-hx * 0.14, 0.0, opt_z))
    make_empty(f"{root_name}_Socket_ADS_Camera", root, col, loc=(-hx * 0.32, 0.0, opt_z))

    assign_zoom_nla(zoom_ring, 'rotation_euler', (0.0, 0.0, 0.0), (2.4, 0.0, 0.0))
    assign_zoom_nla(erector,   'location',       (-0.022, 0.0, opt_z), (0.024, 0.0, opt_z))
    if p_dial is not None:
        assign_zoom_nla(p_dial, 'rotation_euler', (0.0, 0.0, 0.0), (0.0, 1.8, 0.0))
    return root

# ----------------------------------------------------------------------------
# VERSION-AGNOSTIC SINGLE-RUN BATCH GLB EXPORT
# ----------------------------------------------------------------------------
def resolve_export_dir():
    if EXPORT_DIR.startswith("//") and not bpy.data.filepath:
        return os.path.join(os.path.expanduser("~"), "Desktop", "GLB")
    return bpy.path.abspath(EXPORT_DIR)

def export_single_root_glb(root_obj, filepath):
    if bpy.context.object and bpy.context.object.mode != 'OBJECT':
        bpy.ops.object.mode_set(mode='OBJECT')

    bpy.context.scene.frame_set(1)
    saved_loc = root_obj.location.copy()
    root_obj.location = (0.0, 0.0, 0.0)
    bpy.ops.object.select_all(action='DESELECT')

    def select_tree(obj):
        obj.select_set(True)
        for ch in obj.children:
            select_tree(ch)

    select_tree(root_obj)
    bpy.context.view_layer.objects.active = root_obj
    os.makedirs(os.path.dirname(filepath), exist_ok=True)

    op_props = set(bpy.ops.export_scene.gltf.get_rna_type().properties.keys())
    kwargs = {
        'filepath': filepath,
        'export_format': 'GLB',
        'use_selection': True,
        'export_yup': True,
        'export_apply': True,
        'export_animations': True,
        'export_extras': True,
        'export_nla_strips_merged_animation_name': 'Anim_Zoom',
    }
    if 'export_animation_mode' in op_props:
        kwargs['export_animation_mode'] = 'NLA_TRACKS'
    elif 'export_nla_strips' in op_props:
        kwargs['export_nla_strips'] = True

    bpy.ops.export_scene.gltf(**{k: v for k, v in kwargs.items() if k in op_props})
    root_obj.location = saved_loc

# ----------------------------------------------------------------------------
# MAIN BUILD & ONE-SHOT EXPORT
# ----------------------------------------------------------------------------
REDDOT_SPECS = [
    ('AUG/AUG_06_RedDot.glb',  'AUG_RedDot_Root',    'tube'),
    ('AUG/RedDot_Holo.glb',    'AUG_RedDot_Holo',    'holo'),
    ('AUG/RedDot_Reflex.glb',  'AUG_RedDot_Reflex',  'reflex'),
    ('AUG/RedDot_MicroT2.glb', 'AUG_RedDot_MicroT2', 'micro'),
    ('AUG/RedDot_OKP7.glb',    'AUG_RedDot_OKP7',    'okp7'),
]

SCOPE_SPECS = [
    ('Scope/x2.glb',          'AUG_Scope_x02',         'prism',   {'len': 0.135, 'tube_r': 0.017, 'obj_r': 0.019, 'oc_r': 0.018, 'opt_z': 0.039, 'ret': 'ret_prism', 'fiber': False}),
    ('Scope/x3.glb',          'AUG_Scope_x03',         'prism',   {'len': 0.145, 'tube_r': 0.018, 'obj_r': 0.020, 'oc_r': 0.019, 'opt_z': 0.039, 'ret': 'ret_prism', 'fiber': False, 'body_mat': 'gunmetal'}),
    ('Scope/x4.glb',          'AUG_Scope_x04',         'prism',   {'len': 0.158, 'tube_r': 0.018, 'obj_r': 0.022, 'oc_r': 0.019, 'opt_z': 0.040, 'ret': 'ret_prism', 'fiber': True}),
    ('Scope/x5.glb',          'AUG_Scope_x05',         'prism',   {'len': 0.172, 'tube_r': 0.019, 'obj_r': 0.023, 'oc_r': 0.020, 'opt_z': 0.040, 'ret': 'ret_mil',   'fiber': True,  'body_mat': 'fde_tan'}),
    ('Scope/x6.glb',          'AUG_Scope_x06',         'tube',    {'len': 0.255, 'tube_r': 0.016, 'obj_r': 0.019, 'oc_r': 0.020, 'opt_z': 0.040, 'ret': 'ret_prism', 'tall_turret': False, 'parallax': False}),
    ('Scope/x7.glb',          'AUG_Scope_x07',         'tube',    {'len': 0.275, 'tube_r': 0.016, 'obj_r': 0.022, 'oc_r': 0.020, 'opt_z': 0.040, 'ret': 'ret_mil',   'tall_turret': True,  'parallax': True}),
    ('Scope/x8.glb',          'AUG_Scope_x08',         'tube',    {'len': 0.295, 'tube_r': 0.017, 'obj_r': 0.024, 'oc_r': 0.021, 'opt_z': 0.041, 'ret': 'ret_mil',   'tall_turret': True,  'parallax': True, 'body_mat': 'fde_tan'}),
    ('Scope/x10.glb',         'AUG_Scope_x10',         'tube',    {'len': 0.320, 'tube_r': 0.017, 'obj_r': 0.026, 'oc_r': 0.021, 'opt_z': 0.042, 'ret': 'ret_mil',   'tall_turret': True,  'parallax': True}),
    ('Scope/x12.glb',         'AUG_Scope_x12',         'tube',    {'len': 0.340, 'tube_r': 0.017, 'obj_r': 0.028, 'oc_r': 0.021, 'opt_z': 0.043, 'ret': 'ret_elr',   'tall_turret': True,  'parallax': True, 'sunshade': 0.03}),
    ('Scope/x16.glb',         'AUG_Scope_x16',         'tube',    {'len': 0.360, 'tube_r': 0.018, 'obj_r': 0.030, 'oc_r': 0.022, 'opt_z': 0.044, 'ret': 'ret_elr',   'tall_turret': True,  'parallax': True, 'sunshade': 0.04}),
    ('Scope/x20.glb',         'AUG_Scope_x20',         'tube',    {'len': 0.380, 'tube_r': 0.018, 'obj_r': 0.031, 'oc_r': 0.022, 'opt_z': 0.045, 'ret': 'ret_elr',   'tall_turret': True,  'parallax': True, 'big_wheel': True, 'sunshade': 0.045}),
    ('Scope/x24.glb',         'AUG_Scope_x24',         'tube',    {'len': 0.400, 'tube_r': 0.018, 'obj_r': 0.032, 'oc_r': 0.022, 'opt_z': 0.046, 'ret': 'ret_elr',   'tall_turret': True,  'parallax': True, 'big_wheel': True, 'sunshade': 0.055, 'body_mat': 'gunmetal'}),
    ('Scope/x32.glb',         'AUG_Scope_x32',         'tube',    {'len': 0.425, 'tube_r': 0.019, 'obj_r': 0.034, 'oc_r': 0.023, 'opt_z': 0.048, 'ret': 'ret_elr',   'tall_turret': True,  'parallax': True, 'big_wheel': True, 'sunshade': 0.065, 'rangefinder_pod': True}),
    ('Scope/v1_4.glb',        'AUG_Scope_v1_4',        'tube',    {'len': 0.245, 'tube_r': 0.016, 'obj_r': 0.018, 'oc_r': 0.020, 'opt_z': 0.040, 'ret': 'ret_prism', 'tall_turret': False, 'parallax': False, 'body_mat': 'fde_tan'}),
    ('Scope/v2_6.glb',        'AUG_Scope_v2_6',        'tube',    {'len': 0.260, 'tube_r': 0.016, 'obj_r': 0.020, 'oc_r': 0.020, 'opt_z': 0.040, 'ret': 'ret_prism', 'tall_turret': False, 'parallax': False}),
    ('Scope/v3_9.glb',        'AUG_Scope_v3_9',        'tube',    {'len': 0.285, 'tube_r': 0.016, 'obj_r': 0.023, 'oc_r': 0.020, 'opt_z': 0.041, 'ret': 'ret_mil',   'tall_turret': True,  'parallax': False}),
    ('Scope/v4_12.glb',       'AUG_Scope_v4_12',       'tube',    {'len': 0.330, 'tube_r': 0.017, 'obj_r': 0.026, 'oc_r': 0.021, 'opt_z': 0.043, 'ret': 'ret_mil',   'tall_turret': True,  'parallax': True}),
    ('Scope/v6_24.glb',       'AUG_Scope_v6_24',       'tube',    {'len': 0.385, 'tube_r': 0.018, 'obj_r': 0.031, 'oc_r': 0.022, 'opt_z': 0.045, 'ret': 'ret_elr',   'tall_turret': True,  'parallax': True, 'big_wheel': True, 'sunshade': 0.04}),
    ('Scope/v8_32.glb',       'AUG_Scope_v8_32',       'tube',    {'len': 0.420, 'tube_r': 0.019, 'obj_r': 0.034, 'oc_r': 0.023, 'opt_z': 0.048, 'ret': 'ret_elr',   'tall_turret': True,  'parallax': True, 'big_wheel': True, 'sunshade': 0.06}),
    ('Scope/rangefinder.glb', 'AUG_Scope_Rangefinder', 'tube',    {'len': 0.305, 'tube_r': 0.017, 'obj_r': 0.025, 'oc_r': 0.021, 'opt_z': 0.042, 'ret': 'ret_mil',   'tall_turret': True,  'parallax': True, 'rangefinder_pod': True}),
    ('Scope/smart_x4.glb',    'AUG_Scope_Smart_x04',   'tube',    {'len': 0.270, 'tube_r': 0.017, 'obj_r': 0.023, 'oc_r': 0.020, 'opt_z': 0.041, 'ret': 'ret_prism', 'tall_turret': True,  'parallax': False, 'rangefinder_pod': True, 'body_mat': 'gunmetal'}),
    ('Scope/thermal_x4.glb',  'AUG_Scope_Thermal_x04', 'thermal', {'len': 0.225, 'tube_r': 0.022, 'obj_r': 0.026, 'oc_r': 0.019, 'opt_z': 0.041, 'ret': 'ret_th'}),
]

def main():
    if CLEAR_SCENE:
        clear_all()
    if hasattr(bpy.context.scene, 'render'):
        bpy.context.scene.render.fps = 60
    bpy.context.scene.frame_start = 1
    bpy.context.scene.frame_end = 60

    mats = create_materials()
    col_rd = get_collection('Optics_RedDots')
    col_sc = get_collection('Optics_Scopes')
    base_dir = resolve_export_dir()
    exported = 0

    for i, spec in enumerate(REDDOT_SPECS):
        rel_path, root_name, _ = spec
        root, ret_obj = build_reddot(spec, mats, col_rd)
        if EXPORT_GLBS:
            export_single_root_glb(root, os.path.join(base_dir, rel_path))
            exported += 1
        if ret_obj:
            ret_obj.name = f"{root_name}_Reticle"  # คืนชื่อเฉพาะตัวหลัง Export เพื่อไม่ให้ตัวถัดไปติด .001
        root.location = (0.0, i * 0.14, 0.0)

    for i, spec in enumerate(SCOPE_SPECS):
        rel_path, root_name, _, _ = spec
        root = build_scope(spec, mats, col_sc)
        if EXPORT_GLBS:
            export_single_root_glb(root, os.path.join(base_dir, rel_path))
            exported += 1
        row, col_i = i // 4, i % 4
        root.location = (0.45 + row * 0.55, col_i * 0.16, 0.0)

    bpy.context.scene.frame_set(1)
    if EXPORT_GLBS:
        print(f"[Optics] Exported ALL {exported} GLB files in one shot to: {base_dir}")
    print("[Optics] Modular Red Dots & Scopes scene generated successfully.")

if __name__ == '__main__':
    main()# ============================================================================
# Optics & Scopes Modular Pack — High-Detail Blender Generator (Single-Run Batch GLB)
# Compatible with Three.js / CustomWeapons.js / Gunsmith3D.js pipeline
#
# Coordinate System (Blender -> glTF +Y Up -> core.rotation.y = Math.PI/2):
#   +X = Forward (Objective / Muzzle) | -X = Rear (Ocular / Eye)
#   +Z = Up | -Z = Down (Picatinny Rail Clamp Base at Z = 0)
#   -Y = Right (Windage Turret) | +Y = Left (Parallax / QD Lever)
# Scale: 1 Blender Unit = 1 Meter
# ============================================================================

import bpy
import bmesh
import math
import os
import numpy as np
from mathutils import Vector, Matrix

# ----------------------------------------------------------------------------
# CONFIGURATION (รันครั้งเดียว Export ครบทุกไฟล์ .glb อัตโนมัติ)
# ----------------------------------------------------------------------------
CLEAR_SCENE = True               # True = ล้างวัตถุเดิมในฉากก่อนสร้างใหม่
EXPORT_GLBS = True               # True = Export ไฟล์ .glb ทั้ง 24 ไฟล์อัตโนมัติในรอบเดียว
EXPORT_DIR  = "//GLB"            # โฟลเดอร์ปลายทาง (จะสร้างโฟลเดอร์ AUG/ และ Scope/ ข้างใน)

# ----------------------------------------------------------------------------
# SCENE & COLLECTION HELPERS (รองรับ Blender 3.6 - 5.x)
# ----------------------------------------------------------------------------
def clear_all():
    if bpy.context.object and bpy.context.object.mode != 'OBJECT':
        bpy.ops.object.mode_set(mode='OBJECT')
    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    for col in list(bpy.data.collections):
        bpy.data.collections.remove(col)
    for mesh in list(bpy.data.meshes):
        if mesh.users == 0:
            bpy.data.meshes.remove(mesh)
    for mat in list(bpy.data.materials):
        if mat.users == 0:
            bpy.data.materials.remove(mat)
    for img in list(bpy.data.images):
        if img.users == 0:
            bpy.data.images.remove(img)
    for act in list(bpy.data.actions):
        if act.users == 0:
            bpy.data.actions.remove(act)

def get_collection(name, parent=None):
    col = bpy.data.collections.get(name)
    if col is None:
        col = bpy.data.collections.new(name)
        if parent is None:
            bpy.context.scene.collection.children.link(col)
        else:
            parent.children.link(col)
    return col

def link_obj(obj, col):
    for c in list(obj.users_collection):
        c.objects.unlink(obj)
    col.objects.link(obj)
    return obj

def make_empty(name, parent, col, loc=(0, 0, 0), rot=(0, 0, 0), size=0.016):
    emp = bpy.data.objects.new(name, None)
    emp.empty_display_type = 'PLAIN_AXES'
    emp.empty_display_size = size
    emp.location = loc
    emp.rotation_euler = rot
    link_obj(emp, col)
    if parent:
        emp.parent = parent
    return emp

# ----------------------------------------------------------------------------
# PACKED TEXTURES + PBR MATERIALS (ฝังภาพ PNG ลงในไฟล์ .glb จริง)
# ----------------------------------------------------------------------------
def set_bsdf(bsdf, names, value):
    for n in names:
        if n in bsdf.inputs:
            bsdf.inputs[n].default_value = value
            return bsdf.inputs[n]
    return None

def get_bsdf_input(bsdf, names):
    for n in names:
        if n in bsdf.inputs:
            return bsdf.inputs[n]
    return None

def set_blend_mode(mat):
    if hasattr(mat, 'blend_method'):
        mat.blend_method = 'BLEND'
    if hasattr(mat, 'shadow_method'):
        mat.shadow_method = 'NONE'
    if hasattr(mat, 'surface_render_method'):
        mat.surface_render_method = 'BLENDED'
    mat.use_backface_culling = False

def pack_image(name, rgba, colorspace='sRGB'):
    h, w, _ = rgba.shape
    img = bpy.data.images.new(name, width=w, height=h, alpha=True)
    img.colorspace_settings.name = colorspace
    img.pixels.foreach_set(np.clip(rgba, 0.0, 1.0).astype(np.float32).ravel())
    img.update()
    try:
        img.pack()
    except Exception:
        pass
    return img

FONT_5X7 = {
    '0': ["01110","10001","10011","10101","11001","10001","01110"],
    '1': ["00100","01100","00100","00100","00100","00100","01110"],
    '2': ["01110","10001","00001","00110","01000","10000","11111"],
    '3': ["11110","00001","00001","01110","00001","00001","11110"],
    '4': ["00010","00110","01010","10010","11111","00010","00010"],
    '5': ["11111","10000","11110","00001","00001","10001","01110"],
    '6': ["01110","10000","11110","10001","10001","10001","01110"],
    '7': ["11111","00001","00010","00100","01000","01000","01000"],
    '8': ["01110","10001","10001","01110","10001","10001","01110"],
    '9': ["01110","10001","10001","01111","00001","00001","01110"],
    'X': ["10001","01010","00100","00100","00100","01010","10001"],
    'U': ["10001","10001","10001","10001","10001","10001","01110"],
    'P': ["11110","10001","10001","11110","10000","10000","10000"],
    'M': ["10001","11011","10101","10001","10001","10001","10001"],
    'I': ["01110","00100","00100","00100","00100","00100","01110"],
    'L': ["10000","10000","10000","10000","10000","10000","11111"],
    ' ': ["00000","00000","00000","00000","00000","00000","00000"],
}

def stamp_text(arr, text, x0, y0, scale=2, color=(0.95, 0.96, 0.98, 1.0)):
    h, w, _ = arr.shape
    cx = x0
    for ch in text.upper():
        bmp = FONT_5X7.get(ch)
        if bmp:
            for ry, row in enumerate(bmp):
                for rx, bit in enumerate(row):
                    if bit == '1':
                        px0, py0 = cx + rx * scale, y0 + (6 - ry) * scale
                        px1, py1 = min(w, px0 + scale), min(h, py0 + scale)
                        if px1 > 0 and py1 > 0:
                            arr[max(0, py0):py1, max(0, px0):px1] = color
        cx += 6 * scale

def make_metal_pbr(name, base_rgb, metallic=0.88, roughness=0.34, grain=0.04, knurl=False):
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    rng = np.random.default_rng(abs(hash(name)) % (2**31))
    s = 256
    yy, xx = np.mgrid[0:s, 0:s]
    noise = rng.normal(0.0, grain, (s, s))
    streak = rng.normal(0.0, grain * 0.45, (s, 1))
    val = np.clip(1.0 + noise + streak, 0.75, 1.18)

    albedo = np.ones((s, s, 4), dtype=np.float32)
    for c in range(3):
        albedo[..., c] = np.clip(base_rgb[c] * val, 0.0, 1.0)

    r_map = np.clip(roughness + noise * 1.2, 0.14, 0.88)
    b_map = np.clip(0.5 + noise * 2.0, 0.0, 1.0)
    if knurl:
        p = np.minimum(np.abs(np.sin((xx + yy) * 0.36)), np.abs(np.sin((xx - yy) * 0.36)))
        b_map = np.clip(0.16 + p * 0.84, 0.0, 1.0)
        r_map = np.clip(roughness + (1.0 - p) * 0.24, 0.14, 0.90)
        for c in range(3):
            albedo[..., c] *= (0.76 + 0.26 * p)

    rough = np.ones((s, s, 4), dtype=np.float32); rough[..., 0] = rough[..., 1] = rough[..., 2] = r_map
    bump  = np.ones((s, s, 4), dtype=np.float32); bump[..., 0]  = bump[..., 1]  = bump[..., 2]  = b_map

    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get('Principled BSDF')
    set_bsdf(bsdf, ['Metallic'], metallic)

    ta = nt.nodes.new('ShaderNodeTexImage'); ta.image = pack_image(f"{name}_Col", albedo, 'sRGB')
    tr = nt.nodes.new('ShaderNodeTexImage'); tr.image = pack_image(f"{name}_Rgh", rough,  'Non-Color')
    tb = nt.nodes.new('ShaderNodeTexImage'); tb.image = pack_image(f"{name}_Bmp", bump,   'Non-Color')
    bn = nt.nodes.new('ShaderNodeBump')
    bn.inputs['Strength'].default_value = 0.28 if knurl else 0.08
    bn.inputs['Distance'].default_value = 0.0015

    nt.links.new(ta.outputs['Color'], bsdf.inputs['Base Color'])
    nt.links.new(tr.outputs['Color'], bsdf.inputs['Roughness'])
    nt.links.new(tb.outputs['Color'], bn.inputs['Height'])
    nt.links.new(bn.outputs['Normal'], bsdf.inputs['Normal'])
    return mat

def make_scale_mat(name, labels, base_rgb=(0.06, 0.064, 0.072)):
    w, h = 512, 128
    arr = np.zeros((h, w, 4), dtype=np.float32)
    arr[..., 0], arr[..., 1], arr[..., 2], arr[..., 3] = base_rgb[0], base_rgb[1], base_rgb[2], 1.0
    for i in range(48):
        x = int((i / 48) * w)
        tall = 36 if i % 4 == 0 else 18
        arr[8:8 + tall, max(0, x - 1):min(w, x + 2)] = (0.88, 0.90, 0.94, 1.0)
    for idx, lbl in enumerate(labels):
        x = int(((idx + 0.35) / max(1, len(labels))) * w) % (w - 48)
        stamp_text(arr, lbl, x, 56, scale=3, color=(0.96, 0.80, 0.30, 1.0))

    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get('Principled BSDF')
    set_bsdf(bsdf, ['Metallic'], 0.72)
    set_bsdf(bsdf, ['Roughness'], 0.38)
    tex = nt.nodes.new('ShaderNodeTexImage')
    tex.image = pack_image(f"{name}_Scale", arr, 'sRGB')
    nt.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
    return mat

def make_lens_mat(name, tint_rgb=(0.12, 0.70, 0.60), center_alpha=0.05, edge_alpha=0.25):
    s = 256
    yy, xx = np.mgrid[0:s, 0:s]
    nx = (xx - s * 0.5) / (s * 0.5)
    ny = (yy - s * 0.5) / (s * 0.5)
    r = np.clip(np.hypot(nx, ny), 0.0, 1.0)
    glare = np.exp(-((nx - 0.35)**2 + (ny + 0.35)**2) / 0.14) * 0.14

    arr = np.zeros((s, s, 4), dtype=np.float32)
    for c in range(3):
        arr[..., c] = np.clip(tint_rgb[c] * (0.65 + 0.45 * r) + glare * 0.8, 0.0, 1.0)
    arr[..., 3] = np.clip(center_alpha + (r ** 2.6) * (edge_alpha - center_alpha) + glare, 0.03, 0.44)

    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    set_blend_mode(mat)
    nt = mat.node_tree
    bsdf = nt.nodes.get('Principled BSDF')
    set_bsdf(bsdf, ['Metallic'], 0.15)
    set_bsdf(bsdf, ['Roughness'], 0.05)
    set_bsdf(bsdf, ['IOR'], 1.52)
    tex = nt.nodes.new('ShaderNodeTexImage')
    tex.image = pack_image(f"{name}_Lens", arr, 'sRGB')
    nt.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
    nt.links.new(tex.outputs['Alpha'], bsdf.inputs['Alpha'])
    return mat

def make_reticle_mat(name, style='dot', glow_rgb=(1.0, 0.08, 0.05), emission_strength=4.5):
    s = 512
    yy, xx = np.mgrid[0:s, 0:s]
    nx = (xx - s * 0.5) / (s * 0.5)
    ny = (yy - s * 0.5) / (s * 0.5)
    r = np.hypot(nx, ny)
    ax, ay = np.abs(nx), np.abs(ny)

    glow = np.zeros((s, s), dtype=np.float32)
    black = np.zeros((s, s), dtype=np.float32)

    if style == 'dot':
        glow = np.clip(1.0 - np.maximum(0.0, r - 0.036) / 0.020, 0.0, 1.0)
        ring = np.exp(-((r - 0.28) / 0.016) ** 2) * ((ax > 0.07) | (ay > 0.07))
        glow = np.maximum(glow, ring * 0.72)
    elif style == 'holo':
        dot = np.clip(1.0 - np.maximum(0.0, r - 0.024) / 0.015, 0.0, 1.0)
        ring = np.exp(-((r - 0.34) / 0.014) ** 2)
        ticks = (((ax < 0.015) & (r > 0.28) & (r < 0.42)) | ((ay < 0.015) & (r > 0.28) & (r < 0.42))).astype(np.float32)
        glow = np.maximum(dot, np.maximum(ring, ticks))
    elif style == 'reflex':
        tri = ((ny < 0.14) & (ny > -0.14) & (ax < (0.14 - ny) * 0.78) & (ax > (0.14 - ny) * 0.48 - 0.03)).astype(np.float32)
        glow = np.maximum(tri, np.exp(-(r / 0.028) ** 2))
    elif style == 'okp7':
        chev = ((ny < 0.06) & (ny > -0.22) & (np.abs(ax - (-ny) * 0.9) < 0.022)).astype(np.float32)
        wings = ((ay < 0.016) & (ax > 0.22) & (ax < 0.48)).astype(np.float32)
        glow = np.maximum(chev, wings)
    elif style == 'prism':
        h_l = (ay < 0.009) & (ax > 0.15) & (ax < 0.90)
        v_l = (ax < 0.009) & (ny < -0.02) & (ny > -0.90)
        bdc = (ay % 0.11 < 0.010) & (ny < -0.12) & (ny > -0.58) & (ax < 0.08)
        black = (h_l | v_l | bdc).astype(np.float32)
        glow = np.maximum(np.exp(-(r / 0.024) ** 2), np.exp(-((r - 0.12) / 0.014) ** 2) * (ny > -0.06))
    elif style == 'mildot':
        fine = ((ay < 0.006) & (ax < 0.92)) | ((ax < 0.006) & (ay < 0.92))
        thick = ((ay < 0.020) & (ax > 0.56) & (ax < 0.92)) | ((ax < 0.020) & (ay > 0.56) & (ay < 0.92))
        dots = np.zeros_like(r, dtype=bool)
        for k in range(1, 5):
            d = k * 0.11
            dots |= (np.hypot(nx - d, ny) < 0.015) | (np.hypot(nx + d, ny) < 0.015) | (np.hypot(nx, ny - d) < 0.015) | (np.hypot(nx, ny + d) < 0.015)
        black = (fine | thick | dots).astype(np.float32)
        glow = np.exp(-(r / 0.020) ** 2) * 0.95
    elif style == 'elr':
        fine = ((ay < 0.005) & (ax < 0.94)) | ((ax < 0.005) & (ay < 0.94))
        tree = np.zeros_like(r, dtype=bool)
        for row in range(1, 7):
            yp, sp = -row * 0.10, row * 0.085
            tree |= (np.abs(ny - yp) < 0.005) & (ax < sp)
            for c_idx in range(-row, row + 1):
                tree |= np.hypot(nx - c_idx * 0.085, ny - yp) < 0.009
        black = (fine | tree).astype(np.float32)
        glow = np.exp(-(r / 0.016) ** 2)
    elif style == 'thermal':
        bracket = ((ax > 0.16) & (ax < 0.36) & (ay < 0.010)) | ((ay > 0.16) & (ay < 0.36) & (ax < 0.010))
        glow = np.maximum(bracket.astype(np.float32), np.exp(-(r / 0.022) ** 2))

    clip_mask = (r <= 0.96).astype(np.float32)
    col_arr = np.zeros((s, s, 4), dtype=np.float32)
    em_arr  = np.zeros((s, s, 4), dtype=np.float32)
    for c in range(3):
        col_arr[..., c] = glow_rgb[c] * glow + 0.02 * black * (1.0 - glow)
        em_arr[..., c]  = glow_rgb[c] * glow
    col_arr[..., 3] = np.clip(np.maximum(black, glow) * clip_mask, 0.0, 1.0)
    em_arr[..., 3]  = 1.0

    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    set_blend_mode(mat)
    nt = mat.node_tree
    bsdf = nt.nodes.get('Principled BSDF')
    set_bsdf(bsdf, ['Roughness'], 0.2)

    tc = nt.nodes.new('ShaderNodeTexImage'); tc.image = pack_image(f"{name}_Col", col_arr, 'sRGB')
    te = nt.nodes.new('ShaderNodeTexImage'); te.image = pack_image(f"{name}_Em",  em_arr,  'sRGB')
    nt.links.new(tc.outputs['Color'], bsdf.inputs['Base Color'])
    nt.links.new(tc.outputs['Alpha'], bsdf.inputs['Alpha'])
    em_sock = get_bsdf_input(bsdf, ['Emission Color', 'Emission'])
    if em_sock is not None:
        nt.links.new(te.outputs['Color'], em_sock)
    set_bsdf(bsdf, ['Emission Strength'], emission_strength)
    return mat

def create_materials():
    return {
        # เลี่ยงสี 0x1b1f27 / 0x3b4a33 ที่ hideHands() ใน Gunsmith3D.js ใช้ซ่อนมือ
        'anodized':  make_metal_pbr('Optic_AnodizedBlack', (0.052, 0.055, 0.063), metallic=0.88, roughness=0.35),
        'gunmetal':  make_metal_pbr('Optic_Gunmetal',      (0.115, 0.125, 0.145), metallic=0.90, roughness=0.29),
        'fde_tan':   make_metal_pbr('Optic_FDE_Tan',       (0.40,  0.31,  0.22),  metallic=0.35, roughness=0.50),
        'od_green':  make_metal_pbr('Optic_OD_Green',      (0.15,  0.21,  0.14),  metallic=0.40, roughness=0.48),
        'knurl':     make_metal_pbr('Optic_KnurlBlack',    (0.045, 0.048, 0.056), metallic=0.76, roughness=0.44, knurl=True),
        'steel':     make_metal_pbr('Optic_SteelScrew',    (0.45,  0.48,  0.52),  metallic=0.95, roughness=0.22),
        'zoom_ring': make_scale_mat('Optic_ZoomScale',     ['1X', '2X', '4X', '6X', '8X', '12X', '24X']),
        'turret':    make_scale_mat('Optic_TurretScale',   ['0', '2', '4', '6', '8', 'UP', 'MIL']),
        'lens_rd':   make_lens_mat('Optic_LensRedDot',     (0.12, 0.72, 0.58), center_alpha=0.05, edge_alpha=0.22),
        'lens_sc':   make_lens_mat('Optic_LensScope',      (0.14, 0.46, 0.78), center_alpha=0.045, edge_alpha=0.25),
        'lens_th':   make_lens_mat('Optic_LensThermal',    (0.55, 0.42, 0.16), center_alpha=0.14, edge_alpha=0.34),
        'fiber_red': make_reticle_mat('Optic_FiberRed',    'dot',    (1.0, 0.18, 0.04), 3.0),
        'ret_dot':   make_reticle_mat('Optic_RetDot',      'dot',    (1.0, 0.08, 0.05), 5.0),
        'ret_holo':  make_reticle_mat('Optic_RetHolo',     'holo',   (1.0, 0.10, 0.06), 5.0),
        'ret_ref':   make_reticle_mat('Optic_RetReflex',   'reflex', (0.15, 1.0, 0.25), 5.0),
        'ret_okp7':  make_reticle_mat('Optic_RetOKP7',     'okp7',   (0.10, 1.0, 0.35), 5.0),
        'ret_prism': make_reticle_mat('Optic_RetPrism',    'prism',  (1.0, 0.14, 0.05), 4.0),
        'ret_mil':   make_reticle_mat('Optic_RetMilDot',   'mildot', (1.0, 0.12, 0.06), 3.5),
        'ret_elr':   make_reticle_mat('Optic_RetELR',      'elr',    (1.0, 0.15, 0.06), 3.5),
        'ret_th':    make_reticle_mat('Optic_RetThermal',  'thermal',(0.20, 0.92, 1.0), 4.5),
    }

# ----------------------------------------------------------------------------
# BMESH HARD-SURFACE BUILDER UTILITIES (เหมือนสคริปต์ P90 + ท่อกลวงส่องผ่านได้)
# ----------------------------------------------------------------------------
def finish_mesh(bm, name, mat, col, parent=None, loc=(0, 0, 0), rot=(0, 0, 0),
                bevel_width=0.00035, bevel_segs=2, split_angle_deg=36):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name + '_Mesh')
    bm.to_mesh(mesh)
    bm.free()

    for poly in mesh.polygons:
        poly.use_smooth = True

    obj = bpy.data.objects.new(name, mesh)
    obj.location = loc
    obj.rotation_euler = rot
    if mat:
        obj.data.materials.append(mat)
    link_obj(obj, col)
    if parent:
        obj.parent = parent

    if bevel_width > 0:
        bev = obj.modifiers.new(name='Bevel', type='BEVEL')
        bev.width = bevel_width
        bev.segments = bevel_segs
        bev.limit_method = 'ANGLE'
        bev.angle_limit = math.radians(32.0)
        bev.harden_normals = False
        bev.use_clamp_overlap = True

    if split_angle_deg > 0:
        es = obj.modifiers.new(name='EdgeSplit', type='EDGE_SPLIT')
        es.split_angle = math.radians(split_angle_deg)
        es.use_edge_angle = True

    return obj

def ensure_box_uv(bm):
    uv_layer = bm.loops.layers.uv.verify()
    for f in bm.faces:
        n = f.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for lp in f.loops:
            co = lp.vert.co
            if ax >= ay and ax >= az:
                lp[uv_layer].uv = (co.y * 8.0 + 0.5, co.z * 8.0 + 0.5)
            elif ay >= ax and ay >= az:
                lp[uv_layer].uv = (co.x * 8.0 + 0.5, co.z * 8.0 + 0.5)
            else:
                lp[uv_layer].uv = (co.x * 8.0 + 0.5, co.y * 8.0 + 0.5)

def bm_add_box(bm, center, size):
    sx, sy, sz = size
    cx, cy, cz = center
    mat = Matrix.Translation((cx, cy, cz)) @ Matrix.Diagonal((sx, sy, sz, 1.0))
    bmesh.ops.create_cube(bm, size=1.0, matrix=mat)

def bm_add_cyl(bm, p0, p1, radius, segs=24, axis='X'):
    length = abs(p1 - p0)
    mid = 0.5 * (p0 + p1)
    if axis == 'X':
        mat = Matrix.Translation((mid, 0.0, 0.0)) @ Matrix.Rotation(math.pi * 0.5, 4, 'Y')
    elif axis == 'Y':
        mat = Matrix.Translation((0.0, mid, 0.0)) @ Matrix.Rotation(-math.pi * 0.5, 4, 'X')
    else:
        mat = Matrix.Translation((0.0, 0.0, mid))
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segs, radius1=radius, radius2=radius, depth=length, matrix=mat)

def bm_add_revolved_x(bm, profile_xr, segs=32, cz=0.0):
    uv_layer = bm.loops.layers.uv.verify()
    n_pts = len(profile_xr)
    rings = []
    for s in range(segs):
        a = (2.0 * math.pi * s) / segs
        cy, sz = math.sin(a), math.cos(a)
        rings.append([bm.verts.new((x, r * cy, cz + r * sz)) for (x, r) in profile_xr])
    for s in range(segs):
        ns = (s + 1) % segs
        u0, u1 = s / segs, (s + 1) / segs
        for p in range(n_pts):
            np_i = (p + 1) % n_pts
            try:
                f = bm.faces.new((rings[s][p], rings[ns][p], rings[ns][np_i], rings[s][np_i]))
                v0, v1 = p / n_pts, (p + 1) / n_pts
                f.loops[0][uv_layer].uv = (u0, v0)
                f.loops[1][uv_layer].uv = (u1, v0)
                f.loops[2][uv_layer].uv = (u1, v1)
                f.loops[3][uv_layer].uv = (u0, v1)
            except ValueError:
                pass

def make_hollow_hood(name, outer_w, outer_h, inner_w, inner_h, length, corner_r, mat, col, parent, loc=(0, 0, 0)):
    def rr_pts(w, h, r, pc=4):
        hw, hh = w * 0.5, h * 0.5
        r = min(r, hw * 0.8, hh * 0.8)
        pts = []
        for cx, cy, a0, a1 in (
            (hw - r, hh - r, 0.0, math.pi * 0.5),
            (-hw + r, hh - r, math.pi * 0.5, math.pi),
            (-hw + r, -hh + r, math.pi, math.pi * 1.5),
            (hw - r, -hh + r, math.pi * 1.5, math.pi * 2.0),
        ):
            for k in range(pc + 1):
                a = a0 + (a1 - a0) * (k / pc)
                pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
        return pts

    outer = rr_pts(outer_w, outer_h, corner_r)
    inner = rr_pts(inner_w, inner_h, max(0.001, corner_r - (outer_w - inner_w) * 0.5))
    n = len(outer)
    x0, x1 = -length * 0.5, length * 0.5

    bm = bmesh.new()
    uv = bm.loops.layers.uv.verify()
    vo0 = [bm.verts.new((x0, y, z)) for (y, z) in outer]
    vo1 = [bm.verts.new((x1, y, z)) for (y, z) in outer]
    vi0 = [bm.verts.new((x0, y, z)) for (y, z) in inner]
    vi1 = [bm.verts.new((x1, y, z)) for (y, z) in inner]

    for i in range(n):
        ni = (i + 1) % n
        u0, u1 = i / n, (i + 1) / n
        for q in ((vo0[i], vo0[ni], vo1[ni], vo1[i]), (vi1[i], vi1[ni], vi0[ni], vi0[i]),
                  (vo1[i], vo1[ni], vi1[ni], vi1[i]), (vi0[i], vi0[ni], vo0[ni], vo0[i])):
            f = bm.faces.new(q)
            f.loops[0][uv].uv = (u0, 0.0); f.loops[1][uv].uv = (u1, 0.0)
            f.loops[2][uv].uv = (u1, 1.0); f.loops[3][uv].uv = (u0, 1.0)

    return finish_mesh(bm, name, mat, col, parent=parent, loc=loc, bevel_width=0.00025)

def make_lens_disc(name, radius, mat, col, parent, loc=(0, 0, 0), tilt_y=0.0):
    bm = bmesh.new()
    uv = bm.loops.layers.uv.verify()
    segs = 28
    c = bm.verts.new((0.0, 0.0, 0.0))
    ring = [bm.verts.new((0.0, radius * math.cos(2 * math.pi * i / segs), radius * math.sin(2 * math.pi * i / segs))) for i in range(segs)]
    for i in range(segs):
        ni = (i + 1) % segs
        f = bm.faces.new((c, ring[i], ring[ni]))
        a0, a1 = 2 * math.pi * i / segs, 2 * math.pi * ni / segs
        f.loops[0][uv].uv = (0.5, 0.5)
        f.loops[1][uv].uv = (0.5 + 0.5 * math.cos(a0), 0.5 + 0.5 * math.sin(a0))
        f.loops[2][uv].uv = (0.5 + 0.5 * math.cos(a1), 0.5 + 0.5 * math.sin(a1))
    return finish_mesh(bm, name, mat, col, parent=parent, loc=loc, rot=(0.0, tilt_y, 0.0), bevel_width=0.0, split_angle_deg=0)

def make_reticle_plane(name, size, mat, col, parent, loc=(0, 0, 0)):
    h = size * 0.5
    bm = bmesh.new()
    uv = bm.loops.layers.uv.verify()
    v = [bm.verts.new((0.0, -h, -h)), bm.verts.new((0.0, h, -h)), bm.verts.new((0.0, h, h)), bm.verts.new((0.0, -h, h))]
    f = bm.faces.new(v)
    f.loops[0][uv].uv = (0.0, 0.0); f.loops[1][uv].uv = (1.0, 0.0)
    f.loops[2][uv].uv = (1.0, 1.0); f.loops[3][uv].uv = (0.0, 1.0)
    return finish_mesh(bm, name, mat, col, parent=parent, loc=loc, bevel_width=0.0, split_angle_deg=0)

# ----------------------------------------------------------------------------
# SHARED MOUNT & TURRET MODULES + ANIMATION NLA CLIP BUILDER (Anim_Zoom)
# ----------------------------------------------------------------------------
def add_rail_mount(root, length, top_z, mats, col, qd=True, dual_screw=False, body_mat=None):
    m = body_mat or mats['anodized']
    bm = bmesh.new()
    bm_add_box(bm, (0.0, 0.0, 0.004), (length, 0.028, 0.008))
    if top_z > 0.010:
        nh = top_z - 0.007
        bm_add_box(bm, (0.0, 0.0, 0.007 + nh * 0.5), (length * 0.72, 0.022, nh))
    ensure_box_uv(bm)
    finish_mesh(bm, f"{root.name}_Mount", m, col, parent=root)

    bm_c = bmesh.new()
    bm_add_box(bm_c, (0.0, 0.0155, 0.0045), (length * 0.88, 0.006, 0.011))
    if qd:
        bm_add_box(bm_c, (-length * 0.22, 0.020, 0.004), (0.026, 0.005, 0.009))
    ensure_box_uv(bm_c)
    finish_mesh(bm_c, f"{root.name}_Clamp", mats['gunmetal'], col, parent=root)

    bm_s = bmesh.new()
    if qd:
        bm_add_cyl(bm_s, -0.018, 0.018, 0.0045, 14, axis='Y')
        for f in bm_s.faces:
            for lp in f.loops:
                lp.vert.co.z += 0.004
    elif dual_screw:
        for sx in (-length * 0.30, length * 0.30):
            mat_t = Matrix.Translation((sx, 0.0, 0.004)) @ Matrix.Rotation(-math.pi * 0.5, 4, 'X')
            bmesh.ops.create_cone(bm_s, cap_ends=True, cap_tris=False, segments=12, radius1=0.0055, radius2=0.0055, depth=0.036, matrix=mat_t)
    ensure_box_uv(bm_s)
    finish_mesh(bm_s, f"{root.name}_Screws", mats['steel'], col, parent=root, bevel_width=0.00015)

def add_scope_rings(root, ring_xs, tube_r, opt_z, mats, col, body_mat=None):
    m = body_mat or mats['anodized']
    rr = tube_r + 0.0055
    for i, rx in enumerate(ring_xs):
        bm = bmesh.new()
        bm_add_revolved_x(bm, [(rx - 0.011, rr), (rx + 0.011, rr), (rx + 0.011, tube_r + 0.0004), (rx - 0.011, tube_r + 0.0004)], 24, cz=opt_z)
        leg_h = opt_z - rr + 0.004
        if leg_h > 0.003:
            bm_add_box(bm, (rx, 0.0, 0.006 + leg_h * 0.5), (0.022, 0.024, leg_h))
        finish_mesh(bm, f"{root.name}_Ring_{i}", m, col, parent=root)

    span = (ring_xs[-1] - ring_xs[0]) + 0.032
    mid = 0.5 * (ring_xs[0] + ring_xs[-1])
    bm_b = bmesh.new()
    bm_add_box(bm_b, (mid, 0.0, 0.0045), (span, 0.028, 0.009))
    bm_add_box(bm_b, (mid, 0.0155, 0.005), (span * 0.90, 0.006, 0.011))
    ensure_box_uv(bm_b)
    finish_mesh(bm_b, f"{root.name}_RailBase", m, col, parent=root)

def add_turrets(root, tube_r, opt_z, mats, col, tall=True, parallax=True):
    s = tube_r * 2.15
    bm_sad = bmesh.new()
    bm_add_box(bm_sad, (0.0, 0.0, opt_z), (s, s, s))
    ensure_box_uv(bm_sad)
    finish_mesh(bm_sad, f"{root.name}_Saddle", mats['gunmetal'], col, parent=root)

    tr, th = (0.011, 0.017) if tall else (0.009, 0.011)
    # Elevation & Windage drums (with MIL scale texture)
    bm_ew = bmesh.new()
    bmesh.ops.create_cone(bm_ew, cap_ends=True, cap_tris=False, segments=24, radius1=tr, radius2=tr, depth=th,
                          matrix=Matrix.Translation((0.0, 0.0, opt_z + s * 0.5 + 0.003 + th * 0.5)))
    bmesh.ops.create_cone(bm_ew, cap_ends=True, cap_tris=False, segments=24, radius1=tr * 0.95, radius2=tr * 0.95, depth=th * 0.9,
                          matrix=Matrix.Translation((0.0, -(s * 0.5 + th * 0.45), opt_z)) @ Matrix.Rotation(-math.pi * 0.5, 4, 'X'))
    ensure_box_uv(bm_ew)
    finish_mesh(bm_ew, f"{root.name}_Turrets", mats['turret'], col, parent=root, bevel_width=0.0002)

    if parallax:
        bm_p = bmesh.new()
        bmesh.ops.create_cone(bm_p, cap_ends=True, cap_tris=False, segments=22, radius1=tr * 0.98, radius2=tr * 0.98, depth=0.014,
                              matrix=Matrix.Rotation(-math.pi * 0.5, 4, 'X'))
        ensure_box_uv(bm_p)
        return finish_mesh(bm_p, f"{root.name}_Anim_ParallaxDial", mats['knurl'], col, parent=root, loc=(0.0, s * 0.5 + 0.007, opt_z), bevel_width=0.0002)
    return None

def assign_zoom_nla(obj, data_path, val_start, val_end):
    if obj is None:
        return
    if obj.animation_data is None:
        obj.animation_data_create()
    act = bpy.data.actions.new(name=f"{obj.name}_ZoomAct")
    act.use_fake_user = True
    obj.animation_data.action = act

    setattr(obj, data_path, val_start)
    obj.keyframe_insert(data_path=data_path, frame=1)
    setattr(obj, data_path, val_end)
    obj.keyframe_insert(data_path=data_path, frame=60)

    track = obj.animation_data.nla_tracks.new()
    track.name = 'Anim_Zoom'
    strip = track.strips.new('Anim_Zoom', 1, act)
    strip.name = 'Anim_Zoom'
    obj.animation_data.action = None
    setattr(obj, data_path, val_start)

# ----------------------------------------------------------------------------
# BUILDERS: 5 RED DOTS + ALL SCOPES
# ----------------------------------------------------------------------------
def build_reddot(spec, mats, col):
    rel_path, root_name, style = spec
    root = make_empty(root_name, None, col, size=0.022)
    ret_obj = None

    if style == 'tube':
        opt_z = 0.0375
        add_rail_mount(root, 0.056, opt_z - 0.017, mats, col, qd=True)
        bm = bmesh.new()
        bm_add_revolved_x(bm, [
            (-0.036, 0.0185), (-0.022, 0.0185), (-0.016, 0.0170), (0.014, 0.0170), (0.020, 0.0195), (0.038, 0.0195),
            (0.038, 0.0165), (0.022, 0.0165), (0.016, 0.0145), (-0.016, 0.0145), (-0.022, 0.0160), (-0.036, 0.0160)
        ], 32, cz=opt_z)
        finish_mesh(bm, f"{root_name}_Housing", mats['anodized'], col, parent=root)

        bm_d = bmesh.new()
        bm_add_cyl(bm_d, -0.007, 0.007, 0.0085, 18, axis='Y')
        ensure_box_uv(bm_d)
        dial = finish_mesh(bm_d, f"{root_name}_Anim_BrightnessDial", mats['knurl'], col, parent=root, loc=(0.004, -0.016, opt_z + 0.013))
        make_lens_disc(f"{root_name}_Lens", 0.0162, mats['lens_rd'], col, root, loc=(0.026, 0.0, opt_z), tilt_y=-0.08)
        ret_obj = make_reticle_plane('RedDot_Reticle', 0.020, mats['ret_dot'], col, root, loc=(0.0, 0.0, opt_z))
        make_empty(f"{root_name}_Socket_Reticle_Center", root, col, loc=(0.0, 0.0, opt_z))
        make_empty(f"{root_name}_Socket_ADS_Camera", root, col, loc=(-0.020, 0.0, opt_z))
        assign_zoom_nla(dial, 'rotation_euler', (0.0, 0.0, 0.0), (0.0, 1.6, 0.0))
        assign_zoom_nla(ret_obj, 'scale', (1.0, 1.0, 1.0), (1.0, 1.18, 1.18))

    elif style == 'holo':
        opt_z = 0.039
        add_rail_mount(root, 0.068, 0.015, mats, col, qd=True)
        bm_p = bmesh.new()
        bm_add_box(bm_p, (0.018, 0.0, 0.018), (0.040, 0.034, 0.018))
        ensure_box_uv(bm_p)
        finish_mesh(bm_p, f"{root_name}_BatteryPod", mats['anodized'], col, parent=root)
        make_hollow_hood(f"{root_name}_InnerFrame", 0.038, 0.034, 0.030, 0.026, 0.044, 0.004, mats['gunmetal'], col, root, loc=(-0.004, 0.0, opt_z))
        make_hollow_hood(f"{root_name}_OuterHood",  0.044, 0.040, 0.039, 0.035, 0.052, 0.005, mats['anodized'], col, root, loc=(-0.004, 0.0, opt_z))

        bm_d = bmesh.new()
        bm_add_cyl(bm_d, -0.003, 0.003, 0.0055, 14, axis='Y')
        ensure_box_uv(bm_d)
        dial = finish_mesh(bm_d, f"{root_name}_Anim_BrightnessDial", mats['steel'], col, parent=root, loc=(0.005, -0.021, opt_z - 0.005))
        make_lens_disc(f"{root_name}_Lens", 0.013, mats['lens_rd'], col, root, loc=(0.014, 0.0, opt_z), tilt_y=-0.05)
        ret_obj = make_reticle_plane('RedDot_Reticle', 0.024, mats['ret_holo'], col, root, loc=(-0.004, 0.0, opt_z))
        make_empty(f"{root_name}_Socket_Reticle_Center", root, col, loc=(-0.004, 0.0, opt_z))
        make_empty(f"{root_name}_Socket_ADS_Camera", root, col, loc=(-0.026, 0.0, opt_z))
        assign_zoom_nla(dial, 'rotation_euler', (0.0, 0.0, 0.0), (0.0, 1.8, 0.0))
        assign_zoom_nla(ret_obj, 'scale', (1.0, 1.0, 1.0), (1.0, 1.15, 1.15))

    elif style == 'reflex':
        opt_z = 0.034
        add_rail_mount(root, 0.048, 0.019, mats, col, qd=False, dual_screw=True, body_mat=mats['fde_tan'])
        bm_b = bmesh.new()
        bm_add_box(bm_b, (0.0, 0.0, 0.020), (0.046, 0.028, 0.007))
        ensure_box_uv(bm_b)
        finish_mesh(bm_b, f"{root_name}_Deck", mats['fde_tan'], col, parent=root)
        make_hollow_hood(f"{root_name}_Hood", 0.032, 0.026, 0.026, 0.021, 0.014, 0.007, mats['fde_tan'], col, root, loc=(0.010, 0.0, opt_z))

        bm_d = bmesh.new()
        bm_add_cyl(bm_d, -0.002, 0.002, 0.004, 12, axis='Y')
        ensure_box_uv(bm_d)
        dial = finish_mesh(bm_d, f"{root_name}_Anim_BrightnessDial", mats['steel'], col, parent=root, loc=(-0.008, 0.015, 0.021))
        make_lens_disc(f"{root_name}_Lens", 0.0115, mats['lens_rd'], col, root, loc=(0.012, 0.0, opt_z), tilt_y=-0.06)
        ret_obj = make_reticle_plane('RedDot_Reticle', 0.019, mats['ret_ref'], col, root, loc=(0.006, 0.0, opt_z))
        make_empty(f"{root_name}_Socket_Reticle_Center", root, col, loc=(0.006, 0.0, opt_z))
        make_empty(f"{root_name}_Socket_ADS_Camera", root, col, loc=(-0.016, 0.0, opt_z))
        assign_zoom_nla(dial, 'rotation_euler', (0.0, 0.0, 0.0), (0.0, 1.5, 0.0))
        assign_zoom_nla(ret_obj, 'scale', (1.0, 1.0, 1.0), (1.0, 1.18, 1.18))

    elif style == 'micro':
        opt_z = 0.039
        bm_r = bmesh.new()
        bm_add_box(bm_r, (0.0, 0.0, 0.0035), (0.044, 0.026, 0.007))
        bm_add_box(bm_r, ( 0.014, 0.0, 0.015), (0.011, 0.020, 0.018))
        bm_add_box(bm_r, (-0.014, 0.0, 0.015), (0.011, 0.020, 0.018))
        ensure_box_uv(bm_r)
        finish_mesh(bm_r, f"{root_name}_Riser", mats['anodized'], col, parent=root)

        bm_t = bmesh.new()
        bm_add_revolved_x(bm_t, [(-0.028, 0.0145), (0.028, 0.0145), (0.028, 0.0120), (-0.028, 0.0120)], 28, cz=opt_z)
        finish_mesh(bm_t, f"{root_name}_Tube", mats['anodized'], col, parent=root)

        bm_d = bmesh.new()
        bm_add_cyl(bm_d, -0.005, 0.005, 0.007, 14, axis='Y')
        ensure_box_uv(bm_d)
        dial = finish_mesh(bm_d, f"{root_name}_Anim_BrightnessDial", mats['knurl'], col, parent=root, loc=(-0.004, -0.014, opt_z - 0.006))
        make_lens_disc(f"{root_name}_Lens", 0.0118, mats['lens_rd'], col, root, loc=(0.022, 0.0, opt_z), tilt_y=-0.06)
        ret_obj = make_reticle_plane('RedDot_Reticle', 0.016, mats['ret_dot'], col, root, loc=(0.0, 0.0, opt_z))
        make_empty(f"{root_name}_Socket_Reticle_Center", root, col, loc=(0.0, 0.0, opt_z))
        make_empty(f"{root_name}_Socket_ADS_Camera", root, col, loc=(-0.018, 0.0, opt_z))
        assign_zoom_nla(dial, 'rotation_euler', (0.0, 0.0, 0.0), (0.0, 1.6, 0.0))
        assign_zoom_nla(ret_obj, 'scale', (1.0, 1.0, 1.0), (1.0, 1.15, 1.15))

    elif style == 'okp7':
        opt_z = 0.036
        add_rail_mount(root, 0.060, 0.015, mats, col, qd=True)
        bm_f = bmesh.new()
        # โครงเปิดโปร่งแบบ OKP-7 (เสาค้ำฝั่งซ้าย + หลังคาบางโค้งครอบเลนส์)
        bm_add_box(bm_f, (0.0, 0.0, 0.018), (0.056, 0.026, 0.007))
        bm_add_box(bm_f, (0.012, 0.015, opt_z - 0.006), (0.024, 0.004, 0.022))
        bm_add_box(bm_f, (0.012, 0.0, opt_z + 0.014), (0.022, 0.030, 0.003))
        ensure_box_uv(bm_f)
        finish_mesh(bm_f, f"{root_name}_OpenFrame", mats['gunmetal'], col, parent=root)

        bm_d = bmesh.new()
        bm_add_cyl(bm_d, -0.003, 0.003, 0.005, 14, axis='Y')
        ensure_box_uv(bm_d)
        dial = finish_mesh(bm_d, f"{root_name}_Anim_BrightnessDial", mats['steel'], col, parent=root, loc=(-0.015, 0.014, 0.018))
        make_lens_disc(f"{root_name}_Lens", 0.013, mats['lens_rd'], col, root, loc=(0.012, 0.0, opt_z), tilt_y=-0.04)
        ret_obj = make_reticle_plane('RedDot_Reticle', 0.021, mats['ret_okp7'], col, root, loc=(0.004, 0.0, opt_z))
        make_empty(f"{root_name}_Socket_Reticle_Center", root, col, loc=(0.004, 0.0, opt_z))
        make_empty(f"{root_name}_Socket_ADS_Camera", root, col, loc=(-0.020, 0.0, opt_z))
        assign_zoom_nla(dial, 'rotation_euler', (0.0, 0.0, 0.0), (0.0, 1.5, 0.0))

    return root, ret_obj

def build_scope(spec, mats, col):
    rel_path, root_name, kind, cfg = spec
    root = make_empty(root_name, None, col, size=0.022)
    L, r_main, r_obj, r_oc, opt_z = cfg['len'], cfg['tube_r'], cfg['obj_r'], cfg['oc_r'], cfg['opt_z']
    hx = L * 0.5
    body_mat = mats[cfg.get('body_mat', 'anodized')]

    if kind == 'thermal':
        add_rail_mount(root, 0.105, 0.016, mats, col, qd=True)
        bm = bmesh.new()
        bm_add_revolved_x(bm, [
            (-0.110, 0.021), (-0.065, 0.021), (-0.045, 0.025), (0.060, 0.025), (0.080, 0.029), (0.115, 0.029),
            (0.115, 0.025), (0.080, 0.025), (0.060, 0.021), (-0.045, 0.021), (-0.065, 0.018), (-0.110, 0.018)
        ], 32, cz=opt_z)
        finish_mesh(bm, f"{root_name}_CoreTube", mats['anodized'], col, parent=root)

        bm_ar = bmesh.new()
        bm_add_box(bm_ar, (0.010, 0.0, opt_z + 0.027), (0.110, 0.042, 0.012))
        bm_add_box(bm_ar, (0.010, 0.026, opt_z), (0.110, 0.010, 0.036))
        bm_add_box(bm_ar, (0.010, -0.026, opt_z), (0.110, 0.010, 0.036))
        ensure_box_uv(bm_ar)
        finish_mesh(bm_ar, f"{root_name}_Armor", mats['od_green'], col, parent=root)

        bm_zr = bmesh.new()
        bm_add_revolved_x(bm_zr, [(0.072, 0.0315), (0.092, 0.0315), (0.092, 0.0285), (0.072, 0.0285)], 32, cz=0.0)
        zoom_ring = finish_mesh(bm_zr, f"{root_name}_Anim_ZoomRing", mats['knurl'], col, parent=root, loc=(0.0, 0.0, opt_z))
        bm_tl = bmesh.new(); bm_add_box(bm_tl, (0.0, 0.0, 0.035), (0.008, 0.006, 0.010)); ensure_box_uv(bm_tl)
        finish_mesh(bm_tl, f"{root_name}_Anim_ThrowLever", mats['gunmetal'], col, parent=zoom_ring)

        bm_er = bmesh.new()
        bm_add_revolved_x(bm_er, [(-0.008, 0.020), (0.008, 0.020), (0.008, 0.017), (-0.008, 0.017)], 24, cz=0.0)
        erector = finish_mesh(bm_er, f"{root_name}_Anim_ZoomLens", mats['gunmetal'], col, parent=root, loc=(0.0, 0.0, opt_z))

        make_lens_disc(f"{root_name}_Lens_Obj", 0.0245, mats['lens_th'], col, root, loc=(0.105, 0.0, opt_z))
        make_lens_disc(f"{root_name}_Lens_Oc",  0.0175, mats['lens_sc'], col, root, loc=(-0.100, 0.0, opt_z))
        make_reticle_plane(f"{root_name}_Reticle", 0.036, mats['ret_th'], col, root, loc=(-0.015, 0.0, opt_z))
        make_empty(f"{root_name}_Socket_ADS_Camera", root, col, loc=(-0.040, 0.0, opt_z))

        assign_zoom_nla(zoom_ring, 'rotation_euler', (0.0, 0.0, 0.0), (2.1, 0.0, 0.0))
        assign_zoom_nla(erector,   'location',       (-0.02, 0.0, opt_z), (0.02, 0.0, opt_z))
        return root

    if kind == 'prism':
        add_rail_mount(root, L * 0.56, opt_z - r_main * 0.78, mats, col, qd=False, dual_screw=True, body_mat=body_mat)
        bm_h = bmesh.new()
        bm_add_revolved_x(bm_h, [
            (-hx, r_oc), (-hx * 0.45, r_oc), (-hx * 0.25, r_main), (hx * 0.35, r_main), (hx * 0.55, r_obj), (hx, r_obj),
            (hx, r_obj - 0.0032), (hx * 0.55, r_obj - 0.0035), (hx * 0.35, r_main - 0.0032),
            (-hx * 0.25, r_main - 0.0032), (-hx * 0.45, r_oc - 0.0030), (-hx, r_oc - 0.0030)
        ], 32, cz=opt_z)
        finish_mesh(bm_h, f"{root_name}_Housing", body_mat, col, parent=root)

        if cfg.get('fiber'):
            bm_f = bmesh.new(); bm_add_cyl(bm_f, -L * 0.16, L * 0.20, 0.0036, 12, axis='X')
            finish_mesh(bm_f, f"{root_name}_FiberOptic", mats['fiber_red'], col, parent=root, loc=(0.01, 0.0, opt_z + r_main + 0.008), bevel_width=0.0)
        p_dial = add_turrets(root, r_main, opt_z, mats, col, tall=False, parallax=False)
    else:
        add_scope_rings(root, [-hx * 0.28, hx * 0.28], r_main, opt_z, mats, col, body_mat=body_mat)
        x_front = hx + cfg.get('sunshade', 0.0)
        bm_h = bmesh.new()
        bm_add_revolved_x(bm_h, [
            (-hx, r_oc), (-hx * 0.52, r_oc), (-hx * 0.36, r_main), (hx * 0.38, r_main), (hx * 0.62, r_obj), (x_front, r_obj),
            (x_front, r_obj - 0.0032), (hx * 0.62, r_obj - 0.0035), (hx * 0.38, r_main - 0.0032),
            (hx * 0.10, r_main - 0.0032), (hx * 0.08, r_main - 0.0044), (hx * 0.06, r_main - 0.0032),
            (-hx * 0.36, r_main - 0.0032), (-hx * 0.52, r_oc - 0.0030), (-hx, r_oc - 0.0030)
        ], 36, cz=opt_z)
        finish_mesh(bm_h, f"{root_name}_Housing", body_mat, col, parent=root)
        p_dial = add_turrets(root, r_main, opt_z, mats, col, tall=cfg.get('tall_turret', True), parallax=cfg.get('parallax', True))
        if cfg.get('big_wheel') and p_dial:
            bm_w = bmesh.new(); bm_add_cyl(bm_w, -0.0035, 0.0035, r_main * 1.45, 28, axis='Y'); ensure_box_uv(bm_w)
            finish_mesh(bm_w, f"{root_name}_ParallaxWheel", mats['knurl'], col, parent=p_dial, loc=(0.0, 0.006, 0.0))

        if cfg.get('rangefinder_pod'):
            bm_rf = bmesh.new()
            bm_add_box(bm_rf, (hx * 0.45, -r_obj - 0.008, opt_z), (0.075, 0.022, 0.026))
            bm_add_box(bm_rf, (-hx * 0.30, 0.0, opt_z + r_main + 0.012), (0.038, 0.028, 0.012))
            ensure_box_uv(bm_rf)
            finish_mesh(bm_rf, f"{root_name}_RangefinderPod", mats['gunmetal'], col, parent=root)

    # วงแหวนซูม + คันโยก + เลนส์ภายใน (Animation Anim_Zoom)
    zr_x = -hx * (0.42 if kind == 'prism' else 0.48)
    bm_zr = bmesh.new()
    bm_add_revolved_x(bm_zr, [(zr_x - 0.011, r_oc + 0.0032), (zr_x + 0.011, r_oc + 0.0032), (zr_x + 0.011, r_oc + 0.0002), (zr_x - 0.011, r_oc + 0.0002)], 32, cz=0.0)
    zoom_ring = finish_mesh(bm_zr, f"{root_name}_Anim_ZoomRing", mats['zoom_ring'], col, parent=root, loc=(0.0, 0.0, opt_z))
    bm_tl = bmesh.new(); bm_add_box(bm_tl, (zr_x, 0.0, r_oc + 0.008), (0.007, 0.005, 0.014)); ensure_box_uv(bm_tl)
    finish_mesh(bm_tl, f"{root_name}_Anim_ThrowLever", mats['gunmetal'], col, parent=zoom_ring)

    bm_er = bmesh.new()
    bm_add_revolved_x(bm_er, [(-0.007, r_main - 0.0034), (0.007, r_main - 0.0034), (0.007, r_main - 0.0052), (-0.007, r_main - 0.0052)], 24, cz=0.0)
    erector = finish_mesh(bm_er, f"{root_name}_Anim_ZoomLens", mats['gunmetal'], col, parent=root, loc=(0.0, 0.0, opt_z))
    make_lens_disc(f"{root_name}_ZoomGlass", r_main - 0.0052, mats['lens_sc'], col, erector)

    make_lens_disc(f"{root_name}_Lens_Obj", r_obj - 0.0034, mats['lens_sc'], col, root, loc=(hx * 0.88, 0.0, opt_z))
    make_lens_disc(f"{root_name}_Lens_Oc",  r_oc  - 0.0032, mats['lens_sc'], col, root, loc=(-hx * 0.90, 0.0, opt_z))
    make_reticle_plane(f"{root_name}_Reticle", (r_main - 0.004) * 2.0, mats[cfg['ret']], col, root, loc=(-hx * 0.14, 0.0, opt_z))
    make_empty(f"{root_name}_Socket_ADS_Camera", root, col, loc=(-hx * 0.32, 0.0, opt_z))

    assign_zoom_nla(zoom_ring, 'rotation_euler', (0.0, 0.0, 0.0), (2.4, 0.0, 0.0))
    assign_zoom_nla(erector,   'location',       (-0.022, 0.0, opt_z), (0.024, 0.0, opt_z))
    if p_dial is not None:
        assign_zoom_nla(p_dial, 'rotation_euler', (0.0, 0.0, 0.0), (0.0, 1.8, 0.0))
    return root

# ----------------------------------------------------------------------------
# VERSION-AGNOSTIC SINGLE-RUN BATCH GLB EXPORT
# ----------------------------------------------------------------------------
def resolve_export_dir():
    if EXPORT_DIR.startswith("//") and not bpy.data.filepath:
        return os.path.join(os.path.expanduser("~"), "Desktop", "GLB")
    return bpy.path.abspath(EXPORT_DIR)

def export_single_root_glb(root_obj, filepath):
    if bpy.context.object and bpy.context.object.mode != 'OBJECT':
        bpy.ops.object.mode_set(mode='OBJECT')

    bpy.context.scene.frame_set(1)
    saved_loc = root_obj.location.copy()
    root_obj.location = (0.0, 0.0, 0.0)
    bpy.ops.object.select_all(action='DESELECT')

    def select_tree(obj):
        obj.select_set(True)
        for ch in obj.children:
            select_tree(ch)

    select_tree(root_obj)
    bpy.context.view_layer.objects.active = root_obj
    os.makedirs(os.path.dirname(filepath), exist_ok=True)

    op_props = set(bpy.ops.export_scene.gltf.get_rna_type().properties.keys())
    kwargs = {
        'filepath': filepath,
        'export_format': 'GLB',
        'use_selection': True,
        'export_yup': True,
        'export_apply': True,
        'export_animations': True,
        'export_extras': True,
        'export_nla_strips_merged_animation_name': 'Anim_Zoom',
    }
    if 'export_animation_mode' in op_props:
        kwargs['export_animation_mode'] = 'NLA_TRACKS'
    elif 'export_nla_strips' in op_props:
        kwargs['export_nla_strips'] = True

    bpy.ops.export_scene.gltf(**{k: v for k, v in kwargs.items() if k in op_props})
    root_obj.location = saved_loc

# ----------------------------------------------------------------------------
# MAIN BUILD & ONE-SHOT EXPORT
# ----------------------------------------------------------------------------
REDDOT_SPECS = [
    ('AUG/AUG_06_RedDot.glb',  'AUG_RedDot_Root',    'tube'),
    ('AUG/RedDot_Holo.glb',    'AUG_RedDot_Holo',    'holo'),
    ('AUG/RedDot_Reflex.glb',  'AUG_RedDot_Reflex',  'reflex'),
    ('AUG/RedDot_MicroT2.glb', 'AUG_RedDot_MicroT2', 'micro'),
    ('AUG/RedDot_OKP7.glb',    'AUG_RedDot_OKP7',    'okp7'),
]

SCOPE_SPECS = [
    ('Scope/x2.glb',          'AUG_Scope_x02',         'prism',   {'len': 0.135, 'tube_r': 0.017, 'obj_r': 0.019, 'oc_r': 0.018, 'opt_z': 0.039, 'ret': 'ret_prism', 'fiber': False}),
    ('Scope/x3.glb',          'AUG_Scope_x03',         'prism',   {'len': 0.145, 'tube_r': 0.018, 'obj_r': 0.020, 'oc_r': 0.019, 'opt_z': 0.039, 'ret': 'ret_prism', 'fiber': False, 'body_mat': 'gunmetal'}),
    ('Scope/x4.glb',          'AUG_Scope_x04',         'prism',   {'len': 0.158, 'tube_r': 0.018, 'obj_r': 0.022, 'oc_r': 0.019, 'opt_z': 0.040, 'ret': 'ret_prism', 'fiber': True}),
    ('Scope/x5.glb',          'AUG_Scope_x05',         'prism',   {'len': 0.172, 'tube_r': 0.019, 'obj_r': 0.023, 'oc_r': 0.020, 'opt_z': 0.040, 'ret': 'ret_mil',   'fiber': True,  'body_mat': 'fde_tan'}),
    ('Scope/x6.glb',          'AUG_Scope_x06',         'tube',    {'len': 0.255, 'tube_r': 0.016, 'obj_r': 0.019, 'oc_r': 0.020, 'opt_z': 0.040, 'ret': 'ret_prism', 'tall_turret': False, 'parallax': False}),
    ('Scope/x7.glb',          'AUG_Scope_x07',         'tube',    {'len': 0.275, 'tube_r': 0.016, 'obj_r': 0.022, 'oc_r': 0.020, 'opt_z': 0.040, 'ret': 'ret_mil',   'tall_turret': True,  'parallax': True}),
    ('Scope/x8.glb',          'AUG_Scope_x08',         'tube',    {'len': 0.295, 'tube_r': 0.017, 'obj_r': 0.024, 'oc_r': 0.021, 'opt_z': 0.041, 'ret': 'ret_mil',   'tall_turret': True,  'parallax': True, 'body_mat': 'fde_tan'}),
    ('Scope/x10.glb',         'AUG_Scope_x10',         'tube',    {'len': 0.320, 'tube_r': 0.017, 'obj_r': 0.026, 'oc_r': 0.021, 'opt_z': 0.042, 'ret': 'ret_mil',   'tall_turret': True,  'parallax': True}),
    ('Scope/x12.glb',         'AUG_Scope_x12',         'tube',    {'len': 0.340, 'tube_r': 0.017, 'obj_r': 0.028, 'oc_r': 0.021, 'opt_z': 0.043, 'ret': 'ret_elr',   'tall_turret': True,  'parallax': True, 'sunshade': 0.03}),
    ('Scope/x16.glb',         'AUG_Scope_x16',         'tube',    {'len': 0.360, 'tube_r': 0.018, 'obj_r': 0.030, 'oc_r': 0.022, 'opt_z': 0.044, 'ret': 'ret_elr',   'tall_turret': True,  'parallax': True, 'sunshade': 0.04}),
    ('Scope/x20.glb',         'AUG_Scope_x20',         'tube',    {'len': 0.380, 'tube_r': 0.018, 'obj_r': 0.031, 'oc_r': 0.022, 'opt_z': 0.045, 'ret': 'ret_elr',   'tall_turret': True,  'parallax': True, 'big_wheel': True, 'sunshade': 0.045}),
    ('Scope/x24.glb',         'AUG_Scope_x24',         'tube',    {'len': 0.400, 'tube_r': 0.018, 'obj_r': 0.032, 'oc_r': 0.022, 'opt_z': 0.046, 'ret': 'ret_elr',   'tall_turret': True,  'parallax': True, 'big_wheel': True, 'sunshade': 0.055, 'body_mat': 'gunmetal'}),
    ('Scope/x32.glb',         'AUG_Scope_x32',         'tube',    {'len': 0.425, 'tube_r': 0.019, 'obj_r': 0.034, 'oc_r': 0.023, 'opt_z': 0.048, 'ret': 'ret_elr',   'tall_turret': True,  'parallax': True, 'big_wheel': True, 'sunshade': 0.065, 'rangefinder_pod': True}),
    ('Scope/v1_4.glb',        'AUG_Scope_v1_4',        'tube',    {'len': 0.245, 'tube_r': 0.016, 'obj_r': 0.018, 'oc_r': 0.020, 'opt_z': 0.040, 'ret': 'ret_prism', 'tall_turret': False, 'parallax': False, 'body_mat': 'fde_tan'}),
    ('Scope/v2_6.glb',        'AUG_Scope_v2_6',        'tube',    {'len': 0.260, 'tube_r': 0.016, 'obj_r': 0.020, 'oc_r': 0.020, 'opt_z': 0.040, 'ret': 'ret_prism', 'tall_turret': False, 'parallax': False}),
    ('Scope/v3_9.glb',        'AUG_Scope_v3_9',        'tube',    {'len': 0.285, 'tube_r': 0.016, 'obj_r': 0.023, 'oc_r': 0.020, 'opt_z': 0.041, 'ret': 'ret_mil',   'tall_turret': True,  'parallax': False}),
    ('Scope/v4_12.glb',       'AUG_Scope_v4_12',       'tube',    {'len': 0.330, 'tube_r': 0.017, 'obj_r': 0.026, 'oc_r': 0.021, 'opt_z': 0.043, 'ret': 'ret_mil',   'tall_turret': True,  'parallax': True}),
    ('Scope/v6_24.glb',       'AUG_Scope_v6_24',       'tube',    {'len': 0.385, 'tube_r': 0.018, 'obj_r': 0.031, 'oc_r': 0.022, 'opt_z': 0.045, 'ret': 'ret_elr',   'tall_turret': True,  'parallax': True, 'big_wheel': True, 'sunshade': 0.04}),
    ('Scope/v8_32.glb',       'AUG_Scope_v8_32',       'tube',    {'len': 0.420, 'tube_r': 0.019, 'obj_r': 0.034, 'oc_r': 0.023, 'opt_z': 0.048, 'ret': 'ret_elr',   'tall_turret': True,  'parallax': True, 'big_wheel': True, 'sunshade': 0.06}),
    ('Scope/rangefinder.glb', 'AUG_Scope_Rangefinder', 'tube',    {'len': 0.305, 'tube_r': 0.017, 'obj_r': 0.025, 'oc_r': 0.021, 'opt_z': 0.042, 'ret': 'ret_mil',   'tall_turret': True,  'parallax': True, 'rangefinder_pod': True}),
    ('Scope/smart_x4.glb',    'AUG_Scope_Smart_x04',   'tube',    {'len': 0.270, 'tube_r': 0.017, 'obj_r': 0.023, 'oc_r': 0.020, 'opt_z': 0.041, 'ret': 'ret_prism', 'tall_turret': True,  'parallax': False, 'rangefinder_pod': True, 'body_mat': 'gunmetal'}),
    ('Scope/thermal_x4.glb',  'AUG_Scope_Thermal_x04', 'thermal', {'len': 0.225, 'tube_r': 0.022, 'obj_r': 0.026, 'oc_r': 0.019, 'opt_z': 0.041, 'ret': 'ret_th'}),
]

def main():
    if CLEAR_SCENE:
        clear_all()
    if hasattr(bpy.context.scene, 'render'):
        bpy.context.scene.render.fps = 60
    bpy.context.scene.frame_start = 1
    bpy.context.scene.frame_end = 60

    mats = create_materials()
    col_rd = get_collection('Optics_RedDots')
    col_sc = get_collection('Optics_Scopes')
    base_dir = resolve_export_dir()
    exported = 0

    for i, spec in enumerate(REDDOT_SPECS):
        rel_path, root_name, _ = spec
        root, ret_obj = build_reddot(spec, mats, col_rd)
        if EXPORT_GLBS:
            export_single_root_glb(root, os.path.join(base_dir, rel_path))
            exported += 1
        if ret_obj:
            ret_obj.name = f"{root_name}_Reticle"  # คืนชื่อเฉพาะตัวหลัง Export เพื่อไม่ให้ตัวถัดไปติด .001
        root.location = (0.0, i * 0.14, 0.0)

    for i, spec in enumerate(SCOPE_SPECS):
        rel_path, root_name, _, _ = spec
        root = build_scope(spec, mats, col_sc)
        if EXPORT_GLBS:
            export_single_root_glb(root, os.path.join(base_dir, rel_path))
            exported += 1
        row, col_i = i // 4, i % 4
        root.location = (0.45 + row * 0.55, col_i * 0.16, 0.0)

    bpy.context.scene.frame_set(1)
    if EXPORT_GLBS:
        print(f"[Optics] Exported ALL {exported} GLB files in one shot to: {base_dir}")
    print("[Optics] Modular Red Dots & Scopes scene generated successfully.")

if __name__ == '__main__':
    main()