"""Pruebas del modelo predictivo de catástrofes e impacto en el plan de prevención."""

from __future__ import annotations

from datetime import date
from fastapi.testclient import TestClient

from app.cleaning import run_cleaning_pipeline
from app.config import Settings, resolve_samples_dir
from app.main import create_app
from app.predictive_model import build_predictive_catastrophe_report
from app.prevention_plan import build_prevention_plan, build_property_plan
from app.risk_analysis import enrich_properties_with_risk

STAFF = {"X-GeoWarn-Key": "clave-f"}
FIELD = {"X-GeoWarn-Key": "clave-c"}


def _make_client() -> TestClient:
    settings = Settings(
        samples_dir=resolve_samples_dir(),
        engine_mode="python",
        access_keys={"equipo": "clave-f", "campo": "clave-c"},
        db_path=":memory:",
    )
    return TestClient(create_app(settings))


def test_predictive_catastrophe_endpoint_requires_staff_and_returns_14_zones() -> None:
    with _make_client() as client:
        assert client.get("/api/v1/predictive/catastrophes").status_code == 401
        assert client.get("/api/v1/predictive/catastrophes", headers=FIELD).status_code == 403

        res = client.get("/api/v1/predictive/catastrophes", headers=STAFF)
        assert res.status_code == 200
        body = res.json()
        assert body["resumen"]["total_zonas"] == 14
        assert len(body["zonas"]) == 14

        first = body["zonas"][0]
        assert first["orden_predictivo"] == 1
        assert first["promedio_dias_separacion"] > 0
        assert first["desviacion_estandar_dias"] >= 0
        assert 0.05 <= first["probabilidad_catastrofe"] <= 0.99
        assert first["dias_estimados_siguiente"] >= 0
        assert "recomendacion_plan" in first


def test_predictive_model_shifts_mitigation_to_temporary_relocation_when_no_time() -> None:
    samples_dir = resolve_samples_dir()
    dataset = run_cleaning_pipeline(samples_dir, spark=None)
    enriched = enrich_properties_with_risk(dataset)
    prop_plan = build_property_plan(dataset, enriched)
    plan = build_prevention_plan(dataset, prop_plan)

    # Construir un escenario determinístico con separación promedio ~100 días y último evento hace 95 días
    dataset.eventos_historicos = [
        {"id_evento": "T-1", "fecha": "2026-01-01", "id_zona": "ZI-01", "tipo_evento": "Inundación"},
        {"id_evento": "T-2", "fecha": "2026-04-11", "id_zona": "ZI-01", "tipo_evento": "Inundación"},
        {"id_evento": "T-3", "fecha": "2026-07-20", "id_zona": "ZI-01", "tipo_evento": "Inundación"},
    ]
    # Reporte local aprobado dentro de ZI-01
    prop_zi01 = next(p for p in dataset.inmuebles if p["id_zona"] == "ZI-01")
    reports = [
        {
            "id": "rep-1",
            "tipo": "inundacion",
            "latitud": prop_zi01["latitud"],
            "longitud": prop_zi01["longitud"],
            "descripcion": "Creciente súbita observada en el cauce",
            "origen": "campo",
            "estado": "aprobado",
            "creado": "2026-10-28 09:00",
        }
    ]

    report = build_predictive_catastrophe_report(
        dataset=dataset,
        prevention_plan=plan,
        samples_dir=samples_dir,
        reports=reports,
        reference_date=date(2026, 11, 20),
    )

    zi01 = next(z for z in report["zonas"] if z["id_zona"] == "ZI-01")
    assert zi01["reportes_locales_aprobados"] == 1
    assert zi01["promedio_dias_separacion"] == 100.0
    assert zi01["dias_desde_ultimo_evento"] == 23
    # Con ~77 días restantes, debe respetar ventana disponible; si evaluamos el 2027-01-25 (~89 días después),
    # quedan ~11 días y debe activar reubicación temporal primero.
    imminent = build_predictive_catastrophe_report(
        dataset=dataset,
        prevention_plan=plan,
        samples_dir=samples_dir,
        reports=reports,
        reference_date=date(2027, 1, 25),
        property_plan=prop_plan,
    )
    zi01_imminent = next(z for z in imminent["zonas"] if z["id_zona"] == "ZI-01")
    assert zi01_imminent["dias_estimados_siguiente"] <= 15
    assert zi01_imminent["reubicacion_temporal_prioritaria"] is True
    assert zi01_imminent["medida_predictiva"] == "reubicacion_temporal_primero"
    assert "primero las vidas" in zi01_imminent["recomendacion_plan"].lower()
    # La reubicación aplica únicamente a viviendas en estado crítico y alto (medio y bajo quedan excluidas)
    zi01_plan = next(z for z in plan["zonas"] if z["id_zona"] == "ZI-01")
    expected_eligible = zi01_plan["antes"]["critico"] + zi01_plan["antes"]["alto"]
    expected_excluded = zi01_plan["antes"]["medio"] + zi01_plan["antes"]["bajo"]
    assert zi01_imminent["inmuebles_reubicacion_temporal"] == expected_eligible
    assert zi01_imminent["inmuebles_excluidos_reubicacion"] == expected_excluded
