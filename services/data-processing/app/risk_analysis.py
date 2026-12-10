"""Explainable multi-factor Disaster Risk & Socioeconomic Audit model for GeoWarn."""

from __future__ import annotations

from collections import Counter, defaultdict
from typing import Any, Literal

from app.cleaning import CleanedDataset
from app.schemas import (
    BarrioRiskBreakdown,
    GeoJsonPointGeometry,
    RainfallEarlyWarningResponse,
    RainfallStationSummary,
    RiskPointFeature,
    RiskPointsGeoJsonResponse,
    RiskSummaryCore,
    RiskSummaryResponse,
    RiskTierDistribution,
    RiskWeights,
    SisbenRiskBreakdown,
    StationExceedanceSample,
    ZoneRainAlert,
    VulnerablePopulationsContract,
    VulnerablePopulationTotals,
    ZoneRiskBreakdown,
)

# Composite risk weights (sum = 1.00)
WEIGHT_HAZARD = 0.35
WEIGHT_PHYSICAL = 0.35
WEIGHT_SOCIAL = 0.30

# Normalized lookup tables (0.0 to 1.0)
HAZARD_LEVEL_SCORES: dict[str, float] = {
    "alta": 1.00,
    "media": 0.60,
    "baja": 0.25,
}

MATERIAL_SCORES: dict[str, float] = {
    "Materiales recuperados": 1.00,
    "Madera": 0.85,
    "Bahareque": 0.75,
    "Sin dato": 0.65,
    "Mixto": 0.55,
    "Bloque/concreto": 0.25,
}

STRUCTURAL_STATE_SCORES: dict[str, float] = {
    "Malo": 1.00,
    "Sin dato": 0.65,
    "Regular": 0.55,
    "Bueno": 0.20,
}

OCCUPANCY_SCORES: dict[str, float] = {
    "Informal": 1.00,
    "Formal": 0.30,
}

SISBEN_SCORES: dict[str, float] = {
    "A": 1.00,  # Pobreza extrema
    "B": 0.75,  # Pobreza moderada
    "Sin encuesta": 0.65,  # Sin caracterización (incertidumbre / posible subregistro)
    "C": 0.40,  # Vulnerable
    "D": 0.15,  # No pobre / no vulnerable
}

TENENCIA_SCORES: dict[str, float] = {
    "Posesión sin título": 1.00,
    "Arriendo": 0.65,
    "Familiar/cedida": 0.50,
    "Sin dato": 0.55,
    "Propia": 0.25,
}

TIER_THRESHOLDS: dict[str, str] = {
    "critico": ">= 75.0",
    "alto": "55.0 - 74.99",
    "medio": "35.0 - 54.99",
    "bajo": "< 35.0",
}


def classify_risk_tier(score: float) -> Literal["critico", "alto", "medio", "bajo"]:
    if score >= 75.0:
        return "critico"
    if score >= 55.0:
        return "alto"
    if score >= 35.0:
        return "medio"
    return "bajo"


def _clamp(value: float, low: float = 0.0, high: float = 1.0) -> float:
    return max(low, min(high, value))


def _site_proximity_score(prop: dict[str, Any]) -> tuple[float, str | None]:
    """Evaluate hazard-specific proximity or terrain slope factor (0.0 to 1.0)."""
    tipo = prop.get("tipo_amenaza") or ""
    if tipo == "inundacion":
        dist = prop.get("distancia_cauce_m")
        if dist is None:
            return 0.50, None
        if dist <= 50:
            return 1.00, f"Proximidad crítica al cauce ({dist:.0f} m)"
        if dist <= 100:
            return 0.75, f"Cercanía alta al cauce ({dist:.0f} m)"
        if dist <= 200:
            return 0.45, None
        return 0.20, None

    if tipo == "deslizamiento":
        slope = prop.get("pendiente_terreno_pct")
        if slope is None:
            return 0.50, None
        if slope >= 35:
            return 1.00, f"Pendiente muy pronunciada ({slope:.1f}%)"
        if slope >= 25:
            return 0.75, f"Pendiente pronunciada ({slope:.1f}%)"
        if slope >= 15:
            return 0.50, None
        return 0.25, None

    if tipo == "incendio_forestal":
        dist = prop.get("distancia_vegetacion_m")
        if dist is None:
            return 0.50, None
        if dist <= 30:
            return 1.00, f"Borde inmediato a cobertura vegetal ({dist:.0f} m)"
        if dist <= 75:
            return 0.70, f"Proximidad alta a cobertura vegetal ({dist:.0f} m)"
        if dist <= 150:
            return 0.40, None
        return 0.20, None

    return 0.50, None


