"""Rutas del plan comunitario y de las familias que agrega el equipo."""

from __future__ import annotations

import time
from collections import defaultdict, deque
from collections.abc import Callable
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request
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
from app.records_api import LATITUDES, LONGITUDES, VENTANA_SEGUNDOS, Identidad

# Detrás de Docker todos comparten dirección: el límite deja margen para la demostración
EMERGENCIAS_POR_CONEXION = 10


class CodeIn(BaseModel):
    codigo: str = Field(max_length=40)
    simulacro: bool = True


class EmergencyIn(BaseModel):
    id_zona: str = Field(default="", max_length=10)


class VolunteerIn(BaseModel):
    activo: bool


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
    who: Callable[..., Identidad | None],
    samples_dir: Path,
) -> APIRouter:
    router = APIRouter(prefix="/api/v1")
    crew, team = only("equipo", "campo"), only("equipo")
    plans: dict[str, dict[str, Any]] = {}
    recent: dict[str, deque[float]] = defaultdict(deque)

    def house_zones() -> dict[str, str]:
        houses = require_loaded().property_plan + store.added_houses()
        return {h["id_inmueble"]: h["id_zona"] for h in houses}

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
        located = house_zones()
        volunteers = sorted(store.volunteers())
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
                    "voluntarios": sum(located.get(v) == zone_id for v in volunteers),
                    "casas_voluntarias": [v for v in volunteers if located.get(v) == zone_id]
                    if identity[0] == "equipo"
                    else [],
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

    # ---- Emergencias ----
    @router.get("/emergencies", tags=["emergencies"])
    def get_emergencies() -> list[dict[str, Any]]:
        """Público: zonas con una alerta sin confirmar. Los SMS son simulados."""
        households = require_loaded().dataset.hogares
        located = house_zones()
        return [
            {
                "id_zona": e["id_zona"],
                "nombre_zona": zone_plans()[e["id_zona"]]["nombre_zona"],
                "creado": e["creado"],
                "hogares_sms": sum(
                    bool(h["acepta_notificaciones"])
                    and located.get(h["id_inmueble"]) == e["id_zona"]
                    for h in households
                ),
            }
            for e in store.emergencies()
        ]

    @router.post("/emergencies", tags=["emergencies"], status_code=201)
    def post_emergency(
        body: EmergencyIn, request: Request, identity: Identidad | None = Depends(who)
    ) -> dict[str, str]:
        zone_id = body.id_zona
        if identity and identity[0] == "familia":
            zone_id = house_zones().get(str(identity[1]), "")  # solo puede alertar su zona
        if zone_id not in zone_plans():
            raise HTTPException(404, "No encontramos esa zona.")
        if all(e["id_zona"] != zone_id for e in store.emergencies()):
            times = recent[request.client.host if request.client else ""]
            now = time.monotonic()
            while times and now - times[0] > VENTANA_SEGUNDOS:
                times.popleft()
            if len(times) >= EMERGENCIAS_POR_CONEXION:
                raise HTTPException(429, "Ya enviaste varias alertas. Si hay peligro, llama al 123.")
            times.append(now)
            store.add_emergency(zone_id, identity[0] if identity else "anonimo")
        return {"id_zona": zone_id}

    @router.post(
        "/emergencies/{zone_id}/close", tags=["emergencies"], dependencies=[Depends(crew)]
    )
    def close_emergency(zone_id: str) -> dict[str, bool]:
        store.close_emergency(zone_id)
        return {"cerrada": True}

    @router.put("/family/volunteer", tags=["family"])
    def put_volunteer(
        body: VolunteerIn, identity: Identidad = Depends(only("familia"))
    ) -> dict[str, bool]:
        store.set_volunteer(str(identity[1]), body.activo)
        return {"voluntario": body.activo}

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
