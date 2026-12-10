"""FastAPI application for the GeoWarn Data Processing microservice (port 8001)."""

from __future__ import annotations

import hmac
import logging
from contextlib import asynccontextmanager
from dataclasses import dataclass
from typing import Any

import httpx
from fastapi import Cookie, Depends, FastAPI, Header, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware

from app import __version__
from app.cleaning import CleanedDataset, run_cleaning_pipeline
from app.config import Settings, get_settings
from app.family import check_family_key
from app.predictive_model import build_predictive_catastrophe_report
from app.prevention_plan import (
    Rol,
    build_prevention_plan,
    build_property_geojson,
    build_property_plan,
    build_public_property,
)
from app.records import RecordStore
from app.records_api import build_records_router
from app.risk_analysis import (
    build_rainfall_summary,
    build_risk_points_geojson,
    build_risk_summary,
    enrich_properties_with_risk,
    filter_enriched_properties,
)
from app.schemas import (
    DataQualityAuditResponse,
    HealthResponse,
    RainfallEarlyWarningResponse,
    RiskPointsGeoJsonResponse,
    RiskSummaryResponse,
)
from app.spark_session import SparkSessionManager, is_java_available, is_pyspark_installed

logger = logging.getLogger(__name__)


@dataclass
class PipelineState:
    """Cached pipeline outputs computed once at startup (or lazily on first request)."""

    dataset: CleanedDataset | None = None
    enriched_properties: list[dict[str, Any]] | None = None
    property_plan: list[dict[str, Any]] | None = None
    prevention_plan: dict[str, Any] | None = None
    risk_summary: RiskSummaryResponse | None = None
    rainfall_summary: RainfallEarlyWarningResponse | None = None
    load_error: str | None = None


