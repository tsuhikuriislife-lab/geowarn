"""Pruebas de permisos y del recorrido entre campo, equipo, familia y público."""

from __future__ import annotations

import pytest

from app.main import create_app
from app.config import Settings, resolve_samples_dir
from app.records import ahora, hoy
from fastapi.testclient import TestClient
from tests.test_api import FIELD, STAFF, _make_client

HOUSE, OTHER = "INM-00483", "INM-00001"
ZONE = "ZD-01"
REPORT = {"tipo": "inmueble", "latitud": 10.97, "longitud": -74.8, "descripcion": "Casa nueva junto al arroyo"}


def _family(client: TestClient, house: str = HOUSE) -> dict[str, str]:
    key = client.get(f"/api/v1/family/key/{house}", headers=STAFF).json()["clave"]
    return {"X-GeoWarn-Key": f"{house}:{key}"}


def _visit(client: TestClient, **changes: str) -> int:
    body = {"tipo": "inmueble", "objetivo": HOUSE, "estado": "agendada", "fecha": "2029-01-01 09:00", **changes}
    return client.put("/api/v1/visits/visita-0001", json=body, headers=FIELD).status_code


@pytest.mark.parametrize("path", [
    "/visits", "/records", "/alerts", "/reports", "/family/key/" + HOUSE, "/prevention-plan/properties",
    "/geojson/risk-points", "/audit/data-quality",
])
def test_family_and_public_cannot_see_staff_data(path: str) -> None:
    with _make_client() as client:
        assert client.get("/api/v1" + path).status_code == 401
        assert client.get("/api/v1" + path, headers=_family(client)).status_code == 403


def test_field_cannot_see_keys_nor_approve_reports() -> None:
    with _make_client() as client:
        assert client.get(f"/api/v1/family/key/{HOUSE}", headers=FIELD).status_code == 403
        client.post("/api/v1/reports", json=REPORT)
        report = client.get("/api/v1/reports", headers=STAFF).json()[0]
        path = f"/api/v1/reports/{report['id']}/resolve"
        assert client.post(path, json={"estado": "aprobado"}, headers=FIELD).status_code == 403
        assert client.get("/api/v1/reports", headers=FIELD).json() == []
        assert client.post(path, json={"estado": "aprobado"}, headers=STAFF).status_code == 200
        assert len(client.get("/api/v1/reports", headers=FIELD).json()) == 1


def test_family_key_only_opens_its_own_house() -> None:
    with _make_client() as client:
        key = _family(client)["X-GeoWarn-Key"].split(":")[1]
        assert client.get("/api/v1/session", headers={"X-GeoWarn-Key": f"{OTHER}:{key}"}).status_code == 401
        assert client.get("/api/v1/session", headers={"X-GeoWarn-Key": f"{HOUSE}:"}).status_code == 401
        relaxed = {"X-GeoWarn-Key": f"483:{key.lower().replace('-', ' ')}"}
        assert client.get("/api/v1/session", headers=relaxed).json() == {"rol": "familia", "id_inmueble": HOUSE}
        assert client.get("/api/v1/family/home", headers=STAFF).status_code == 403


