#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
actualizar-rotacion.py
Regenera "rotacion.json" y "ranked.json" (y sus copias en "escuadron/")
leyendo los archivos del propio juego:
  - event-schedule.config       (rotación casual de 336 franjas)
  - config.config               (DefaultRankedModeConfig, DefaultRankedPointsConfig, DefaultRankedRanksList)
  - ranked-map-pools.config     (pools de mapas por modo y overrides de temporada)
  - ranked-seasons.config       (fechas y recompensas de temporadas clasificatorias)
  - ranked-season-schedule.config
  - loc-es-ES.config / loc-en-US.config (títulos oficiales de rangos y temporadas)

Uso:
    python tools/actualizar-rotacion.py

Requisitos: tener Metalstorm instalado (lee primero los configs OTA de
AppData\\LocalLow\\Starform\\Metalstorm\\content-download\\aircombat y usa
content-bundle de la instalación como respaldo).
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
# 1) Localizar carpetas de contenido del juego (OTA y bundle instalado)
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


def encontrar_bundle_dir():
    for d in CANDIDATOS_BUNDLE:
        if os.path.isdir(d) and os.path.exists(os.path.join(d, "bundle-manifest.json")):
            return d
    return None


# ----------------------------------------------------------------------------
# 2) Deobfuscador del manifiesto de contenido (algoritmo del juego)
# ----------------------------------------------------------------------------
OFFS = [158, 27, 152, 21, 146, 15, 140, 9]
OFFS_ALT = [27, 158, 9, 140, 15, 146, 21, 152]


def deobfuscate(data: bytes) -> bytes:
    n = len(data)
    out = bytearray(n)
    for j in range(n):
        out[j] = (0xFF - data[n - 1 - j] + OFFS[j % 8]) & 0xFF
    return bytes(out)


def deobfuscate_shift(data: bytes, shift: int) -> bytes:
    n = len(data)
    out = bytearray(n)
    for i in range(n):
        out[n - 1 - i] = (0xFF - data[i] + OFFS_ALT[(i + shift) % 8]) & 0xFF
    return bytes(out)


def cargar_json_obfuscado(ruta: str):
    raw = open(ruta, "rb").read()
    for candidato in (raw, deobfuscate(raw)):
        try:
            return json.loads(candidato.decode("utf-8"))
        except Exception:
            pass
    for s in range(8):
        try:
            return json.loads(deobfuscate_shift(raw, s).decode("utf-8"))
        except Exception:
            pass
    raise RuntimeError("No se pudo decodificar JSON: %s" % ruta)


def cargar_manifiesto_y_fuente():
    download_dir = encontrar_download_dir()
    if download_dir:
        dm_path = os.path.join(download_dir, "download-manifest-v8.json")
        dm = json.load(open(dm_path, encoding="utf-8"))
        activo = dm.get("activeContentManifestHash")
        if activo:
            ruta = os.path.join(download_dir, activo)
            if os.path.exists(ruta):
                contenido = cargar_json_obfuscado(ruta)
                return download_dir, "content-download", contenido.get("fileManifestsByRelativePath", {})

    bundle_dir = encontrar_bundle_dir()
    if bundle_dir:
        bm = cargar_json_obfuscado(os.path.join(bundle_dir, "bundle-manifest.json"))
        cm_hash = bm.get("contentManifestHash")
        for fname in os.listdir(bundle_dir):
            if cm_hash and cm_hash in fname:
                contenido = cargar_json_obfuscado(os.path.join(bundle_dir, fname))
                return None, "content-bundle", contenido.get("fileManifestsByRelativePath", {})

    raise RuntimeError("No se encontro manifiesto de contenido en content-download ni en content-bundle.")


def encontrar_archivo_hash(download_dir, h: str):
    if download_dir:
        p = os.path.join(download_dir, h)
        if os.path.exists(p):
            return p
    for bdir in CANDIDATOS_BUNDLE:
        if not os.path.isdir(bdir):
            continue
        for nombre in (f"content-{h}-v4", f"content-{h}-v4-ob"):
            cand = os.path.join(bdir, nombre)
            if os.path.exists(cand):
                return cand
    return None


