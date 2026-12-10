"""Probabilidad de un nuevo evento por zona, según su frecuencia histórica y la época del año.

No anuncia fechas: con tan pocos eventos por zona no se puede. Sirve para decidir qué zonas preparar
primero. Los reportes ciudadanos no cuentan: avisan de casas que faltan en el mapa, no de desastres.
"""

from __future__ import annotations

import json
import math
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any

from app.cleaning import CleanedDataset
from app.records import hoy

HORIZONTE_DIAS = 90
INICIO_HISTORIAL = date(2015, 1, 1)
# Con 4 a 15 eventos por zona, lo propio de cada una pesa tanto como unos años de promedio general
ANIOS_DE_RESPALDO = 4.0
EVENTOS_DE_RESPALDO = 12.0
MAX_DISTANCIA_REPORTE_GRADOS = 0.02  # ~2.2 km para asociar reportes cercanos a su zona


def _parse_date(raw: str | None) -> date | None:
    if not raw:
        return None
    text = raw.strip()[:10]
    try:
        return datetime.strptime(text, "%Y-%m-%d").date()
    except ValueError:
        return None


def _point_in_ring(lon: float, lat: float, ring: list[list[float]]) -> bool:
    """Ray-casting point-in-polygon sobre un anillo [lon, lat]."""
    inside = False
    n = len(ring)
    if n < 3:
        return False
    j = n - 1
    for i in range(n):
        xi, yi = ring[i][0], ring[i][1]
        xj, yj = ring[j][0], ring[j][1]
        intersects = ((yi > lat) != (yj > lat)) and (
            lon < (xj - xi) * (lat - yi) / ((yj - yi) or 1e-12) + xi
        )
        if intersects:
            inside = not inside
        j = i
    return inside


def load_zone_polygons(samples_dir: Path) -> dict[str, list[list[list[float]]]]:
    """Carga los polígonos exteriores de zonas_amenaza.geojson por id_zona."""
    geojson_path = samples_dir / "zonas_amenaza.geojson"
    if not geojson_path.exists():
        return {}
    with geojson_path.open("r", encoding="utf-8") as fh:
        payload = json.load(fh)

    polygons: dict[str, list[list[list[float]]]] = {}
    for feature in payload.get("features", []):
        props = feature.get("properties") or {}
        geom = feature.get("geometry") or {}
        if props.get("elemento") != "zona" or geom.get("type") != "Polygon":
            continue
        zone_id = props.get("id_zona")
        coords = geom.get("coordinates")
        if zone_id and isinstance(coords, list) and coords:
            polygons.setdefault(str(zone_id), []).append(coords[0])
    return polygons


def zone_centroids(inmuebles: list[dict[str, Any]]) -> dict[str, tuple[float, float]]:
    buckets: dict[str, list[tuple[float, float]]] = {}
    for item in inmuebles:
        zone_id = item.get("id_zona")
        lat = item.get("latitud")
        lon = item.get("longitud")
        if zone_id and isinstance(lat, (int, float)) and isinstance(lon, (int, float)):
            buckets.setdefault(str(zone_id), []).append((float(lat), float(lon)))
    return {
        zid: (
            sum(p[0] for p in pts) / len(pts),
            sum(p[1] for p in pts) / len(pts),
        )
        for zid, pts in buckets.items()
        if pts
    }


def match_zone(
    point: dict[str, Any],
    polygons: dict[str, list[list[list[float]]]],
    centroids: dict[str, tuple[float, float]],
) -> str | None:
    lat = point.get("latitud")
    lon = point.get("longitud")
    if not isinstance(lat, (int, float)) or not isinstance(lon, (int, float)):
        return None

    for zone_id, rings in polygons.items():
        if any(_point_in_ring(float(lon), float(lat), ring) for ring in rings):
            return zone_id

    best_zone: str | None = None
    best_dist = float("inf")
    for zone_id, (clat, clon) in centroids.items():
        dist = math.hypot(float(lat) - clat, float(lon) - clon)
        if dist < best_dist:
            best_dist = dist
            best_zone = zone_id
    return best_zone if best_dist <= MAX_DISTANCIA_REPORTE_GRADOS else None


def _season_factor(dates: list[date], when: date) -> float:
    """Cuánto más (o menos) frecuentes son los eventos en los próximos días del calendario."""
    share = HORIZONTE_DIAS / 365.25
    start = when.timetuple().tm_yday
    inside = sum((d.timetuple().tm_yday - start) % 365 < HORIZONTE_DIAS for d in dates)
    return (inside + EVENTOS_DE_RESPALDO * share) / (len(dates) + EVENTOS_DE_RESPALDO) / share


