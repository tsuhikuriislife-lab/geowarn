"""Rutas del plan comunitario y de las familias que agrega el equipo."""

from __future__ import annotations

from collections.abc import Callable
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator

from app.community import Hazards, parse_code, sentinel_groups, zone_plan
from app.family import family_key
from app.predictive_model import (
    build_predictive_catastrophe_report,
    load_zone_polygons,
    match_zone,
    zone_centroids,
)
from app.prevention_plan import normalize_property_id
from app.records import RecordStore
from app.records_api import LATITUDES, LONGITUDES, Identidad


class CodeIn(BaseModel):
    codigo: str = Field(max_length=40)
    simulacro: bool = True


class NewHouse(BaseModel):
    barrio: str = Field(min_length=3, max_length=60)
    latitud: float = Field(ge=LATITUDES[0], le=LATITUDES[1])
    longitud: float = Field(ge=LONGITUDES[0], le=LONGITUDES[1])

    @field_validator("barrio", mode="before")
    @classmethod
    def _trim(cls, value: Any) -> Any:
        return value.strip() if isinstance(value, str) else value


class FamilyIn(BaseModel):
    """Una casa que ya está en los datos, o una nueva."""

    id_inmueble: str | None = Field(default=None, max_length=20)
    nueva: NewHouse | None = None


def build_community_router(
    store: RecordStore,
    require_loaded: Callable[[], Any],
    only: Callable[..., Callable[..., Identidad]],
    samples_dir: Path,
) -> APIRouter:
    router = APIRouter(prefix="/api/v1")
    crew, team = only("equipo", "campo"), only("equipo")
    plans: dict[str, dict[str, Any]] = {}

    def zone_plans() -> dict[str, dict[str, Any]]:
        if not plans:
            hazards = Hazards(samples_dir)
            zones = require_loaded().dataset.zonas_amenaza
            plans.update({z: zone_plan(hazards, z, zones[z]) for z in hazards.zones if z in zones})
        return plans

    @router.get("/community/zones/{zone_id}", tags=["community"])
    def get_zone(zone_id: str) -> dict[str, Any]:
        """Público: solo indica cómo actuar, sin mencionar casas."""
        found = zone_plans().get(zone_id)
        if found is None:
            raise HTTPException(404, "No encontramos esa zona.")
        return found

    @router.get("/community", tags=["community"])
    def get_community(identity: Identidad = Depends(crew)) -> list[dict[str, Any]]:
        loaded = require_loaded()
        report = build_predictive_catastrophe_report(
            loaded.dataset, loaded.prevention_plan, property_plan=loaded.property_plan
        )
        states = store.zone_states()
        out = []
        for zone in report["zonas"]:
            zone_id = zone["id_zona"]
            groups = sentinel_groups(loaded.property_plan, zone_id)
            if identity[0] == "campo":
                # Campo solo conoce las casas que debe visitar: aquí basta con cuántos grupos hay
                groups = [{"casas": g["casas"], "principal": None, "suplente": None} for g in groups]
            out.append(
                {
                    **zone_plans()[zone_id],
                    "orden": zone["orden_predictivo"],
                    "nivel_zona": zone["nivel_zona"],
                    "probabilidad_pct": zone["probabilidad_pct"],
                    "personas_expuestas": zone["personas_expuestas"],
                    "grupos": groups,
                    "estado": states.get(zone_id),
                }
            )
        return out

    @router.post("/community/codes", tags=["community"], status_code=201)
    def post_code(code: CodeIn, identity: Identidad = Depends(crew)) -> dict[str, Any]:
        parsed = parse_code(code.codigo, set(zone_plans()))
        if parsed is None:
            raise HTTPException(
                422, "Código no válido. Ejemplo: GW ZI-04 ROJO OK (o AMARILLO, o BLOQUEADA)."
            )
        return store.set_zone_state(parsed, code.simulacro, identity[0])

    @router.post(
        "/community/zones/{zone_id}/close", tags=["community"], dependencies=[Depends(crew)]
    )
    def close_zone(zone_id: str) -> dict[str, bool]:
        store.clear_zone_state(zone_id)
        return {"cerrada": True}

    # ---- Familias ----
    @router.get("/families", tags=["family"], dependencies=[Depends(crew)])
    def get_families() -> list[dict[str, Any]]:
        return store.added_houses()

    @router.post("/families", tags=["family"], status_code=201, dependencies=[Depends(team)])
    def post_family(family: FamilyIn) -> dict[str, str]:
        loaded = require_loaded()
        if family.nueva is not None:
            zone_id = match_zone(
                family.nueva.model_dump(),
                load_zone_polygons(samples_dir),
                zone_centroids(loaded.dataset.inmuebles),
            )
            if zone_id is None:
                raise HTTPException(422, "Ese punto está lejos de todas las zonas de amenaza.")
            highest = max(int(p["id_inmueble"][4:]) for p in loaded.property_plan)
            house = store.add_house(highest, zone_id, family.nueva.model_dump())
        else:
            house = normalize_property_id(family.id_inmueble or "")
            known = [p["id_inmueble"] for p in loaded.property_plan] + [
                h["id_inmueble"] for h in store.added_houses()
            ]
            if house not in known:
                raise HTTPException(404, f"No encontramos la casa {house}.")
        return {"id_inmueble": house, "clave": family_key(store.family_secret(), house)}

    return router
