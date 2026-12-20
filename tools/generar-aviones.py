#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
generar-aviones.py
Genera "aviones.json" (y su copia en "escuadron/aviones.json" si existe) leyendo
directamente los datos reales del juego (OTA / content-bundle):
  - vehicles-aircraft.config  (46 aviones jugables, stats base, rasgos, estaciones)
  - upgrade-track.config      (todas las ramas NVL 1-8 con nodos Arriba/Abajo y %)
  - modules-simple.config     (armamento real: cañones, misiles AR/SAR/IR/BR, cohetes)
  - config.config             (habilidades activas/pasivas y los 10 Equipamientos Nv.5)
  - loc-es-ES.config          (nombres oficiales en español)

Además añade análisis táctico y configuraciones óptimas por modo de juego:
  - OP  (Objetivo Prioritario)
  - CME (Combate a Muerte por Equipos / Team Deathmatch)
  - SA  (Superioridad Aérea)
y perfiles por estilo de combate (Agresivo, Rapidez, Agilidad, Defensivo, Alcance).
"""
import datetime
import importlib.util
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
spec = importlib.util.spec_from_file_location("ar", os.path.join(ROOT, "tools", "actualizar-rotacion.py"))
ar = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ar)

dl, fuente, files = ar.cargar_manifiesto_y_fuente()
veh = ar.leer_config(dl, files, "vehicles-aircraft.config") or {}
ut = ar.leer_config(dl, files, "upgrade-track.config") or {}
mods_simple = ar.leer_config(dl, files, "modules-simple.config") or {}
cfg = ar.leer_config(dl, files, "config.config") or {}
loc = ar.extraer_loc(ar.leer_config(dl, files, "loc-es-ES.config"))


def clean_rich_text(txt: str) -> str:
    if not txt:
        return ""
    # Quitar etiquetas Unity/TMP como <color=...>, <b>, <sprite ...>
    s = re.sub(r"<sprite[^>]*>", " → ", txt)
    s = re.sub(r"<[^>]+>", "", s)
    # Limpiar frases finales con placeholders de duración/cooldown/radio sin valor literal
    s = re.sub(r"\s*(Tiempo de espera|Duración total|Refrigeración|Área de efecto|Alcance|Duración)\s*:\s*%\$[^.\n]*(\.|s|m|km)?", "", s, flags=re.IGNORECASE)
    # Limpiar patrones inline con %$...%
    s = re.sub(r"en un\s+%\$[A-Za-z0-9_:\-]+%?\s*%?", "significativamente", s, flags=re.IGNORECASE)
    s = re.sub(r"un\s+%\$[A-Za-z0-9_:\-]+%?\s*%\s+de\s+", "", s, flags=re.IGNORECASE)
    s = re.sub(r"\+\s*%\$[A-Za-z0-9_:\-]+%?\s*%?", "extra", s, flags=re.IGNORECASE)
    s = re.sub(r"el\s+%\$[A-Za-z0-9_:\-]+%?\s*%\s+o más", "el límite superior", s, flags=re.IGNORECASE)
    s = re.sub(r"durante\s+%\$[A-Za-z0-9_:\-]+%?\s*(s|km|m)\b", "temporalmente", s, flags=re.IGNORECASE)
    s = re.sub(r"un radio de\s+%\$[A-Za-z0-9_:\-]+%?\s*m", "amplio radio", s, flags=re.IGNORECASE)
    s = re.sub(r"%\$[A-Za-z0-9_:\-]+%?\s*(%|s|m|km)?", "", s)
    # Limpiar restos de puntuación / etiquetas huérfanas al final
    s = re.sub(r"\s*(Tiempo de espera|Duración total|Refrigeración|Área de efecto)\s*:\s*(s|m|km)?\s*\.?$", "", s, flags=re.IGNORECASE)
    s = re.sub(r"\s+([.,;:])", r"\1", s)
    s = re.sub(r"\s+", " ", s).strip()
    if s and s[-1] not in ".!?":
        s += "."
    return s


# ----------------------------------------------------------------------------
# 1) Los 10 Equipamientos (Mods Nv. 5) con valores reales extraídos de config.config
# ----------------------------------------------------------------------------
MOD_LVL5_SUMMARY = {
    "mod:ab-fuel-consumption": {
        "cat": "Motor",
        "color": "#54CFFF",
        "short": "Consumo de quemador -20 %",
        "desc": "Reduce un 20 % el consumo de combustible del postquemador. Clave en Superioridad Aérea y aviones de tanque corto.",
    },
    "mod:thrust-booster": {
        "cat": "Motor",
        "color": "#54CFFF",
        "short": "Vel. máx. +10 % y acel. +30 % (<50 % comb.)",
        "desc": "Por debajo del 50 % de combustible ganas +10 % de velocidad punta y +30 % de aceleración. Rey de rotaciones rápidas en SA.",
    },
    "mod:corner-speed-range-buff": {
        "cat": "Agilidad",
        "color": "#CB9DFF",
        "short": "Deceleración al girar -35 %",
        "desc": "Pierdes un 35 % menos de velocidad al virar en o por encima de tu velocidad óptima. Ideal para sostener dogfights y rotar.",
    },
    "mod:daredevil-agility": {
        "cat": "Agilidad",
        "color": "#CB9DFF",
        "short": "Índice de giro +20 % cerca de terreno (<150 m)",
        "desc": "A menos de 150 m del suelo o pilares ganas +20 % de giro. Letal en Cañón Carmesí y Bosque de Piedra.",
    },
    "mod:disruptive-flares": {
        "cat": "Bengalas",
        "color": "#FFC15F",
        "short": "Bloquea fijación + alcance cañón rival -60 %",
        "desc": "Al soltar bengalas impide refijación inmediata (0,4 s) y recorta -60 % el alcance de retícula enemiga. Meta absoluto en Ranked.",
    },
    "mod:flare-ammo-cdr": {
        "cat": "Bengalas",
        "color": "#FFC15F",
        "short": "+1 bengala y enfriamiento -60 %",
        "desc": "Añade una bengala extra y reduce un 60 % su tiempo de espera (duración ligeramente menor). Ideal contra spam de misiles en OP.",
    },
    "mod:streak-armor": {
        "cat": "Defensa",
        "color": "#3CFFDD",
        "short": "+50 blindaje temporal por cada baja",
        "desc": "Cada baja otorga +50 de escudo temporal. Brilla en Team Deathmatch para encadenar rachas con cazas frágiles.",
    },
    "mod:damage-reduction": {
        "cat": "Defensa",
        "color": "#3CFFDD",
        "short": "Daño recibido de misiles/cohetes -20 %",
        "desc": "Reduce un 20 % todo el daño de explosivos y misiles. Muy valioso cuando te toca ser el Objetivo Prioritario o ancla de punto.",
    },
    "mod:finishing-cannon": {
        "cat": "Armas",
        "color": "#FF5F56",
        "short": "Daño de cañón +30 % bajo 30 % de vida rival",
        "desc": "Remata un 30 % más rápido a enemigos heridos (<30 % HP). Brutal en aviones de cañón dominante para asegurar bajas en una pasada.",
    },
    "mod:advanced-targeting": {
        "cat": "Armas",
        "color": "#FF5F56",
        "short": "Vel. fijado +20 %, ángulo +25 %, cohetes +30 %",
        "desc": "Fija misiles un 20 % más rápido con +25 % de ángulo y amplía +30 % la retícula de cohetes. Top en interceptores BVR y cazadores de OP.",
    },
}

mods_out = {}
for mk, info in MOD_LVL5_SUMMARY.items():
    m = cfg.get(mk) or {}
    slug = mk.replace("mod:", "")
    mods_out[slug] = {
        "id": slug,
        "name": loc.get(m.get("name", ""), slug),
        "cat": info["cat"],
        "color": info["color"],
        "short": info["short"],
        "desc": info["desc"],
        "img": f"assets/mods/{slug}.webp",
    }

# ----------------------------------------------------------------------------
# 2) Traducción de rasgos y roles
# ----------------------------------------------------------------------------
ROLE_MAP = {
    "LGT": {"code": "LGT", "name": "Caza Ligero", "short": "Ligero", "color": "#38bdf8"},
    "MED": {"code": "MED", "name": "Caza Mediano", "short": "Mediano", "color": "#a78bfa"},
    "HVY": {"code": "HVY", "name": "Caza Pesado", "short": "Pesado", "color": "#f59e0b"},
    "INT": {"code": "INT", "name": "Interceptor", "short": "Interceptor", "color": "#f43f5e"},
    "ATK": {"code": "ATK", "name": "Avión de Ataque", "short": "Ataque", "color": "#22c55e"},
}

TRAIT_MAP = {
    "trait:delta-wing": {"name": "Ala delta", "desc": "Aumenta el índice de giro al frenar"},
    "trait:stealth": {"name": "Sigilo", "desc": "Reduce drásticamente la distancia a la que te fijan los radares"},
    "trait:thrust-reverser": {"name": "Inversor de empuje", "desc": "Frenado extremo para giros sorpresa"},
    "trait:drone-owner": {"name": "Drones aliados", "desc": "Despliega drones de apoyo que presionan y absorben fuego"},
    "trait:g-limiter": {"name": "Limitador G", "desc": "Mantiene estabilidad en giros de alta G"},
    "trait:boom-and-zoom": {"name": "Boom & Zoom", "desc": "Bonificación en ataques en picado a alta velocidad"},
    "trait:rocket-fire-selector": {"name": "Selector de cohetes", "desc": "Alterna ráfaga rápida o disparo controlado de cohetes"},
}

SWING_WING_JETS = {"f111", "f14d", "mig23-v3", "tornado", "su22"}

# ----------------------------------------------------------------------------
# 3) Plantillas de pistas (trackTemplates) y etiquetas oficiales de ruta
# ----------------------------------------------------------------------------
TRACK_LABELS = {
    "fuselage": ("Fuselaje", "Acorazado", "Acróbata", "#3C8EC6", "assets/models/fuselage.glb"),
    "engines": ("Motores", "Explosividad", "Incansable", "#9559CA", "assets/models/engines.glb"),
    "avionics": ("Aviónica", "Ojo de halcón", "Superviviente", "#56C482", "assets/models/avionics.glb"),
    "cannons-precision": ("Cañones de precisión", "Supresor de disparos", "Tirador", "#D9B34A", "assets/models/cannons-precision.glb"),
    "cannons-assault": ("Cañones de asalto", "Supresor de disparos", "Destripador", "#D9B34A", "assets/models/cannons-assault.glb"),
    "cannons-precision-gun-pod": ("Contenedor cañón precisión", "Supresor de disparos", "Tirador", "#D9B34A", "assets/models/cannons-precision.glb"),
    "cannons-assault-gun-pod": ("Contenedor cañón asalto", "Supresor de disparos", "Destripador", "#D9B34A", "assets/models/cannons-assault.glb"),
    "cannons-assault-gun-pod-no-aimassist": ("Contenedor cañón", "Supresor de disparos", "Destripador", "#D9B34A", "assets/models/cannons-assault.glb"),
    "missile-ar": ("Misil AR (Radar activo)", "Artillería", "Flexibilidad", "#D18148", "assets/models/missile-radar.glb"),
    "missile-sar": ("Misil SAR (Radar manual)", "Peleón", "Largo alcance", "#D18148", "assets/models/missile-radar.glb"),
    "missile-ir": ("Misil IR (Infrarrojos)", "Combate dogfight", "Saque rápido", "#E05263", "assets/models/missile-ir.glb"),
    "missile-br": ("Misil haz guiado (BR)", "Granizada", "Rayo", "#E07A48", "assets/models/missile-radar.glb"),
    "rockets": ("Cohetes", "Tormenta de fuego", "Lanzador", "#E09F3E", "assets/models/rockets.glb"),
}

LOCATOR_LABELS = {
    "aerodynamics": "SUPERFICIES AERODINÁMICAS",
    "ammo": "CARGADOR / MUNICIÓN",
    "ammunition-feed": "SISTEMA DE ALIMENTACIÓN",
    "barrel": "CAÑÓN / ÁNIMA",
    "bucket": "MÓDULO DE CONTROL",
    "cables": "CABLEADO Y CONTROLADOR",
    "compression": "COMPRESOR DE ALTA PRESIÓN",
    "controls": "CONTROLADOR DEL SISTEMA",
    "display": "PANTALLA TÁCTICA / HUD",
    "drive-motor": "MOTOR DE ROTACIÓN",
    "fueltank": "CELDAS DE COMBUSTIBLE",
    "guidance": "MÓDULO DE GUIADO",
    "intake": "TOMA DE AIRE / ENTRADA",
    "motor": "MOTOR PROPULSOR",
    "mount": "ANCLAJE ESTRUCTURAL",
    "outlet": "TOBERA DE ESCAPE",
    "pod": "CARCASA DEL CONTENEDOR",
    "radar-dish": "ANTENA DE RADAR",
    "seeker": "BUSCADOR / CABEZA GUÍA",
    "skin": "RECUBRIMIENTO DEL FUSELAJE",
    "structure": "ESTRUCTURA INTERNA",
    "warhead": "OJIVA DE COMBATE",
    "wings": "ESTRUCTURA ALAR",
    "countermeasures": "DISPENSADOR DE BENGALAS",
    "fins": "ALETAS DE MANIOBRA",
    "breech": "BLOQUE DE CIERRE",
}


def icon_slug_path(ip: str) -> str:
    if not ip:
        return ""
    base = os.path.splitext(os.path.basename(ip))[0].lower()
    slug = re.sub(r"[^a-z0-9_-]+", "_", base).strip("_")
    return f"assets/icons/stats/{slug}.webp"


# Extraer los 13 templates exactos NVL 1-8 directamente de upgrade-track.config
track_templates = {}
for tid, tcfg in ut.items():
    if ":aircraft:" in tid:
        continue
    parts = tid.split(":")
    if len(parts) < 2:
        continue
    ttype = parts[1]
    if ttype in track_templates or ttype not in TRACK_LABELS:
        continue
    label, path_a, path_b, color, model_glb = TRACK_LABELS[ttype]
    path_a_loc = loc.get(f"upg_track_{ttype}_path_a", path_a)
    path_b_loc = loc.get(f"upg_track_{ttype}_path_b", path_b)
    levels = {}
    for u in tcfg.get("upgrades") or []:
        lv = u.get("levelZeroBased", 0) + 1
        opt = u.get("optionZeroBased", 0)
        nm = loc.get(u.get("nameKey", ""), u.get("nameKey", ""))
        loc_id = (u.get("locator") or "").strip()
        loc_lbl = LOCATOR_LABELS.get(loc_id, loc_id.replace("-", " ").upper() if loc_id else label.upper())
        stats = []
        for sp in u.get("statPresentationData") or []:
            sk = sp.get("statLocKey", "")
            slabel = loc.get(sk, sk)
            pval = sp.get("percentValue")
            fval = sp.get("flatValue")
            good_pos = bool(sp.get("arePositiveValuesBeneficial", True))
            sico = icon_slug_path(sp.get("iconPath", ""))
            if pval is not None:
                stats.append({
                    "key": sk,
                    "label": slabel,
                    "pct": round(pval * 100, 1),
                    "good": (pval > 0) if good_pos else (pval < 0),
                    "icon": sico,
                })
            elif fval is not None:
                stats.append({
                    "key": sk,
                    "label": slabel,
                    "flat": round(fval, 2),
                    "good": (fval > 0) if good_pos else (fval < 0),
                    "icon": sico,
                })
        node_obj = {
            "name": nm,
            "icon": icon_slug_path(u.get("iconPath", "")),
            "locator": loc_id,
            "locatorLabel": loc_lbl,
            "stats": stats,
        }
        if lv <= 4:
            levels[str(lv)] = [node_obj]
        else:
            levels.setdefault(str(lv), [None, None])[opt] = node_obj
    track_templates[ttype] = {
        "type": ttype,
        "label": label,
        "pathA": path_a_loc,
        "pathB": path_b_loc,
        "color": color,
        "model": model_glb,
        "levels": levels,
    }

# ----------------------------------------------------------------------------
# 4) Inteligencia experta por avión y por modo (OP / CME / SA)
#    Tiers reales, arquetipos, razones tácticas y afinidad de estilo de combate
# ----------------------------------------------------------------------------
# Formato por slug:
#   tiers: {"OP": .., "CME": .., "SA": ..}
#   styles: lista ordenada de estilos fuertes entre ['agresivo','velocidad','agilidad','defensivo','alcance']
#   saRole: 'rotator' (necesita velocidad+comb.) | 'flex' (equilibrio vel+pelea) | 'anchor' (lento: ancla Punto B, NO buildear velocidad)
#   archetype: etiqueta corta
#   notes: {"OP": ..., "CME": ..., "SA": ...}
EXPERT_META = {
    "f22": {
        "tiers": {"OP": "S+", "CME": "S+", "SA": "S+"},
        "styles": ["velocidad", "agresivo", "agilidad", "defensivo"],
        "saRole": "rotator",
        "archetype": "Supremacía sigilosa total",
        "notes": {
            "OP": "Portador y cazador número 1: sigilo + Enmascaramiento IR + Recarga de bengalas te permiten sobrevivir enfocado por 4 rivales y castigar al Objetivo enemigo.",
            "CME": "Domina cualquier mapa 4v4: 1411 km/h, 39°/s de giro, sigilo, 8 misiles y cañón de asalto para ganar cada 1v1.",
            "SA": "El rey de Superioridad Aérea: prioriza velocidad punta, aceleración y combustible para robar puntos antes de que el rival llegue.",
        },
    },
    "su57": {
        "tiers": {"OP": "S+", "CME": "S+", "SA": "S+"},
        "styles": ["agresivo", "velocidad", "agilidad", "defensivo"],
        "saRole": "rotator",
        "archetype": "Duelista sigiloso anti-IR",
        "notes": {
            "OP": "DIRCM neutraliza misiles IR entrantes y el sigilo frena radares: altísima supervivencia como Objetivo y cañón demoledor para cazar.",
            "CME": "39,4°/s de giro + cañón de precisión con Refrigeración de armas + 4 AR y 4 IR: máquina de sumar bajas y MVP.",
            "SA": "1411 km/h con sigilo y agilidad élite: construye Motores veloces + combustible para controlar 2 puntos a la vez.",
        },
    },
    "rafale": {
        "tiers": {"OP": "S+", "CME": "S+", "SA": "S"},
        "styles": ["agilidad", "agresivo"],
        "saRole": "flex",
        "archetype": "Rey del dogfight y pulso ARC",
        "notes": {
            "OP": "Pulso ARC desactiva al Objetivo enemigo o a su escolta en plena pelea; 39,5°/s con Ala delta lo hacen imparable a corta distancia.",
            "CME": "Top 3 absoluto en TDM: su cañón de precisión + 6 misiles IR de giro extremo + Pulso ARC deciden peleas de equipo en segundos.",
            "SA": "Controla el punto central (B) mejor que nadie; combina velocidad/combustible con su agilidad natural para rotar a puntos cercanos.",
        },
    },
    "kf21": {
        "tiers": {"OP": "S", "CME": "S", "SA": "S+"},
        "styles": ["velocidad", "defensivo", "agresivo"],
        "saRole": "rotator",
        "archetype": "Control táctico con drones",
        "notes": {
            "OP": "Buen apoyo en Tier S gracias a sus drones y Explosión de reflectores, pero en OP de alto rango queda un paso por debajo de la evasión extrema de Gripen, F-16, Rafale o F-22.",
            "CME": "Muy completo en 4v4 con 4 AR + 2 IR + presión constante de drones y 16 s de combustible.",
            "SA": "Meta absoluto de SA: rápido (1361 km/h), 16 s de tanque y drones que molestan defensores mientras capturas.",
        },
    },
    "typhoon-v2": {
        "tiers": {"OP": "S", "CME": "S+", "SA": "S+"},
        "styles": ["velocidad", "agilidad", "agresivo"],
        "saRole": "rotator",
        "archetype": "Capturador supersónico ágil",
        "notes": {
            "OP": "Reabastecimiento rápido de combustible + 1411 km/h te dejan escapar como Objetivo y presionar con 4 AR + cañón preciso.",
            "CME": "Velocidad 1411 km/h + 39,5°/s Ala delta + cañón de precisión: se adapta igual de bien a cañones cerrados y mapas abiertos.",
            "SA": "De los mejores del juego en SA: 1411 km/h y combustible prácticamente infinito con su habilidad activa para rotar A-B-C.",
        },
    },
    "mirage-2000": {
        "tiers": {"OP": "S", "CME": "S+", "SA": "S"},
        "styles": ["agresivo", "velocidad", "agilidad"],
        "saRole": "rotator",
        "archetype": "Asesino de ráfaga (cañón letal)",
        "notes": {
            "OP": "Reflectores antirradar anulan francotiradores BVR y su cañón GIAT 30 borra al Objetivo en una pasada, recargando tu bengala con la pasiva.",
            "CME": "Cañón de precisión brutal + aceleración 55 m/s² + Bengalas de pistolero (recuperas bengala por baja con cañón). Compensa sus 130 HP en Fuselaje.",
            "SA": "1411 km/h y aceleración 55 m/s² llegan primero al punto; imprescindible reforzar su tanque de 12 s en Fuselaje y Motores.",
        },
    },
    "mig19": {
        "tiers": {"OP": "S", "CME": "S+", "SA": "A"},
        "styles": ["agresivo", "agilidad"],
        "saRole": "flex",
        "archetype": "Cañón y misil haz ultra-letal",
        "notes": {
            "OP": "Asesino fulminante contra Objetivos en mapas con cobertura: sus misiles guiados por haz no dan alerta clásica y su cañón derrite; frágil (100 HP) si eres Objetivo.",
            "CME": "Monstruo de Ranked TDM en Cañón Carmesí y Bosque de Piedra: 60 m/s² de aceleración, 38°/s de giro y DPS descomunal.",
            "SA": "Aplasta duelos por el punto B, pero su tanque corto (10 s) y 1210 km/h limitan rotaciones largas entre extremos.",
        },
    },
    "jas39": {
        "tiers": {"OP": "S+", "CME": "S+", "SA": "S+"},
        "styles": ["agilidad", "defensivo", "velocidad"],
        "saRole": "rotator",
        "archetype": "Meta OP/CME/SA · Dogfight (41°/s) + Disfraz",
        "notes": {
            "OP": "Meta S+ indiscutible en OP: Disfraz rompe fijaciones al vuelo y sus 41°/s Ala delta + Giro temerario te vuelven el Objetivo más escurridizo del juego, además de rematar con Puñalada por la espalda.",
            "CME": "Meta S+ en TDM jugado defensivo y en dogfight: usas Disfraz + Bengalas disruptivas para baitear entradas sin regalar muertes, y castigas cualquier cierre con 41°/s Ala delta, Giro temerario, 4 AR y Puñalada por la espalda.",
            "SA": "Meta S+ en SA: 1361 km/h + 41°/s + Disfraz para colarte y robar puntos sin ser fijado.",
        },
    },
    "f16-v2": {
        "tiers": {"OP": "S+", "CME": "S", "SA": "S+"},
        "styles": ["velocidad", "agilidad", "defensivo"],
        "saRole": "rotator",
        "archetype": "Meta OP/SA · Rotador ágil con Recarga",
        "notes": {
            "OP": "Meta S+ en OP: 39,9°/s de giro, 55 m/s² de aceleración explosiva, Recarga de bengalas y Ruptura ágil lo hacen imparable escapando entre cobertura como Objetivo o cazando al rival.",
            "CME": "Aceleración 55 m/s² y 39,9°/s para dominar giros cerrados; compensa sus 100 HP con Bengalas disruptivas, Giro temerario y Recarga de bengalas.",
            "SA": "Meta S+ indiscutible en SA: 1361 km/h, 55 m/s² de aceleración explosiva, 39,9°/s de giro y Recarga de bengalas para capturar A/B/C primero y aguantar presión enemiga sobre el punto.",
        },
    },
    "su35s": {
        "tiers": {"OP": "S", "CME": "S", "SA": "S"},
        "styles": ["defensivo", "agresivo", "agilidad"],
        "saRole": "flex",
        "archetype": "Caza pesado con contramedidas",
        "notes": {
            "OP": "Opción sólida en Tier S por sus 160 HP, Contramedidas automáticas y 8 misiles, aunque su tamaño y menor evasión lo dejan debajo del meta S+ (Gripen, F-16, F-22, Rafale).",
            "CME": "Gran durabilidad (160 HP), arsenal AR/IR pesado y cañón con Refrigeración de armas para sostener rachas largas.",
            "SA": "Aguanta peleas 1v2 sobre los puntos con 1361 km/h y gran reserva de armamento.",
        },
    },
    "su47": {
        "tiers": {"OP": "S", "CME": "S", "SA": "A"},
        "styles": ["agilidad", "agresivo", "defensivo"],
        "saRole": "flex",
        "archetype": "Acróbata pesado (Kulbit)",
        "notes": {
            "OP": "160 HP + Kulbit + Bengalas radiantes lo hacen temible escoltando o revirtiendo ataques cuando eres Objetivo.",
            "CME": "38,8°/s en un chasis de 160 HP con 4 AR + 4 IR: gira como ligero y pega como pesado.",
            "SA": "Muy fuerte peleando sobre un punto; menos centrado en carreras largas que los rotadores ligeros/sigilosos.",
        },
    },
    "tornado": {
        "tiers": {"OP": "S", "CME": "S", "SA": "S"},
        "styles": ["defensivo", "agresivo"],
        "saRole": "flex",
        "archetype": "Escudo táctico (Señuelo remolcado)",
        "notes": {
            "OP": "Fuerte en Tier S como escolta defensivo con 170 HP y Señuelo remolcado, pero menos dominante en OP Ranked frente a la agilidad y escape de Gripen, F-16, F-22 o Rafale.",
            "CME": "Muy sólido en 4v4 gracias a 170 HP, 37°/s de giro, inversor de empuje y Señuelo remolcado para ganar duelos.",
            "SA": "18 s de combustible + alas de geometría variable para rotar y 170 HP para sostener capturas.",
        },
    },
    "f35c": {
        "tiers": {"OP": "S", "CME": "S", "SA": "A"},
        "styles": ["alcance", "agresivo", "defensivo"],
        "saRole": "flex",
        "archetype": "Asesino sigiloso multirol",
        "notes": {
            "OP": "Sigilo + Rastreo por satélite + 4 AR potentes cazan al Objetivo con precisión y te ocultan si eres el Objetivo.",
            "CME": "Muy fuerte aprovechando el sigilo y 38,1°/s de giro; refuerza sus 110 HP para aguantar intercambios.",
            "SA": "Reabastecimiento rápido compensa el combustible, pero sus 1210 km/h punta pierden carreras largas contra F-22/Typhoon.",
        },
    },
    "f23": {
        "tiers": {"OP": "S+", "CME": "S", "SA": "S"},
        "styles": ["alcance", "velocidad"],
        "saRole": "rotator",
        "archetype": "Interceptor sigiloso BVR",
        "notes": {
            "OP": "Sigilo + 1451 km/h + AR de largo alcance + Redirección de misiles: caza al Objetivo desde lejos y si te toca serlo escapas a velocidad máxima.",
            "CME": "Excelente en mapas abiertos (Rumbo al Hielo / Tormenta) con ataques rápidos; evita enredarte en giros cerrados (30,9°/s).",
            "SA": "1451 km/h, 17 s de combustible y sigilo para capturar puntos lejanos y presionar desde altura.",
        },
    },
    "j20": {
        "tiers": {"OP": "S", "CME": "A", "SA": "A"},
        "styles": ["alcance", "velocidad"],
        "saRole": "rotator",
        "archetype": "Francotirador sigiloso puro",
        "notes": {
            "OP": "6 misiles AR con Pintura del objetivo + sigilo + Recarga de bengalas: presión BVR constante sobre el Objetivo rival.",
            "CME": "Brilla en mapas abiertos BVR, pero al no tener cañón queda vendido si un rival cierra distancia en cañones.",
            "SA": "1451 km/h y 17 s de tanque roban puntos vacíos rapidísimo; evita pelear cuerpo a cuerpo por el punto B.",
        },
    },
    "mig31-v2": {
        "tiers": {"OP": "S", "CME": "A", "SA": "S"},
        "styles": ["velocidad", "alcance"],
        "saRole": "rotator",
        "archetype": "Velocidad máxima del juego (1598 km/h)",
        "notes": {
            "OP": "El avión más rápido de Metalstorm: persigue o escapa por todo el mapa cuando eres Objetivo y golpea con AR a larga distancia.",
            "CME": "Letal en mapas abiertos en pasadas Boom & Zoom; su giro (28,9°/s) exige jamás quedarse dando vueltas en dogfight.",
            "SA": "Top Tier en mapas grandes de SA: 1598 km/h + Reabastecimiento rápido capturan puntos antes que nadie.",
        },
    },
    "f14d": {
        "tiers": {"OP": "S", "CME": "S", "SA": "A"},
        "styles": ["alcance", "velocidad", "agresivo"],
        "saRole": "rotator",
        "archetype": "Salva múltiple de largo alcance",
        "notes": {
            "OP": "Fijación múltiple satura al Objetivo y su escolta con 4 AR a la vez, respaldado por 160 HP y 4 IR de reserva.",
            "CME": "Domina mapas abiertos y medios con 8 misiles y alas variables que se abren para girar (35°/s) cuando se acercan.",
            "SA": "Barre alas para rotar rápido y presiona capturas enemigas desde lejos; menos ágil peleando pegado al punto.",
        },
    },
    "f111": {
        "tiers": {"OP": "A", "CME": "B", "SA": "B"},
        "styles": ["alcance", "velocidad"],
        "saRole": "rotator",
        "archetype": "Bombardero BVR (6 Phoenix)",
        "notes": {
            "OP": "6 AR de larguísimo alcance, 180 HP y 20 s de combustible para disparar y huir; sin cañón sufre si lo acorralan.",
            "CME": "Fuerte en mapas abiertos a gran altura, pero vulnerable en mapas cerrados por no tener cañón ni IR.",
            "SA": "Puede hacer sprints a puntos lejanos con alas barridas y 20 s de combustible, pero no puede defender un punto en 1v1.",
        },
    },
    "f15c-v2": {
        "tiers": {"OP": "S", "CME": "S", "SA": "S"},
        "styles": ["velocidad", "defensivo", "agresivo"],
        "saRole": "rotator",
        "archetype": "Caza pesado veloz (8 misiles)",
        "notes": {
            "OP": "170 HP + 1411 km/h + Gorriones de la muerte (doble ráfaga SAR): excelente tanto aguantando como cazando Objetivos.",
            "CME": "Muy sólido en cualquier mapa: aguanta castigo, corre a 1411 km/h y tiene 4 SAR + 4 IR + buen cañón.",
            "SA": "Velocidad 1411 km/h, 16 s de combustible y 170 HP lo hacen un rotador pesado sumamente confiable.",
        },
    },
    "su30": {
        "tiers": {"OP": "S", "CME": "S", "SA": "A"},
        "styles": ["defensivo", "alcance", "agresivo"],
        "saRole": "flex",
        "archetype": "Flanker AR con recarga de bengalas",
        "notes": {
            "OP": "160 HP + Recarga de bengalas + 4 AR + 4 IR: combinación sobresaliente para sobrevivir como Objetivo y presionar a media distancia.",
            "CME": "Muy consistente en 4v4 gracias a sus 8 misiles, cañón preciso y defensa extra con Recarga de bengalas.",
            "SA": "Buena velocidad punta (1361 km/h) y aguante en puntos; su aceleración (35 m/s²) agradece apoyo en Motores.",
        },
    },
    "f18f": {
        "tiers": {"OP": "S", "CME": "S", "SA": "A"},
        "styles": ["agresivo", "defensivo"],
        "saRole": "flex",
        "archetype": "Super Hornet brawler pesado",
        "notes": {
            "OP": "160 HP + 4 AR + 4 IR + Refrigeración de armas: gran escolta y rematador de Objetivos en combates medios.",
            "CME": "Brawler muy completo con 8 misiles y gran aguante para encadenar rachas con Sed de sangre.",
            "SA": "Sólido defendiendo puntos y atacando en grupo; aceleración moderada (35 m/s²) para rotaciones largas.",
        },
    },
    "su27-v2": {
        "tiers": {"OP": "S", "CME": "A", "SA": "A"},
        "styles": ["defensivo", "agresivo"],
        "saRole": "flex",
        "archetype": "Flanker tanque con curación",
        "notes": {
            "OP": "170 HP + Control de daños (cura vida en vuelo) lo convierten en un Objetivo sumamente difícil de derribar.",
            "CME": "Mucha resistencia y 8 misiles para intercambios prolongados; gana agilidad conforme gasta carga.",
            "SA": "1361 km/h y 170 HP sostienen muy bien peleas en puntos disputados.",
        },
    },
    "su33": {
        "tiers": {"OP": "A", "CME": "A", "SA": "S"},
        "styles": ["velocidad", "agresivo"],
        "saRole": "rotator",
        "archetype": "Flanker de largo aliento",
        "notes": {
            "OP": "160 HP + Reabastecimiento rápido de combustible te dejan escapar bien cuando eres Objetivo y mantener presión.",
            "CME": "8 misiles y cañón con pasiva de anulación de sobrecalentamiento para presión constante.",
            "SA": "Su mejor modo: 1361 km/h + 160 HP + combustible recargable para rotar y defender sin parar.",
        },
    },
    "j10": {
        "tiers": {"OP": "S", "CME": "S", "SA": "A"},
        "styles": ["agilidad", "agresivo"],
        "saRole": "flex",
        "archetype": "Delta ágil con Misil fantasma",
        "notes": {
            "OP": "Misil fantasma engaña las bengalas del Objetivo rival y sus 145 HP + 37,5°/s Ala delta le dan gran aguante.",
            "CME": "Excelente duelista de corta/media distancia: 50 m/s² de aceleración, 145 HP y cañón preciso.",
            "SA": "16 s de combustible y gran pelea en punto B; sus 1260 km/h punta piden Motores veloces en SA.",
        },
    },
    "jf17": {
        "tiers": {"OP": "A", "CME": "S", "SA": "A"},
        "styles": ["agresivo", "agilidad"],
        "saRole": "flex",
        "archetype": "Ligero con misiles AR",
        "notes": {
            "OP": "Cazador ágil que presiona al Objetivo con AR y cañón letal; cuida sus 100 HP si te toca ser Objetivo.",
            "CME": "Sorprende en TDM: aceleración 55 m/s², 38°/s de giro, cañón de precisión y misiles AR en chasis ligero.",
            "SA": "Muy ágil sobre puntos; sube velocidad en Motores para compensar sus 1260 km/h base.",
        },
    },
    "f18-v2": {
        "tiers": {"OP": "A", "CME": "A", "SA": "B"},
        "styles": ["agilidad", "defensivo"],
        "saRole": "flex",
        "archetype": "Mediano equilibrado (Freno alfa)",
        "notes": {
            "OP": "150 HP + Objetivo marcado potencian el focus de tu equipo sobre el Objetivo rival.",
            "CME": "Brawler confiable de 150 HP con Freno alfa para giros cerrados en dogfight.",
            "SA": "1210 km/h punta lo frenan en carreras largas; mejor defendiendo el punto central.",
        },
    },
    "ja37": {
        "tiers": {"OP": "A", "CME": "S", "SA": "S"},
        "styles": ["velocidad", "agresivo"],
        "saRole": "rotator",
        "archetype": "Cañón de largo alcance + Reversa",
        "notes": {
            "OP": "Cañón con alcance superior al estándar y combustible infinito con su activa para perseguir o escapar.",
            "CME": "Excelente en cruces frontales y emboscadas gracias a su cañón de largo alcance y frenado con inversor.",
            "SA": "1361 km/h, 16 s de tanque y Reabastecimiento rápido: uno de los mejores rotadores de Hangar medio.",
        },
    },
    "mirage-f1": {
        "tiers": {"OP": "A", "CME": "S", "SA": "S"},
        "styles": ["velocidad", "agilidad", "agresivo"],
        "saRole": "rotator",
        "archetype": "Interceptor ligero ultra-ágil",
        "notes": {
            "OP": "Gran asesino rápido y escapista con su activa, pero 100 HP castigan cualquier descuido como Objetivo.",
            "CME": "Cañón preciso letal, 55 m/s² de aceleración y 38,5°/s de giro; refuerza vida en Fuselaje.",
            "SA": "Top en su rango de hangar: 1361 km/h, 55 m/s² y gran agilidad para robar puntos.",
        },
    },
    "f20": {
        "tiers": {"OP": "A", "CME": "A", "SA": "S"},
        "styles": ["velocidad", "agilidad", "agresivo"],
        "saRole": "rotator",
        "archetype": "Ligero de alto calibre",
        "notes": {
            "OP": "Cazador rápido con cañón principal + contenedor extra; muy frágil (95 HP) cuando toca ser Objetivo.",
            "CME": "Muchísima potencia de fuego en 1v1 con 1361 km/h y 37,5°/s, pero exige Fuselaje Acorazado por sus 95 HP.",
            "SA": "1361 km/h, 14 s de combustible y gran maniobrabilidad para rotar entre puntos.",
        },
    },
    "mig29": {
        "tiers": {"OP": "A", "CME": "A", "SA": "A"},
        "styles": ["agilidad", "velocidad"],
        "saRole": "flex",
        "archetype": "Mediano ágil con recarga fuel",
        "notes": {
            "OP": "Protocolo fantasma y combustible recargable te ayudan a salir de apuros y perseguir Objetivos.",
            "CME": "Equilibrado en corta/media distancia con buen cañón y 36°/s de giro.",
            "SA": "Reabastecimiento rápido salva su tanque de 11 s y permite rotar de forma constante.",
        },
    },
    "f4-v2": {
        "tiers": {"OP": "A", "CME": "A", "SA": "S"},
        "styles": ["velocidad", "defensivo", "agresivo"],
        "saRole": "rotator",
        "archetype": "Pesado supersónico de Hangar 8",
        "notes": {
            "OP": "170 HP y 1411 km/h aguantan mucho castigo como Objetivo mientras respondes con SAR y cohetes.",
            "CME": "Sólido en jousts frontales y pasadas rápidas; Giro brusco compensa su giro base (34,5°/s).",
            "SA": "Muy infravalorado en SA: 1411 km/h, 16 s de combustible y 170 HP para capturar y aguantar.",
        },
    },
    "mig23-v3": {
        "tiers": {"OP": "A", "CME": "A", "SA": "A"},
        "styles": ["agresivo", "velocidad"],
        "saRole": "flex",
        "archetype": "Ráfaga brutal + alas variables",
        "notes": {
            "OP": "Cañón de asalto que derrite Objetivos a corta distancia; alas barridas ayudan a cerrar o escapar.",
            "CME": "DPS explosivo de cañón + Resplandor para ganar duelos; vigila el sobrecalentamiento y sus 115 HP.",
            "SA": "Alas variables le dan buena velocidad de rotación y aceleración (50 m/s²) para su hangar.",
        },
    },
    "lightning": {
        "tiers": {"OP": "A", "CME": "B", "SA": "S"},
        "styles": ["velocidad", "agresivo"],
        "saRole": "rotator",
        "archetype": "Cohete Boom & Zoom",
        "notes": {
            "OP": "1411 km/h + Hasta la Luna + 150 HP lo hacen muy difícil de alcanzar como Objetivo.",
            "CME": "Alto techo de habilidad con cohetes y ataques en picado; menos consistente en dogfights largos.",
            "SA": "Rey temprano de SA: 1411 km/h, 15 s de combustible y propulsión vertical para dominar rotaciones.",
        },
    },
    "f106": {
        "tiers": {"OP": "A", "CME": "A", "SA": "S"},
        "styles": ["velocidad", "agilidad", "agresivo"],
        "saRole": "rotator",
        "archetype": "Delta veloz + Bomba nuclear",
        "notes": {
            "OP": "150 HP, 1411 km/h y 38°/s de giro; el Ataque nuclear castiga a escoltas agrupadas junto al Objetivo.",
            "CME": "Muy veloz y ágil con Ala delta; su nuclear puede cambiar el marcador en mapas cerrados.",
            "SA": "Gran elección en SA: 1411 km/h para capturar rápido y Ataque nuclear para limpiar un punto disputado.",
        },
    },
    "draken": {
        "tiers": {"OP": "A", "CME": "A", "SA": "A"},
        "styles": ["agilidad", "velocidad"],
        "saRole": "flex",
        "archetype": "Delta todoterreno (Hangar 5)",
        "notes": {
            "OP": "145 HP + 37,5°/s Ala delta + Fuego gemelo ofrecen equilibrio sólido tanto atacando como defendiendo.",
            "CME": "Excelente caza mediano temprano con aceleración 50 m/s² y buena respuesta en dogfight.",
            "SA": "1310 km/h y 15 s de combustible rinden bien capturando y defendiendo puntos.",
        },
    },
    "mirage-iii": {
        "tiers": {"OP": "S+", "CME": "A", "SA": "S"},
        "styles": ["velocidad", "agresivo", "agilidad"],
        "saRole": "rotator",
        "archetype": "Meta OP · Cohete acelerador (1er punto)",
        "notes": {
            "OP": "Meta S+ en OP: su Cohete acelerador le da una velocidad descomunal desde el inicio para tomar el primer punto de Objetivo antes que cualquier rival, y luego escapar a toda máquina o girar con Ala delta para aguantar los 25 s.",
            "CME": "Cañón fuerte + SAR temprano + impulso de velocidad para entradas rápidas.",
            "SA": "Uno de los mejores capturadores de Hangar bajo gracias al Cohete acelerador y 1310 km/h.",
        },
    },
    "mig21-v2": {
        "tiers": {"OP": "B", "CME": "A", "SA": "A"},
        "styles": ["agilidad", "velocidad"],
        "saRole": "flex",
        "archetype": "Ligero de 6 IR y sprint",
        "notes": {
            "OP": "Superquemador sirve para escapar, pero 100 HP y solo IR cortos limitan su presión sobre Objetivos.",
            "CME": "Divertido y agresivo con 6 IR, 55 m/s² de aceleración y 37,3°/s de giro.",
            "SA": "Rápido en ráfagas con Superquemador, pero exige subir combustible para paliar su tanque de 9 s.",
        },
    },
    "f5-v2": {
        "tiers": {"OP": "B", "CME": "A", "SA": "A"},
        "styles": ["agilidad"],
        "saRole": "flex",
        "archetype": "Dogfighter ligero inicial",
        "notes": {
            "OP": "Cortina de fuego ayuda a evadir, aunque 100 HP y solo misiles IR se quedan cortos ante cazas BVR.",
            "CME": "39°/s de giro y cañón limpio: gran escuela para dominar dogfights cerrados.",
            "SA": "Ágil para defender y pelear puntos cercanos; prioriza velocidad en Motores si lo llevas a SA.",
        },
    },
    "f100": {
        "tiers": {"OP": "B", "CME": "B", "SA": "B"},
        "styles": ["agresivo"],
        "saRole": "flex",
        "archetype": "Caza frontal temprano",
        "notes": {
            "OP": "135 HP y ráfaga frontal de cañón+cohetes; carece de herramientas defensivas frente a aviones avanzados.",
            "CME": "Cumple en choques frontales con Refrigeración de armas, pero gira menos (35,1°/s) que sus rivales.",
            "SA": "16 s de tanque ayudan, aunque su velocidad (1260 km/h) es superada por la mayoría de rotadores.",
        },
    },
    "a4": {
        "tiers": {"OP": "S", "CME": "S", "SA": "A"},
        "styles": ["agresivo", "defensivo", "agilidad"],
        "saRole": "anchor",
        "archetype": "Brawler compacto ultra-letal",
        "notes": {
            "OP": "Escolta y asesino de corta distancia temible: doble cañón + cohetes + 145 HP y silueta diminuta.",
            "CME": "Rey de mapas cerrados (Cañón Carmesí / Bosque de Piedra): su potencia frontal con Refrigeración de armas es absurda.",
            "SA": "No intentes correr con él (1159 km/h): su trabajo en SA es anclar y defender el Punto B con 22 s de combustible.",
        },
    },
    "su34": {
        "tiers": {"OP": "S", "CME": "A", "SA": "A"},
        "styles": ["defensivo", "agresivo"],
        "saRole": "flex",
        "archetype": "Atacante veloz con curación",
        "notes": {
            "OP": "180 HP + Control de daños + 1260 km/h lo convierten en el atacante más difícil de derribar como Objetivo.",
            "CME": "Aguanta muchísimo en frente a frente con 4 IR, cohetes y cañón preciso.",
            "SA": "El atacante más viable para rotar a puntos cercanos (1260 km/h y 18 s de combustible) y sostener B.",
        },
    },
    "jaguar": {
        "tiers": {"OP": "A", "CME": "A", "SA": "B"},
        "styles": ["defensivo", "agresivo"],
        "saRole": "anchor",
        "archetype": "Tanque de choque frontal",
        "notes": {
            "OP": "Prepárate para el impacto absorbe salvas enteras al proteger o cazar al Objetivo de frente.",
            "CME": "Muy difícil de vencer en cruces frontales gracias a su reducción de daño activa + cohetes.",
            "SA": "No es rotador: juégalo como defensor fijo del punto central con supervivencia y agilidad.",
        },
    },
    "a10": {
        "tiers": {"OP": "A", "CME": "A", "SA": "C"},
        "styles": ["defensivo", "agresivo"],
        "saRole": "anchor",
        "archetype": "Fortaleza GAU-8 (210 HP)",
        "notes": {
            "OP": "210 HP + Control de daños + Bengalas de proximidad: fortaleza volante como Objetivo si tu equipo te escolta en terreno cerrado.",
            "CME": "Nadie le gana de frente en mapas cerrados gracias al GAU-8; evita espacios abiertos donde te cazan a distancia.",
            "SA": "Poco apto para SA (839 km/h): JAMÁS lo buildees para velocidad; solo sirve como ancla inmóvil en el Punto B.",
        },
    },
    "su25": {
        "tiers": {"OP": "A", "CME": "A", "SA": "C"},
        "styles": ["defensivo", "agresivo"],
        "saRole": "anchor",
        "archetype": "Tanque de salva total (200 HP)",
        "notes": {
            "OP": "200 HP aguantan muchísimo como Objetivo y su activa borra al Objetivo rival en un choque frontal.",
            "CME": "Aterrador en mapas cerrados: 200 HP + ráfaga simultánea de cohetes y cañón.",
            "SA": "Con 922 km/h no puede rotar entre puntos: solo funciona anclado defendiendo el Punto B.",
        },
    },
    "a6": {
        "tiers": {"OP": "A", "CME": "B", "SA": "C"},
        "styles": ["defensivo"],
        "saRole": "anchor",
        "archetype": "Soporte radar / interferencias (210 HP)",
        "notes": {
            "OP": "210 HP + Zona de interferencias que anula radares rivales alrededor de tu equipo: escolta defensivo único.",
            "CME": "Gran soporte en escuadrón coordinado, pero sin misiles y muy lento (968 km/h) jugando solo.",
            "SA": "Demasiado lento para rotar: únicamente sirve acampando un punto con Zona de interferencias.",
        },
    },
    "su22": {
        "tiers": {"OP": "A", "CME": "B", "SA": "C"},
        "styles": ["defensivo", "agresivo"],
        "saRole": "anchor",
        "archetype": "Atacante con armas traseras (200 HP)",
        "notes": {
            "OP": "200 HP + Bengalas de pánico + armas traseras castigan a quienes te persiguen cuando eres Objetivo.",
            "CME": "Aguanta bien y sorprende por detrás, pero su giro (32,9°/s) y velocidad limitan su techo.",
            "SA": "No es rotador (1141 km/h): enfócalo en aguante y defensa de un solo punto.",
        },
    },
}

# ----------------------------------------------------------------------------
# 5) Motor Top-1 Pro de builds NVL 5-8 + Equipamiento + Fundamentación por Mapa
# ----------------------------------------------------------------------------
# Overrides específicos Top-1 para aviones clave (donde su activa/pasiva o perfil
# dicta una sinergia exacta de equipamiento o rama).
PRO_JET_MOD_SYNERGY = {
    "mirage-2000": {
        "disruptive-flares": "Sinergia Top 1 con tu pasiva Bengalas de pistolero: sueltas bengala en el choque frontal (recortando -60 % el cañón rival), rematas con el GIAT-30 y recuperas la bengala al instante.",
        "daredevil-agility": "A <150 m de muros o pilares (Cañón Carmesí / Bosque de Piedra), +20 % de giro sumado a tu Ala Delta (39°/s) te permite ganar la espalda tras cualquier cruce frontal.",
        "corner-speed-range-buff": "En mapas abiertos (Rumbo al Hielo / Tormenta) o SA, evita que el Ala Delta pierda velocidad en giros sostenidos y te mantiene ágil sin depender de terreno cercano.",
        "finishing-cannon": "+30 % daño bajo 30 % HP asegura bajas en una ráfaga corta de <0,6 s para disparar Bengalas de pistolero antes de que el rival gire.",
    },
    "f22": {
        "disruptive-flares": "Junto a Recarga de bengalas y Enmascaramiento IR, te vuelve prácticamente intocable en choques frontales, reversiones traseras y cuando eres el Objetivo.",
        "daredevil-agility": "Convierte sus 39°/s + sigilo en un monstruo de dogfight a baja cota: nadie te sigue el radio de giro alrededor de pilares ni puede sacarte de sus 6 en punto.",
        "thrust-booster": "En SA lleva al F-22 por encima de 1.700 km/h con <50 % combustible para capturar A/B/C antes que cualquier caza rival y escapar de encerronas.",
        "corner-speed-range-buff": "En mapas abiertos (Rumbo al Hielo / Tormenta) conserva velocidad máxima al virar, ideal para encadenar duelos sin perder energía.",
    },
    "su57": {
        "disruptive-flares": "Complementa tu DIRCM (anti-IR) anulando cañones (-60 %) en frente a frente y bloqueando refijación radar al salir de un dogfight.",
        "daredevil-agility": "Sobre sus 39,4°/s base, +20 % giro junto al terreno te deja clavar la nariz con tu cañón de precisión (y Refrigeración de armas) tras el primer cruce.",
        "corner-speed-range-buff": "Ideal en mapas abiertos para sostener giros a velocidad óptima mientras presionas con 4 AR + 4 IR.",
        "thrust-booster": "En SA te da velocidad de rotación supersónica con sigilo para robar puntos y desaparecer.",
    },
    "rafale": {
        "disruptive-flares": "Combinado con Pulso ARC, dejas ciego al rival en choques frontales y rompes cualquier intento de fijación trasera mientras giras.",
        "daredevil-agility": "Es la pieza clave del Rafale en Ranked: con 39,5°/s Ala Delta + +20 % giro pegado a pilares, ganas 9 de cada 10 dogfights en Bosque de Piedra y Cañón Carmesí.",
        "corner-speed-range-buff": "Contrarresta la pérdida de velocidad del Ala Delta en giros largos; imprescindible en SA o mapas abiertos donde no siempre vuelas pegado a rocas.",
    },
    "typhoon-v2": {
        "disruptive-flares": "Corta el frente a frente rival (-60 % retícula) y protege tu salida mientras tu Reabastecimiento rápido te mantiene siempre al 100 % de empuje.",
        "daredevil-agility": "Con 39,5°/s Ala Delta y combustible ilimitado por tu activa, +20 % giro cerca del suelo te permite dominar cualquier pelea cerrada.",
        "corner-speed-range-buff": "Te mantiene en velocidad de viraje óptima sin sangrar energía; letal en SA para rotar rápido y pelear sin frenar.",
    },
    "mig19": {
        "disruptive-flares": "Vital con 100 HP base: te permite entrar de frente con cañón + misil haz sin recibir ráfagas rivales (-60 % alcance) y escapar vivo tras la baja.",
        "daredevil-agility": "Indispensable en el MiG-19: en Cañón Carmesí y Bosque de Piedra, +20 % giro + 60 m/s² de aceleración lo vuelven el rey absoluto del cuerpo a cuerpo.",
        "finishing-cannon": "Alternativa ultra-agresiva para borrar enemigos en milisegundos aprovechando Refrigeración de armas.",
    },
    "jas39": {
        "disruptive-flares": "Con Disfraz + Bengalas disruptivas encadenas ventanas de inmunidad donde el rival no puede fijarte ni acertarte en el cruce frontal (clave con 95 HP).",
        "daredevil-agility": "Multiplica el giro #1 del juego (41°/s → ~49°/s cerca de terreno) para girar dentro del radio de cualquier caza y activar Puñalada por la espalda.",
        "corner-speed-range-buff": "En SA y mapas abiertos mantiene tu energía intacta en giros largos para rotar A-B-C sin quedarte lento.",
    },
    "f16-v2": {
        "disruptive-flares": "Sinergia directa con Recarga de bengalas y Ruptura ágil: ganas cada choque frontal y rompes persecuciones traseras a voluntad pese a tus 100 HP.",
        "daredevil-agility": "Sobre 39,9°/s base, +20 % giro cerca de muros y suelo te da dominio total en dogfight cerrado y defensa de puntos.",
        "corner-speed-range-buff": "Mantiene tu velocidad alta durante los virajes en SA y mapas abiertos.",
    },
    "kf21": {
        "disruptive-flares": "Sumado a Atraer fuego y Explosión de reflectores, anula tanto misiles como cañones enemigos al disputar puntos o escoltar al Objetivo.",
        "daredevil-agility": "Mejora el giro de sus 37,8°/s en peleas pegadas a terreno (Cañón Carmesí / Bosque de Piedra) mientras tus drones obligan al rival a girar mal.",
        "corner-speed-range-buff": "En SA te permite virar rápido sobre las balizas sin perder velocidad de rotación entre A, B y C.",
    },
    "tornado": {
        "disruptive-flares": "Junto al Señuelo remolcado, crea una doble barrera defensiva que vuelve al ADV Tornado casi imposible de derribar en OP y frente a frente.",
        "daredevil-agility": "Con 170 HP y el inversor de empuje, +20 % giro cerca del suelo sorprende a cazas ligeros que creen que no puedes girar con ellos.",
        "damage-reduction": "En mapas abiertos de OP (Rumbo al Hielo) cuando eres el Objetivo, -20 % daño explosivo sobre 170 HP te convierte en un muro volante.",
    },
    "su35s": {
        "disruptive-flares": "Se suma a tus Contramedidas automáticas para dominar frente a frente y aguantar focus múltiple siendo Objetivo o brawler.",
        "daredevil-agility": "Un pesado de 160 HP girando a 38,3°/s + 20 % cerca del terreno gana cuerpo a cuerpo contra casi cualquier caza mediano.",
        "corner-speed-range-buff": "En SA y mapas abiertos evita que el chasis pesado pierda inercia al encadenar virajes.",
    },
    "su47": {
        "disruptive-flares": "Protege la salida tras hacer la maniobra Kulbit, evitando que un segundo enemigo te remate mientras recuperas velocidad.",
        "daredevil-agility": "Potencia sus 38,8°/s en giros cerrados entre pilares para girar pegado a la cola rival sin siquiera gastar el Kulbit.",
        "corner-speed-range-buff": "Conserva energía al girar en mapas abiertos donde no siempre hay rocas a <150 m.",
    },
    "a4": {
        "disruptive-flares": "En choques frontales te da vía libre para vaciar doble cañón + cohetes mientras el enemigo pierde el 60 % de su retícula.",
        "daredevil-agility": "El secreto del A-4 en Ranked: pegado al suelo/pilares activa Confusión terrestre y +20 % de giro para ganar dogfights a cazas mucho más caros.",
        "advanced-targeting": "Amplía +30 % la retícula de tus cohetes y acelera el fijado IR para castigar de frente desde más lejos.",
    },
    "f23": {
        "disruptive-flares": "Junto a sigilo y Redirección de misiles, te permite cortar cualquier refijación BVR y salir ileso de un cruce a alta velocidad.",
        "advanced-targeting": "+20 % velocidad de fijado y +25 % ángulo te permiten disparar tus AR antes que el rival en frente a frente y cazar Objetivos en ventanas mínimas.",
        "thrust-booster": "En SA y Rumbo al Hielo lleva su velocidad por encima de 1.750 km/h para capturar puntos lejanos o escapar marcado.",
    },
    "j20": {
        "disruptive-flares": "Con Recarga de bengalas y sigilo, mantienes a raya a interceptores rivales y evitas que te cierren distancia sin tener cañón.",
        "advanced-targeting": "Al depender 100 % de tus 6 AR + 2 IR, fijar un 20 % más rápido con +25 % de ángulo marca la diferencia entre matar antes del giro rival o fallar.",
        "thrust-booster": "Te permite dictar distancia en mapas abiertos y robar puntos vacíos en SA sin que nadie te alcance.",
    },
    "mig31-v2": {
        "disruptive-flares": "Su giro (28,9°/s) no sirve para dogfight: las bengalas disruptivas te salvan en cruces frontales mientras pasas a Mach 2.",
        "advanced-targeting": "Fija tus AR de largo alcance un 20 % más rápido para soltar la salva y virar antes de entrar en rango de cañón enemigo.",
        "thrust-booster": "En SA potencia sus 1.598 km/h base + Reabastecimiento rápido para ser literalmente inalcanzable entre A, B y C.",
    },
    "f14d": {
        "disruptive-flares": "Protege tus entradas frontales y te deja romper fijaciones cuando te persiguen tras descargar tus Phoenix.",
        "advanced-targeting": "Potencia Fijación múltiple (+20 % velocidad y +25 % ángulo) para marcar a 2–4 objetivos a la vez en segundos.",
        "daredevil-agility": "Con las alas abiertas cerca del terreno, te permite defenderte en dogfight si un caza ligero te acorta distancia.",
    },
    "a10": {
        "disruptive-flares": "En choques frontales obliga al rival a perder su retícula (-60 %) mientras tú lo desintegras con el GAU-8.",
        "daredevil-agility": "Imprescindible en el A-10: volando pegado al suelo/cañones, +20 % giro te permite girar la nariz GAU-8 contra cazas que intentan tomarte la espalda.",
        "damage-reduction": "Sobre 210 HP + Control de daños, -20 % daño de misiles te convierte en una fortaleza casi imposible de tumbar como Objetivo o ancla de Punto B.",
    },
}


def explain_mod(jet, mode, mod_slug, slot_role):
    """Genera fundamentación específica para cada tarjeta de Mod en ese avión y modo."""
    custom = (PRO_JET_MOD_SYNERGY.get(jet["id"]) or {}).get(mod_slug)
    if custom:
        return custom
    hp = jet["hp"]
    turn = jet["turn"]
    spd = jet["abKmh"]
    has_delta = "trait:delta-wing" in jet["traits"]
    has_rockets = any(t["type"] == "rockets" for t in jet["tracks"])
    is_bvr = jet["role"] == "INT" or not any(t["type"].startswith("cannons") for t in jet["tracks"])

    if mod_slug == "disruptive-flares":
        return (
            f"Ranura obligatoria en el meta competitivo ({mode}): al activarla en choques frontales recorta -60 % el cañón enemigo y te da 0,4 s sin refijación para revertir persecuciones traseras."
        )
    if mod_slug == "daredevil-agility":
        if jet["role"] == "ATK":
            return f"+20 % índice de giro a <150 m del terreno ({turn}°/s → ~{round(turn*1.2,1)}°/s): vital para encarar la nariz en frente a frente y evitar que cazas rápidos te tomen la espalda."
        return f"En mapas con cañones, pilares o crestas (Cañón Carmesí, Bosque de Piedra), +20 % giro a <150 m lleva tus {turn}°/s a ~{round(turn*1.2,1)}°/s para ganar cada dogfight y cierre trasero."
    if mod_slug == "corner-speed-range-buff":
        if has_delta:
            return "Reduce un 35 % la pérdida de velocidad al virar: frena el sangrado típico del Ala Delta en mapas abiertos (Rumbo al Hielo / Tormenta) y mantiene tu ritmo en SA."
        return f"Te permite encadenar giros a velocidad óptima perdiendo un 35 % menos de inercia — clave en {mode} sobre mapas abiertos o rotando entre puntos sin frenarte."
    if mod_slug == "advanced-targeting":
        if has_rockets:
            return "+20 % velocidad de fijado, +25 % ángulo de misil y +30 % alcance de retícula en cohetes: disparas primero en choques frontales y castigas a Objetivos en fuga."
        return "Fijas misiles un 20 % más rápido y con +25 % ángulo: disparas primero en frente a frente BVR y aprovechas cualquier ventana corta sin bengalas del rival."
    if mod_slug == "thrust-booster":
        return f"Bajo 50 % de combustible suma +10 % vel. punta y +30 % aceleración sobre tus {spd} km/h: ideal en SA para robar puntos primero o escapar marcado en mapas abiertos."
    if mod_slug == "finishing-cannon":
        return "+30 % daño de cañón cuando el rival cae del 30 % de vida: remata en una sola pasada sin darle tiempo a girar o recargar bengalas."
    if mod_slug == "damage-reduction":
        return f"-20 % daño recibido de misiles y cohetes sobre tus {hp} HP base: muy rentable en OP cuando te toca ser el Objetivo o aguantando spam de misiles en punto fijo."
    if mod_slug == "flare-ammo-cdr":
        return "+1 bengala extra y -60 % tiempo de espera: alternativa defensiva en mapas abiertos de OP si el equipo rival lleva múltiples interceptores BVR."
    if mod_slug == "streak-armor":
        return "+50 de escudo temporal por baja: alternativa para encadenar kills en CME cuando el rival juega agrupado y recibes fuego cruzado tras matar."
    if mod_slug == "ab-fuel-consumption":
        return f"-20 % consumo de quemador auxiliar: alarga tu tanque base de {jet['fuel']} s en mapas grandes de SA para no quedarte sin postquemador a mitad de rotación."
    return MOD_LVL5_SUMMARY[f"mod:{mod_slug}"]["desc"]


def build_playbook(jet, mode, m1, m2, alt):
    """Genera guía táctica estructurada (Dogfight, Choque frontal, Mapas) para cada avión y modo."""
    role = jet["role"]
    turn = jet["turn"]
    hp = jet["hp"]
    spd = jet["abKmh"]
    has_gun = any(t["type"].startswith("cannons") for t in jet["tracks"])
    has_delta = "trait:delta-wing" in jet["traits"]
    has_stealth = "trait:stealth" in jet["traits"]
    is_bvr = role == "INT" or not has_gun
    m2_name = mods_out[m2]["name"]
    alt_name = mods_out[alt]["name"]

    # 1) Dogfight y persecución trasera
    if is_bvr:
        dogfight = (
            f"No entres a dar círculos cerrados ({turn}°/s): usa velocidad ({spd} km/h){' y sigilo' if has_stealth else ''} para atacar en pasadas Boom & Zoom; si te toman la espalda, suelta Bengalas disruptivas, nivela y escapa en línea recta o subida."
        )
    elif role == "ATK":
        dogfight = (
            f"Pelea siempre pegado al suelo o entre pilares (<150 m) para activar Giro temerario (+20 % giro) y forzar al rival a cruzarte por delante; nunca persigas en vertical hacia arriba."
        )
    elif has_delta:
        dogfight = (
            f"Aprovecha el freno de Ala Delta en el cruce para cerrar el radio con {m2_name} y luego abre quemador de inmediato para no quedar colgado sin energía si aparece un segundo rival."
        )
    else:
        dogfight = (
            f"Con Fuselaje optimizado para respuesta/maniobra óptima y {m2_name}, fuerza el combate cerca de cobertura (<150 m) para ganar la espalda tras el primer cruce y cortar fugas con tus misiles IR."
        )

    # 2) Choque frontal (Head-on)
    if not has_gun:
        headon = "Suelta tu misil AR primero aprovechando la fijación rápida, tira bengala disruptiva antes de los 2,5 km y rompe el ángulo para evitar entrar en rango de cañón enemigo."
    elif role == "ATK":
        headon = f"Tu terreno favorito ({hp} HP base): dispara cohetes + cañón desde el borde de la retícula y activa Bengalas disruptivas justo al entrar en 1 km para recortar -60 % la puntería rival."
    else:
        headon = "Presiona primero con misil para forzar su bengala, dispara tu ráfaga de cañón desde el límite de retícula (+20 % alcance) y suelta Bengalas disruptivas en el cruce para anular su respuesta (-60 %) antes de virar a sus 6."

    # 3) Mapas cerrados vs abiertos
    if mode == "SA":
        if jet["saRole"] == "anchor":
            maps = f"En SA no persigas rotaciones largas: acampa y defiende el Punto B usando cobertura con {m2_name}; en mapas abiertos (Tormenta / Hielo) cambia a {alt_name} si recibes mucho spam de misiles."
        else:
            maps = f"En Tormenta Desatada y Rumbo al Hielo prioriza velocidad y energía ({m2_name}) para capturar A/C; en Cañón Carmesí y Bosque de Piedra cambia a {alt_name} si vas a disputar cuerpo a cuerpo el Punto B."
    elif is_bvr:
        maps = f"Brilla en Rumbo al Hielo y Tormenta Desatada dominando altura con {m2_name}; en Cañón Carmesí o Bosque de Piedra juega alto bordeando los cañones y considera {alt_name} para escapar rápido."
    else:
        maps = f"En Cañón Carmesí y Bosque de Piedra lleva {m2_name} (vives a <150 m de paredes y pilares); en mapas abiertos como Rumbo al Hielo o Tormenta Desatada cambia Ranura 2 a {alt_name}."

    return {"dogfight": dogfight, "headon": headon, "maps": maps}


def compute_build(jet, mode, style="optimo"):
    role = jet["role"]
    jid = jet["id"]
    hp = jet["hp"]
    spd = jet["abKmh"]
    fuel = jet["fuel"]
    turn = jet["turn"]
    traits = jet["traits"]
    has_stealth = "trait:stealth" in traits
    has_delta = "trait:delta-wing" in traits
    sa_role = jet["saRole"]  # rotator / flex / anchor
    tlist = [t["type"] for t in jet["tracks"]]
    has_ar = "missile-ar" in tlist
    has_sar = "missile-sar" in tlist
    has_ir = "missile-ir" in tlist
    has_gun = any(t.startswith("cannons") for t in tlist)
    has_rockets = "rockets" in tlist

    low_hp = hp <= 135
    very_low_hp = hp <= 115
    short_fuel = fuel <= 13
    is_bvr = role == "INT" or not has_gun
    has_refuel_act = jid in ("typhoon-v2", "ja37", "mig31-v2", "f35c", "su33", "mig29")
    has_cooling_act = jid in ("su57", "mig19", "a4", "f18f", "su35s", "f100")

    choices = {}
    reasons = {}

    # ---------------- FUSELAJE (Arriba=Acorazado, Abajo=Acróbata) ----------------
    # NVL5: 0=+14%HP +5%Fuel | 1=+3%Turn -5%Regen +2%HP
    # NVL6: 0=+10%HP +1%Spd -10%Resp | 1=+15%Resp +25%Roll -7%HP
    # NVL7: 0=+15%Fuel +1.5%Spd -1.5%Turn | 1=+3%Turn -10%Regen -5%HP
    # NVL8: 0=+6%HP +5%Acc -15%Roll | 1=+50%OptMan +15%Resp -6%HP
    if style == "defensivo":
        choices["fuselage"] = [0, 0, 0, 0]
        reasons["fuselage"] = "Full Acorazado (+30 % vida, +20 % combustible, +5 % aceleración) para aguantar fuego concentrado."
    elif style == "velocidad":
        choices["fuselage"] = [0, 0, 0, 0]
        reasons["fuselage"] = "Máxima velocidad total (+2,5 %), +20 % combustible de quemador y +5 % aceleración total."
    elif style == "agilidad":
        if very_low_hp:
            choices["fuselage"] = [0, 1, 1, 1]
            reasons["fuselage"] = "Giro (+3 %), balanceo (+25 %), respuesta (+30 %) y +50 % maniobra óptima en Acróbata, protegiendo NVL 5 Arriba (+14 % vida)."
        else:
            choices["fuselage"] = [1, 1, 1, 1]
            reasons["fuselage"] = "Full Acróbata (+6 % giro, +30 % respuesta, +25 % balanceo, +50 % rango de maniobra óptima): máxima agilidad en dogfight."
    elif style == "alcance":
        choices["fuselage"] = [0, 0, 0, 0]
        reasons["fuselage"] = "Velocidad (+2,5 %), +20 % combustible para mantener altura BVR y +30 % vida ante duelos lejanos."
    elif style == "agresivo":
        if short_fuel and not has_refuel_act:
            choices["fuselage"] = [0, 1, 0, 1]
            reasons["fuselage"] = "Agilidad letal (+30 % respuesta, +25 % balanceo, +50 % maniobra óptima) manteniendo +20 % combustible en NVL 5+7 Arriba."
        else:
            choices["fuselage"] = [0, 1, 1, 1]
            reasons["fuselage"] = "Acróbata NVL 6–8 (+3 % giro, +30 % respuesta, +25 % balanceo, +50 % maniobra óptima) con +14 % vida base para ganar el cruce."
    else:  # OPTIMO TOP-1 POR MODO Y AVIÓN
        if mode == "SA":
            if sa_role == "anchor":
                choices["fuselage"] = [0, 1, 1, 1]
                reasons["fuselage"] = "Como ancla de Punto B (no rotador veloz), Acróbata NVL 6–8 (+30 % respuesta, +25 % balanceo, +3 % giro, +50 % maniobra óptima) te deja ganar el cuerpo a cuerpo dentro del punto."
            elif sa_role == "rotator" and (is_bvr or jid in ("f22", "su57", "typhoon-v2", "kf21", "mirage-2000", "f15c-v2", "f4-v2", "lightning", "f106", "mirage-iii", "ja37", "su33")):
                choices["fuselage"] = [0, 0, 0, 0]
                reasons["fuselage"] = "En SA necesitas velocidad punta (+2,5 %), aceleración (+5 %) y +20 % combustible para llegar primero a A/B/C y sostener rotaciones."
            else:
                choices["fuselage"] = [0, 1, 0, 1]
                reasons["fuselage"] = "Híbrido SA Pro: +20 % combustible y +1,5 % vel. para rotar, sumando respuesta (+30 %), balanceo (+25 %) y +50 % maniobra óptima para ganar el punto."
        elif mode == "OP":
            if is_bvr:
                choices["fuselage"] = [0, 0, 0, 0]
                reasons["fuselage"] = "Full Acorazado (+30 % vida, +20 % combustible, +2,5 % velocidad) para sobrevivir marcado y escapar a Mach 2."
            elif jid in ("su27-v2", "a10", "su25", "a6", "su22", "su34"):
                choices["fuselage"] = [0, 0, 0, 1]
                reasons["fuselage"] = "Aprovecha su enorme vida base (+18 % HP y +20 % combustible) sumando +50 % maniobra óptima para esquivar misiles en cobertura."
            else:
                choices["fuselage"] = [0, 1, 0, 1]
                reasons["fuselage"] = "Evasión y caza Pro en OP: +20 % combustible para huir marcado + respuesta (+30 %), balanceo (+25 %) y +50 % maniobra óptima para esquivar en pilares."
        else:  # CME (TEAM DEATHMATCH — DOGFIGHT, HEAD-ONS Y REVERSIONES TRASERAS)
            if is_bvr:
                choices["fuselage"] = [0, 0, 0, 0]
                reasons["fuselage"] = "Vida (+30 %), velocidad (+2,5 %) y aceleración (+5 %) para ataques Boom & Zoom sin enredarte en círculos."
            elif short_fuel and not has_refuel_act and jid not in ("rafale",):
                choices["fuselage"] = [0, 1, 0, 1]
                reasons["fuselage"] = "Build Pro de dogfight para tanque corto: NVL 5+7 Arriba (+20 % comb. y +14 % HP base) + NVL 6+8 Abajo (+30 % respuesta, +25 % balanceo, +50 % maniobra óptima) para ganar espaldas y esquivar de frente."
            else:
                choices["fuselage"] = [0, 1, 1, 1]
                reasons["fuselage"] = "Meta Top 1 de dogfight: NVL 5 Arriba (+14 % HP) + Acróbata NVL 6–8 (+3 % giro, +30 % respuesta, +25 % balanceo, +50 % maniobra óptima, -10 % reg. comb.) para dominar el 1v1 cuerpo a cuerpo."

    # ---------------- MOTORES (Arriba=Explosividad, Abajo=Incansable) ----------------
    if style == "velocidad":
        choices["engines"] = [0, 0, 0, 0]
        reasons["engines"] = "Full Explosividad (+11 % vel. punta quemador, +20 % aceleración quemador, +10 % subida): máxima velocidad pura."
    elif style == "defensivo" or style == "agilidad":
        choices["engines"] = [1, 1, 1, 1] if role == "ATK" else [0, 0, 1, 0]
        reasons["engines"] = (
            "Full Incansable para mantener energía, combustible y aceleración sin quemador en giros cerrados."
            if role == "ATK" else
            "Velocidad punta (+11 %) sin perder el tanque gracias a NVL 7 Abajo (+15 % combustible, -10 % regeneración)."
        )
    elif style == "alcance":
        choices["engines"] = [0, 0, 0, 0] if (not short_fuel or has_refuel_act) else [0, 0, 1, 0]
        reasons["engines"] = "Velocidad de subida (+10 %) y punta con quemador (+11 %) para ganar altitud y dictar distancia BVR."
    elif style == "agresivo":
        choices["engines"] = [0, 0, 0, 0] if (not short_fuel or has_refuel_act) else [0, 0, 1, 0]
        reasons["engines"] = (
            "Full Explosividad (+20 % acel. y +11 % vel. punta quemador) para entrar y salir de combates en segundos."
            if (not short_fuel or has_refuel_act) else
            "Velocidad punta (+11 %) con NVL 7 Abajo (+15 % combustible, -10 % reg.) para no quedarte seco tras 2 duelos."
        )
    else:  # OPTIMO por modo
        if mode == "SA":
            if sa_role == "anchor":
                choices["engines"] = [1, 1, 1, 1]
                reasons["engines"] = "Al defender el Punto B a baja velocidad, Incansable (+25 % comb., -25 % reg., +20 % acel. crucero) rinde mucho más que velocidad punta."
            elif short_fuel and not has_refuel_act:
                choices["engines"] = [0, 0, 1, 0]
                reasons["engines"] = "Velocidad punta (+11 %) + subida (+10 %) compensando su tanque corto con NVL 7 Abajo (+15 % combustible, -10 % reg.)."
            else:
                choices["engines"] = [0, 0, 0, 0]
                reasons["engines"] = "Full Explosividad (+11 % vel. punta, +20 % acel. quemador, +10 % subida): llegas primero a A/B/C."
        elif mode == "OP":
            if has_refuel_act:
                choices["engines"] = [0, 0, 0, 0]
                reasons["engines"] = "Con Reabastecimiento rápido de combustible puedes llevar Full Explosividad (+11 % vel. punta, +20 % acel.) sin quedarte seco nunca."
            elif jid == "mirage-iii":
                choices["engines"] = [0, 0, 0, 0]
                reasons["engines"] = "Full Explosividad (+11 % vel. punta quemador, +20 % acel., +10 % subida): junto a tu Cohete acelerador ganas siempre la carrera por el primer punto de OP y escapas fuera de alcance."
            elif role == "ATK":
                choices["engines"] = [1, 1, 1, 1]
                reasons["engines"] = "Incansable da energía constante y +25 % combustible para esquivar y girar sin depender de sprints."
            else:
                choices["engines"] = [0, 0, 1, 0]
                reasons["engines"] = "Velocidad de escape (+11 %) equilibrada con NVL 7 Abajo (+15 % combustible, -10 % regeneración) para huir marcado."
        else:  # CME
            if role == "ATK" and spd < 1100:
                choices["engines"] = [1, 1, 1, 1]
                reasons["engines"] = "Aumenta aceleración en crucero (+20 %) y regeneración de combustible (-25 %) para sostener peleas cerradas."
            elif short_fuel and not has_refuel_act:
                choices["engines"] = [0, 0, 1, 0]
                reasons["engines"] = "Alta velocidad punta (+11 %) protegiendo su tanque corto con NVL 7 Abajo (+15 % comb., -10 % regeneración) para encadenar dogfights."
            else:
                choices["engines"] = [0, 0, 0, 0]
                reasons["engines"] = "Full Explosividad (+11 % vel. punta y +20 % aceleración quemador) para recuperar velocidad al instante tras cada giro."

    # ---------------- AVIÓNICA (Arriba=Ojo de halcón, Abajo=Superviviente) ----------------
    if style == "alcance":
        choices["avionics"] = [0, 1, 0, 0]
        reasons["avionics"] = "Ojo de halcón (+57 % alcance y +37 % cono radar) conservando NVL 6 Abajo (-10 % espera bengalas) para sobrevivir."
    elif style == "defensivo":
        choices["avionics"] = [1, 1, 1, 1]
        reasons["avionics"] = "Full Superviviente: alertas de fijación/misil (+35 %), bengalas más rápidas (-10 %) y detección 360° (+50 %)."
    else:
        if is_bvr and mode != "SA":
            choices["avionics"] = [0, 1, 1, 0] if mode == "OP" else [0, 1, 0, 0]
            reasons["avionics"] = (
                "Alcance radar (+47 %) para cazar al Objetivo desde BVR sin sacrificar enfriamiento de bengalas (-10 %) ni alerta de misiles."
                if mode == "OP" else
                "Maximiza alcance y cono de radar para localizar objetivos a larga distancia, manteniendo -10 % espera de bengalas."
            )
        else:
            choices["avionics"] = [1, 1, 1, 1]
            reasons["avionics"] = "Full Superviviente: -10 % espera de bengalas, alertas tempranas (+35 %) y detección 360° (+50 %) para anticipar emboscadas traseras en dogfight."

    # ---------------- CAÑONES ----------------
    for t in tlist:
        if t == "cannons-precision":
            if style == "defensivo":
                choices[t] = [0, 1, 0, 1]
                reasons[t] = "Equilibrio seguro: +60 % daño y +20 % alcance de retícula con dispersión -20 % y ráfaga más larga."
            elif style == "agresivo" or has_cooling_act or jid in ("mirage-2000", "rafale") or mode in ("CME", "OP"):
                choices[t] = [1, 1, 1, 1]
                extra_syn = " (tu Refrigeración de armas anula el límite de calor)" if has_cooling_act else (" (tu pasiva Fuego implacable extiende la ráfaga al límite)" if jid == "rafale" else "")
                reasons[t] = f"Full Tirador (+100 % daño, +20 % alcance retícula): ganas choques frontales disparando antes y borras en <0,8 s{extra_syn}."
            else:
                choices[t] = [1, 1, 0, 1]
                reasons[t] = "Tirador controlado (+75 % daño, +20 % alcance, dispersión -20 %) con mejor duración de ráfaga para sostener peleas en SA."
        elif t == "cannons-assault":
            if style == "defensivo":
                choices[t] = [0, 0, 0, 1]
                reasons[t] = "Mayor alcance (+10 %), menos dispersión (-20 %) y disparo instantáneo (-50 % rotación) sin sobrecalentar rápido."
            elif style == "agresivo" or has_cooling_act or mode in ("CME", "OP"):
                choices[t] = [1, 1, 0, 1]
                reasons[t] = "Destripador Pro (+75 % daño, -50 % tiempo rotación para disparo instantáneo en cruces, dispersión -20 %) evitando el -60 % de disparo máx."
            else:
                choices[t] = [1, 0, 0, 1]
                reasons[t] = "Equilibrio SA: +60 % daño, +10 % alcance, -20 % dispersión y -40 % tiempo de rotación para limpiar enemigos sobre el punto."
        elif t == "cannons-assault-gun-pod":  # F-35
            choices[t] = [1, 1, 1, 1] if style != "defensivo" else [0, 1, 1, 1]
            reasons[t] = "Full Destripador (+65 % daño, +15 % alcance, -10 % dispersión y -10 % rotación) para ganar cruces con el contenedor único."
        elif t == "cannons-assault-gun-pod-no-aimassist":  # A-4 / F-20
            choices[t] = [1, 1, 1, 1] if style != "defensivo" else [0, 0, 1, 1]
            reasons[t] = "Full Destripador (+65 % daño y -20 % rotación) convirtiendo los contenedores en una sierra letal en frente a frente."
        elif t == "cannons-precision-gun-pod":  # A-6
            choices[t] = [1, 1, 1, 1]
            reasons[t] = "Full Tirador (+65 % daño, +20 % alcance, -10 % dispersión): esencial en el A-6 al no llevar misiles."

    # ---------------- MISIL AR ----------------
    if has_ar:
        if style == "alcance" or (style == "optimo" and is_bvr and mode != "SA"):
            choices["missile-ar"] = [0, 0, 0, 0]
            reasons["missile-ar"] = "Full Artillería (+20 % daño, +10 % rapidez, +25 % alcance): máximo golpe BVR antes de que el rival te cierre distancia."
        elif style == "agilidad":
            choices["missile-ar"] = [0, 1, 1, 1]
            reasons["missile-ar"] = "Enfoque dogfight: +20 % giro, +20 % radio explosión y -20 % tiempo de fijación para peleas cerradas."
        else:
            choices["missile-ar"] = [0, 0, 0, 1]
            reasons["missile-ar"] = "Meta competitivo (+15 % daño, +10 % rapidez, -20 % tiempo fijado): disparas primero en frente a frente y castigas ventanas sin bengala."

    # ---------------- MISIL SAR ----------------
    if has_sar:
        if style == "alcance":
            choices["missile-sar"] = [0, 1, 1, 1]
            reasons["missile-sar"] = "Alcance extendido (+25 %), rapidez (+35 %) y daño neto (+10 %) sin el castigo de -20 % daño de NVL 5 Abajo."
        elif style == "agilidad":
            choices["missile-sar"] = [0, 0, 0, 0]
            reasons["missile-sar"] = "Full Peleón (+30 % FOV guía manual, +25 % giro, +10 % radio explosión) para mantener guía mientras giras."
        else:
            choices["missile-sar"] = [0, 1, 1, 0]
            reasons["missile-sar"] = "Híbrido Top 1 (+10 % daño, +25 % rapidez, +20 % aceleración, +5 % giro): llega mucho antes de que el rival se esconda tras un pilar o recargue bengala."

    # ---------------- MISIL IR ----------------
    if has_ir:
        if style == "velocidad" or style == "alcance":
            choices["missile-ir"] = [0, 0, 1, 0]
            reasons["missile-ir"] = "IR veloz y letal (+20 % daño, +15 % rapidez, +15 % aceleración, +25 % giro) para rematar enemigos que huyen."
        elif mode == "SA" and sa_role == "rotator" and is_bvr:
            choices["missile-ir"] = [0, 0, 1, 0]
            reasons["missile-ir"] = "Combina +20 % daño y +25 % giro con NVL 7 Abajo (+20 % rapidez) para confirmar bajas rápidas al cruzar un punto."
        else:
            choices["missile-ir"] = [0, 0, 0, 0]
            reasons["missile-ir"] = "Full Dogfight (+20 % daño, +40 % giro, +25 % FOV inicio, +10 % radio): clava el impacto en pleno viraje cuando el rival gasta su bengala."

    # ---------------- MISIL BR (MiG-19) ----------------
    if "missile-br" in tlist:
        if style == "velocidad" or mode == "SA":
            choices["missile-br"] = [0, 0, 1, 1]
            reasons["missile-br"] = "Rayo letal (+10 % daño neto, +15 % rapidez, +30 % aceleración) para impactos rápidos."
        else:
            choices["missile-br"] = [0, 0, 0, 1]
            reasons["missile-br"] = "Maximiza daño (+15 %), aceleración (+10 %) y radio de explosión (+10 %) para borrar objetivos en frente a frente sin dar alerta radar."

    # ---------------- COHETES ----------------
    if has_rockets:
        if style == "alcance" or mode == "OP":
            choices["rockets"] = [0, 1, 1, 1]
            reasons["rockets"] = "Cohetes más rápidos (+20 %), precisos (-25 % dispersión) y con +20 % alcance de retícula para castigar en frente a frente."
        else:
            choices["rockets"] = [0, 0, 0, 0]
            reasons["rockets"] = "Full Tormenta de fuego (+15 % daño, +25 % radio explosión, +15 % cadencia): devastadores en choques frontales."

    # ---------------- EQUIPAMIENTO (MODS NVL 5 — CRITERIO TOP 1 RANKED) ----------------
    # Regla base Top-100: Bengalas disruptivas en Ranura 1 casi siempre (gana frente a frente y salidas),
    # acompañada de Giro temerario (+20 % giro <150 m) en dogfight/mapas cerrados, Maniobrabilidad ideal
    # en mapas abiertos / rotaciones SA, Guiado mejorado en BVR/salvas o Máxima propulsión en speedsters SA.
    if style == "velocidad":
        m1 = "disruptive-flares"
        m2 = "thrust-booster"
        alt = "corner-speed-range-buff" if not short_fuel else "ab-fuel-consumption"
    elif style == "agilidad":
        m1 = "disruptive-flares"
        m2 = "daredevil-agility"
        alt = "corner-speed-range-buff"
    elif style == "defensivo":
        m1 = "disruptive-flares"
        m2 = "damage-reduction" if (mode == "OP" or hp >= 160) else "daredevil-agility"
        alt = "flare-ammo-cdr" if mode == "OP" else "streak-armor"
    elif style == "alcance":
        m1 = "disruptive-flares"
        m2 = "advanced-targeting"
        alt = "thrust-booster" if mode == "SA" else "flare-ammo-cdr"
    elif style == "agresivo":
        m1 = "disruptive-flares"
        m2 = "daredevil-agility" if not is_bvr else "advanced-targeting"
        alt = "finishing-cannon" if has_gun else "streak-armor"
    else:  # OPTIMO TOP-1 POR MODO Y AVIÓN
        if mode == "SA":
            if sa_role == "anchor":
                m1 = "disruptive-flares"
                m2 = "daredevil-agility"
                alt = "damage-reduction" if hp >= 170 else "finishing-cannon"
            elif is_bvr or jid in ("f22", "su57", "lightning", "mirage-iii", "f106", "f4-v2"):
                m1 = "disruptive-flares"
                m2 = "thrust-booster"
                alt = "corner-speed-range-buff" if not is_bvr else "advanced-targeting"
            elif jid in ("rafale", "mig19"):
                m1 = "disruptive-flares"
                m2 = "daredevil-agility"
                alt = "corner-speed-range-buff"
            else:
                # Rotadores ágiles (Typhoon, Mirage 2000, KF-21, JAS39, F-16, F-15, JA37, Mirage F1, etc.)
                m1 = "disruptive-flares"
                m2 = "corner-speed-range-buff"
                alt = "daredevil-agility" if not short_fuel else "thrust-booster"
        elif mode == "OP":
            if jid == "mirage-iii":
                m1 = "disruptive-flares"
                m2 = "thrust-booster"
                alt = "daredevil-agility"
            elif is_bvr or jid in ("f35c",):
                m1 = "disruptive-flares"
                m2 = "advanced-targeting"
                alt = "thrust-booster" if jid in ("f23", "j20", "mig31-v2") else "flare-ammo-cdr"
            elif jid in ("a10", "su25", "a6", "su22", "su27-v2", "su34"):
                m1 = "disruptive-flares"
                m2 = "daredevil-agility" if jid != "a6" else "damage-reduction"
                alt = "damage-reduction" if m2 != "damage-reduction" else "flare-ammo-cdr"
            else:
                # Cazas competitivos en OP: Disruptivas + Giro temerario para evadir/cazar pegado a pilares!
                m1 = "disruptive-flares"
                m2 = "daredevil-agility"
                alt = "corner-speed-range-buff" if jid not in ("tornado", "su35s") else "damage-reduction"
        else:  # CME (TEAM DEATHMATCH — DOGFIGHT, HEAD-ONS Y REVERSIONES)
            if is_bvr:
                m1 = "disruptive-flares"
                m2 = "advanced-targeting"
                alt = "thrust-booster" if jid in ("mig31-v2", "f23", "j20") else "daredevil-agility"
            elif jid == "a6":
                m1 = "disruptive-flares"
                m2 = "damage-reduction"
                alt = "advanced-targeting"
            else:
                # ESTÁNDAR DE ORO TOP-100 EN TDM: Bengalas disruptivas + Giro temerario
                m1 = "disruptive-flares"
                m2 = "daredevil-agility"
                if jid in ("mirage-2000", "mig19", "a10"):
                    alt = "finishing-cannon"
                elif jid in ("a4", "f35c", "f15c-v2", "su30", "f18f"):
                    alt = "advanced-targeting"
                else:
                    alt = "corner-speed-range-buff"

    return {
        "choices": choices,
        "reasons": reasons,
        "mods": [m1, m2],
        "altMod": alt,
        "modReasons": [
            explain_mod(jet, mode, m1, "primary"),
            explain_mod(jet, mode, m2, "secondary"),
            explain_mod(jet, mode, alt, "alt"),
        ],
        "playbook": build_playbook(jet, mode, m1, m2, alt),
    }


def extract_ability(prefix, fam_key, slug):
    # Buscar clave exacta o variante (ej: mirage-f1escapeartist, su25tfire-everything, su47kulbit)
    cand = f"{prefix}:{fam_key}"
    obj = cfg.get(cand)
    if not obj:
        short_fam = fam_key.replace("family:", "")
        for k, v in cfg.items():
            if k.startswith(f"{prefix}:family:{short_fam}") or (slug == "su25" and k.startswith(f"{prefix}:family:su25t")):
                obj = v
                break
    if not obj:
        return None
    nm = loc.get(obj.get("name", ""), "")
    desc = clean_rich_text(loc.get(obj.get("description", "") or obj.get("upgradeDescription", ""), ""))
    if not nm:
        return None
    return {"name": nm, "desc": desc}


def summarize_weapons(v):
    wagg = {}
    for st in v.get("stationConfigs") or []:
        me = (st.get("moduleEntriesByLoadoutId") or {}).get("default") or {}
        mr = (me.get("moduleConfig") or {}).get("_r")
        cnt = me.get("count") or 0
        if not mr or "fuel-tank" in mr:
            continue
        wagg[mr] = wagg.get(mr, 0) + cnt
    out = []
    for mr, cnt in wagg.items():
        m = mods_simple.get(mr) or {}
        tclass = m.get("typeClassification", "")
        st = m.get("strings") or {}
        nm = loc.get(st.get("name", ""), "") or loc.get(st.get("designation", ""), "") or mr
        if st.get("designation") and st.get("name"):
            d_txt = loc.get(st["designation"], "")
            n_txt = loc.get(st["name"], "")
            if d_txt and n_txt and d_txt != n_txt:
                nm = f"{d_txt} {n_txt}" if st.get("nameOrder") == "designationThenName" else f"{n_txt} {d_txt}"
        if "gun" in tclass.lower() or mr.startswith("gun:"):
            cstats = (m.get("cannonConfig") or {}).get("baseCannonStats") or []
            dmg = cstats[1] if len(cstats) > 1 else 0
            rof_min = cstats[2] if len(cstats) > 2 else 0
            rof_max = cstats[3] if len(cstats) > 3 else rof_min
            rof = max(rof_min, rof_max)
            rng = round(cstats[8]) if len(cstats) > 8 else 0
            cat = loc.get(st.get("categoryName", ""), "Cañón")
            out.append({
                "kind": "gun",
                "name": nm,
                "cat": cat,
                "count": cnt,
                "dps": round(dmg * rof * cnt),
                "rangeM": rng,
            })
        else:
            mstats = (m.get("missileConfig") or {}).get("baseMissileStats") or []
            dmg = round(mstats[1]) if len(mstats) > 1 else 0
            spd = round(mstats[3]) if len(mstats) > 3 else 0
            rng = round(mstats[12] / 1000, 1) if len(mstats) > 12 and mstats[12] > 0 else 0
            lock = round(mstats[14], 2) if len(mstats) > 14 else 0
            turn_m = round(mstats[7], 1) if len(mstats) > 7 else 0
            is_rocket = "rocket" in tclass.lower() or "rocket" in mr.lower()
            out.append({
                "kind": "rocket" if is_rocket else "missile",
                "name": nm,
                "count": cnt,
                "dmg": dmg,
                "rangeKm": rng,
                "speed": spd,
                "lock": lock,
                "turn": turn_m,
            })
    # Orden: cañones primero, luego misiles por alcance desc, luego cohetes
    out.sort(key=lambda x: (0 if x["kind"] == "gun" else (1 if x["kind"] == "missile" else 2), -(x.get("rangeKm") or 0)))
    return out


# ----------------------------------------------------------------------------
# 6) Construir lista completa de los 46 aviones
# ----------------------------------------------------------------------------
aircraft_list = []
for k, v in veh.items():
    if not v.get("isForPlayers"):
        continue
    slug = k.replace("aircraft:", "").strip()
    meta = EXPERT_META.get(slug)
    if not meta:
        print(f"AVISO: falta EXPERT_META para {slug}, usando defaults")
        meta = {
            "tiers": {"OP": "B", "CME": "B", "SA": "B"},
            "styles": ["agresivo"],
            "saRole": "flex",
            "archetype": "Caza multipropósito",
            "notes": {"OP": "Versátil.", "CME": "Versátil.", "SA": "Versátil."},
        }

    st = v.get("strings") or {}
    name = loc.get(st.get("name", f"{k}_name"), slug)
    desig = loc.get(st.get("designation", f"{k}_designation"), "")
    display = name if (not desig or desig.lower() in name.lower()) else f"{desig} {name}"

    bvo = v.get("baseVehicleOnlyStats") or []
    hp = round(bvo[101]) if len(bvo) > 101 else 0
    ab_spd = round(bvo[28], 1) if len(bvo) > 28 else 0
    cr_spd = round(bvo[29], 1) if len(bvo) > 29 else 0
    ab_acc = round(bvo[36], 1) if len(bvo) > 36 else 0
    turn = round(bvo[21], 1) if len(bvo) > 21 else 0
    fuel = round(bvo[16], 1) if len(bvo) > 16 else 0
    fuel_reg = round(bvo[17], 1) if len(bvo) > 17 else 0

    tracks = []
    ac_hp_add = 0.0
    ac_dmg_add = 0.0
    base_lv14 = {"hp": 0.0, "spd": 0.0, "acc": 0.0, "fuel": 0.0, "fuelReg": 0.0, "gunDmg": 0.0, "mslDmg": 0.0}

    for tr in v.get("aircraftUpgradeTrackConfigs") or []:
        tid = tr["_r"] if isinstance(tr, dict) else tr
        tcfg = ut.get(tid) or {}
        if ":aircraft:" in tid:
            for u in tcfg.get("upgrades") or []:
                vs = u.get("vehicleStatsUpgrade") or []
                if len(vs) > 101:
                    ac_hp_add += vs[101]
                cs = u.get("cannonUpgradeStats") or []
                if len(cs) > 1:
                    ac_dmg_add += cs[1]
            continue
        ttype = tid.split(":")[1]
        if ttype not in track_templates:
            continue
        # Acumular bonos fijos NVL 1-4 (incluidos en todo avión de Ranked Nv. 20)
        tr_gun_dmg = 0.0
        tr_msl_dmg = 0.0
        for u in tcfg.get("upgrades") or []:
            if u.get("levelZeroBased", 0) >= 4:
                continue
            for sp in u.get("statPresentationData") or []:
                sk = sp.get("statLocKey", "")
                pv = sp.get("percentValue") or 0.0
                if sk == "stat_max_hp": base_lv14["hp"] += pv
                elif sk in ("upgrade_stat_vehicle_spd", "stat_max_speed"): base_lv14["spd"] += pv
                elif sk in ("stat_acceleration", "stat_acceleration_ab"): base_lv14["acc"] += pv
                elif sk == "stat_afterburner_fuel": base_lv14["fuel"] += pv
                elif sk == "upgrade_stat_vehicle_fuel-regen": base_lv14["fuelReg"] += pv
                elif sk == "stat_damage" and ttype.startswith("cannons"): tr_gun_dmg += pv
                elif sk == "stat_damage" and ttype.startswith("missile"): tr_msl_dmg += pv
        if tr_gun_dmg > base_lv14["gunDmg"]:
            base_lv14["gunDmg"] = tr_gun_dmg
        if tr_msl_dmg > base_lv14["mslDmg"]:
            base_lv14["mslDmg"] = tr_msl_dmg
        sub_name = loc.get(tcfg.get("nameLocKey", ""), "") if tcfg.get("nameLocKey") else ""
        tracks.append({
            "type": ttype,
            "subName": sub_name,
        })

    fam = (v.get("familyConfig") or {}).get("_r", f"family:{slug}")
    traits = list(v.get("traitConfigIds") or [])
    trait_objs = [TRAIT_MAP[t] for t in traits if t in TRAIT_MAP]
    if slug in SWING_WING_JETS:
        trait_objs.append({"name": "Alas variables", "desc": "Barre alas para velocidad máxima o ábrelas para girar cerrado"})

    jet_obj = {
        "id": slug,
        "name": name,
        "desig": desig,
        "display": display,
        "hangar": v.get("hangarLevel", 1),
        "sort": v.get("menuSortOrder", 99),
        "role": v.get("summaryRole", "MED"),
        "img": f"assets/jets/{slug}.webp",
        "hp": hp,
        "abKmh": round(ab_spd * 3.6),
        "crKmh": round(cr_spd * 3.6),
        "abAcc": ab_acc,
        "turn": turn,
        "fuel": fuel,
        "fuelReg": fuel_reg,
        "lv20": {
            "hpPct": round((ac_hp_add + base_lv14["hp"]) * 100, 1),
            "spdPct": round(base_lv14["spd"] * 100, 1),
            "accPct": round(base_lv14["acc"] * 100, 1),
            "fuelPct": round(base_lv14["fuel"] * 100, 1),
            "fuelRegPct": round(base_lv14["fuelReg"] * 100, 1),
            "gunDmgPct": round((ac_dmg_add + base_lv14["gunDmg"]) * 100, 1),
            "mslDmgPct": round((ac_dmg_add + (base_lv14["mslDmg"] or 0.65)) * 100, 1),
        },
        "traits": traits,
        "traitInfo": trait_objs,
        "weapons": summarize_weapons(v),
        "active": extract_ability("active-ability", fam, slug),
        "passive": extract_ability("passive-ability", fam, slug),
        "tracks": tracks,
        "tiers": meta["tiers"],
        "styles": meta["styles"],
        "saRole": meta["saRole"],
        "archetype": meta["archetype"],
        "notes": meta["notes"],
    }

    # Precalcular builds óptimas para los 3 modos + los 5 estilos de combate
    jet_obj["builds"] = {
        "OP": compute_build(jet_obj, "OP", "optimo"),
        "CME": compute_build(jet_obj, "CME", "optimo"),
        "SA": compute_build(jet_obj, "SA", "optimo"),
    }
    jet_obj["styleBuilds"] = {
        "agresivo": compute_build(jet_obj, "CME", "agresivo"),
        "velocidad": compute_build(jet_obj, "SA", "velocidad"),
        "agilidad": compute_build(jet_obj, "CME", "agilidad"),
        "defensivo": compute_build(jet_obj, "OP", "defensivo"),
        "alcance": compute_build(jet_obj, "OP", "alcance"),
    }

    # Determinar el mejor modo del avión
    rank_val = {"S+": 5, "S": 4, "A": 3, "B": 2, "C": 1}
    best_score = max(rank_val[meta["tiers"][m]] for m in ("OP", "CME", "SA"))
    jet_obj["bestModes"] = [m for m in ("CME", "OP", "SA") if rank_val[meta["tiers"][m]] == best_score]

    aircraft_list.append(jet_obj)

aircraft_list.sort(key=lambda x: (x["hangar"], x["sort"], x["id"]))

payload = {
    "meta": {
        "generatedUtc": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "source": fuente,
        "count": len(aircraft_list),
    },
    "roles": ROLE_MAP,
    "mods": mods_out,
    "trackTemplates": track_templates,
    "modes": {
        "OP": {
            "id": "OP",
            "name": "Objetivo Prioritario",
            "short": "OP",
            "icon": "assets/icon-pt.png",
            "color": "#a78bfa",
            "summary": "Un piloto por equipo es el Objetivo y vale puntos extra. Ganan los aviones con sigilo/bengalas/aguante para sobrevivir marcados y los cazadores de ráfaga o BVR que castigan al Objetivo rival en su ventana sin bengalas.",
            "keyStats": ["Supervivencia y bengalas", "Daño de ráfaga / BVR", "Alerta temprana de misiles"],
        },
        "CME": {
            "id": "CME",
            "name": "Combate a Muerte por Equipos",
            "short": "CME · TDM",
            "icon": "assets/icon-tdm.png",
            "color": "#f87171",
            "summary": "Cada muerte regala un punto al rival. Mandan el tiempo para matar (TTK), los cañones letales, los giros cerrados en mapas con cobertura y la capacidad de sobrevivir tras cada baja para encadenar rachas.",
            "keyStats": ["Daño de cañón y misiles", "Agilidad en dogfight", "Bengalas y blindaje por racha"],
        },
        "SA": {
            "id": "SA",
            "name": "Superioridad Aérea",
            "short": "SA",
            "icon": "assets/icon-as.png",
            "color": "#38bdf8",
            "summary": "Capturar y rotar entre A, B y C define la partida. Los cazas rápidos e interceptores deben maximizar velocidad punta y combustible; en cambio, los aviones de ataque lentos (A-10, Su-25, A-6) NO deben buildear velocidad, sino aguante y combate para anclar el punto B.",
            "keyStats": ["Velocidad punta (rotadores)", "Combustible de quemador", "Control y defensa de punto B"],
        },
    },
    "combatStyles": [
        {"id": "optimo", "name": "Óptimo del modo", "icon": "star", "desc": "Configuración recomendada según la función exacta de este avión en el modo activo."},
        {"id": "agresivo", "name": "Agresivo / Ráfaga", "icon": "burst", "desc": "Máximo daño de cañón y misiles para borrar objetivos en una sola pasada."},
        {"id": "velocidad", "name": "Rapidez / Rotación", "icon": "bolt", "desc": "Velocidad punta con quemador, aceleración y combustible para dominar mapa y escapes."},
        {"id": "agilidad", "name": "Agilidad / Dogfight", "icon": "turn", "desc": "Giro cerrado, balanceo, respuesta y misiles de corto alcance para ganar el 1v1."},
        {"id": "defensivo", "name": "Defensivo / Supervivencia", "icon": "shield", "desc": "Vida máxima, alertas tempranas, bengalas y blindaje para resistir focus enemigo."},
        {"id": "alcance", "name": "Largo alcance / BVR", "icon": "crosshair", "desc": "Radar ampliado, fijación veloz y misiles de largo alcance para pegar sin exponerte."},
    ],
    "aircraft": aircraft_list,
}

out_path = os.path.join(ROOT, "aviones.json")
with open(out_path, "w", encoding="utf-8") as f:
    json.dump(payload, f, ensure_ascii=False, separators=(",", ":"))

size_kb = os.path.getsize(out_path) / 1024
print(f"Generado {out_path} ({len(aircraft_list)} aviones, {len(track_templates)} plantillas de ramas, {len(mods_out)} mods, {size_kb:.1f} KB)")

# Verificar cobertura de habilidades
no_act = [a["id"] for a in aircraft_list if not a["active"]]
no_pas = [a["id"] for a in aircraft_list if not a["passive"]]
print(f"Sin activa: {no_act} | Sin pasiva: {no_pas}")

# Contar Tiers por modo
for m in ("OP", "CME", "SA"):
    counts = {}
    for a in aircraft_list:
        t = a["tiers"][m]
        counts[t] = counts.get(t, 0) + 1
    print(f"Tiers {m}: {counts}")
