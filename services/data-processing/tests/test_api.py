"""FastAPI endpoint tests for the GeoWarn data-processing microservice."""

from __future__ import annotations

from fastapi.testclient import TestClient

from app.config import Settings, resolve_samples_dir
from app.main import create_app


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


def test_health_endpoint() -> None:
    with _make_client() as client:
        response = client.get("/health")
        assert response.status_code == 200
        body = response.json()
        assert body["status"] == "ok"
        assert body["port"] == 8001
        assert body["engine"] == body["engine_active"]
        assert body["samples_dir"] == body["dataset_dir"]
        assert body["dataset_available"] is True
        assert body["records_loaded"]["inmuebles_cleaned"] == 910


def test_data_quality_audit_endpoint() -> None:
    with _make_client() as client:
        response = client.get("/api/v1/audit/data-quality", headers=STAFF)
        assert response.status_code == 200
        body = response.json()
        assert body["total_raw_records"] == 915
        assert body["total_cleaned_records"] == 910
        assert body["raw_row_count"] == 915
        assert body["cleaned_row_count"] == 910
        anomalies = body["anomalies"]
        assert anomalies["duplicate_rows_removed"] == 5
        assert anomalies["duplicate_rows_detected"] == 5
        assert anomalies["swapped_coordinates_fixed"] == 3
        assert anomalies["inverted_coordinates_detected"] == 3
        assert isinstance(anomalies["inverted_coordinates_details"], list)
        assert anomalies["uppercase_barrios_normalized"] == 6
        assert anomalies["uppercase_barrios_detected"] == 6
        assert isinstance(anomalies["uppercase_barrios_details"], list)
        assert anomalies["missing_estado_estructural"] == 22
        assert anomalies["missing_material_predominante"] == 15
        assert anomalies["new_constructions_2026"] == 41
        assert anomalies["new_builds_2026_total"] == 41


def test_risk_summary_endpoint() -> None:
    with _make_client() as client:
        response = client.get("/api/v1/audit/risk-summary")
        assert response.status_code == 200
        body = response.json()
        assert body["weights"]["amenaza"] == 0.35
        assert body["weights"]["vulnerabilidad_fisica"] == 0.35
        assert body["weights"]["vulnerabilidad_social"] == 0.30
        assert body["summary"]["total_properties"] == 910
        assert body["summary"]["total_households"] == 1220
        assert "risk_distribution" in body["summary"]
        assert "menores_5" in body["vulnerable_populations"]
        assert "sisben_a_households" in body["vulnerable_populations"]
        assert body["vulnerable_population"]["total_inmuebles"] == 910
        assert len(body["by_zone"]) == 14
        assert "avg_risk_score" in body["by_zone"][0]
        assert "properties_count" in body["by_zone"][0]


def test_geojson_risk_points_endpoint_and_filters() -> None:
    with _make_client() as client:
        response = client.get(
            "/api/v1/geojson/risk-points",
            params={"solo_construcciones_2026": "true", "limit": 10},
            headers=STAFF,
        )
        assert response.status_code == 200
        body = response.json()
        assert body["type"] == "FeatureCollection"
        assert body["metadata"]["total_matching"] == 41
        assert len(body["features"]) == 10
        for feat in body["features"]:
            assert feat["properties"]["es_construccion_nueva_2026"] is True
            assert 0.0 <= feat["properties"]["risk_score"] <= 1.0
            assert feat["properties"]["risk_level"] in {"critico", "alto", "medio", "bajo"}


def test_rainfall_early_warning_endpoint() -> None:
    with _make_client() as client:
        response = client.get("/api/v1/early-warning/rainfall")
        assert response.status_code == 200
        body = response.json()
        assert body["total_stations"] == 4
        assert body["total_hourly_readings"] == 2880
        assert len(body["stations"]) == 4
        first_station = body["stations"][0]
        assert "max_lluvia_mm_h" in first_station
        assert "umbral_alerta_mm_h" in first_station
        assert "exceedances_count" in first_station
        assert first_station["alert_status"] in {"normal", "warning", "critical"}


def test_historical_events_requires_staff_role() -> None:
    with _make_client() as client:
        assert client.get("/api/v1/historical-events").status_code == 401
        assert client.get("/api/v1/historical-events", headers=FIELD).status_code == 403
        res = client.get("/api/v1/historical-events", headers=STAFF)
        assert res.status_code == 200
        body = res.json()
        assert body["total"] == 140
        assert len(body["events"]) == 140
