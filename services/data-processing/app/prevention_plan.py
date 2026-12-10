"""Plan de prevención: medida por inmueble, plan por zona y meta de reducción del riesgo.

Reutiliza el modelo de `risk_analysis` sin modificarlo: el efecto de cada medida se estima
volviendo a calcular el puntaje con las condiciones que tendría el inmueble después.
"""

from __future__ import annotations

import re
from collections import Counter, defaultdict
from typing import Any, Literal

from app.cleaning import CleanedDataset
from app.plan_costs import total_costs, zone_costs
from app.risk_analysis import (
    _aggregate_hogares_by_inmueble,
    _compute_zone_event_index,
    score_property,
)

Medida = Literal["reubicar", "mitigar", "vigilar", "comunicar"]
Rol = Literal["equipo", "campo", "familia"]

MEDIDAS: tuple[Medida, ...] = ("reubicar", "mitigar", "vigilar", "comunicar")
NIVELES = ("critico", "alto", "medio", "bajo")
MATERIALES_FRAGILES = {"Materiales recuperados", "Madera", "Bahareque"}
AMENAZA_CON_OBRA = {"alta": "media", "media": "baja", "baja": "baja"}

OBRAS = {
    "inundacion": "limpiar el cauce y reforzar las viviendas",
    "deslizamiento": "construir muros de contención y drenajes, y reforzar las viviendas",
    "incendio_forestal": "abrir una franja cortafuego, limpiar la vegetación y reforzar las viviendas",
}

CONSEJOS = {
    "inundacion": [
        "Mantén limpios los desagües y no arrojes basura al cauce.",
        "Guarda documentos y medicinas en un lugar alto y seco.",
        "Si el agua sube, no cruces la corriente y ve a un lugar alto.",
    ],
    "deslizamiento": [
        "Revisa si hay grietas nuevas en pisos, paredes o terreno.",
        "No cortes la ladera ni viertas agua sobre ella.",
        "Si oyes crujidos o ves caer tierra, sal de inmediato.",
    ],
    "incendio_forestal": [
        "Retira hojas secas y basura alrededor de la vivienda.",
        "No hagas quemas ni fogatas.",
        "Si ves humo, aléjate en contra del viento y llama a los bomberos.",
    ],
}

SUPUESTOS = [
    "Reubicar deja la exposición en cero.",
    "Mitigar deja la vivienda en buen estado y con alcantarillado. En laderas (con muro de "
    "contención) e incendio también baja un nivel la amenaza del sitio.",
    "En inundación, limpiar el cauce no baja la amenaza: solo bajaría al canalizarlo.",
    "Vigilar y comunicar no bajan el puntaje: evitan que el riesgo crezca.",
]

_DATO_DE_HOGAR = re.compile(r"sisben|discapacidad|menores|adultos mayores", re.IGNORECASE)


def choose_measure(prop: dict[str, Any]) -> tuple[Medida, str]:
    """Primera regla que cumple el inmueble, con la explicación para el usuario."""
    critico = prop["nivel_riesgo"] == "critico"
    if (
        critico
        and prop["nivel_amenaza"] == "alta"
        and prop["estado_estructural"] == "Malo"
        and prop["material_predominante"] in MATERIALES_FRAGILES
    ):
        return "reubicar", (
            "Riesgo crítico en amenaza alta, y la vivienda está en mal estado y es de material "
            "frágil: reforzarla no basta."
        )
    if critico or prop["nivel_riesgo"] == "alto":
        nivel = "crítico" if critico else "alto"
        return "mitigar", f"Riesgo {nivel}: conviene {OBRAS.get(prop['tipo_amenaza'], 'hacer obras')}."
    if prop["es_construccion_nueva_2026"] and prop["sin_visita_tecnica"]:
        return "vigilar", "Construcción nueva de 2026 sin visita técnica."
    if prop["tipo_ocupacion"] == "Informal":
        return "vigilar", "Ocupación informal: hay que evitar que crezca en zona de amenaza."
    return "comunicar", "Riesgo moderado: basta con que la familia sepa qué hacer."


def classify_zone(levels: Counter[str]) -> str:
    """Crítica si ≥10 % es crítico, alta si ≥5 %, media si ≥25 % es crítico o alto."""
    total = sum(levels.values())
    if not total:
        return "bajo"
    if levels["critico"] / total >= 0.10:
        return "critico"
    if levels["critico"] / total >= 0.05:
        return "alto"
    if (levels["critico"] + levels["alto"]) / total >= 0.25:
        return "medio"
    return "bajo"


