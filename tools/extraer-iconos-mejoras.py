#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Extrae los 43 iconos oficiales de nodos/estadísticas de upgrade-track.config
desde los bundles OTA de Metalstorm hacia assets/icons/stats/<slug>.webp.
También inspecciona los 8 modelos 3D clave de upgrade-models para exportación GLB.
"""
import os
import re
import importlib.util
import UnityPy
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
spec = importlib.util.spec_from_file_location("ar", os.path.join(ROOT, "tools", "actualizar-rotacion.py"))
ar = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ar)

dl, fuente, files = ar.cargar_manifiesto_y_fuente()
veh = ar.leer_config(dl, files, "vehicles-aircraft.config") or {}
ut = ar.leer_config(dl, files, "upgrade-track.config") or {}

OUT_DIR = os.path.join(ROOT, "assets", "icons", "stats")
os.makedirs(OUT_DIR, exist_ok=True)


def icon_slug(ip: str) -> str:
    base = os.path.splitext(os.path.basename(ip))[0].lower()
    return re.sub(r"[^a-z0-9_-]+", "_", base).strip("_")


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


def extract_tex(raw_bytes):
    env = UnityPy.load(raw_bytes)
    best = None
    best_a = 0
    for obj in env.objects:
        if obj.type.name in ("Texture2D", "Sprite"):
            try:
                img = obj.read().image
                if img and img.width * img.height > best_a:
                    best = img
                    best_a = img.width * img.height
            except Exception:
                continue
    return best


all_icons = set()
for k, v in veh.items():
    if not v.get("isForPlayers"):
        continue
    for tr in v.get("aircraftUpgradeTrackConfigs") or []:
        tid = tr["_r"] if isinstance(tr, dict) else tr
        tcfg = ut.get(tid) or {}
        for u in tcfg.get("upgrades") or []:
            if u.get("iconPath"):
                all_icons.add(u["iconPath"])
            for sp in u.get("statPresentationData") or []:
                if sp.get("iconPath"):
                    all_icons.add(sp["iconPath"])

ok = 0
miss = []
total_b = 0
for ip in sorted(all_icons):
    slug = icon_slug(ip)
    # Normalizar espacios y puntos igual que los bundle keys de Unity
    norm1 = "unity-bundled-assets_" + ip.lower().replace("/", "_").replace(".", "_").replace(" ", "_")
    norm2 = "unity-bundled-assets_" + ip.lower().replace("/", "_").replace(".", "_")
    key = norm1 if norm1 in files else (norm2 if norm2 in files else None)
    if not key:
        # fallback búsqueda parcial por slug
        for fk in files.keys():
            if "icons_stats_" in fk and slug in fk:
                key = fk
                break
    raw = load_bundle(key) if key else None
    img = extract_tex(raw) if raw else None
    if not img:
        miss.append((ip, key))
        continue
    if img.mode != "RGBA":
        img = img.convert("RGBA")
    img.thumbnail((64, 64), Image.Resampling.LANCZOS)
    out = os.path.join(OUT_DIR, f"{slug}.webp")
    img.save(out, "WEBP", quality=90, method=6)
    total_b += os.path.getsize(out)
    ok += 1

print(f"Iconos de mejoras extraidos: {ok}/{len(all_icons)} ({total_b/1024:.1f} KB) | Faltantes: {miss}")
