#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
extraer-modelos-3d.py
Extrae los 8 modelos 3D reales de hardware de mejoras desde los bundles OTA de
Metalstorm aplicando la jerarquía exacta de Transformaciones (posición, rotación
y escala) de Unity, y los empaqueta como archivos glTF 2.0 binarios (.glb)
centrados, normalizados y livianos para Three.js en assets/models/*.glb.
"""
import importlib.util
import json
import math
import os
import struct
import UnityPy

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
spec = importlib.util.spec_from_file_location("ar", os.path.join(ROOT, "tools", "actualizar-rotacion.py"))
ar = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ar)

dl, fuente, files = ar.cargar_manifiesto_y_fuente()
OUT_DIR = os.path.join(ROOT, "assets", "models")
os.makedirs(OUT_DIR, exist_ok=True)

TARGETS = {
    "fuselage": "unity-bundled-assets_upgrade-models_airframe_generic-airframe-model_fbx",
    "engines": "unity-bundled-assets_upgrade-models_engines_engine-models-materials_engine-rd33_engine-rd33-model_fbx",
    "avionics": "unity-bundled-assets_upgrade-models_avionics_avionics-models-materials_radar-an-apg79_radar-an-apg79_model_fbx",
    "cannons-precision": "unity-bundled-assets_upgrade-models_weapons_weapon-models-materials_cannon-defa_cannon_defa_models_fbx",
    "cannons-assault": "unity-bundled-assets_upgrade-models_weapons_weapon-models-materials_cannon-m61_cannon_m61_models_fbx",
    "missile-radar": "unity-bundled-assets_missiles_aim120_missile-aim120c-models_fbx",
    "missile-ir": "unity-bundled-assets_missiles_aim9_missile-aim9-models_fbx",
    "rockets": "unity-bundled-assets_missiles_rocket-pod-lau3_launcher-lau3-models_fbx",
}


def load_bundle(ota_key: str):
    entry = files.get(ota_key)
    if not entry or "hash" not in entry:
        return None
    p = ar.encontrar_archivo_hash(dl, entry["hash"])
    if not p:
        return None
    raw = open(p, "rb").read()
    if p.endswith("-ob") or not raw.startswith(b"UnityFS"):
        dec = ar.deobfuscate(raw)
        if dec.startswith(b"UnityFS"):
            return dec
    return raw


def quat_to_mat3(qx, qy, qz, qw):
    return [
        [1 - 2 * (qy * qy + qz * qz), 2 * (qx * qy - qz * qw), 2 * (qx * qz + qy * qw)],
        [2 * (qx * qy + qz * qw), 1 - 2 * (qx * qx + qz * qz), 2 * (qy * qz - qx * qw)],
        [2 * (qx * qz - qy * qw), 2 * (qy * qz + qx * qw), 1 - 2 * (qx * qx + qy * qy)],
    ]


def mat4_trs(pos, rot, scl):
    r = quat_to_mat3(rot.x, rot.y, rot.z, rot.w)
    return [
        [r[0][0] * scl.x, r[0][1] * scl.y, r[0][2] * scl.z, pos.x],
        [r[1][0] * scl.x, r[1][1] * scl.y, r[1][2] * scl.z, pos.y],
        [r[2][0] * scl.x, r[2][1] * scl.y, r[2][2] * scl.z, pos.z],
        [0.0, 0.0, 0.0, 1.0],
    ]


def mat4_mul(a, b):
    out = [[0.0] * 4 for _ in range(4)]
    for i in range(4):
        for j in range(4):
            out[i][j] = a[i][0] * b[0][j] + a[i][1] * b[1][j] + a[i][2] * b[2][j] + a[i][3] * b[3][j]
    return out


def mat4_apply_pt(m, x, y, z):
    # Nota: UnityPy mesh.export() niega X al exportar OBJ (mano derecha vs izquierda).
    # Volvemos a espacio Unity (-x, y, z), aplicamos matriz y reconvertimos X a glTF (-x).
    ux, uy, uz = -x, y, z
    wx = m[0][0] * ux + m[0][1] * uy + m[0][2] * uz + m[0][3]
    wy = m[1][0] * ux + m[1][1] * uy + m[1][2] * uz + m[1][3]
    wz = m[2][0] * ux + m[2][1] * uy + m[2][2] * uz + m[2][3]
    return (-wx, wy, wz)


def mat4_apply_dir(m, nx, ny, nz):
    ux, uy, uz = -nx, ny, nz
    wx = m[0][0] * ux + m[0][1] * uy + m[0][2] * uz
    wy = m[1][0] * ux + m[1][1] * uy + m[1][2] * uz
    wz = m[2][0] * ux + m[2][1] * uy + m[2][2] * uz
    ln = math.sqrt(wx * wx + wy * wy + wz * wz) or 1.0
    return (-wx / ln, wy / ln, wz / ln)


def parse_obj_mesh(obj_text: str):
    raw_v, raw_vn, tris = [], [], []
    for line in obj_text.splitlines():
        if line.startswith("v "):
            p = line.split()
            raw_v.append((float(p[1]), float(p[2]), float(p[3])))
        elif line.startswith("vn "):
            p = line.split()
            raw_vn.append((float(p[1]), float(p[2]), float(p[3])))
        elif line.startswith("f "):
            toks = line.split()[1:]
            poly = []
            for tk in toks:
                parts = tk.split("/")
                vi = int(parts[0]) - 1
                vni = int(parts[2]) - 1 if len(parts) >= 3 and parts[2] else -1
                poly.append((vi, vni))
            for k in range(1, len(poly) - 1):
                tris.append((poly[0], poly[k], poly[k + 1]))
    return raw_v, raw_vn, tris


def decimate_if_huge(raw_v, raw_vn, tris, max_tris=14000):
    if len(tris) <= max_tris:
        return raw_v, raw_vn, tris
    xs = [p[0] for p in raw_v]
    ys = [p[1] for p in raw_v]
    zs = [p[2] for p in raw_v]
    minx, maxx = min(xs), max(xs)
    miny, maxy = min(ys), max(ys)
    minz, maxz = min(zs), max(zs)
    span = max(maxx - minx, maxy - miny, maxz - minz, 1e-6)
    ratio = math.sqrt(max_tris / max(len(tris), 1))
    grid = max(56, min(160, int(125 * ratio)))
    cell = span / grid

    cell_acc = {}
    v_to_cell = {}
    for idx, (x, y, z) in enumerate(raw_v):
        key = (int((x - minx) / cell), int((y - miny) / cell), int((z - minz) / cell))
        v_to_cell[idx] = key
        acc = cell_acc.get(key)
        if acc is None:
            cell_acc[key] = [x, y, z, 1]
        else:
            acc[0] += x; acc[1] += y; acc[2] += z; acc[3] += 1

    cell_idx = {}
    new_v = []
    for key, (sx, sy, sz, c) in cell_acc.items():
        cell_idx[key] = len(new_v)
        new_v.append((sx / c, sy / c, sz / c))

    new_tris = []
    for (a, _), (b, _), (c, _) in tris:
        ia, ib, ic = cell_idx[v_to_cell[a]], cell_idx[v_to_cell[b]], cell_idx[v_to_cell[c]]
        if ia != ib and ib != ic and ia != ic:
            new_tris.append(((ia, -1), (ib, -1), (ic, -1)))
    return new_v, [], new_tris


def compute_smooth_normals(verts, tris):
    acc = [[0.0, 0.0, 0.0] for _ in range(len(verts))]
    for (a, _), (b, _), (c, _) in tris:
        x1, y1, z1 = verts[a]
        x2, y2, z2 = verts[b]
        x3, y3, z3 = verts[c]
        ux, uy, uz = x2 - x1, y2 - y1, z2 - z1
        vx, vy, vz = x3 - x1, y3 - y1, z3 - z1
        nx = uy * vz - uz * vy
        ny = uz * vx - ux * vz
        nz = ux * vy - uy * vx
        for i in (a, b, c):
            acc[i][0] += nx; acc[i][1] += ny; acc[i][2] += nz
    out = []
    for nx, ny, nz in acc:
        ln = math.sqrt(nx * nx + ny * ny + nz * nz)
        out.append((nx / ln, ny / ln, nz / ln) if ln > 1e-8 else (0.0, 1.0, 0.0))
    return out


def pack_glb(positions, normals, indices, out_path):
    n_verts = len(positions)
    xs = [p[0] for p in positions]
    ys = [p[1] for p in positions]
    zs = [p[2] for p in positions]
    cx, cy, cz = (min(xs) + max(xs)) * 0.5, (min(ys) + max(ys)) * 0.5, (min(zs) + max(zs)) * 0.5
    extent = max(max(xs) - min(xs), max(ys) - min(ys), max(zs) - min(zs), 1e-6)
    scale = 3.2 / extent

    norm_pos = []
    min_p = [1e9, 1e9, 1e9]
    max_p = [-1e9, -1e9, -1e9]
    for x, y, z in positions:
        px, py, pz = (x - cx) * scale, (y - cy) * scale, (z - cz) * scale
        norm_pos.append((px, py, pz))
        if px < min_p[0]: min_p[0] = px
        if py < min_p[1]: min_p[1] = py
        if pz < min_p[2]: min_p[2] = pz
        if px > max_p[0]: max_p[0] = px
        if py > max_p[1]: max_p[1] = py
        if pz > max_p[2]: max_p[2] = pz

    pos_bytes = bytearray()
    for px, py, pz in norm_pos:
        pos_bytes += struct.pack("<fff", px, py, pz)
    nrm_bytes = bytearray()
    for nx, ny, nz in normals:
        nrm_bytes += struct.pack("<fff", nx, ny, nz)

    use_u16 = n_verts <= 65535
    idx_bytes = bytearray()
    if use_u16:
        for idx in indices:
            idx_bytes += struct.pack("<H", idx)
        idx_comp = 5123
    else:
        for idx in indices:
            idx_bytes += struct.pack("<I", idx)
        idx_comp = 5125

    def pad4(b: bytearray, fill=b"\x00"):
        rem = len(b) % 4
        if rem:
            b += fill * (4 - rem)
        return b

    pad4(pos_bytes); pad4(nrm_bytes); pad4(idx_bytes)
    off_pos, off_nrm, off_idx = 0, len(pos_bytes), len(pos_bytes) + len(nrm_bytes)
    bin_chunk = bytes(pos_bytes) + bytes(nrm_bytes) + bytes(idx_bytes)

    gltf = {
        "asset": {"version": "2.0", "generator": "Metalstorm-Hangar-Extractor"},
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": [{"mesh": 0}],
        "meshes": [{"primitives": [{"attributes": {"POSITION": 0, "NORMAL": 1}, "indices": 2, "mode": 4}]}],
        "buffers": [{"byteLength": len(bin_chunk)}],
        "bufferViews": [
            {"buffer": 0, "byteOffset": off_pos, "byteLength": len(pos_bytes), "target": 34962},
            {"buffer": 0, "byteOffset": off_nrm, "byteLength": len(nrm_bytes), "target": 34962},
            {"buffer": 0, "byteOffset": off_idx, "byteLength": len(idx_bytes), "target": 34963},
        ],
        "accessors": [
            {"bufferView": 0, "componentType": 5126, "count": n_verts, "type": "VEC3", "min": min_p, "max": max_p},
            {"bufferView": 1, "componentType": 5126, "count": n_verts, "type": "VEC3"},
            {"bufferView": 2, "componentType": idx_comp, "count": len(indices), "type": "SCALAR"},
        ],
    }
    json_bytes = bytearray(json.dumps(gltf, separators=(",", ":")).encode("utf-8"))
    pad4(json_bytes, fill=b" ")
    total_len = 12 + 8 + len(json_bytes) + 8 + len(bin_chunk)
    with open(out_path, "wb") as f:
        f.write(struct.pack("<4sII", b"glTF", 2, total_len))
        f.write(struct.pack("<I4s", len(json_bytes), b"JSON") + bytes(json_bytes))
        f.write(struct.pack("<I4s", len(bin_chunk), b"BIN\x00") + bin_chunk)


def extract_assembled_meshes(env):
    """Recorre MeshFilter / SkinnedMeshRenderer y aplica la matriz mundial de su Transform."""
    transforms = {}
    mesh_items = []  # lista de (mesh_obj, world_mat4, name)
    by_path_id = {obj.path_id: obj for obj in env.objects}

    for obj in env.objects:
        if obj.type.name == "Transform":
            transforms[obj.path_id] = obj.read()

    world_cache = {}
    def get_world_mat(tf_pid):
        if tf_pid in world_cache:
            return world_cache[tf_pid]
        tf = transforms.get(tf_pid)
        if not tf:
            ident = [[1,0,0,0],[0,1,0,0],[0,0,1,0],[0,0,0,1]]
            return ident
        local = mat4_trs(tf.m_LocalPosition, tf.m_LocalRotation, tf.m_LocalScale)
        father = getattr(tf, "m_Father", None)
        if father and getattr(father, "path_id", 0) in transforms:
            w = mat4_mul(get_world_mat(father.path_id), local)
        else:
            w = local
        world_cache[tf_pid] = w
        return w

    # Mapear GameObject -> Transform path_id
    go_to_tf = {}
    for tf_pid, tf in transforms.items():
        go_ref = getattr(tf, "m_GameObject", None)
        if go_ref and getattr(go_ref, "path_id", 0):
            go_to_tf[go_ref.path_id] = tf_pid

    for obj in env.objects:
        if obj.type.name in ("MeshFilter", "SkinnedMeshRenderer"):
            comp = obj.read()
            mref = getattr(comp, "m_Mesh", None)
            if not mref or not getattr(mref, "path_id", 0):
                continue
            mobj = by_path_id.get(mref.path_id)
            if not mobj or mobj.type.name != "Mesh":
                continue
            m = mobj.read()
            go_ref = getattr(comp, "m_GameObject", None)
            tf_pid = go_to_tf.get(go_ref.path_id, 0) if go_ref else 0
            wmat = get_world_mat(tf_pid)
            mesh_items.append((m, wmat, m.m_Name))

    if not mesh_items:
        ident = [[1,0,0,0],[0,1,0,0],[0,0,1,0],[0,0,0,1]]
        for obj in env.objects:
            if obj.type.name == "Mesh":
                m = obj.read()
                mesh_items.append((m, ident, m.m_Name))

    # Filtrar LOD0 si existen LODs
    picked = [x for x in mesh_items if "lod0" in x[2].lower()]
    if not picked:
        picked = [x for x in mesh_items if not any(tok in x[2].lower() for tok in ("lod1", "lod2", "lod3", "collid"))]
    if not picked:
        picked = [mesh_items[0]]
    return picked


total_kb = 0.0
for slug, ota_key in TARGETS.items():
    raw = load_bundle(ota_key)
    if not raw:
        print(f"MISS {slug}")
        continue
    env = UnityPy.load(raw)
    picked = extract_assembled_meshes(env)

    all_v, all_vn, all_tris = [], [], []
    v_off, vn_off = 0, 0
    for m, wmat, mname in picked:
        rv, rvn, rtris = parse_obj_mesh(m.export())
        if not rv or not rtris:
            continue
        rv_t = [mat4_apply_pt(wmat, x, y, z) for (x, y, z) in rv]
        rvn_t = [mat4_apply_dir(wmat, nx, ny, nz) for (nx, ny, nz) in rvn]
        all_v.extend(rv_t)
        all_vn.extend(rvn_t)
        for (a, an), (b, bn), (c, cn) in rtris:
            all_tris.append((
                (a + v_off, an + vn_off if an >= 0 else -1),
                (b + v_off, bn + vn_off if bn >= 0 else -1),
                (c + v_off, cn + vn_off if cn >= 0 else -1),
            ))
        v_off += len(rv_t)
        vn_off += len(rvn_t)

    orig_tris = len(all_tris)
    all_v, all_vn, all_tris = decimate_if_huge(all_v, all_vn, all_tris, max_tris=50000)

    if all_vn:
        vmap = {}
        final_pos, final_nrm, final_idx = [], [], []
        for tri in all_tris:
            for vi, vni in tri:
                key = (vi, vni)
                idx = vmap.get(key)
                if idx is None:
                    idx = len(final_pos)
                    vmap[key] = idx
                    final_pos.append(all_v[vi])
                    final_nrm.append(all_vn[vni] if 0 <= vni < len(all_vn) else (0.0, 1.0, 0.0))
                final_idx.append(idx)
    else:
        final_pos = all_v
        final_nrm = compute_smooth_normals(all_v, all_tris)
        final_idx = []
        for (a, _), (b, _), (c, _) in all_tris:
            final_idx.extend((a, b, c))

    out_path = os.path.join(OUT_DIR, f"{slug}.glb")
    pack_glb(final_pos, final_nrm, final_idx, out_path)
    kb = os.path.getsize(out_path) / 1024
    total_kb += kb
    print(f"OK {slug:18s} -> {kb:6.1f} KB | parts={len(picked):2d} | tris={len(final_idx)//3:5d} (orig={orig_tris})")

print(f"\nTotal 8 modelos GLB ensamblados: {total_kb:.1f} KB")
