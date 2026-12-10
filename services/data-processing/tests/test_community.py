"""Pruebas del plan comunitario y de las familias agregadas."""

from __future__ import annotations

import pytest

from app.community import Hazards, parse_code
from app.config import resolve_samples_dir
from app.records import RecordStore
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


def test_routes_avoid_streams_and_hazards() -> None:
    hazards = Hazards(resolve_samples_dir())
    for zone in hazards.zones:
        point = hazards.meeting_point(zone)
        assert point
        route = hazards.route(zone, (point["latitud"], point["longitud"]))
        assert route, zone
        assert hazards._walkable(route)


def test_anyone_can_raise_an_emergency_but_not_close_it() -> None:
    with _make_client() as client:
        path = "/api/v1/emergencies"
        assert client.post(path, json={"id_zona": "ZX-01"}).status_code == 404
        assert client.post(path, json={"id_zona": "ZI-04"}).status_code == 201
        client.post(path, json={"id_zona": "ZI-04"})
        active = client.get(path).json()
        assert [e["id_zona"] for e in active] == ["ZI-04"]
        assert active[0]["hogares_sms"] > 0
        assert "INM-" not in str(active)
        assert client.post(f"{path}/ZI-04/close").status_code == 401
        assert client.post(f"{path}/ZI-04/close", headers=FIELD).status_code == 200
        assert client.get(path).json() == []


def test_too_many_emergencies_are_stopped() -> None:
    with _make_client() as client:
        zones = list(Hazards(resolve_samples_dir()).zones)
        codes = [
            client.post("/api/v1/emergencies", json={"id_zona": z}).status_code for z in zones[:11]
        ]
        assert codes == [201] * 10 + [429]


def test_emergencies_expire() -> None:
    store = RecordStore(":memory:")
    store.add_emergency("ZI-01", "anonimo")
    assert len(store.emergencies()) == 1
    store.query("UPDATE emergencias SET creado = '2026-01-01 00:00'")
    assert store.emergencies() == []


def test_family_alerts_only_its_zone_and_volunteers() -> None:
    with _make_client() as client:
        access = client.post("/api/v1/families", json={"id_inmueble": "483"}, headers=STAFF).json()
        family = {"X-GeoWarn-Key": f"{access['id_inmueble']}:{access['clave']}"}
        sent = client.post("/api/v1/emergencies", json={"id_zona": "ZI-04"}, headers=family)
        assert sent.json()["id_zona"] == "ZD-01"
        assert client.put("/api/v1/family/volunteer", json={"activo": True}).status_code == 401
        client.put("/api/v1/family/volunteer", json={"activo": True}, headers=family)
        assert client.get("/api/v1/family/home", headers=family).json()["voluntario"] is True

        def zone(who: dict[str, str]) -> dict[str, object]:
            board = client.get("/api/v1/community", headers=who).json()
            return next(z for z in board if z["id_zona"] == "ZD-01")

        assert zone(STAFF)["casas_voluntarias"] == ["INM-00483"]
        assert zone(FIELD)["voluntarios"] == 1
        assert zone(FIELD)["casas_voluntarias"] == []
        client.put("/api/v1/family/volunteer", json={"activo": False}, headers=family)
        assert zone(STAFF)["voluntarios"] == 0
