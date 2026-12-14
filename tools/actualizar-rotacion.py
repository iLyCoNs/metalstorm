#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
actualizar-rotacion.py
Regenera "rotacion.json" (y "escuadron/rotacion.json") leyendo el archivo del
propio juego: event-schedule.config.

La página web (index.html) lee rotacion.json automáticamente, así que tras un
parche del juego basta con ejecutar este script y subir el JSON actualizado.

Uso:
    python tools/actualizar-rotacion.py

Requisitos: tener Metalstorm instalado y al menos una vez abierto/logueado
(los configs quedan en AppData\\LocalLow\\Starform\\Metalstorm\\content-download\\aircombat).
"""
import datetime
import json
import os
import struct
import sys

try:
    import msgpack
except ImportError:
    msgpack = None


def unpack_msgpack(data: bytes):
    if msgpack is not None:
        return msgpack.unpackb(data, raw=False, strict_map_key=False)

    pos = 0

    def read(k: int) -> bytes:
        nonlocal pos
        res = data[pos : pos + k]
        pos += k
        return res

    def parse():
        nonlocal pos
        b = data[pos]
        pos += 1
        if b <= 0x7F:
            return b
        if b >= 0xE0:
            return b - 256
        if 0x80 <= b <= 0x8F:
            return {parse(): parse() for _ in range(b & 0x0F)}
        if 0x90 <= b <= 0x9F:
            return [parse() for _ in range(b & 0x0F)]
        if 0xA0 <= b <= 0xBF:
            return read(b & 0x1F).decode("utf-8", "replace")
        if b == 0xC0:
            return None
        if b == 0xC2:
            return False
        if b == 0xC3:
            return True
        if b == 0xC4:
            return read(read(1)[0])
        if b == 0xC5:
            return read(struct.unpack(">H", read(2))[0])
        if b == 0xC6:
            return read(struct.unpack(">I", read(4))[0])
        if b == 0xC7:
            ln = read(1)[0]
            t = struct.unpack(">b", read(1))[0]
            return (t, read(ln))
        if b == 0xC8:
            ln = struct.unpack(">H", read(2))[0]
            t = struct.unpack(">b", read(1))[0]
            return (t, read(ln))
        if b == 0xC9:
            ln = struct.unpack(">I", read(4))[0]
            t = struct.unpack(">b", read(1))[0]
            return (t, read(ln))
        if b == 0xCA:
            return struct.unpack(">f", read(4))[0]
        if b == 0xCB:
            return struct.unpack(">d", read(8))[0]
        if b == 0xCC:
            return read(1)[0]
        if b == 0xCD:
            return struct.unpack(">H", read(2))[0]
        if b == 0xCE:
            return struct.unpack(">I", read(4))[0]
        if b == 0xCF:
            return struct.unpack(">Q", read(8))[0]
        if b == 0xD0:
            return struct.unpack(">b", read(1))[0]
        if b == 0xD1:
            return struct.unpack(">h", read(2))[0]
        if b == 0xD2:
            return struct.unpack(">i", read(4))[0]
        if b == 0xD3:
            return struct.unpack(">q", read(8))[0]
        if b == 0xD4:
            t = struct.unpack(">b", read(1))[0]
            return (t, read(1))
        if b == 0xD5:
            t = struct.unpack(">b", read(1))[0]
            return (t, read(2))
        if b == 0xD6:
            t = struct.unpack(">b", read(1))[0]
            return (t, read(4))
        if b == 0xD7:
            t = struct.unpack(">b", read(1))[0]
            return (t, read(8))
        if b == 0xD8:
            t = struct.unpack(">b", read(1))[0]
            return (t, read(16))
        if b == 0xD9:
            return read(read(1)[0]).decode("utf-8", "replace")
        if b == 0xDA:
            return read(struct.unpack(">H", read(2))[0]).decode("utf-8", "replace")
        if b == 0xDB:
            return read(struct.unpack(">I", read(4))[0]).decode("utf-8", "replace")
        if b == 0xDC:
            return [parse() for _ in range(struct.unpack(">H", read(2))[0])]
        if b == 0xDD:
            return [parse() for _ in range(struct.unpack(">I", read(4))[0])]
        if b == 0xDE:
            return {parse(): parse() for _ in range(struct.unpack(">H", read(2))[0])}
        if b == 0xDF:
            return {parse(): parse() for _ in range(struct.unpack(">I", read(4))[0])}
        raise ValueError("Etiqueta msgpack desconocida: 0x%02x" % b)

    return parse()


# ----------------------------------------------------------------------------
# 1) Localizar la carpeta de contenido descargado del juego
# ----------------------------------------------------------------------------
CANDIDATOS = [
    os.path.expandvars(r"%USERPROFILE%\AppData\LocalLow\Starform\Metalstorm\content-download\aircombat"),
    os.path.expandvars(r"%USERPROFILE%\AppData\LocalLow\Starform\Metalstorm\content-download"),
]

CANDIDATOS_BUNDLE = [
    r"C:\Program Files\Epic Games\Metalstorm\Metalstorm_Data\content-bundle",
    r"C:\Program Files (x86)\Steam\steamapps\common\Metalstorm\Metalstorm_Data\content-bundle",
]


def encontrar_download_dir():
    for d in CANDIDATOS:
        if os.path.isdir(d) and os.path.exists(os.path.join(d, "download-manifest-v8.json")):
            return d
    return None


def encontrar_archivo_hash(download_dir: str, h: str):
    p = os.path.join(download_dir, h)
    if os.path.exists(p):
        return p
    for bdir in CANDIDATOS_BUNDLE:
        for nombre in (f"content-{h}-v4", f"content-{h}-v4-ob"):
            cand = os.path.join(bdir, nombre)
            if os.path.exists(cand):
                return cand
    return None


# ----------------------------------------------------------------------------
# 2) Deobfuscador del manifiesto de contenido (algoritmo del juego)
# ----------------------------------------------------------------------------
OFFS = [158, 27, 152, 21, 146, 15, 140, 9]


def deobfuscate(data: bytes) -> bytes:
    n = len(data)
    out = bytearray(n)
    for j in range(n):
        out[j] = (0xFF - data[n - 1 - j] + OFFS[j % 8]) & 0xFF
    return bytes(out)


# ----------------------------------------------------------------------------
# 3) Obtener el hash actual de event-schedule.config desde el manifiesto
# ----------------------------------------------------------------------------
def buscar_hash_event_schedule(download_dir: str) -> str:
    dm_path = os.path.join(download_dir, "download-manifest-v8.json")
    dm = json.load(open(dm_path, encoding="utf-8"))
    activo = dm.get("activeContentManifestHash")
    if not activo:
        raise RuntimeError("No se encontro activeContentManifestHash en download-manifest-v8.json")

    ruta = os.path.join(download_dir, activo)
    if not os.path.exists(ruta):
        raise RuntimeError(
            "No existe el manifiesto de contenido %s.\nAbre el juego una vez para que lo descargue." % activo
        )

    contenido = json.loads(deobfuscate(open(ruta, "rb").read()).decode("utf-8"))
    files = contenido.get("fileManifestsByRelativePath", {})
    entrada = files.get("event-schedule.config")
    if not entrada:
        raise RuntimeError("event-schedule.config no esta en el manifiesto de contenido.")
    return entrada["hash"]


# ----------------------------------------------------------------------------
# 4) Leer la rotacion y generar rotacion.json
# ----------------------------------------------------------------------------
def generar(download_dir: str, salidas: list) -> None:
    h = buscar_hash_event_schedule(download_dir)
    ruta_cfg = encontrar_archivo_hash(download_dir, h)
    if not ruta_cfg:
        raise RuntimeError("Falta descargar event-schedule.config (%s). Abre el juego." % h)

    raw = open(ruta_cfg, "rb").read()
    if ruta_cfg.endswith("-ob"):
        raw = deobfuscate(raw)
    ev = unpack_msgpack(raw)
    sch = ev["game-mode-event-slot:slot-1"]["schedule"]
    ref = sch["referenceUnixSeconds"]
    events = sch["events"]

    slots = []
    for e in events:
        rid = e["scheduledEvent"]["_r"]           # generated-event:Mapa:variante:modo:...
        partes = rid.split(":")
        if len(partes) >= 4 and partes[0] == "generated-event":
            slots.append(":".join(partes[1:4]))

    ciclo = events[-1]["startTimeUnixSeconds"] + 1800 if events else 0
    data = {
        "generado": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "fuente": "event-schedule.config (content-download)",
        "referenceUnixSeconds": ref,
        "cycleSeconds": ciclo,
        "slotSeconds": 1800,
        "slots": slots,
    }
    for salida in salidas:
        with open(salida, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, indent=1)
        print("rotacion.json regenerado: %s" % salida)

    ahora = datetime.datetime.now(datetime.timezone.utc)
    seg = int(ahora.timestamp())
    i = ((seg - ref) // 1800) % len(slots)
    mapas = sorted({s.split(":")[0] for s in slots})
    print("  franjas: %d (ciclo de %.0f horas)" % (len(slots), ciclo / 3600))
    print("  mapas: %s" % ", ".join(mapas))
    print("  ahora (%s UTC): %s" % (ahora.strftime("%H:%M"), slots[i]))


# ----------------------------------------------------------------------------
if __name__ == "__main__":
    carpeta = encontrar_download_dir()
    if not carpeta:
        print("No se encontro la carpeta de contenido del juego.")
        print("Abre Metalstorm al menos una vez y vuelve a intentarlo.")
        sys.exit(1)

    base = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    salidas = [os.path.join(base, "rotacion.json")]
    escuadron_dir = os.path.join(base, "escuadron")
    if os.path.isdir(escuadron_dir):
        salidas.append(os.path.join(escuadron_dir, "rotacion.json"))
    try:
        generar(carpeta, salidas)
    except Exception as ex:
        print("ERROR: %s" % ex)
        sys.exit(1)