def leer_config(download_dir, files: dict, nombre_config: str):
    entrada = files.get(nombre_config)
    if not entrada:
        return None
    ruta_cfg = encontrar_archivo_hash(download_dir, entrada["hash"])
    if not ruta_cfg:
        return None
    raw = open(ruta_cfg, "rb").read()
    if ruta_cfg.endswith("-ob"):
        raw = deobfuscate(raw)
    try:
        return unpack_msgpack(raw)
    except Exception:
        for s in range(8):
            try:
                return unpack_msgpack(deobfuscate_shift(raw, s))
            except Exception:
                pass
        raise


# ----------------------------------------------------------------------------
# 3) Generar rotacion.json (Casual / Estándar)
# ----------------------------------------------------------------------------
def generar_rotacion(download_dir, fuente: str, files: dict, salidas: list) -> None:
    ev = leer_config(download_dir, files, "event-schedule.config")
    if not ev:
        raise RuntimeError("No se pudo leer event-schedule.config.")

    sch = ev["game-mode-event-slot:slot-1"]["schedule"]
    ref = sch["referenceUnixSeconds"]
    events = sch["events"]

    slots = []
    for e in events:
        rid = e["scheduledEvent"]["_r"]  # generated-event:Mapa:variante:modo:...
        partes = rid.split(":")
        if len(partes) >= 4 and partes[0] == "generated-event":
            slots.append(":".join(partes[1:4]))

    ciclo = events[-1]["startTimeUnixSeconds"] + 1800 if events else 0
    data = {
        "generado": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "fuente": "event-schedule.config (%s)" % fuente,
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
# 4) Generar ranked.json (Clasificatoria / Competitivo)
# ----------------------------------------------------------------------------
RANK_ICON_MAP = {
    ("recruit", 0): "assets/ranked-recruit.png",
    ("vanguard", 3): "assets/ranked-vanguard-3.png",
    ("vanguard", 2): "assets/ranked-vanguard-2.png",
    ("vanguard", 1): "assets/ranked-vanguard-1.png",
    ("ace", 3): "assets/ranked-ace-3.png",
    ("ace", 2): "assets/ranked-ace-2.png",
    ("ace", 1): "assets/ranked-ace-1.png",
    ("skybreaker", 0): "assets/ranked-skybreaker.png",
}

DIV_NUMERAL = {3: "III", 2: "II", 1: "I"}

# Estreno oficial de Temporada 0 (Flight Log 12.14.26): Viernes 18 dic 2026 12:00 PM PST = 20:00 UTC (17:00 Chile)
OFFICIAL_LAUNCH_TIME_MS = 1797624000000
# Horario semanal oficial: Jueves 12:00 PM PST -> Lunes 12:00 PM PST (20:00 UTC = minuto 1200, 96h)
OFFICIAL_WEEKLY_START_MINUTE_UTC = 1200


def normalizar_mapa_id(map_config_id: str) -> str:
    if map_config_id.endswith("MapConfig"):
        return map_config_id[: -len("MapConfig")]
    return map_config_id


def extraer_loc(cfg) -> dict:
    if not isinstance(cfg, dict) or not cfg:
        return {}
    primero = next(iter(cfg.values()))
    if isinstance(primero, dict) and isinstance(primero.get("localizedStrings"), dict):
        return primero["localizedStrings"]
    return {}


def generar_ranked(download_dir, fuente: str, files: dict, salidas: list) -> None:
    main_cfg = leer_config(download_dir, files, "config.config") or {}
    pools_cfg = leer_config(download_dir, files, "ranked-map-pools.config") or {}
    seasons_cfg = leer_config(download_dir, files, "ranked-seasons.config") or {}
    sched_cfg = leer_config(download_dir, files, "ranked-season-schedule.config") or {}
    loc_es = extraer_loc(leer_config(download_dir, files, "loc-es-ES.config"))
    loc_en = extraer_loc(leer_config(download_dir, files, "loc-en-US.config"))

    mode_raw = main_cfg.get("DefaultRankedModeConfig")
    points_raw = main_cfg.get("DefaultRankedPointsConfig")
    ranks_raw = main_cfg.get("DefaultRankedRanksList")
    if not mode_raw or not ranks_raw:
        print("AVISO: No se encontraron configs de Ranked en %s (se omite ranked.json)." % fuente)
        return

    now_ms = int(datetime.datetime.now(datetime.timezone.utc).timestamp() * 1000)
    weekly_windows = [
        {
            "startDayOfWeekUtc": int(w["startDayOfWeekUtc"]),
            "startMinuteOfDay": int(w["startMinuteOfDay"]),
            "durationMinutes": int(w["durationMinutes"]),
        }
        for w in (mode_raw.get("weeklyWindows") or [])
    ]
    fuente_extra = ""
    if now_ms < OFFICIAL_LAUNCH_TIME_MS and weekly_windows:
        if weekly_windows[0]["startMinuteOfDay"] == 720:
            weekly_windows[0]["startMinuteOfDay"] = OFFICIAL_WEEKLY_START_MINUTE_UTC
            fuente_extra = " + horario oficial Flight Log 12.14.26 (12:00 PM PST / 20:00 UTC)"

    mode_config = {
        "playlistModeKeys": list(mode_raw.get("playlistModeKeys") or ["deathmatch", "control-points", "priority-target"]),
        "rotationIntervalMinutes": int(mode_raw.get("rotationIntervalMinutes", 30)),
        "membersPerTeam": int(mode_raw.get("membersPerTeam", 4)),
        "maxPartySize": int(mode_raw.get("maxPartySize", 2)),
        "requiredPlaneLevel": int(mode_raw.get("requiredPlaneLevel", 20)),
        "minPilotLevel": int(mode_raw.get("minPilotLevel", 0)),
        "minTotalTrophies": int(mode_raw.get("minTotalTrophies", 0)),
        "leaderboardTopCount": int(mode_raw.get("leaderboardTopCount", 100)),
        "leaderboardMinRp": int(mode_raw.get("leaderboardMinRp", 400)),
        "seasonEndGraceMinutes": int(mode_raw.get("seasonEndGraceMinutes", 60)),
        "weeklyWindows": weekly_windows,
    }

    pools_node = pools_cfg.get("ranked-map-pools") or {}
    map_pools = {}
    for p in pools_node.get("pools") or []:
        map_pools[p["modeKey"]] = [normalizar_mapa_id(m) for m in (p.get("mapConfigIds") or [])]

    season_overrides = {}
    for ov in pools_node.get("seasonOverrides") or []:
        sid = ov.get("seasonConfigId")
        if sid:
            season_overrides[sid] = {
                p["modeKey"]: [normalizar_mapa_id(m) for m in (p.get("mapConfigIds") or [])]
                for p in (ov.get("pools") or [])
            }

    # Temporadas ordenadas según ranked-season-schedule.config
    season_ids = [
        s["_r"] for s in (sched_cfg.get("ranked-season-schedule", {}).get("seasons") or []) if isinstance(s, dict) and "_r" in s
    ]
    if not season_ids:
        season_ids = sorted(seasons_cfg.keys())

    seasons = []
    for sid in season_ids:
        s = seasons_cfg.get(sid)
        if not s:
            continue
        tkey = s.get("titleLocKey", "")
        short_id = sid.split(":")[-1]
        seasons.append(
            {
                "id": sid,
                "shortId": short_id,
                "titleEs": loc_es.get(tkey) or ("Temporada clasificatoria " + short_id.lstrip("s")),
                "titleEn": loc_en.get(tkey) or ("Ranked Season " + short_id.lstrip("s")),
                "startTimeMs": int(s["startTime"]),
                "endTimeMs": int(s["endTime"]),
                "expectedRpCurve": s.get("expectedRpCurve") or [],
            }
        )

    # Mapear recompensas de la temporada activa/primera para anotar cada rango
    first_season = seasons_cfg.get(season_ids[0]) if season_ids else {}
    icon_reward_by_rank = {}
    for rr in (first_season or {}).get("rankRewards") or []:
        rid = rr.get("rankId")
        for parcel in rr.get("parcels") or []:
            for e in parcel.get("e") or []:
                pic = (e.get("pilotIconConfig") or {}).get("_r", "")
                if pic:
                    icon_reward_by_rank[rid] = pic.split(":")[-1]

    frame_reward_by_rank = {}
    for er in (first_season or {}).get("endRewardTiers") or []:
        if er.get("rewardGroup") == "frame" and "minRankId" in er:
            for parcel in er.get("parcels") or []:
                for e in parcel.get("e") or []:
                    fc = (e.get("pilotIconFrameConfig") or {}).get("_r", "")
                    if fc:
                        frame_reward_by_rank[er["minRankId"]] = fc.split(":")[-1]

    ranks = []
    for r in ranks_raw.get("ranks") or []:
        tid = r["tierId"]
        div = int(r.get("division", 0))
        nkey = r.get("nameLocKey", "")
        base_es = loc_es.get(nkey) or tid.capitalize()
        base_en = loc_en.get(nkey) or tid.capitalize()
        suffix = (" " + DIV_NUMERAL[div]) if div in DIV_NUMERAL else ""
        rid = int(r["rankId"])
        ranks.append(
            {
                "rankId": rid,
                "tierId": tid,
                "division": div,
                "nameEs": base_es + suffix,
                "nameEn": base_en + suffix,
                "minRp": int(r["minRp"]),
                "lossPercent": int(r.get("lossPercent", 100)),
                "icon": RANK_ICON_MAP.get((tid, div), "assets/ranked-%s.png" % tid),
                "rewardIcon": icon_reward_by_rank.get(rid),
                "rewardFrame": frame_reward_by_rank.get(rid),
            }
        )

    points_config = {
        "baseRp": int(points_raw.get("baseRp", 14)),
        "multiplierMin": float(points_raw.get("multiplierMin", 0.5)),
        "multiplierMax": float(points_raw.get("multiplierMax", 1.5)),
        "pullWeight": float(points_raw.get("pullWeight", 0.25)),
        "teamWeight": float(points_raw.get("teamWeight", 0.25)),
        "performanceWeight": float(points_raw.get("performanceWeight", 0.25)),
        "pullWindowRp": int(points_raw.get("pullWindowRp", 300)),
        "accelerationMatchCount": int(points_raw.get("accelerationMatchCount", 20)),
        "accelerationMaxWinRp": int(points_raw.get("accelerationMaxWinRp", 150)),
        "accelerationMaxTargetRp": int(points_raw.get("accelerationMaxTargetRp", 950)),
    }

    data = {
        "generado": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "fuente": "config.config + ranked-map-pools.config + ranked-seasons.config (%s)%s" % (fuente, fuente_extra),
        "referenceUnixSeconds": 1483315200,
        "secondsPerWeek": 604800,
        "launchTimeMs": OFFICIAL_LAUNCH_TIME_MS,
        "modeConfig": mode_config,
        "mapPools": map_pools,
        "seasonMapPoolOverrides": season_overrides,
        "seasons": seasons,
        "ranks": ranks,
        "pointsConfig": points_config,
    }

    for salida in salidas:
        with open(salida, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, indent=1)
        print("ranked.json regenerado: %s" % salida)

    w0 = mode_config["weeklyWindows"][0] if mode_config["weeklyWindows"] else None
    if w0:
        h = w0["startMinuteOfDay"] // 60
        m = w0["startMinuteOfDay"] % 60
        print(
            "  ventana semanal: diaUTC=%d %02d:%02d UTC (%d horas)"
            % (w0["startDayOfWeekUtc"], h, m, w0["durationMinutes"] // 60)
        )
    print("  modos Ranked: %s (cada %d min)" % (", ".join(mode_config["playlistModeKeys"]), mode_config["rotationIntervalMinutes"]))
    print("  temporadas: %d | rangos: %d" % (len(seasons), len(ranks)))


# ----------------------------------------------------------------------------
if __name__ == "__main__":
    try:
        carpeta, fuente, files = cargar_manifiesto_y_fuente()
    except Exception as ex:
        print("ERROR: %s" % ex)
        sys.exit(1)

    base = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    salidas_rot = [os.path.join(base, "rotacion.json")]
    salidas_rnk = [os.path.join(base, "ranked.json")]
    escuadron_dir = os.path.join(base, "escuadron")
    if os.path.isdir(escuadron_dir):
        salidas_rot.append(os.path.join(escuadron_dir, "rotacion.json"))
        salidas_rnk.append(os.path.join(escuadron_dir, "ranked.json"))
    try:
        generar_rotacion(carpeta, fuente, files, salidas_rot)
        generar_ranked(carpeta, fuente, files, salidas_rnk)
    except Exception as ex:
        print("ERROR: %s" % ex)
        sys.exit(1)