def build_property_plan(
    dataset: CleanedDataset, enriched: list[dict[str, Any]]
) -> list[dict[str, Any]]:
    """Añade a cada inmueble su medida, el puntaje esperado y su posición en la priorización."""
    zone_counts, zone_scores = _compute_zone_event_index(dataset.eventos_historicos)
    households = _aggregate_hogares_by_inmueble(dataset.hogares)

    plan: list[dict[str, Any]] = []
    ranked = sorted(enriched, key=lambda p: (-p["indice_riesgo"], p["id_inmueble"]))
    for position, prop in enumerate(ranked, start=1):
        medida, motivo = choose_measure(prop)
        score: float | None = prop["indice_riesgo"]
        level = prop["nivel_riesgo"]
        with_channel: str | None = None  # nivel si además se canaliza el cauce
        if medida == "reubicar":
            score, level = None, "sin_exposicion"
        elif medida == "mitigar":
            improved = {
                **prop,
                "estado_estructural": "Bueno",
                "tiene_alcantarillado": True,
            }
            lower_hazard = AMENAZA_CON_OBRA.get(prop["nivel_amenaza"], prop["nivel_amenaza"])
            if prop["tipo_amenaza"] == "deslizamiento":
                improved["tiene_muro_contencion"] = True
            if prop["tipo_amenaza"] != "inundacion":
                improved["nivel_amenaza"] = lower_hazard
            context = (
                households.get(prop["id_inmueble"]),
                zone_scores.get(prop["id_zona"], 0.0),
                zone_counts.get(prop["id_zona"], 0),
            )
            after = score_property(improved, *context)
            score, level = after["indice_riesgo"], after["nivel_riesgo"]
            improved["nivel_amenaza"] = lower_hazard
            with_channel = score_property(improved, *context)["nivel_riesgo"]
        plan.append(
            {
                **prop,
                "posicion": position,
                "medida": medida,
                "motivo_medida": motivo,
                "indice_despues": score,
                "nivel_despues": level,
                "nivel_canalizado": with_channel or level,
            }
        )
    return plan


def _vulnerable(props: list[dict[str, Any]]) -> dict[str, int]:
    return {
        key: sum(p[key] for p in props)
        for key in ("menores_5", "adultos_mayores", "personas_discapacidad")
    }


def _by_level(props: list[dict[str, Any]], key: str) -> dict[str, int]:
    counts = Counter(p[key] for p in props)
    return {level: counts[level] for level in NIVELES}


def _by_measure(props: list[dict[str, Any]]) -> dict[str, dict[str, int]]:
    return {
        medida: {
            "inmuebles": sum(p["medida"] == medida for p in props),
            "personas": sum(p["num_personas"] for p in props if p["medida"] == medida),
        }
        for medida in MEDIDAS
    }


def _lower_level(prop: dict[str, Any]) -> bool:
    return prop["nivel_despues"] != prop["nivel_riesgo"]


def _reduction(props: list[dict[str, Any]], key: str) -> dict[str, int]:
    """Efecto del plan si `key` es el nivel que tendría cada inmueble."""
    lowered = [p for p in props if p[key] != p["nivel_riesgo"]]
    return {
        "criticos_despues": sum(p[key] == "critico" for p in props),
        "inmuebles_que_bajan": len(lowered),
        "personas_que_bajan": sum(p["num_personas"] for p in lowered),
    }


def build_prevention_plan(
    dataset: CleanedDataset, plan: list[dict[str, Any]]
) -> dict[str, Any]:
    """Plan por zona y meta de reducción. Solo totales: apto para consulta pública."""
    grouped: defaultdict[str, list[dict[str, Any]]] = defaultdict(list)
    for prop in plan:
        grouped[prop["id_zona"]].append(prop)

    zones: list[dict[str, Any]] = []
    for zone_id, props in grouped.items():
        meta = dataset.zonas_amenaza.get(zone_id, {})
        tipo = meta.get("tipo_amenaza") or props[0]["tipo_amenaza"]
        critical = [p for p in props if p["nivel_riesgo"] == "critico"]
        urgent = [p for p in props if p["nivel_riesgo"] in {"critico", "alto"}]
        counts = Counter(p["medida"] for p in props)
        main = max(MEDIDAS, key=lambda m: (counts[m], -MEDIDAS.index(m)))
        measures = _by_measure(props)
        level = classify_zone(Counter(p["nivel_riesgo"] for p in props))
        vulnerable = _vulnerable(critical)
        reason = (
            f"Viviendas críticas: {len(critical)} de {len(props)}; críticas o altas: {len(urgent)}."
        )
        obra = OBRAS.get(tipo, "hacer obras") if measures["mitigar"]["inmuebles"] else ""
        if main == "mitigar":
            reason += f" Conviene {obra}."
        elif obra:
            reason += (
                f" A la mayoría le basta con estar informada; en las {measures['mitigar']['inmuebles']} "
                f"a mitigar conviene {obra}."
            )
        if measures["reubicar"]["inmuebles"]:
            reason += (
                f" En {measures['reubicar']['inmuebles']} reforzar no basta y se propone reubicar."
            )
        zones.append(
            {
                "id_zona": zone_id,
                "nombre_zona": meta.get("nombre_zona") or zone_id,
                "tipo_amenaza": tipo,
                "localidad": meta.get("localidad") or props[0]["localidad"],
                "nivel_zona": level,
                "inmuebles": len(props),
                "personas": sum(p["num_personas"] for p in props),
                "medida_principal": main,
                "obra": obra,
                "medidas": measures,
                "justificacion": reason,
                "antes": _by_level(props, "nivel_riesgo"),
                "despues": {
                    **_by_level(props, "nivel_despues"),
                    "sin_exposicion": sum(p["nivel_despues"] == "sin_exposicion" for p in props),
                },
                "criticos_que_bajan": sum(_lower_level(p) for p in critical),
                **_reduction(props, "nivel_despues"),
                "vulnerables_en_critico": sum(vulnerable.values()),
                "costos": zone_costs(dataset, zone_id, props),
            }
        )

    zones.sort(
        key=lambda z: (
            NIVELES.index(z["nivel_zona"]),
            -z["vulnerables_en_critico"],
            -z["antes"]["critico"],
            z["id_zona"],
        )
    )
    for order, zone in enumerate(zones, start=1):
        zone["orden"] = order

    critical = [p for p in plan if p["nivel_riesgo"] == "critico"]
    return {
        "supuestos": SUPUESTOS,
        "meta": {
            "criticos_antes": len(critical),
            **_reduction(plan, "nivel_despues"),
            "con_canalizacion": _reduction(plan, "nivel_canalizado"),
            "personas_en_critico": sum(p["num_personas"] for p in critical),
            "vulnerables_en_critico": _vulnerable(critical),
            "antes": _by_level(plan, "nivel_riesgo"),
            "despues": {
                **_by_level(plan, "nivel_despues"),
                "sin_exposicion": sum(p["nivel_despues"] == "sin_exposicion" for p in plan),
            },
        },
        "medidas": _by_measure(plan),
        "costos": total_costs(zones),
        "zonas": zones,
    }


