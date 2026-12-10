"""Pruebas del plan comunitario y de las familias agregadas."""

from __future__ import annotations

import pytest

from app.community import Hazards, parse_code
from app.config import resolve_samples_dir
from tests.test_api import FIELD, STAFF, _make_client


def test_meeting_points_are_outside_every_hazard() -> None:
    hazards = Hazards(resolve_samples_dir())
    with _make_client() as client:
        zones = client.get("/api/v1/community", headers=STAFF).json()
    assert len(zones) == 14
    for zone in zones:
        assert zone["ficticio"] is True
        assert hazards.is_safe((zone["punto"]["latitud"], zone["punto"]["longitud"]), 249)
        assert zone["estado"] is None  # sin noticias no hay color
        assert all(g["casas"] <= 20 for g in zone["grupos"])


@pytest.mark.parametrize("text,expected", [
    ("GW ZI-04 ROJO OK", ("ZI-04", "rojo", "ok")),
    ("  gw zi04 amarillo  bloqueada ", ("ZI-04", "amarillo", "bloqueada")),
    ("GW ZX-99 ROJO OK", None), ("GW ZI-04 VERDE OK", None), ("ZI-04 ROJO", None), ("", None),
])
def test_codes(text: str, expected: tuple[str, str, str] | None) -> None:
    parsed = parse_code(text, {"ZI-04"})
    assert (tuple(parsed.values()) if parsed else None) == expected


def test_field_reports_and_team_sees_it() -> None:
    with _make_client() as client:
        assert client.get("/api/v1/community").status_code == 401
        path = "/api/v1/community/codes"
        assert client.post(path, json={"codigo": "nada"}, headers=FIELD).status_code == 422
        assert client.post(path, json={"codigo": "GW ZI-04 ROJO OK"}, headers=FIELD).status_code == 201
        zones = {z["id_zona"]: z for z in client.get("/api/v1/community", headers=STAFF).json()}
        assert zones["ZI-04"]["estado"]["nivel"] == "rojo"
        assert zones["ZI-04"]["estado"]["simulacro"] is True
        mine = client.get("/api/v1/community", headers=FIELD).json()
        assert all(g["principal"] is None for z in mine for g in z["grupos"])
        client.post("/api/v1/community/zones/ZI-04/close", headers=FIELD)
        again = client.get("/api/v1/community", headers=STAFF).json()
        assert all(z["estado"] is None for z in again)


def test_team_adds_families() -> None:
    new = {"nueva": {"barrio": "Los Pinos", "latitud": 10.9428, "longitud": -74.8436}}
    with _make_client() as client:
        post = lambda body, who: client.post("/api/v1/families", json=body, headers=who)  # noqa: E731
        assert post(new, FIELD).status_code == 403
        assert post({"id_inmueble": "99999"}, STAFF).status_code == 404
        far = {"nueva": {"barrio": "Lejos", "latitud": 11.19, "longitud": -74.61}}
        assert post(far, STAFF).status_code == 422
        existing = post({"id_inmueble": "483"}, STAFF).json()
        assert existing["id_inmueble"] == "INM-00483"

        made = post(new, STAFF).json()
        family = {"X-GeoWarn-Key": f"{made['id_inmueble']}:{made['clave']}"}
        home = client.get("/api/v1/family/home", headers=family).json()
        assert home["casa"]["id_inmueble"] == made["id_inmueble"]
        assert home["casa"]["por_evaluar"] is True
        assert client.get("/api/v1/community", headers=family).status_code == 403
        assert client.get("/api/v1/families", headers=family).status_code == 403
        assert post(new, STAFF).json()["id_inmueble"] != made["id_inmueble"]
