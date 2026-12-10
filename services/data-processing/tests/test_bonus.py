"""Costeo, alerta por lluvia y construcciones nuevas."""

from __future__ import annotations

import csv
import json
from pathlib import Path

import pytest

from tests.test_api import STAFF, _make_client


def test_costs_add_up_and_compare_with_relocation() -> None:
    with _make_client() as client:
        plan = client.get("/api/v1/prevention-plan").json()
    total = plan["costos"]
    for key in ("plan", "canalizacion", "casas_a_intervenir", "reubicar_todo"):
        assert total[key] == sum(z["costos"][key] for z in plan["zonas"])
    assert total["casas_a_intervenir"] == 34 + 559
    assert total["reubicar_todo"] == (34 + 559) * 135_000_000
    assert 0 < total["plan"] < total["reubicar_todo"]


def test_zone_cost_by_hazard() -> None:
    with _make_client() as client:
        zones = {z["id_zona"]: z for z in client.get("/api/v1/prevention-plan").json()["zonas"]}
    count = {m: v["inmuebles"] for m, v in zones["ZD-01"]["medidas"].items()}
    expected = (
        count["reubicar"] * 135_000_000
        + count["mitigar"] * (28_000_000 + 10 * 3_200_000 + 10 * 650_000)
        + count["vigilar"] * 350_000
    )
    assert zones["ZD-01"]["costos"]["plan"] == expected
    assert zones["ZD-01"]["costos"]["canalizacion"] == 0
    assert zones["ZI-01"]["costos"]["canalizacion"] == pytest.approx(2113 * 18_000_000, rel=0.01)


def test_rain_alert_lists_only_zones_over_their_threshold() -> None:
    with _make_client() as client:
        stations = client.get("/api/v1/early-warning/rainfall").json()["stations"]
    alerts = [a for s in stations for a in s["zonas_en_alerta"]]
    assert {a["id_zona"] for a in alerts} == {
        "ZI-01", "ZI-02", "ZI-03", "ZI-04", "ZI-05", "ZI-06", "ZI-07", "ZD-01", "ZD-03", "ZD-04",
    }
    assert len(alerts) == 10
    assert all(a["lluvia_mm"] >= a["umbral_mm_h"] for a in alerts)


def test_new_constructions_are_marked() -> None:
    with _make_client() as client:
        body = client.get("/api/v1/prevention-plan/properties", headers=STAFF).json()
    new = [f for f in body["features"] if f["properties"]["construccion"] == "nueva"]
    assert len(new) == 41
    assert sum(f["properties"]["sin_visita_tecnica"] for f in new) == 30


def test_published_files_match_the_plan() -> None:
    """El archivo del jurado, el respaldo de la app y la API dan los mismos números."""
    repo = Path(__file__).resolve().parents[3]
    with _make_client() as client:
        plan = client.get("/api/v1/prevention-plan").json()
    backup = json.loads((repo / "frontend/public/data/respaldo.json").read_text(encoding="utf-8"))
    assert backup["plan"] == plan
    with (repo / "entregables/plan_prevencion.csv").open(encoding="utf-8-sig", newline="") as fh:
        *zones, total = csv.DictReader(fh)
    assert len(zones) == 14 and total["id_zona"] == "TOTAL"
    for key in ("criticos_antes", "criticos_despues", "inmuebles_que_bajan", "personas_que_bajan"):
        assert int(total[key]) == plan["meta"][key] == sum(int(z[key]) for z in zones)
    assert int(total["costo_plan_cop"]) == plan["costos"]["plan"]
    doc = (repo / "docs/modelo-y-plan.md").read_text(encoding="utf-8")
    assert "**313 inmuebles, 1.623 personas** | $30.624 millones" in doc
