#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Extrae y optimiza desde los bundles OTA / content-bundle de Metalstorm:
- Los renders oficiales de todos los aviones jugables -> assets/jets/<slug>.webp
- Los iconos oficiales de los 10 Equipamientos (Mods) -> assets/mods/<slug>.webp
"""
import os
import sys
import importlib.util
import UnityPy
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
spec = importlib.util.spec_from_file_location("ar", os.path.join(ROOT, "tools", "actualizar-rotacion.py"))
ar = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ar)

dl, fuente, files = ar.cargar_manifiesto_y_fuente()
veh = ar.leer_config(dl, files, "vehicles-aircraft.config") or {}
cfg = ar.leer_config(dl, files, "config.config") or {}

JETS_DIR = os.path.join(ROOT, "assets", "jets")
MODS_DIR = os.path.join(ROOT, "assets", "mods")
os.makedirs(JETS_DIR, exist_ok=True)
os.makedirs(MODS_DIR, exist_ok=True)


def load_bundle_bytes(ota_key):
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


def extract_texture(raw_bytes):
    env = UnityPy.load(raw_bytes)
    best_img = None
    best_area = 0
    for obj in env.objects:
        if obj.type.name in ("Texture2D", "Sprite"):
            try:
                data = obj.read()
                img = data.image
                if img is None:
                    continue
                area = img.width * img.height
                if area > best_area:
                    best_area = area
                    best_img = img
            except Exception:
                continue
    return best_img


def trim_alpha(img, pad=6):
    if img.mode != "RGBA":
        img = img.convert("RGBA")
    alpha = img.getchannel("A")
    bbox = alpha.getbbox()
    if not bbox:
        return img
    x0 = max(0, bbox[0] - pad)
    y0 = max(0, bbox[1] - pad)
    x1 = min(img.width, bbox[2] + pad)
    y1 = min(img.height, bbox[3] + pad)
    return img.crop((x0, y0, x1, y1))


def save_webp(img, out_path, max_w, max_h, quality=85):
    img = trim_alpha(img, pad=4)
    img.thumbnail((max_w, max_h), Image.Resampling.LANCZOS)
    img.save(out_path, "WEBP", quality=quality, method=6)


def slug_jet(aid):
    return aid.replace("aircraft:", "").strip()


def slug_mod(mid):
    return mid.replace("mod:", "").strip()


jets_ok = 0
jets_miss = []
total_jet_bytes = 0
for k, v in sorted(veh.items()):
    if not v.get("isForPlayers"):
        continue
    ip = v.get("fullIconPath", "")
    ota_key = "unity-bundled-assets_" + ip.replace("/", "_").replace(".", "_").lower()
    raw = load_bundle_bytes(ota_key)
    if not raw:
        jets_miss.append((k, ota_key))
        continue
    img = extract_texture(raw)
    if not img:
        jets_miss.append((k, "no-texture"))
        continue
    out = os.path.join(JETS_DIR, f"{slug_jet(k)}.webp")
    save_webp(img, out, max_w=460, max_h=280, quality=84)
    total_jet_bytes += os.path.getsize(out)
    jets_ok += 1

mods_ok = 0
mods_miss = []
total_mod_bytes = 0
for mk in sorted([k for k in cfg.keys() if k.startswith("mod:")]):
    ip = cfg[mk].get("iconPath", "")
    ota_key = "unity-bundled-assets_" + ip.replace("/", "_").replace(".", "_").lower()
    raw = load_bundle_bytes(ota_key)
    if not raw:
        mods_miss.append((mk, ota_key))
        continue
    img = extract_texture(raw)
    if not img:
        mods_miss.append((mk, "no-texture"))
        continue
    out = os.path.join(MODS_DIR, f"{slug_mod(mk)}.webp")
    save_webp(img, out, max_w=96, max_h=96, quality=88)
    total_mod_bytes += os.path.getsize(out)
    mods_ok += 1

print(f"Jets extraidos: {jets_ok}/46 ({total_jet_bytes/1024:.1f} KB) | Faltantes: {jets_miss}")
print(f"Mods extraidos: {mods_ok}/10 ({total_mod_bytes/1024:.1f} KB) | Faltantes: {mods_miss}")
