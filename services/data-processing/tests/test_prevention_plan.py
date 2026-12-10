"""Pruebas del plan de prevención y del acceso por rol."""

from __future__ import annotations

from collections import Counter

import pytest

from app.prevention_plan import normalize_property_id
from tests.test_api import FIELD, STAFF, _make_client

HOUSEHOLD_FIELDS = {"num_personas", "menores_5", "adultos_mayores", "personas_discapacidad"}


def test_plan_covers_every_property_and_meets_goal() -> None:
    with _make_client() as client:
        body = client.get("/api/v1/prevention-plan").json()
    counts = {m: v["inmuebles"] for m, v in body["medidas"].items()}
    assert counts == {"reubicar": 34, "mitigar": 559, "vigilar": 53, "comunicar": 264}
    assert sum(v["personas"] for v in body["medidas"].values()) == 4560
    assert body["meta"]["criticos_antes"] == 78
    meta = body["meta"]
    assert (meta["criticos_despues"], meta["inmuebles_que_bajan"], meta["personas_que_bajan"]) == (2, 313, 1623)
    assert meta["con_canalizacion"] == {
        "criticos_despues": 0, "inmuebles_que_bajan": 425, "personas_que_bajan": 2250,
    }
    for key in ("criticos_despues", "inmuebles_que_bajan", "personas_que_bajan"):
        assert meta[key] == sum(z[key] for z in body["zonas"])
    assert Counter(z["medida_principal"] for z in body["zonas"]) == {"mitigar": 12, "comunicar": 2}
    assert [z["orden"] for z in body["zonas"]] == list(range(1, 15))
    assert Counter(z["nivel_zona"] for z in body["zonas"]) == {"critico": 4, "alto": 6, "medio": 4}
    assert all(z["justificacion"] for z in body["zonas"])


def test_public_plan_has_no_property_ids() -> None:
    with _make_client() as client:
        assert "INM-" not in client.get("/api/v1/prevention-plan").text


@pytest.mark.parametrize(
    "path",
    [
        "/api/v1/prevention-plan/properties",
        "/api/v1/geojson/risk-points",
        "/api/v1/audit/data-quality",
        "/api/v1/audit/risk-summary?barrio=San%20Isidro",
        "/api/v1/session",
    ],
)
@pytest.mark.parametrize("headers", [{}, {"X-GeoWarn-Key": "mala"}, {"X-GeoWarn-Key": ""}])
def test_private_routes_reject_missing_or_wrong_key(path: str, headers: dict[str, str]) -> None:
    with _make_client() as client:
        response = client.get(path, headers=headers)
    assert response.status_code == 401
    assert "INM-" not in response.text


def test_staff_gets_everything_and_field_gets_only_visits() -> None:
    with _make_client() as client:
        staff = client.get("/api/v1/prevention-plan/properties", headers=STAFF).json()["features"]
        response = client.get("/api/v1/prevention-plan/properties", headers=FIELD)
        assert client.get("/api/v1/geojson/risk-points", headers=FIELD).status_code == 403
    field = response.json()["features"]
    assert len(staff) == 910
    assert 0 < len(field) < 910
    assert [f["properties"]["posicion"] for f in staff] == list(range(1, 911))
    for feature in field:
        assert not HOUSEHOLD_FIELDS & set(feature["properties"])
    assert "sisben" not in response.text.lower()


def test_public_property_shows_level_without_household_data() -> None:
    with _make_client() as client:
        body = client.get("/api/v1/public/property/483").json()
        assert client.get("/api/v1/public/property/99999").status_code == 404
    assert body["id_inmueble"] == "INM-00483"
    assert body["nivel_riesgo"] == "critico"
    assert set(body) == {
        "id_inmueble", "id_zona", "nombre_zona", "tipo_amenaza", "nivel_riesgo", "que_hacer",
    }


@pytest.mark.parametrize("raw", ["INM-00483", "inm-483", "483", " inm 483 "])
def test_property_id_is_flexible(raw: str) -> None:
    assert normalize_property_id(raw) == "INM-00483"
