"""Modelo predictivo de catástrofes basado en recurrencia histórica y reportes locales."""

from __future__ import annotations

import json
import math
import statistics
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any

from app.cleaning import CleanedDataset
from app.records import hoy

# Ventana mínima (en días) requerida para contratar y ejecutar obras estructurales de mitigación.
DIAS_MINIMOS_MITIGACION = 60
DIAS_VENTANA_INMINENTE = 30
HORIZONTE_PROBABILIDAD_DIAS = 90
PROBABILIDAD_UMBRAL_REUBICACION = 0.55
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


def _load_zone_polygons(samples_dir: Path) -> dict[str, list[list[list[float]]]]:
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


def _compute_zone_centroids(inmuebles: list[dict[str, Any]]) -> dict[str, tuple[float, float]]:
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


def _match_report_zone(
    report: dict[str, Any],
    polygons: dict[str, list[list[list[float]]]],
    centroids: dict[str, tuple[float, float]],
) -> str | None:
    lat = report.get("latitud")
    lon = report.get("longitud")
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


def _normal_cdf(z: float) -> float:
    return 0.5 * (1.0 + math.erf(z / math.sqrt(2.0)))


def _clamp(val: float, low: float, high: float) -> float:
    return max(low, min(high, val))


def build_predictive_catastrophe_report(
    dataset: CleanedDataset,
    prevention_plan: dict[str, Any],
    samples_dir: Path,
    reports: list[dict[str, Any]] | None = None,
    reference_date: date | None = None,
    property_plan: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Calcula probabilidad y tiempo estimado de próxima catástrofe por zona e impacto en el plan."""
    ref_date = reference_date or _parse_date(hoy()) or date.today()
    ref_iso = ref_date.isoformat()

    props_by_zone: dict[str, list[dict[str, Any]]] = {}
    for prop in property_plan or []:
        zid = str(prop.get("id_zona") or "").strip()
        if zid:
            props_by_zone.setdefault(zid, []).append(prop)

    polygons = _load_zone_polygons(samples_dir)
    centroids = _compute_zone_centroids(dataset.inmuebles)

    # Eventos históricos ocurridos hasta la fecha de referencia
    events_by_zone: dict[str, list[date]] = {}
    all_past_dates: dict[str, list[date]] = {}
    for ev in dataset.eventos_historicos:
        zid = str(ev.get("id_zona") or "").strip()
        d = _parse_date(ev.get("fecha"))
        if zid and d is not None and d <= ref_date:
            events_by_zone.setdefault(zid, []).append(d)
            all_past_dates.setdefault(zid, []).append(d)

    # Reportes locales (los aprobados se incorporan como señales de evento/incidente reciente;
    # los pendientes se reportan como alertas comunitarias por validar).
    approved_reports_by_zone: dict[str, list[date]] = {}
    pending_reports_by_zone: dict[str, int] = {}
    for rep in reports or []:
        zid = _match_report_zone(rep, polygons, centroids)
        if not zid:
            continue
        estado = str(rep.get("estado") or "").lower()
        if estado == "aprobado":
            d = _parse_date(rep.get("creado")) or ref_date
            if d <= ref_date:
                approved_reports_by_zone.setdefault(zid, []).append(d)
                events_by_zone.setdefault(zid, []).append(d)
        elif estado == "pendiente":
            pending_reports_by_zone[zid] = pending_reports_by_zone.get(zid, 0) + 1

    # Promedio global de separación como respaldo si una zona tuviera muy pocos eventos.
    global_intervals: list[int] = []
    for dates in all_past_dates.values():
        uniq = sorted(set(dates))
        for i in range(1, len(uniq)):
            gap = (uniq[i] - uniq[i - 1]).days
            if gap > 0:
                global_intervals.append(gap)
    global_mean_gap = statistics.mean(global_intervals) if global_intervals else 365.0

    forecasts: list[dict[str, Any]] = []
    for zone in prevention_plan.get("zonas", []):
        zid = zone["id_zona"]
        raw_dates = sorted(set(events_by_zone.get(zid, [])))
        intervals = [
            (raw_dates[i] - raw_dates[i - 1]).days
            for i in range(1, len(raw_dates))
            if (raw_dates[i] - raw_dates[i - 1]).days > 0
        ]

        if len(intervals) >= 2:
            mean_days = statistics.mean(intervals)
            std_days = statistics.stdev(intervals)
        elif len(intervals) == 1:
            mean_days = float(intervals[0])
            std_days = max(15.0, mean_days * 0.35)
        else:
            mean_days = global_mean_gap
            std_days = max(30.0, mean_days * 0.40)

        sigma_eff = max(15.0, std_days)
        last_event_date = raw_dates[-1] if raw_dates else None
        if last_event_date is not None:
            elapsed_days = max(0, (ref_date - last_event_date).days)
            estimated_remaining = max(0, round(mean_days - elapsed_days))
            estimated_next_date = (
                last_event_date + timedelta(days=round(mean_days))
            ).isoformat()
            if estimated_remaining == 0:
                estimated_next_date = ref_iso
        else:
            elapsed_days = 0
            estimated_remaining = round(mean_days)
            estimated_next_date = (ref_date + timedelta(days=estimated_remaining)).isoformat()

        window_min = max(0, round(mean_days - std_days - elapsed_days))
        window_max = max(window_min, round(mean_days + std_days - elapsed_days))

        # Probabilidad combinada de que el ciclo haya madurado hoy y de ocurrencia dentro de 90 días.
        z_now = (elapsed_days - mean_days) / sigma_eff
        z_horizon = ((elapsed_days + HORIZONTE_PROBABILIDAD_DIAS) - mean_days) / sigma_eff
        prob_cycle_due = _normal_cdf(z_now)
        prob_within_horizon = _normal_cdf(z_horizon)

        approved_count = len(approved_reports_by_zone.get(zid, []))
        pending_count = pending_reports_by_zone.get(zid, 0)
        local_signal_boost = min(0.08, approved_count * 0.03 + pending_count * 0.015)

        probability = round(
            _clamp(0.45 * prob_cycle_due + 0.55 * prob_within_horizon + local_signal_boost, 0.05, 0.99),
            4,
        )

        # Regla humanitaria del plan: si no hay tiempo suficiente para mitigar antes de la fecha
        # estimada, priorizar reubicación temporal ÚNICAMENTE de viviendas en estado crítico y alto.
        # Las viviendas en riesgo medio o bajo no se reubican.
        zone_props = props_by_zone.get(zid, [])
        if zone_props:
            critico_props = [p for p in zone_props if p.get("nivel_riesgo") == "critico"]
            alto_props = [p for p in zone_props if p.get("nivel_riesgo") == "alto"]
            elegibles_count = len(critico_props) + len(alto_props)
            elegibles_people = sum(int(p.get("num_personas", 0)) for p in (*critico_props, *alto_props))
            critico_count = len(critico_props)
            alto_count = len(alto_props)
            excluidos_count = max(0, len(zone_props) - elegibles_count)
        else:
            critico_count = int(zone["antes"]["critico"])
            alto_count = int(zone["antes"]["alto"])
            elegibles_count = critico_count + alto_count
            elegibles_people = int(zone["medidas"]["mitigar"]["personas"]) + int(
                zone["medidas"]["reubicar"]["personas"]
            )
            excluidos_count = max(0, int(zone["inmuebles"]) - elegibles_count)

        insufficient_time = (
            estimated_remaining <= DIAS_VENTANA_INMINENTE
            or (
                estimated_remaining <= DIAS_MINIMOS_MITIGACION
                and probability >= PROBABILIDAD_UMBRAL_REUBICACION
            )
        )

        if estimated_remaining <= DIAS_VENTANA_INMINENTE or probability >= 0.80:
            urgency = "inminente"
        elif estimated_remaining <= DIAS_MINIMOS_MITIGACION or probability >= 0.55:
            urgency = "corto_plazo"
        elif estimated_remaining <= 150 or probability >= 0.35:
            urgency = "mediano_plazo"
        else:
            urgency = "estable"

        temporal_reloc_priority = bool(insufficient_time and elegibles_count > 0)
        if temporal_reloc_priority:
            predictive_measure = "reubicacion_temporal_primero"
            temp_reloc_houses = elegibles_count
            temp_reloc_people = elegibles_people
            plan_recommendation = (
                f"Tiempo insuficiente ({estimated_remaining} días estimados vs {DIAS_MINIMOS_MITIGACION} días "
                f"mínimos para obras; probabilidad {round(probability * 100, 1)}%). "
                f"Reubicar temporalmente únicamente las {elegibles_count} viviendas en riesgo crítico ({critico_count}) "
                f"y alto ({alto_count}) — {elegibles_people} personas — antes de mitigar: primero las vidas, luego lo material. "
                f"Las {excluidos_count} viviendas en riesgo medio/bajo no se reubican."
            )
        else:
            predictive_measure = zone["medida_principal"]
            temp_reloc_houses = 0
            temp_reloc_people = 0
            plan_recommendation = (
                f"Ventana disponible ({estimated_remaining} días estimados; probabilidad {round(probability * 100, 1)}%). "
                f"Es viable ejecutar el plan base ({zone['medida_principal']}) manteniendo monitoreo activo."
            )

        # Puntaje compuesto para priorizar inversión de recursos y prevención temprana.
        time_pressure = 100.0 * (1.0 - min(estimated_remaining, 365) / 365.0)
        vulnerable_ratio = min(
            1.0,
            float(zone.get("vulnerables_en_critico", 0)) / max(1.0, float(zone["inmuebles"])),
        )
        priority_score = round(
            0.45 * (probability * 100.0)
            + 0.35 * time_pressure
            + 0.20 * (100.0 * vulnerable_ratio + (20.0 if zone["nivel_zona"] == "critico" else 0.0)),
            2,
        )

        forecasts.append(
            {
                "id_zona": zid,
                "nombre_zona": zone["nombre_zona"],
                "tipo_amenaza": zone["tipo_amenaza"],
                "localidad": zone["localidad"],
                "nivel_zona": zone["nivel_zona"],
                "orden_plan_base": zone["orden"],
                "inmuebles": zone["inmuebles"],
                "personas": zone["personas"],
                "vulnerables_en_critico": zone["vulnerables_en_critico"],
                "medida_plan_base": zone["medida_principal"],
                "medida_predictiva": predictive_measure,
                "reubicacion_temporal_prioritaria": temporal_reloc_priority,
                "inmuebles_reubicacion_temporal": temp_reloc_houses,
                "inmuebles_criticos_reubicar": critico_count if temporal_reloc_priority else 0,
                "inmuebles_altos_reubicar": alto_count if temporal_reloc_priority else 0,
                "inmuebles_excluidos_reubicacion": excluidos_count,
                "personas_protegidas_temporal": temp_reloc_people,
                "eventos_historicos_analizados": len(events_by_zone.get(zid, [])) - approved_count,
                "reportes_locales_aprobados": approved_count,
                "reportes_locales_pendientes": pending_count,
                "promedio_dias_separacion": round(mean_days, 1),
                "desviacion_estandar_dias": round(std_days, 1),
                "fecha_ultimo_evento": last_event_date.isoformat() if last_event_date else None,
                "dias_desde_ultimo_evento": elapsed_days,
                "dias_estimados_siguiente": estimated_remaining,
                "fecha_estimada_siguiente": estimated_next_date,
                "ventana_confianza_dias": [window_min, window_max],
                "probabilidad_catastrofe": probability,
                "probabilidad_pct": round(probability * 100, 1),
                "nivel_urgencia_temporal": urgency,
                "puntaje_prioridad_predictiva": priority_score,
                "recomendacion_plan": plan_recommendation,
                "costos_referencia": zone["costos"],
            }
        )

    forecasts.sort(
        key=lambda z: (
            -int(z["reubicacion_temporal_prioritaria"]),
            -z["puntaje_prioridad_predictiva"],
            z["dias_estimados_siguiente"],
            z["id_zona"],
        )
    )
    for idx, item in enumerate(forecasts, start=1):
        item["orden_predictivo"] = idx

    zones_temp_reloc = [z for z in forecasts if z["reubicacion_temporal_prioritaria"]]
    return {
        "fecha_referencia": ref_iso,
        "parametros_modelo": {
            "dias_minimos_mitigacion": DIAS_MINIMOS_MITIGACION,
            "dias_ventana_inminente": DIAS_VENTANA_INMINENTE,
            "horizonte_probabilidad_dias": HORIZONTE_PROBABILIDAD_DIAS,
            "probabilidad_umbral_reubicacion": PROBABILIDAD_UMBRAL_REUBICACION,
            "fuentes": [
                "eventos_historicos.csv (muestra sintética)",
                "reportes ciudadanos/campo aprobados (SQLite local)",
            ],
            "regla_humanitaria": (
                "Si el tiempo estimado antes de la próxima catástrofe es insuficiente para mitigar "
                "(< 60 días con probabilidad alta, o <= 30 días), priorizar reubicación temporal "
                "únicamente de las viviendas en riesgo crítico y alto antes de intervenir lo material: "
                "primero las vidas, luego lo material. Las viviendas en riesgo medio o bajo no se reubican."
            ),
        },
        "resumen": {
            "total_zonas": len(forecasts),
            "zonas_inminentes": sum(1 for z in forecasts if z["nivel_urgencia_temporal"] == "inminente"),
            "zonas_reubicacion_temporal_prioritaria": len(zones_temp_reloc),
            "inmuebles_reubicacion_temporal": sum(
                z["inmuebles_reubicacion_temporal"] for z in zones_temp_reloc
            ),
            "personas_protegidas_primero": sum(
                z["personas_protegidas_temporal"] for z in zones_temp_reloc
            ),
            "reportes_locales_incorporados": sum(
                z["reportes_locales_aprobados"] for z in forecasts
            ),
        },
        "zonas": forecasts,
    }