def _probabilities(
    events: list[tuple[str, date]], kinds: dict[str, str], when: date
) -> dict[str, tuple[float, float]]:
    """Por zona: probabilidad de al menos un evento en el horizonte, y eventos por año."""
    past = [(z, d) for z, d in events if d <= when]
    years = max((when - INICIO_HISTORIAL).days / 365.25, 1.0)
    general = len(past) / years / max(1, len(kinds))
    out = {}
    for zone, kind in kinds.items():
        own = sum(z == zone for z, _ in past)
        rate = (own + ANIOS_DE_RESPALDO * general) / (years + ANIOS_DE_RESPALDO)
        season = _season_factor([d for z, d in past if kinds.get(z) == kind], when)
        out[zone] = (1 - math.exp(-rate * season * HORIZONTE_DIAS / 365.25), rate)
    return out


def check_against_history(
    events: list[tuple[str, date]], kinds: dict[str, str], until: date
) -> dict[str, Any]:
    """Repite el cálculo cada mes desde 2019, sin ver el futuro, y lo compara con lo que pasó."""
    said: list[float] = []
    happened: list[bool] = []
    when = date(2019, 1, 1)
    while when + timedelta(days=HORIZONTE_DIAS) <= until:
        end = when + timedelta(days=HORIZONTE_DIAS)
        for zone, (probability, _) in _probabilities(events, kinds, when).items():
            said.append(probability)
            happened.append(any(z == zone and when < d <= end for z, d in events))
        when = (when.replace(day=1) + timedelta(days=32)).replace(day=1)
    total = max(1, len(said))
    return {
        "comparaciones": len(said),
        "estimado_pct": round(100 * sum(said) / total, 1),
        "ocurrido_pct": round(100 * sum(happened) / total, 1),
    }


def build_predictive_catastrophe_report(
    dataset: CleanedDataset,
    prevention_plan: dict[str, Any],
    reference_date: date | None = None,
    property_plan: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Ordena las zonas por las personas que podrían verse afectadas en los próximos 90 días."""
    ref_date = reference_date or _parse_date(hoy()) or date.today()
    kinds = {z["id_zona"]: z["tipo_amenaza"] for z in prevention_plan.get("zonas", [])}
    # Varias emergencias el mismo día en una zona son un solo evento. La muestra trae fechas futuras.
    events = sorted(
        {
            (str(e["id_zona"]), d)
            for e in dataset.eventos_historicos
            if (d := _parse_date(e.get("fecha"))) and d <= ref_date and e.get("id_zona") in kinds
        },
        key=lambda e: (e[1], e[0]),
    )
    probabilities = _probabilities(events, kinds, ref_date)
    average = sum(p for p, _ in probabilities.values()) / max(1, len(probabilities))

    exposed: dict[str, list[dict[str, Any]]] = {}
    for prop in property_plan or []:
        if prop.get("nivel_riesgo") in {"critico", "alto"}:
            exposed.setdefault(str(prop["id_zona"]), []).append(prop)

    forecasts = []
    for zone in prevention_plan.get("zonas", []):
        zone_id = zone["id_zona"]
        probability, rate = probabilities[zone_id]
        dates = [d for z, d in events if z == zone_id]
        houses = exposed.get(zone_id, [])
        people = sum(int(p.get("num_personas") or 0) for p in houses)
        forecasts.append(
            {
                "id_zona": zone_id,
                "nombre_zona": zone["nombre_zona"],
                "tipo_amenaza": zone["tipo_amenaza"],
                "nivel_zona": zone["nivel_zona"],
                "probabilidad": round(probability, 4),
                "probabilidad_pct": round(100 * probability),
                "veces_lo_normal": round(probability / average, 1) if average else 1.0,
                "eventos_por_anio": round(rate, 1),
                "eventos_historicos": len(dates),
                "fecha_ultimo_evento": dates[-1].isoformat() if dates else None,
                "casas_expuestas": len(houses),
                "personas_expuestas": people,
                "prioridad": round(probability * people, 1),
            }
        )
    forecasts.sort(key=lambda z: (-z["prioridad"], z["id_zona"]))
    for position, item in enumerate(forecasts, start=1):
        item["orden_predictivo"] = position

    return {
        "fecha_referencia": ref_date.isoformat(),
        "horizonte_dias": HORIZONTE_DIAS,
        "comprobacion": check_against_history(events, kinds, ref_date),
        "resumen": {
            "total_zonas": len(forecasts),
            "probabilidad_media_pct": round(100 * average),
            "personas_expuestas_primeras": sum(z["personas_expuestas"] for z in forecasts[:3]),
        },
        "zonas": forecasts,
    }
