"""Configuration management for the GeoWarn data-processing microservice."""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path

SERVICE_ROOT = Path(__file__).resolve().parent.parent
REPO_ROOT = SERVICE_ROOT.parent.parent
DEFAULT_DATASET_DIRNAME = "sample_datos_reto_prevencion (1)"


def resolve_samples_dir(raw_path: str | None = None) -> Path:
    """Resolve the read-only synthetic dataset directory across Docker and local runs."""
    candidates: list[Path] = []
    if raw_path:
        p = Path(raw_path)
        candidates.append(p)
        if not p.is_absolute():
            candidates.append((Path.cwd() / p).resolve())
            candidates.append((SERVICE_ROOT / p).resolve())
            candidates.append((REPO_ROOT / p).resolve())

    candidates.extend(
        [
            Path("/data/samples"),
            REPO_ROOT / DEFAULT_DATASET_DIRNAME,
            Path.cwd() / DEFAULT_DATASET_DIRNAME,
            SERVICE_ROOT / DEFAULT_DATASET_DIRNAME,
        ]
    )

    for candidate in candidates:
        if candidate.exists() and candidate.is_dir():
            return candidate.resolve()

    # Return the primary configured or repo-relative path even if missing so callers
    # receive a clear error message indicating where the service looked.
    if raw_path:
        return Path(raw_path)
    return REPO_ROOT / DEFAULT_DATASET_DIRNAME


@dataclass(frozen=True)
class Settings:
    """Runtime settings loaded from environment variables."""

    app_name: str = field(default_factory=lambda: os.getenv("APP_NAME", "geowarn-data-processing"))
    app_env: str = field(default_factory=lambda: os.getenv("APP_ENV", "development"))
    host: str = field(default_factory=lambda: os.getenv("HOST", "0.0.0.0"))
    port: int = field(default_factory=lambda: int(os.getenv("PORT", "8001")))
    samples_dir: Path = field(default_factory=lambda: resolve_samples_dir(os.getenv("SAMPLES_DIR")))
    engine_mode: str = field(
        default_factory=lambda: os.getenv("ENGINE_MODE", "auto").strip().lower()
    )
    spark_app_name: str = field(
        default_factory=lambda: os.getenv("SPARK_APP_NAME", "GeoWarnDataProcessing")
    )
    spark_master: str = field(default_factory=lambda: os.getenv("SPARK_MASTER", "local[*]"))
    spark_driver_memory: str = field(
        default_factory=lambda: os.getenv("SPARK_DRIVER_MEMORY", "1g")
    )
    log_level: str = field(default_factory=lambda: os.getenv("LOG_LEVEL", "INFO").upper())
    # Claves por usuario: "equipo:clave1,campo:clave2". Sin claves no hay acceso.
    # "funcionario" es el nombre anterior de "equipo" y se sigue aceptando.
    access_keys: dict[str, str] = field(
        repr=False,
        default_factory=lambda: {
            {"funcionario": "equipo"}.get(role.strip(), role.strip()): key.strip()
            for role, _, key in (
                pair.partition(":") for pair in os.getenv("GEOWARN_KEYS", "").split(",")
            )
            if role.strip() in {"equipo", "funcionario", "campo"} and key.strip()
        },
    )
    # Base de datos de visitas, reportes y avisos.
    db_path: str = field(
        default_factory=lambda: os.getenv("GEOWARN_DB")
        or str(SERVICE_ROOT / "registros" / "geowarn.db")
    )
    # URL interna del microservicio de autenticación (para validar cookies JWT HttpOnly + Redis)
    auth_service_url: str = field(
        default_factory=lambda: os.getenv("AUTH_SERVICE_URL", "").strip().rstrip("/")
    )
    cors_origins: tuple[str, ...] = field(
        default_factory=lambda: tuple(
            origin.strip()
            for origin in os.getenv(
                "CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000"
            ).split(",")
            if origin.strip()
        )
    )


def get_settings() -> Settings:
    """Create a Settings snapshot from the current environment."""
    return Settings()
