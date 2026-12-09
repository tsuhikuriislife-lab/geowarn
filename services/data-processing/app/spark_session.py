"""PySpark SparkSession lifecycle management and runtime availability checks."""

from __future__ import annotations

import importlib.util
import logging
import shutil
from typing import Any

from app.config import Settings

logger = logging.getLogger(__name__)


def is_pyspark_installed() -> bool:
    """Return True if the pyspark package is importable."""
    return importlib.util.find_spec("pyspark") is not None


def is_java_available() -> bool:
    """Return True if a `java` executable is available on PATH or JAVA_HOME."""
    if shutil.which("java") is not None:
        return True
    import os
    from pathlib import Path

    java_home = os.getenv("JAVA_HOME")
    if java_home:
        for binary in ("java", "java.exe"):
            if (Path(java_home) / "bin" / binary).exists():
                return True
    return False


class SparkSessionManager:
    """Manages a local PySpark SparkSession with clean fallback detection."""

    def __init__(self, settings: Settings) -> None:
        self._settings = settings
        self._spark: Any | None = None
        self._init_error: str | None = None

    @property
    def init_error(self) -> str | None:
        return self._init_error

    def can_use_pyspark(self) -> bool:
        mode = self._settings.engine_mode
        if mode == "python":
            return False
        if mode == "pyspark":
            return True
        return is_pyspark_installed() and is_java_available()

    def get_session(self) -> Any | None:
        """Lazily create and return a SparkSession, or None when using fallback mode."""
        if not self.can_use_pyspark():
            return None

        if self._spark is not None:
            return self._spark

        try:
            from pyspark.sql import SparkSession

            builder = (
                SparkSession.builder.appName(self._settings.spark_app_name)
                .master(self._settings.spark_master)
                .config("spark.driver.memory", self._settings.spark_driver_memory)
                .config("spark.ui.enabled", "false")
                .config("spark.sql.session.timeZone", "UTC")
            )
            self._spark = builder.getOrCreate()
            self._spark.sparkContext.setLogLevel("WARN")
            self._init_error = None
            return self._spark
        except Exception as exc:  # pragma: no cover - environment-dependent JVM errors
            self._init_error = str(exc)
            if self._settings.engine_mode == "pyspark":
                raise RuntimeError(
                    f"ENGINE_MODE=pyspark was requested, but SparkSession failed to start: {exc}"
                ) from exc
            logger.warning(
                "PySpark unavailable (%s); falling back to pure-Python engine.", exc
            )
            return None

    def stop(self) -> None:
        """Stop the active SparkSession if one was initialized."""
        if self._spark is not None:
            try:
                self._spark.stop()
            finally:
                self._spark = None