def _compute_zone_event_index(eventos: list[dict[str, Any]]) -> tuple[dict[str, int], dict[str, float]]:
    """Compute historical event counts and normalized hazard-frequency score per zone."""
    counts: Counter[str] = Counter()
    impact: defaultdict[str, float] = defaultdict(float)

    for ev in eventos:
        zone_id = ev.get("id_zona") or ""
        if not zone_id:
            continue
        counts[zone_id] += 1
        impact[zone_id] += (
            1.0
            + 0.15 * float(ev.get("viviendas_afectadas") or 0)
            + 0.50 * float(ev.get("viviendas_destruidas") or 0)
        )

    max_impact = max(impact.values(), default=1.0)
    normalized = {
        zone_id: _clamp(val / max_impact) for zone_id, val in impact.items()
    }
    return dict(counts), normalized


def _aggregate_hogares_by_inmueble(hogares: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    """Aggregate household-level socioeconomic attributes to each id_inmueble."""
    grouped: defaultdict[str, list[dict[str, Any]]] = defaultdict(list)
    for hogar in hogares:
        inm_id = hogar.get("id_inmueble") or ""
        if inm_id:
            grouped[inm_id].append(hogar)

    summary: dict[str, dict[str, Any]] = {}
    for inm_id, rows in grouped.items():
        sisben_groups = [r.get("grupo_sisben") or "Sin encuesta" for r in rows]
        worst_sisben = max(sisben_groups, key=lambda g: SISBEN_SCORES.get(g, 0.5))
        tenencias = [r.get("tenencia") or "Sin dato" for r in rows]
        worst_tenencia = max(tenencias, key=lambda t: TENENCIA_SCORES.get(t, 0.5))
        channels = [
            r.get("canal_contacto_preferido")
            for r in rows
            if r.get("canal_contacto_preferido")
        ]
        primary_channel = Counter(channels).most_common(1)[0][0] if channels else "Visita presencial"
        accepts_any = any(bool(r.get("acepta_notificaciones")) for r in rows)

        summary[inm_id] = {
            "hogares_count": len(rows),
            "grupo_sisben_prioritario": worst_sisben,
            "grupos_sisben": sorted(set(sisben_groups)),
            "tenencia_prioritaria": worst_tenencia,
            "canal_contacto_principal": primary_channel,
            "acepta_notificaciones": accepts_any,
        }
    return summary


def score_property(
    prop: dict[str, Any],
    household_info: dict[str, Any] | None,
    zone_event_score: float,
    zone_event_count: int,
) -> dict[str, Any]:
    """Compute explainable Hazard, Physical, Social, and Composite Risk scores (0-100)."""
    drivers: list[str] = []

    # 1. Hazard (Amenaza) — 0 to 100
    nivel_amenaza = (prop.get("nivel_amenaza") or "media").lower()
    level_score = HAZARD_LEVEL_SCORES.get(nivel_amenaza, 0.50)
    if nivel_amenaza == "alta":
        drivers.append("Ubicado en zona de amenaza alta")

    prox_score, prox_driver = _site_proximity_score(prop)
    if prox_driver:
        drivers.append(prox_driver)

    if zone_event_score >= 0.70 and zone_event_count > 0:
        drivers.append(f"Alta recurrencia histórica en la zona ({zone_event_count} eventos)")

    amenaza_01 = _clamp(0.45 * level_score + 0.35 * prox_score + 0.20 * zone_event_score)
    amenaza_score = round(amenaza_01 * 100.0, 2)

    # 2. Physical Vulnerability (Vulnerabilidad física) — 0 to 100
    material = prop.get("material_predominante") or "Sin dato"
    estado = prop.get("estado_estructural") or "Sin dato"
    ocupacion = prop.get("tipo_ocupacion") or "Formal"
    alcantarillado = prop.get("tiene_alcantarillado")
    muro = prop.get("tiene_muro_contencion")
    eventos_previos = int(prop.get("eventos_previos") or 0)

    mat_score = MATERIAL_SCORES.get(material, 0.60)
    est_score = STRUCTURAL_STATE_SCORES.get(estado, 0.60)
    ocu_score = OCCUPANCY_SCORES.get(ocupacion, 0.50)

    mitigation_deficit = 0.0
    if alcantarillado is False:
        mitigation_deficit += 0.55
        drivers.append("Sin conexión a alcantarillado")
    if (prop.get("tipo_amenaza") == "deslizamiento") and (muro is False):
        mitigation_deficit += 0.55
        drivers.append("Zona de deslizamiento sin muro de contención")
    mitigation_deficit = _clamp(mitigation_deficit)

    if eventos_previos >= 3:
        prev_events_score = 1.00
        drivers.append(f"Reincidencia en el inmueble ({eventos_previos} eventos previos)")
    elif eventos_previos == 2:
        prev_events_score = 0.70
        drivers.append("2 eventos previos registrados en el inmueble")
    elif eventos_previos == 1:
        prev_events_score = 0.40
    else:
        prev_events_score = 0.00

    if material in {"Materiales recuperados", "Madera", "Bahareque"}:
        drivers.append(f"Material vulnerable ({material})")
    if estado == "Malo":
        drivers.append("Estado estructural malo")
    if ocupacion == "Informal":
        drivers.append("Ocupación informal")
    if prop.get("es_construccion_nueva_2026") and prop.get("sin_visita_tecnica"):
        drivers.append("Construcción nueva (2026) sin visita técnica")

    fisica_01 = _clamp(
        0.26 * mat_score
        + 0.26 * est_score
        + 0.18 * ocu_score
        + 0.15 * mitigation_deficit
        + 0.15 * prev_events_score
    )
    fisica_score = round(fisica_01 * 100.0, 2)

    # 3. Social Vulnerability & Exposure (Vulnerabilidad social) — 0 to 100
    num_personas = int(prop.get("num_personas") or 0)
    menores_5 = int(prop.get("menores_5") or 0)
    adultos_mayores = int(prop.get("adultos_mayores") or 0)
    discapacidad = int(prop.get("personas_discapacidad") or 0)
    vulnerable_count = menores_5 + adultos_mayores + discapacidad

    exposure_score = _clamp(num_personas / 10.0)
    vulnerable_ratio = _clamp(vulnerable_count / max(num_personas, 1))
    vulnerable_presence = _clamp(
        (0.35 if menores_5 > 0 else 0.0)
        + (0.35 if adultos_mayores > 0 else 0.0)
        + (0.45 if discapacidad > 0 else 0.0)
    )
    dependents_score = _clamp(0.50 * vulnerable_ratio + 0.50 * vulnerable_presence)

    sisben = (household_info or {}).get("grupo_sisben_prioritario", "Sin encuesta")
    tenencia = (household_info or {}).get("tenencia_prioritaria", "Sin dato")
    sisben_score = SISBEN_SCORES.get(sisben, 0.55)
    tenencia_score = TENENCIA_SCORES.get(tenencia, 0.50)

    if sisben == "A":
        drivers.append("Hogar en SISBEN A (pobreza extrema)")
    elif sisben == "B":
        drivers.append("Hogar en SISBEN B (pobreza moderada)")
    if discapacidad > 0:
        drivers.append(f"Presencia de personas con discapacidad ({discapacidad})")
    if menores_5 > 0 and adultos_mayores > 0:
        drivers.append(f"Menores de 5 años ({menores_5}) y adultos mayores ({adultos_mayores})")
    elif menores_5 >= 2:
        drivers.append(f"Múltiples menores de 5 años ({menores_5})")
    elif adultos_mayores >= 2:
        drivers.append(f"Múltiples adultos mayores ({adultos_mayores})")

    social_01 = _clamp(
        0.35 * sisben_score
        + 0.25 * dependents_score
        + 0.20 * tenencia_score
        + 0.20 * exposure_score
    )
    social_score = round(social_01 * 100.0, 2)

    composite = round(
        WEIGHT_HAZARD * amenaza_score
        + WEIGHT_PHYSICAL * fisica_score
        + WEIGHT_SOCIAL * social_score,
        2,
    )
    tier = classify_risk_tier(composite)

    enriched = dict(prop)
    enriched.update(
        {
            "grupo_sisben": sisben,
            "grupo_sisben_prioritario": sisben,
            "tenencia_prioritaria": tenencia,
            "canal_contacto_principal": (household_info or {}).get(
                "canal_contacto_principal", "Visita presencial"
            ),
            "acepta_notificaciones": bool((household_info or {}).get("acepta_notificaciones", False)),
            "eventos_historicos_zona": zone_event_count,
            "amenaza_score": amenaza_score,
            "vulnerabilidad_fisica_score": fisica_score,
            "vulnerabilidad_social_score": social_score,
            "indice_riesgo": composite,
            "risk_score": round(composite / 100.0, 4),
            "nivel_riesgo": tier,
            "risk_level": tier,
            "factores_principales": drivers[:5],
        }
    )
    return enriched


def enrich_properties_with_risk(dataset: CleanedDataset) -> list[dict[str, Any]]:
    """Enrich every cleaned property with explainable socioeconomic disaster-risk scores."""
    zone_counts, zone_event_scores = _compute_zone_event_index(dataset.eventos_historicos)
    households_by_inm = _aggregate_hogares_by_inmueble(dataset.hogares)

    enriched: list[dict[str, Any]] = []
    for prop in dataset.inmuebles:
        zone_id = prop.get("id_zona") or ""
        inm_id = prop.get("id_inmueble") or ""
        enriched.append(
            score_property(
                prop=prop,
                household_info=households_by_inm.get(inm_id),
                zone_event_score=zone_event_scores.get(zone_id, 0.0),
                zone_event_count=zone_counts.get(zone_id, 0),
            )
        )
    return enriched


def build_risk_summary(
    dataset: CleanedDataset,
    enriched_properties: list[dict[str, Any]],
) -> RiskSummaryResponse:
    """Aggregate explainable risk & socioeconomic audit metrics by zone, barrio, and SISBEN."""
    overall = Counter(p["nivel_riesgo"] for p in enriched_properties)
    avg_risk = round(
        sum(p["indice_riesgo"] for p in enriched_properties) / max(len(enriched_properties), 1),
        2,
    )

    inm_by_id = {p["id_inmueble"]: p for p in enriched_properties}
    scoped_hogares = [h for h in dataset.hogares if h.get("id_inmueble") in inm_by_id]
    zone_counts, _ = _compute_zone_event_index(dataset.eventos_historicos)

    # Vulnerable population totals
    critico_alto_props = [p for p in enriched_properties if p["nivel_riesgo"] in {"critico", "alto"}]
    total_personas = sum(p["num_personas"] for p in enriched_properties)
    total_menores_5 = sum(p["menores_5"] for p in enriched_properties)
    total_adultos_mayores = sum(p["adultos_mayores"] for p in enriched_properties)
    total_discapacidad = sum(p["personas_discapacidad"] for p in enriched_properties)
    sisben_a_households = sum(1 for h in scoped_hogares if h.get("grupo_sisben") == "A")
    informal_properties = sum(
        1 for p in enriched_properties if (p.get("tipo_ocupacion") or "").lower() == "informal"
    )

    overall_dist = RiskTierDistribution(
        critico=overall.get("critico", 0),
        alto=overall.get("alto", 0),
        medio=overall.get("medio", 0),
        bajo=overall.get("bajo", 0),
    )

    summary_core = RiskSummaryCore(
        total_properties=len(enriched_properties),
        total_households=len(scoped_hogares),
        total_people=total_personas,
        risk_distribution=overall_dist,
    )

    vulnerable_contract = VulnerablePopulationsContract(
        menores_5=total_menores_5,
        adultos_mayores=total_adultos_mayores,
        personas_discapacidad=total_discapacidad,
        sisben_a_households=sisben_a_households,
        informal_properties=informal_properties,
    )

    vulnerable_totals = VulnerablePopulationTotals(
        total_inmuebles=len(enriched_properties),
        total_hogares=len(scoped_hogares),
        total_personas=total_personas,
        menores_5=total_menores_5,
        adultos_mayores=total_adultos_mayores,
        personas_discapacidad=total_discapacidad,
        inmuebles_riesgo_critico_alto=len(critico_alto_props),
        personas_riesgo_critico_alto=sum(p["num_personas"] for p in critico_alto_props),
        construcciones_2026_sin_visita=sum(
            1
            for p in enriched_properties
            if p.get("es_construccion_nueva_2026") and p.get("sin_visita_tecnica")
        ),
    )

    # Breakdown by zone
    by_zone_groups: defaultdict[str, list[dict[str, Any]]] = defaultdict(list)
    for prop in enriched_properties:
        by_zone_groups[prop["id_zona"]].append(prop)

    by_zone: list[ZoneRiskBreakdown] = []
    for zone_id, props in by_zone_groups.items():
        zmeta = dataset.zonas_amenaza.get(zone_id, {})
        tier_counts = Counter(p["nivel_riesgo"] for p in props)
        scores = [p["indice_riesgo"] for p in props]
        zone_avg = round(sum(scores) / len(scores), 2)
        by_zone.append(
            ZoneRiskBreakdown(
                id_zona=zone_id,
                nombre_zona=zmeta.get("nombre_zona") or zone_id,
                tipo_amenaza=zmeta.get("tipo_amenaza") or props[0].get("tipo_amenaza", ""),
                localidad=zmeta.get("localidad") or props[0].get("localidad", ""),
                umbral_lluvia_mm_h=zmeta.get("umbral_lluvia_mm_h"),
                properties_count=len(props),
                inmuebles=len(props),
                personas=sum(p["num_personas"] for p in props),
                avg_risk_score=zone_avg,
                promedio_indice_riesgo=zone_avg,
                max_indice_riesgo=round(max(scores), 2),
                eventos_historicos=zone_counts.get(zone_id, 0),
                distribucion_riesgo=RiskTierDistribution(
                    critico=tier_counts.get("critico", 0),
                    alto=tier_counts.get("alto", 0),
                    medio=tier_counts.get("medio", 0),
                    bajo=tier_counts.get("bajo", 0),
                ),
            )
        )
    by_zone.sort(key=lambda z: z.promedio_indice_riesgo, reverse=True)

    # Breakdown by barrio
    by_barrio_groups: defaultdict[str, list[dict[str, Any]]] = defaultdict(list)
    for prop in enriched_properties:
        by_barrio_groups[prop["barrio"]].append(prop)

    by_barrio: list[BarrioRiskBreakdown] = []
    for barrio, props in by_barrio_groups.items():
        scores = [p["indice_riesgo"] for p in props]
        by_barrio.append(
            BarrioRiskBreakdown(
                barrio=barrio,
                localidad=props[0].get("localidad", ""),
                inmuebles=len(props),
                personas=sum(p["num_personas"] for p in props),
                menores_5=sum(p["menores_5"] for p in props),
                adultos_mayores=sum(p["adultos_mayores"] for p in props),
                personas_discapacidad=sum(p["personas_discapacidad"] for p in props),
                promedio_indice_riesgo=round(sum(scores) / len(scores), 2),
                inmuebles_critico_alto=sum(
                    1 for p in props if p["nivel_riesgo"] in {"critico", "alto"}
                ),
            )
        )
    by_barrio.sort(key=lambda b: b.promedio_indice_riesgo, reverse=True)

    # Breakdown by SISBEN group (household level joined with property risk score)
    by_sisben_groups: defaultdict[str, list[dict[str, Any]]] = defaultdict(list)
    for hogar in scoped_hogares:
        by_sisben_groups[hogar.get("grupo_sisben") or "Sin encuesta"].append(hogar)

    sisben_order = ["A", "B", "C", "D", "Sin encuesta"]
    by_sisben: list[SisbenRiskBreakdown] = []
    for group_name in sisben_order + sorted(set(by_sisben_groups) - set(sisben_order)):
        rows = by_sisben_groups.get(group_name)
        if not rows:
            continue
        linked_scores: list[float] = []
        high_risk_households = 0
        for h in rows:
            prop = inm_by_id.get(h["id_inmueble"])
            if prop is not None:
                linked_scores.append(prop["indice_riesgo"])
                if prop["nivel_riesgo"] in {"critico", "alto"}:
                    high_risk_households += 1
        by_sisben.append(
            SisbenRiskBreakdown(
                grupo_sisben=group_name,
                hogares=len(rows),
                personas=sum(h["num_personas"] for h in rows),
                promedio_indice_riesgo_inmueble=round(
                    sum(linked_scores) / max(len(linked_scores), 1), 2
                ),
                hogares_riesgo_critico_alto=high_risk_households,
            )
        )

    return RiskSummaryResponse(
        engine=dataset.engine,
        methodology=(
            "Índice compuesto explicable (0-100) que combina Amenaza (35%: nivel de sitio, "
            "proximidad/pendiente e historial de eventos), Vulnerabilidad Física (35%: material, "
            "estado estructural, informalidad, mitigación y reincidencia) y Vulnerabilidad Social "
            "(30%: grupo SISBEN, tenencia, exposición y población dependiente)."
        ),
        weights=RiskWeights(
            amenaza=WEIGHT_HAZARD,
            vulnerabilidad_fisica=WEIGHT_PHYSICAL,
            vulnerabilidad_social=WEIGHT_SOCIAL,
        ),
        tier_thresholds=TIER_THRESHOLDS,
        summary=summary_core,
        overall_distribution=overall_dist,
        average_risk_score=avg_risk,
        vulnerable_populations=vulnerable_contract,
        vulnerable_population=vulnerable_totals,
        by_zone=by_zone,
        by_barrio=by_barrio,
        by_sisben=by_sisben,
    )


def filter_enriched_properties(
    enriched_properties: list[dict[str, Any]],
    *,
    tipo_amenaza: str | None = None,
    nivel_riesgo: str | None = None,
    id_zona: str | None = None,
    barrio: str | None = None,
    min_risk_score: float | None = None,
    solo_construcciones_2026: bool = False,
) -> list[dict[str, Any]]:
    """Filter enriched property records by hazard, risk tier, zone, barrio, score, or 2026 flag."""
    filtered = enriched_properties
    if tipo_amenaza:
        target = tipo_amenaza.strip().lower()
        filtered = [p for p in filtered if (p.get("tipo_amenaza") or "").lower() == target]
    if nivel_riesgo:
        target = nivel_riesgo.strip().lower()
        filtered = [p for p in filtered if (p.get("nivel_riesgo") or "").lower() == target]
    if id_zona:
        target = id_zona.strip().upper()
        filtered = [p for p in filtered if (p.get("id_zona") or "").upper() == target]
    if barrio:
        target = barrio.strip().lower()
        filtered = [p for p in filtered if (p.get("barrio") or "").lower() == target]
    if min_risk_score is not None:
        threshold_100 = min_risk_score * 100.0 if min_risk_score <= 1.0 else min_risk_score
        filtered = [p for p in filtered if float(p.get("indice_riesgo") or 0.0) >= threshold_100]
    if solo_construcciones_2026:
        filtered = [p for p in filtered if p.get("es_construccion_nueva_2026")]
    return filtered


def build_risk_points_geojson(
    dataset: CleanedDataset,
    enriched_properties: list[dict[str, Any]],
    *,
    tipo_amenaza: str | None = None,
    nivel_riesgo: str | None = None,
    id_zona: str | None = None,
    barrio: str | None = None,
    min_risk_score: float | None = None,
    solo_construcciones_2026: bool = False,
    limit: int | None = None,
) -> RiskPointsGeoJsonResponse:
    """Build a GeoJSON FeatureCollection of cleaned properties enriched with risk scores."""
    filtered = filter_enriched_properties(
        enriched_properties,
        tipo_amenaza=tipo_amenaza,
        nivel_riesgo=nivel_riesgo,
        id_zona=id_zona,
        barrio=barrio,
        min_risk_score=min_risk_score,
        solo_construcciones_2026=solo_construcciones_2026,
    )

    # Sort highest risk first so limited views surface priority properties immediately
    filtered = sorted(filtered, key=lambda p: p["indice_riesgo"], reverse=True)
    total_matching = len(filtered)
    if limit is not None and limit > 0:
        filtered = filtered[:limit]

    features: list[RiskPointFeature] = []
    for prop in filtered:
        lat = prop.get("latitud")
        lon = prop.get("longitud")
        if lat is None or lon is None:
            continue
        props_copy = {
            k: v for k, v in prop.items() if k not in {"latitud", "longitud"}
        }
        features.append(
            RiskPointFeature(
                id=prop["id_inmueble"],
                geometry=GeoJsonPointGeometry(coordinates=[lon, lat]),
                properties=props_copy,
            )
        )

    return RiskPointsGeoJsonResponse(
        metadata={
            "engine": dataset.engine,
            "crs": "EPSG:4326",
            "total_matching": total_matching,
            "returned_features": len(features),
        },
        features=features,
    )


def build_rainfall_summary(dataset: CleanedDataset) -> RainfallEarlyWarningResponse:
    """Summarize rainfall station readings against covered hazard-zone thresholds."""
    readings_by_station: defaultdict[str, list[dict[str, Any]]] = defaultdict(list)
    for row in dataset.lluvia_horaria:
        readings_by_station[row["id_estacion"]].append(row)

    station_summaries: list[RainfallStationSummary] = []
    stations_with_exceedances = 0

    for station in dataset.estaciones_lluvia:
        st_id = station["id_estacion"]
        covered_zones = station["zonas_cubiertas"]
        zone_thresholds: dict[str, float] = {}
        for z_id in covered_zones:
            umbral = (dataset.zonas_amenaza.get(z_id) or {}).get("umbral_lluvia_mm_h")
            if umbral is not None:
                zone_thresholds[z_id] = float(umbral)

        min_threshold = min(zone_thresholds.values()) if zone_thresholds else None
        readings = readings_by_station.get(st_id, [])
        total_mm = round(sum(r["lluvia_mm"] for r in readings), 2)

        peak_reading = max(readings, key=lambda r: r["lluvia_mm"], default=None)
        peak_mm = round(peak_reading["lluvia_mm"], 2) if peak_reading else 0.0
        peak_time = peak_reading["fecha_hora"] if peak_reading else None

        exceedances: list[StationExceedanceSample] = []
        if zone_thresholds:
            for r in readings:
                mm = r["lluvia_mm"]
                triggered = [z for z, thr in zone_thresholds.items() if mm >= thr]
                if triggered:
                    exceedances.append(
                        StationExceedanceSample(
                            fecha_hora=r["fecha_hora"],
                            lluvia_mm=round(mm, 2),
                            zonas_en_alerta=sorted(triggered),
                            umbral_minimo_superado_mm_h=min(zone_thresholds[z] for z in triggered),
                        )
                    )

        exceedances.sort(key=lambda e: e.lluvia_mm, reverse=True)
        zone_alerts: dict[str, ZoneRainAlert] = {}
        for e in exceedances:  # de mayor a menor lluvia: la primera de cada zona es su pico
            for z in e.zonas_en_alerta:
                zone_alerts.setdefault(
                    z,
                    ZoneRainAlert(
                        id_zona=z,
                        lluvia_mm=e.lluvia_mm,
                        umbral_mm_h=zone_thresholds[z],
                        fecha_hora=e.fecha_hora,
                    ),
                )
        hours_over = len(exceedances)
        if hours_over > 0:
            stations_with_exceedances += 1

        if min_threshold is not None and peak_mm >= min_threshold * 1.25:
            alert_level: Literal["rojo", "naranja", "amarillo", "verde"] = "rojo"
            alert_status: Literal["normal", "warning", "critical"] = "critical"
        elif hours_over > 0:
            alert_level = "naranja"
            alert_status = "warning"
        elif min_threshold is not None and peak_mm >= min_threshold * 0.70:
            alert_level = "amarillo"
            alert_status = "warning"
        else:
            alert_level = "verde"
            alert_status = "normal"

        station_summaries.append(
            RainfallStationSummary(
                id_estacion=st_id,
                nombre=station["nombre"],
                latitud=station["latitud"],
                longitud=station["longitud"],
                zonas_cubiertas=covered_zones,
                umbral_alerta_mm_h=min_threshold,
                umbral_minimo_mm_h=min_threshold,
                horas_registradas=len(readings),
                lluvia_total_mm=total_mm,
                max_lluvia_mm_h=peak_mm,
                lluvia_maxima_mm_h=peak_mm,
                fecha_pico=peak_time,
                exceedances_count=hours_over,
                horas_sobre_umbral=hours_over,
                alert_status=alert_status,
                nivel_alerta=alert_level,
                eventos_umbral_superado=exceedances[:10],
                zonas_en_alerta=list(zone_alerts.values()),
            )
        )

    dates = [r["fecha_hora"] for r in dataset.lluvia_horaria if r.get("fecha_hora")]
    period = f"{min(dates)} .. {max(dates)}" if dates else "sin datos"

    return RainfallEarlyWarningResponse(
        engine=dataset.engine,
        period=period,
        total_stations=len(station_summaries),
        total_hourly_readings=len(dataset.lluvia_horaria),
        stations_with_threshold_exceedances=stations_with_exceedances,
        stations=station_summaries,
    )
