"""Rutas de visitas, registros, familias, reportes y avisos."""

from __future__ import annotations

import time
from collections import defaultdict, deque
from collections.abc import Callable
from datetime import datetime
from pathlib import Path
from typing import Any, Literal

from fastapi import APIRouter, Cookie, Depends, Header, HTTPException, Request
from pydantic import BaseModel, Field, field_validator

from app.family import (
    added_property,
    build_records,
    family_home,
    family_key,
    property_history,
    zone_history,
)
from app.prevention_plan import Rol, needs_visit, normalize_property_id
from app.records import FORMATO, RecordStore, ahora

REPORTES_POR_CONEXION = 5
VENTANA_SEGUNDOS = 600
REPORTES_PENDIENTES_MAX = 200
# Área metropolitana de Barranquilla: lo de afuera no puede ser del territorio del reto
LATITUDES = (10.7, 11.2)
LONGITUDES = (-75.05, -74.6)

Identidad = tuple[Rol, str | None]


class VisitIn(BaseModel):
    tipo: Literal["inmueble", "zona"]
    objetivo: str = Field(max_length=20)
    estado: Literal["agendada", "hecha", "cancelada"]
    fecha: str
    resultado: Literal["", "Visitada", "No había nadie", "Hay que volver"] = ""
    nota: str = Field(default="", max_length=300)

    @field_validator("fecha")
    @classmethod
    def _valid_date(cls, value: str) -> str:
        return datetime.strptime(value, FORMATO).strftime(FORMATO)


class ReportIn(BaseModel):
    tipo: Literal["inmueble", "zona"]
    latitud: float = Field(ge=LATITUDES[0], le=LATITUDES[1])
    longitud: float = Field(ge=LONGITUDES[0], le=LONGITUDES[1])
    descripcion: str = Field(min_length=10, max_length=300)

    @field_validator("descripcion", mode="before")
    @classmethod
    def _trim(cls, value: Any) -> Any:
        return value.strip() if isinstance(value, str) else value


class ReportDecision(BaseModel):
    estado: Literal["aprobado", "descartado"]


class AlertIn(BaseModel):
    mensaje: str = Field(default="", max_length=300)