FIELD_BASE = (
    "id_inmueble", "id_zona", "barrio", "localidad", "direccion_aprox", "tipo_amenaza",
    "indice_riesgo", "nivel_riesgo", "posicion", "medida", "motivo_medida", "sin_visita_tecnica",
    "construccion",
)
FIELD_STAFF = (
    *FIELD_BASE,
    "amenaza_score", "vulnerabilidad_fisica_score", "vulnerabilidad_social_score",
    "indice_despues", "nivel_despues", "num_personas", "menores_5", "adultos_mayores",
    "personas_discapacidad",
)


def needs_visit(prop: dict[str, Any]) -> bool:
    """Casas que el equipo de campo debe visitar."""
    return prop["medida"] == "vigilar" or (
        prop["sin_visita_tecnica"] and prop["nivel_riesgo"] in {"critico", "alto"}
    )


def build_property_geojson(plan: list[dict[str, Any]], role: Rol) -> dict[str, Any]:
    """GeoJSON casa por casa. Campo solo recibe sus visitas, sin datos de los hogares."""
    staff = role == "equipo"
    features = []
    for prop in plan:
        if not staff and not needs_visit(prop):
            continue
        prop = {**prop, "construccion": "nueva" if prop["es_construccion_nueva_2026"] else "anterior"}
        properties = {key: prop[key] for key in (FIELD_STAFF if staff else FIELD_BASE)}
        properties["elemento"] = "punto_riesgo"
        properties["factores_principales"] = [
            f for f in prop["factores_principales"] if staff or not _DATO_DE_HOGAR.search(f)
        ]
        features.append(
            {
                "type": "Feature",
                "id": prop["id_inmueble"],
                "geometry": {"type": "Point", "coordinates": [prop["longitud"], prop["latitud"]]},
                "properties": properties,
            }
        )
    return {"type": "FeatureCollection", "features": features}


def normalize_property_id(raw: str) -> str:
    """Acepta `INM-00483`, `inm483` o `483`."""
    match = re.fullmatch(r"(?:inm)?[-\s]*(\d{1,5})", raw.strip(), re.IGNORECASE)
    return f"INM-{int(match.group(1)):05d}" if match else raw.strip().upper()


def build_public_property(
    dataset: CleanedDataset, plan: list[dict[str, Any]], raw_id: str
) -> dict[str, Any] | None:
    """Ficha para la familia: su nivel y qué hacer. Sin ubicación ni datos del hogar."""
    wanted = normalize_property_id(raw_id)
    prop = next((p for p in plan if p["id_inmueble"] == wanted), None)
    if prop is None:
        return None
    zone = dataset.zonas_amenaza.get(prop["id_zona"], {})
    return {
        "id_inmueble": wanted,
        "id_zona": prop["id_zona"],
        "nombre_zona": zone.get("nombre_zona") or prop["id_zona"],
        "tipo_amenaza": prop["tipo_amenaza"],
        "nivel_riesgo": prop["nivel_riesgo"],
        "que_hacer": CONSEJOS.get(prop["tipo_amenaza"], []),
    }