def test_old_role_name_still_works(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("GEOWARN_KEYS", "funcionario:vieja,campo:otra")
    settings = Settings(samples_dir=resolve_samples_dir(), engine_mode="python", db_path=":memory:")
    with TestClient(create_app(settings)) as client:
        body = client.get("/api/v1/session", headers={"X-GeoWarn-Key": "vieja"}).json()
        assert body["rol"] == "equipo"


def test_visit_goes_from_field_to_family_and_records() -> None:
    with _make_client() as client:
        family = _family(client)
        assert _visit(client, nota="nota privada") == 200
        assert client.get("/api/v1/family/home", headers=family).json()["proxima_visita"] == "2029-01-01 09:00"
        assert _visit(client, estado="hecha") == 422  # no puede estar hecha en el futuro
        assert _visit(client, estado="hecha", fecha=ahora(), resultado="Visitada", nota="nota privada") == 200
        assert len(client.get("/api/v1/visits", headers=STAFF).json()) == 1
        home = client.get("/api/v1/family/home", headers=family)
        assert home.json()["historial"][0]["detalle"] == "Visitada"
        assert home.json()["proxima_visita"] is None
        assert "nota privada" not in home.text
        assert "Visitada" not in client.get("/api/v1/family/home", headers=_family(client, OTHER)).text
        assert "nota privada" in client.get("/api/v1/records", headers=STAFF).text


def test_zone_visits_and_bad_targets() -> None:
    with _make_client() as client:
        assert _visit(client, tipo="zona", objetivo=ZONE) == 200
        assert _visit(client, objetivo="INM-99999") == 422
        assert _visit(client, fecha="mañana") == 422
        assert _visit(client, nota="x" * 301) == 422


def test_family_view_has_no_household_data() -> None:
    with _make_client() as client:
        family = _family(client)
        for path in ("/family/home", f"/history/property/{OTHER}", f"/history/zone/{ZONE}"):
            text = client.get("/api/v1" + path, headers=family).text
            for private in ("personas", "menores", "adultos", "discapacidad", "sisben", "telefono", "heridas"):
                assert private not in text
        assert client.get(f"/api/v1/history/property/{OTHER}").status_code == 401


def test_future_events_are_not_history() -> None:
    with _make_client() as client:
        records = client.get("/api/v1/records", headers=STAFF).json()
        events = [r for r in records if r["ambito"] == "zona" and r["clase"] == "evento"]
        assert events and all(r["fecha"] <= hoy() for r in events)
        assert len(events) < 140  # la muestra trae eventos con fecha por venir
        field_houses = {r["objetivo"] for r in client.get("/api/v1/records", headers=FIELD).json() if r["ambito"] == "inmueble"}
        all_houses = {r["objetivo"] for r in records if r["ambito"] == "inmueble"}
        assert field_houses < all_houses


def test_emergency_alert_reaches_crew_once() -> None:
    with _make_client() as client:
        family = _family(client)
        for text in ("Entra agua", "Sigue subiendo"):
            assert client.post("/api/v1/family/alert", json={"mensaje": text}, headers=family).status_code == 201
        alerts = client.get("/api/v1/alerts", headers=FIELD).json()
        assert [(a["id_inmueble"], a["mensaje"]) for a in alerts] == [(HOUSE, "Sigue subiendo")]
        assert client.get("/api/v1/family/home", headers=family).json()["aviso_pendiente"] is True
        client.post(f"/api/v1/alerts/{alerts[0]['id']}/resolve", headers=FIELD)
        assert client.get("/api/v1/alerts", headers=STAFF).json() == []
        assert client.get("/api/v1/family/home", headers=family).json()["aviso_pendiente"] is False
        assert client.post("/api/v1/family/alert", json={}, headers=STAFF).status_code == 403


def test_anonymous_reports_are_validated_and_limited() -> None:
    with _make_client() as client:
        for bad in ({"latitud": 4.6}, {"descripcion": "corta"}, {"descripcion": " " * 20}, {"tipo": "otro"}):
            assert client.post("/api/v1/reports", json={**REPORT, **bad}).status_code == 422
        codes = [client.post("/api/v1/reports", json=REPORT).status_code for _ in range(6)]
        assert codes == [201] * 5 + [429]


def test_records_survive_a_restart(tmp_path) -> None:
    settings = Settings(
        samples_dir=resolve_samples_dir(), engine_mode="python", db_path=str(tmp_path / "x" / "r.db"),
        access_keys={"equipo": "clave-f", "campo": "clave-c"},
    )
    with TestClient(create_app(settings)) as client:
        family = _family(client)
        assert _visit(client) == 200
    with TestClient(create_app(settings)) as client:
        assert len(client.get("/api/v1/visits", headers=STAFF).json()) == 1
        assert client.get("/api/v1/family/home", headers=family).status_code == 200


def test_family_sees_every_change_of_its_visits() -> None:
    with _make_client() as client:
        family = _family(client)

        def titles() -> list[str]:
            home = client.get("/api/v1/family/home", headers=family)
            assert "secreto" not in home.text
            return [h["titulo"] for h in home.json()["historial"] if h["titulo"].startswith("Visita ")
                    and h["titulo"] != "Visita técnica"]

        _visit(client, nota="secreto")
        _visit(client, nota="secreto")  # reenviarla no repite el cambio
        assert titles() == ["Visita agendada"]
        _visit(client, fecha="2029-02-02 10:00", nota="secreto")
        history = client.get("/api/v1/family/home", headers=family).json()["historial"]
        moved = next(h for h in history if h["titulo"] == "Visita cambiada de fecha")
        assert moved["detalle"] == "Del 01/01/2029, 09:00 al 02/02/2029, 10:00"
        _visit(client, fecha="2029-02-02 10:00", estado="cancelada")
        assert set(titles()) == {"Visita agendada", "Visita cambiada de fecha", "Visita cancelada"}
        other = client.get("/api/v1/family/home", headers=_family(client, OTHER)).text
        assert "cancelada" not in other


def test_past_visits_keep_their_date() -> None:
    with _make_client() as client:
        assert _visit(client, estado="hecha", fecha="2026-11-20 15:00", resultado="Visitada") == 200
        assert _visit(client, estado="hecha", fecha="0026-11-20 15:00") == 422
        home = client.get("/api/v1/family/home", headers=_family(client)).json()
        assert {"fecha": "2026-11-20 15:00", "titulo": "Visita hecha", "detalle": "Visitada"} in home["historial"]
