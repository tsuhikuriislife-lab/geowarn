"""Unit tests for the explainable multi-factor Risk & Socioeconomic Audit model."""

from __future__ import annotations

from app.cleaning import run_cleaning_pipeline
from app.config import resolve_samples_dir
from app.risk_analysis import (
    build_rainfall_summary,
    build_risk_points_geojson,
    build_risk_summary,
    classify_risk_tier,
    enrich_properties_with_risk,
    score_property,
)


def test_score_property_monotonicity_and_bounds() -> None:
    high_risk_prop = {
        "id_inmueble": "INM-HIGH",
        "tipo_amenaza": "inundacion",
        "nivel_amenaza": "alta",
        "distancia_cauce_m": 20.0,
        "material_predominante": "Materiales recuperados",
        "estado_estructural": "Malo",
        "tipo_ocupacion": "Informal",
        "tiene_alcantarillado": False,
        "tiene_muro_contencion": None,
        "eventos_previos": 3,
        "num_personas": 9,
        "menores_5": 3,
        "adultos_mayores": 2,
        "personas_discapacidad": 1,
        "es_construccion_nueva_2026": True,
        "sin_visita_tecnica": True,
    }
    low_risk_prop = {
        "id_inmueble": "INM-LOW",
        "tipo_amenaza": "inundacion",
        "nivel_amenaza": "baja",
        "distancia_cauce_m": 300.0,
        "material_predominante": "Bloque/concreto",
        "estado_estructural": "Bueno",
        "tipo_ocupacion": "Formal",
        "tiene_alcantarillado": True,
        "tiene_muro_contencion": None,
        "eventos_previos": 0,
        "num_personas": 2,
        "menores_5": 0,
        "adultos_mayores": 0,
        "personas_discapacidad": 0,
        "es_construccion_nueva_2026": False,
        "sin_visita_tecnica": False,
    }

    high_scored = score_property(
        high_risk_prop,
        {"grupo_sisben_prioritario": "A", "tenencia_prioritaria": "Posesión sin título"},
        zone_event_score=0.95,
        zone_event_count=12,
    )
    low_scored = score_property(
        low_risk_prop,
        {"grupo_sisben_prioritario": "D", "tenencia_prioritaria": "Propia"},
        zone_event_score=0.10,
        zone_event_count=1,
    )

    assert 0.0 <= low_scored["indice_riesgo"] < high_scored["indice_riesgo"] <= 100.0
    assert high_scored["nivel_riesgo"] == "critico"
    assert low_scored["nivel_riesgo"] == "bajo"
    assert len(high_scored["factores_principales"]) >= 3


def test_classify_risk_tier_boundaries() -> None:
    assert classify_risk_tier(80.0) == "critico"
    assert classify_risk_tier(75.0) == "critico"
    assert classify_risk_tier(60.0) == "alto"
    assert classify_risk_tier(40.0) == "medio"
    assert classify_risk_tier(20.0) == "bajo"


def test_full_dataset_risk_summary_and_geojson() -> None:
    dataset = run_cleaning_pipeline(resolve_samples_dir(), spark=None)
    enriched = enrich_properties_with_risk(dataset)
    assert len(enriched) == 910

    summary = build_risk_summary(dataset, enriched)
    total_tiered = (
        summary.overall_distribution.critico
        + summary.overall_distribution.alto
        + summary.overall_distribution.medio
        + summary.overall_distribution.bajo
    )
    assert total_tiered == 910
    assert summary.summary.total_properties == 910
    assert summary.summary.total_households == 1220
    assert summary.vulnerable_populations.menores_5 == summary.vulnerable_population.menores_5
    assert summary.vulnerable_population.total_hogares == 1220
    assert summary.vulnerable_population.construcciones_2026_sin_visita == 30
    assert len(summary.by_zone) == 14
    assert summary.by_zone[0].avg_risk_score == summary.by_zone[0].promedio_indice_riesgo
    assert summary.by_zone[0].properties_count == summary.by_zone[0].inmuebles
    assert len(summary.by_sisben) >= 4

    geojson = build_risk_points_geojson(dataset, enriched, limit=25)
    assert geojson.type == "FeatureCollection"
    assert len(geojson.features) == 25
    first_coords = geojson.features[0].geometry.coordinates
    # GeoJSON coordinates are [longitude, latitude]
    assert -76.0 <= first_coords[0] <= -74.0
    assert 10.0 <= first_coords[1] <= 12.0


def test_rainfall_early_warning_summary() -> None:
    dataset = run_cleaning_pipeline(resolve_samples_dir(), spark=None)
    rainfall = build_rainfall_summary(dataset)
    assert rainfall.total_stations == 4
    assert rainfall.total_hourly_readings == 2880
    assert len(rainfall.stations) == 4
    assert all(st.horas_registradas == 720 for st in rainfall.stations)
    assert all(st.alert_status in {"normal", "warning", "critical"} for st in rainfall.stations)
    assert all(st.max_lluvia_mm_h == st.lluvia_maxima_mm_h for st in rainfall.stations)
    assert all(st.exceedances_count == st.horas_sobre_umbral for st in rainfall.stations)
