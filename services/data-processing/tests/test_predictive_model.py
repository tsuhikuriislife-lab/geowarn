"""Pruebas de la probabilidad de un nuevo evento por zona."""

from __future__ import annotations

from datetime import date

from app.predictive_model import _probabilities
from tests.test_api import FIELD, STAFF, _make_client

PATH = "/api/v1/predictive/catastrophes"


def test_only_staff_sees_the_14_zones() -> None:
    with _make_client() as client:
        assert client.get(PATH).status_code == 401
        assert client.get(PATH, headers=FIELD).status_code == 403
        zones = client.get(PATH, headers=STAFF).json()["zonas"]
        assert len(zones) == 14
        assert [z["orden_predictivo"] for z in zones] == list(range(1, 15))
        assert all(0 < z["probabilidad"] < 1 for z in zones)
        # ZI-03 es de las zonas con menos eventos: estar tranquila no la vuelve urgente
        by_chance = sorted(zones, key=lambda z: z["probabilidad"])
        assert "ZI-03" in {z["id_zona"] for z in by_chance[:4]}


def test_estimates_match_what_really_happened() -> None:
    with _make_client() as client:
        check = client.get(PATH, headers=STAFF).json()["comprobacion"]
        assert check["comparaciones"] > 1000
        assert abs(check["estimado_pct"] - check["ocurrido_pct"]) < 5


def test_quiet_years_lower_the_probability() -> None:
    events = [("A", date(2016, 5, 1)), ("A", date(2017, 5, 1))]
    kinds = {"A": "inundacion", "B": "inundacion"}
    near = _probabilities(events, kinds, date(2018, 1, 1))["A"][0]
    far = _probabilities(events, kinds, date(2026, 1, 1))["A"][0]
    assert far < near


def test_citizen_reports_do_not_change_it() -> None:
    with _make_client() as client:
        before = client.get(PATH, headers=STAFF).json()["zonas"]
        report = {"tipo": "inmueble", "latitud": 10.967, "longitud": -74.781, "descripcion": "Falta una casa"}
        client.post("/api/v1/reports", json=report)
        saved = client.get("/api/v1/reports", headers=STAFF).json()[0]["id"]
        client.post(f"/api/v1/reports/{saved}/resolve", json={"estado": "aprobado"}, headers=STAFF)
        assert client.get(PATH, headers=STAFF).json()["zonas"] == before