def build_records_router(
    store: RecordStore,
    require_loaded: Callable[[], Any],
    identify: Callable[[str | None, str | None], Identidad | None],
    samples_dir: Path,
) -> APIRouter:
    router = APIRouter(prefix="/api/v1")
    recent_reports: dict[str, deque[float]] = defaultdict(deque)

    def who(
        x_geowarn_key: str | None = Header(default=None),
        geowarn_access_token: str | None = Cookie(default=None),
    ) -> Identidad | None:
        return identify(x_geowarn_key, geowarn_access_token)

    def only(*roles: Rol) -> Callable[..., Identidad]:
        def check(identity: Identidad | None = Depends(who)) -> Identidad:
            if identity is None:
                raise HTTPException(401, "Se necesita una clave de acceso válida.")
            if identity[0] not in roles:
                raise HTTPException(403, "Tu usuario no puede hacer esto.")
            return identity

        return check

    crew = only("equipo", "campo")
    team = only("equipo")
    family = only("familia")

    # ---- Visitas ----
    @router.get("/visits", tags=["visits"], dependencies=[Depends(crew)])
    def get_visits() -> list[dict[str, Any]]:
        return store.visits()

    @router.put("/visits/{visit_id}", tags=["visits"])
    def put_visit(
        visit_id: str, visit: VisitIn, identity: Identidad = Depends(crew)
    ) -> dict[str, Any]:
        if not (8 <= len(visit_id) <= 64):
            raise HTTPException(422, "Identificador no válido.")
        loaded = require_loaded()
        known = (
            loaded.dataset.zonas_amenaza
            if visit.tipo == "zona"
            else {p["id_inmueble"] for p in loaded.property_plan + store.added_houses()}
        )
        if visit.objetivo not in known:
            raise HTTPException(422, "Esa casa o zona no existe.")
        if visit.fecha < "2015":
            raise HTTPException(422, "La fecha es demasiado antigua.")
        if visit.estado == "hecha" and visit.fecha[:10] > ahora()[:10]:
            raise HTTPException(422, "Una visita hecha no puede tener fecha futura.")
        return store.save_visit({"id": visit_id, **visit.model_dump()}, identity[0])

    # ---- Histórico ----
    @router.get("/records", tags=["records"])
    def get_records(identity: Identidad = Depends(crew)) -> list[dict[str, Any]]:
        loaded = require_loaded()
        visits, reports = store.visits(), store.reports()
        visible = None
        if identity[0] == "campo":
            # Campo solo conoce las casas que debe visitar y lo que el equipo ya aprobó
            visible = {p["id_inmueble"] for p in loaded.property_plan if needs_visit(p)}
            reports = [r for r in reports if r["estado"] == "aprobado"]
        reports = [r for r in reports if r["estado"] != "descartado"]
        return build_records(loaded.dataset, loaded.property_plan, visible, visits, reports)

    @router.get("/history/zone/{zone_id}", tags=["records"])
    def get_zone_history(zone_id: str) -> dict[str, Any]:
        loaded = require_loaded()
        found = zone_history(loaded.dataset, loaded.prevention_plan, zone_id)
        if found is None:
            raise HTTPException(404, "No encontramos esa zona.")
        return found

    @router.get(
        "/history/property/{property_id}",
        tags=["records"],
        dependencies=[Depends(only("familia", "equipo"))],
    )
    def get_property_history(property_id: str) -> dict[str, Any]:
        loaded = require_loaded()
        found = property_history(
            loaded.dataset, loaded.prevention_plan, loaded.property_plan, property_id
        )
        if found is None:
            raise HTTPException(404, "No encontramos esa casa.")
        return found

    # ---- Familia ----
    @router.get("/family/home", tags=["family"])
    def get_family_home(identity: Identidad = Depends(family)) -> dict[str, Any]:
        loaded = require_loaded()
        house = str(identity[1])
        added = next((h for h in store.added_houses() if h["id_inmueble"] == house), None)
        houses = loaded.property_plan
        if added:
            houses = [added_property(loaded.dataset, loaded.prevention_plan, added)]
        found = family_home(
            loaded.dataset, loaded.prevention_plan, houses, house,
            store.visits(), store.visit_changes(), store.alerts(house),
        )
        if found is None:
            raise HTTPException(404, "No encontramos tu casa.")
        found["casa"]["por_evaluar"] = added is not None
        found["voluntario"] = house in store.volunteers()
        return found

    @router.get("/family/key/{property_id}", tags=["family"], dependencies=[Depends(team)])
    def get_family_key(property_id: str) -> dict[str, str]:
        wanted = normalize_property_id(property_id)
        known = require_loaded().property_plan + store.added_houses()
        if not any(p["id_inmueble"] == wanted for p in known):
            raise HTTPException(404, "No encontramos esa casa.")
        return {"id_inmueble": wanted, "clave": family_key(store.family_secret(), wanted)}

    @router.post("/family/alert", tags=["family"], status_code=201)
    def post_alert(alert: AlertIn, identity: Identidad = Depends(family)) -> dict[str, bool]:
        store.add_alert(str(identity[1]), alert.mensaje.strip())
        return {"recibido": True}

    @router.get("/alerts", tags=["alerts"], dependencies=[Depends(crew)])
    def get_alerts() -> list[dict[str, Any]]:
        loaded = require_loaded()
        barrios = {p["id_inmueble"]: p["barrio"] for p in loaded.property_plan + store.added_houses()}
        return [{**a, "barrio": barrios.get(a["id_inmueble"], "")} for a in store.alerts()]

    @router.post("/alerts/{alert_id}/resolve", tags=["alerts"], dependencies=[Depends(crew)])
    def resolve_alert(alert_id: str) -> dict[str, bool]:
        if not store.resolve_alert(alert_id):
            raise HTTPException(404, "No encontramos ese aviso.")
        return {"atendido": True}

    # ---- Reportes ----
    @router.post("/reports", tags=["reports"], status_code=201)
    def post_report(
        report: ReportIn, request: Request, identity: Identidad | None = Depends(who)
    ) -> dict[str, bool]:
        # La dirección solo se usa en memoria para frenar abusos; no se guarda con el reporte
        times = recent_reports[request.client.host if request.client else ""]
        now = time.monotonic()
        while times and now - times[0] > VENTANA_SEGUNDOS:
            times.popleft()
        if len(times) >= REPORTES_POR_CONEXION:
            raise HTTPException(429, "Ya enviaste varios reportes. Espera unos minutos.")
        if sum(r["estado"] == "pendiente" for r in store.reports()) >= REPORTES_PENDIENTES_MAX:
            raise HTTPException(503, "Hay muchos reportes por revisar. Inténtalo más tarde.")
        times.append(now)
        store.add_report(
            report.model_dump(), "familia" if identity and identity[0] == "familia" else "anonimo"
        )
        return {"recibido": True}

    @router.get("/reports", tags=["reports"])
    def get_reports(identity: Identidad = Depends(crew)) -> list[dict[str, Any]]:
        allowed = {"aprobado", "pendiente"} if identity[0] == "equipo" else {"aprobado"}
        return [r for r in store.reports() if r["estado"] in allowed]

    @router.post("/reports/{report_id}/resolve", tags=["reports"], dependencies=[Depends(team)])
    def resolve_report(report_id: str, decision: ReportDecision) -> dict[str, str]:
        if not store.resolve_report(report_id, decision.estado):
            raise HTTPException(404, "No encontramos ese reporte.")
        return {"estado": decision.estado}

    from app.community_api import build_community_router  # usa modelos de este módulo

    community = build_community_router(store, require_loaded, only, who, samples_dir)
    whole = APIRouter()
    whole.include_router(router)
    whole.include_router(community)
    return whole