def create_app(settings: Settings | None = None) -> FastAPI:
    """Application factory enabling clean test isolation and configuration injection."""
    cfg = settings or get_settings()
    spark_manager = SparkSessionManager(cfg)
    state = PipelineState()
    store = RecordStore(cfg.db_path)

    def _load_pipeline() -> None:
        if state.dataset is not None:
            return
        try:
            spark = spark_manager.get_session()
            dataset = run_cleaning_pipeline(cfg.samples_dir, spark=spark)
            enriched = enrich_properties_with_risk(dataset)
            property_plan = build_property_plan(dataset, enriched)
            state.property_plan = property_plan
            state.prevention_plan = build_prevention_plan(dataset, property_plan)
            state.dataset = dataset
            state.enriched_properties = enriched
            state.risk_summary = build_risk_summary(dataset, enriched)
            state.rainfall_summary = build_rainfall_summary(dataset)
            state.load_error = None
        except Exception as exc:
            state.load_error = str(exc)
            logger.exception("Failed to execute GeoWarn ETL pipeline: %s", exc)

    def _require_loaded() -> PipelineState:
        if state.dataset is None:
            _load_pipeline()
        if state.dataset is None or state.enriched_properties is None:
            raise HTTPException(
                status_code=503,
                detail=(
                    f"Dataset not available at '{cfg.samples_dir}': "
                    f"{state.load_error or 'unknown error'}"
                ),
            )
        return state

    def _role_from_cookie(access_token: str | None) -> Rol | None:
        if not access_token or not cfg.auth_service_url:
            return None
        try:
            response = httpx.get(
                f"{cfg.auth_service_url}/api/v1/auth/me",
                cookies={"geowarn_access_token": access_token},
                timeout=2.0,
            )
            if response.status_code != 200:
                return None
            raw_role = response.json().get("user", {}).get("role")
            normalized = "equipo" if raw_role == "funcionario" else raw_role
            if normalized in {"equipo", "campo"}:
                return normalized  # type: ignore[return-value]
        except Exception:
            logger.warning("Could not verify access cookie against %s", cfg.auth_service_url)
        return None

    def _identify(
        key: str | None,
        access_token: str | None = None,
    ) -> tuple[Rol, str | None] | None:
        """Quién es: su rol y, si es una familia, su casa."""
        cookie_role = _role_from_cookie(access_token)
        if cookie_role is not None:
            return cookie_role, None
        if not key:
            return None
        for role, expected in cfg.access_keys.items():
            if hmac.compare_digest(key.encode(), expected.encode()):
                return role, None  # type: ignore[return-value]
        if ":" in key:
            house = check_family_key(store.family_secret(), key)
            plan = _require_loaded().property_plan or []
            if house and any(p["id_inmueble"] == house for p in plan):
                return "familia", house
        return None

    def _require_identity(
        x_geowarn_key: str | None = Header(default=None),
        geowarn_access_token: str | None = Cookie(default=None),
    ) -> tuple[Rol, str | None]:
        identity = _identify(x_geowarn_key, geowarn_access_token)
        if identity is None:
            raise HTTPException(status_code=401, detail="Se necesita una sesión o clave válida.")
        return identity

    def _require_crew(identity: tuple[Rol, str | None] = Depends(_require_identity)) -> Rol:
        if identity[0] not in {"equipo", "campo"}:
            raise HTTPException(status_code=403, detail="Solo para el equipo y campo.")
        return identity[0]

    def _require_staff(role: Rol = Depends(_require_crew)) -> Rol:
        if role != "equipo":
            raise HTTPException(status_code=403, detail="Solo para el equipo responsable.")
        return role

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        _load_pipeline()
        try:
            yield
        finally:
            spark_manager.stop()
            store.close()

    app = FastAPI(
        title="GeoWarn Data Processing API",
        description=(
            "Microservicio Python + PySpark para limpieza de datos, auditoría de calidad, "
            "análisis explicable de riesgo socioeconómico y alerta temprana por lluvias."
        ),
        version=__version__,
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(cfg.cors_origins) or ["*"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.get("/health", response_model=HealthResponse, tags=["system"])
    def health() -> HealthResponse:
        if state.dataset is None and state.load_error is None:
            _load_pipeline()

        loaded = state.dataset is not None
        active_engine = state.dataset.engine if state.dataset is not None else "python-fallback"
        records = (
            {
                "inmuebles_cleaned": len(state.dataset.inmuebles),
                "hogares": len(state.dataset.hogares),
                "eventos_historicos": len(state.dataset.eventos_historicos),
                "estaciones_lluvia": len(state.dataset.estaciones_lluvia),
                "lluvia_horaria": len(state.dataset.lluvia_horaria),
                "zonas_amenaza": len(state.dataset.zonas_amenaza),
            }
            if state.dataset is not None
            else {}
        )
        return HealthResponse(
            status="ok" if loaded else "degraded",
            service=cfg.app_name,
            version=__version__,
            port=cfg.port,
            engine=active_engine,
            engine_requested=cfg.engine_mode,
            engine_active=active_engine,
            pyspark_installed=is_pyspark_installed(),
            java_available=is_java_available(),
            samples_dir=str(cfg.samples_dir),
            dataset_dir=str(cfg.samples_dir),
            dataset_available=loaded,
            records_loaded=records,
        )

    @app.get(
        "/api/v1/audit/data-quality",
        response_model=DataQualityAuditResponse,
        tags=["audit"],
        dependencies=[Depends(_require_staff)],
    )
    def get_data_quality_audit() -> DataQualityAuditResponse:
        loaded = _require_loaded()
        assert loaded.dataset is not None
        return loaded.dataset.quality_report

    @app.get(
        "/api/v1/audit/risk-summary",
        response_model=RiskSummaryResponse,
        tags=["audit"],
    )
    def get_risk_summary(
        tipo_amenaza: str | None = Query(default=None),
        nivel_riesgo: str | None = Query(default=None),
        id_zona: str | None = Query(default=None),
        barrio: str | None = Query(default=None),
        x_geowarn_key: str | None = Header(default=None),
        geowarn_access_token: str | None = Cookie(default=None),
    ) -> RiskSummaryResponse:
        loaded = _require_loaded()
        assert loaded.dataset is not None and loaded.enriched_properties is not None
        if not any((tipo_amenaza, nivel_riesgo, id_zona, barrio)):
            assert loaded.risk_summary is not None
            return loaded.risk_summary
        # Combinar filtros puede aislar una sola vivienda, así que exige sesión o clave del equipo.
        if _identify(x_geowarn_key, geowarn_access_token) != ("equipo", None):
            raise HTTPException(status_code=401, detail="Filtrar requiere la clave del equipo.")
        filtered = filter_enriched_properties(
            loaded.enriched_properties,
            tipo_amenaza=tipo_amenaza,
            nivel_riesgo=nivel_riesgo,
            id_zona=id_zona,
            barrio=barrio,
        )
        return build_risk_summary(loaded.dataset, filtered)

    @app.get(
        "/api/v1/geojson/risk-points",
        response_model=RiskPointsGeoJsonResponse,
        tags=["geojson"],
        dependencies=[Depends(_require_staff)],
    )
    def get_risk_points_geojson(
        tipo_amenaza: str | None = Query(
            default=None,
            description="Filtrar por tipo de amenaza: inundacion | deslizamiento | incendio_forestal",
        ),
        nivel_riesgo: str | None = Query(
            default=None,
            description="Filtrar por nivel de riesgo: critico | alto | medio | bajo",
        ),
        id_zona: str | None = Query(
            default=None,
            description="Filtrar por identificador de zona (ej. ZI-01, ZD-02, ZF-01)",
        ),
        barrio: str | None = Query(
            default=None,
            description="Filtrar por nombre normalizado de barrio (ej. Villa del Sol)",
        ),
        min_risk_score: float | None = Query(
            default=None,
            ge=0.0,
            le=100.0,
            description="Puntaje mínimo de riesgo (acepta escala 0-1 o 0-100)",
        ),
        solo_construcciones_2026: bool = Query(
            default=False,
            description="Si es true, retorna únicamente construcciones nuevas de 2026",
        ),
        limit: int | None = Query(
            default=None,
            ge=1,
            le=5000,
            description="Máximo de puntos a retornar (ordenados de mayor a menor riesgo)",
        ),
    ) -> RiskPointsGeoJsonResponse:
        loaded = _require_loaded()
        assert loaded.dataset is not None and loaded.enriched_properties is not None
        return build_risk_points_geojson(
            loaded.dataset,
            loaded.enriched_properties,
            tipo_amenaza=tipo_amenaza,
            nivel_riesgo=nivel_riesgo,
            id_zona=id_zona,
            barrio=barrio,
            min_risk_score=min_risk_score,
            solo_construcciones_2026=solo_construcciones_2026,
            limit=limit,
        )

    @app.get(
        "/api/v1/early-warning/rainfall",
        response_model=RainfallEarlyWarningResponse,
        tags=["early-warning"],
    )
    def get_rainfall_early_warning() -> RainfallEarlyWarningResponse:
        loaded = _require_loaded()
        assert loaded.rainfall_summary is not None
        return loaded.rainfall_summary

    @app.get("/api/v1/session", tags=["system"])
    def get_session(
        identity: tuple[Rol, str | None] = Depends(_require_identity),
    ) -> dict[str, str | None]:
        return {"rol": identity[0], "id_inmueble": identity[1]}

    @app.get("/api/v1/prevention-plan", tags=["prevention-plan"])
    def get_prevention_plan() -> dict[str, Any]:
        loaded = _require_loaded()
        assert loaded.prevention_plan is not None
        return loaded.prevention_plan

    @app.get("/api/v1/prevention-plan/properties", tags=["prevention-plan"])
    def get_prevention_plan_properties(role: Rol = Depends(_require_crew)) -> dict[str, Any]:
        loaded = _require_loaded()
        assert loaded.property_plan is not None
        return build_property_geojson(loaded.property_plan, role)

    @app.get("/api/v1/public/property/{property_id}", tags=["public"])
    def get_public_property(property_id: str) -> dict[str, Any]:
        loaded = _require_loaded()
        assert loaded.dataset is not None and loaded.property_plan is not None
        found = build_public_property(loaded.dataset, loaded.property_plan, property_id)
        if found is None:
            raise HTTPException(status_code=404, detail="No encontramos ese inmueble.")
        return found

    app.include_router(build_records_router(store, _require_loaded, _identify))

    @app.get(
        "/api/v1/historical-events",
        tags=["audit"],
        dependencies=[Depends(_require_staff)],
    )
    def get_historical_events(
        id_zona: str | None = Query(default=None),
        tipo_evento: str | None = Query(default=None),
        limit: int = Query(default=140, ge=1, le=500),
    ) -> dict[str, Any]:
        """Historial de emergencias y catástrofes (2015-2026) solo para funcionarios."""
        loaded = _require_loaded()
        assert loaded.dataset is not None
        events = loaded.dataset.eventos_historicos
        if id_zona:
            wanted_zone = id_zona.strip().upper()
            events = [e for e in events if str(e.get("id_zona", "")).upper() == wanted_zone]
        if tipo_evento:
            wanted_type = tipo_evento.strip().lower()
            events = [e for e in events if wanted_type in str(e.get("tipo_evento", "")).lower()]
        ordered = sorted(events, key=lambda e: str(e.get("fecha", "")), reverse=True)
        return {
            "total": len(ordered),
            "events": ordered[:limit],
        }

    @app.get(
        "/api/v1/predictive/catastrophes",
        tags=["predictive"],
        dependencies=[Depends(_require_staff)],
    )
    def get_predictive_catastrophes() -> dict[str, Any]:
        """Modelo predictivo por zona (promedio/desviación de días + reportes locales) para gestión."""
        loaded = _require_loaded()
        assert loaded.dataset is not None and loaded.prevention_plan is not None
        return build_predictive_catastrophe_report(
            dataset=loaded.dataset,
            prevention_plan=loaded.prevention_plan,
            samples_dir=cfg.samples_dir,
            reports=store.reports(),
            property_plan=loaded.property_plan,
        )
    return app


app = create_app()
