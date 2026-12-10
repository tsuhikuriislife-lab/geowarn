"""Registros compartidos: visitas, reportes ciudadanos y avisos de emergencia (SQLite)."""

from __future__ import annotations

import secrets
import sqlite3
import threading
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

COLOMBIA = timezone(timedelta(hours=-5))
FORMATO = "%Y-%m-%d %H:%M"

TABLAS = """
CREATE TABLE IF NOT EXISTS ajustes (clave TEXT PRIMARY KEY, valor TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS visitas (
    id TEXT PRIMARY KEY, tipo TEXT NOT NULL, objetivo TEXT NOT NULL, estado TEXT NOT NULL,
    fecha TEXT NOT NULL, resultado TEXT NOT NULL, nota TEXT NOT NULL, rol TEXT NOT NULL,
    creado TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS cambios (
    visita TEXT NOT NULL, tipo TEXT NOT NULL, objetivo TEXT NOT NULL, cambio TEXT NOT NULL,
    fecha TEXT NOT NULL, fecha_anterior TEXT NOT NULL, cuando TEXT NOT NULL
);
-- Visitas agendadas antes de que existiera este historial
INSERT INTO cambios SELECT id, tipo, objetivo, 'agendada', fecha, '', creado FROM visitas
    WHERE estado = 'agendada' AND id NOT IN (SELECT visita FROM cambios);
CREATE TABLE IF NOT EXISTS reportes (
    id TEXT PRIMARY KEY, tipo TEXT NOT NULL, latitud REAL NOT NULL, longitud REAL NOT NULL,
    descripcion TEXT NOT NULL, origen TEXT NOT NULL, estado TEXT NOT NULL, creado TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS avisos (
    id TEXT PRIMARY KEY, id_inmueble TEXT NOT NULL, mensaje TEXT NOT NULL, estado TEXT NOT NULL,
    creado TEXT NOT NULL, atendido TEXT NOT NULL DEFAULT ''
);
"""


def ahora() -> str:
    """Fecha y hora de Colombia, aunque el servidor esté en otra zona horaria."""
    return datetime.now(COLOMBIA).strftime(FORMATO)


def hoy() -> str:
    return ahora()[:10]


class RecordStore:
    """Una sola conexión protegida por un candado: FastAPI atiende en varios hilos."""

    def __init__(self, path: str | Path) -> None:
        self._path = str(path)
        self._lock = threading.Lock()
        self._conn: sqlite3.Connection | None = None

    def query(self, sql: str, params: tuple[Any, ...] = ()) -> list[dict[str, Any]]:
        with self._lock:
            if self._conn is None:
                if self._path != ":memory:":
                    Path(self._path).parent.mkdir(parents=True, exist_ok=True)
                conn = sqlite3.connect(self._path, check_same_thread=False)
                conn.row_factory = sqlite3.Row
                conn.executescript(TABLAS)
                self._conn = conn
            with self._conn:
                return [dict(row) for row in self._conn.execute(sql, params).fetchall()]

    def close(self) -> None:
        with self._lock:
            if self._conn is not None:
                self._conn.close()
                self._conn = None

    def family_secret(self) -> str:
        """Secreto del que salen las claves por casa; se crea una vez y no sale del servidor."""
        self.query(
            "INSERT OR IGNORE INTO ajustes VALUES ('secreto_familias', ?)",
            (secrets.token_hex(32),),
        )
        return self.query("SELECT valor FROM ajustes WHERE clave = 'secreto_familias'")[0]["valor"]

    def visits(self) -> list[dict[str, Any]]:
        return self.query("SELECT * FROM visitas ORDER BY fecha")

    def save_visit(self, visit: dict[str, Any], rol: str) -> dict[str, Any]:
        """Crea o actualiza. Repetir el envío no duplica: el id lo pone quien registra."""
        found = self.query("SELECT * FROM visitas WHERE id = ?", (visit["id"],))
        before = found[0] if found else None
        change = None
        if before is None or before["estado"] != visit["estado"]:
            change = visit["estado"]
        elif visit["estado"] == "agendada" and before["fecha"] != visit["fecha"]:
            change = "movida"
        self.query(
            """INSERT INTO visitas VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
               ON CONFLICT(id) DO UPDATE SET estado = excluded.estado, fecha = excluded.fecha,
               resultado = excluded.resultado, nota = excluded.nota""",
            (
                visit["id"], visit["tipo"], visit["objetivo"], visit["estado"], visit["fecha"],
                visit["resultado"], visit["nota"], rol, ahora(),
            ),
        )
        saved = self.query("SELECT * FROM visitas WHERE id = ?", (visit["id"],))[0]
        if change:
            self.query(
                "INSERT INTO cambios VALUES (?, ?, ?, ?, ?, ?, ?)",
                (
                    saved["id"], saved["tipo"], saved["objetivo"], change, saved["fecha"],
                    before["fecha"] if before else "", ahora(),
                ),
            )
        return saved

    def visit_changes(self) -> list[dict[str, Any]]:
        return self.query("SELECT * FROM cambios ORDER BY cuando, rowid")

    def reports(self) -> list[dict[str, Any]]:
        return self.query("SELECT * FROM reportes ORDER BY creado DESC")

    def add_report(self, report: dict[str, Any], origen: str) -> dict[str, Any]:
        row = {"id": secrets.token_hex(8), **report, "origen": origen, "estado": "pendiente"}
        self.query(
            "INSERT INTO reportes VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            (
                row["id"], row["tipo"], row["latitud"], row["longitud"], row["descripcion"],
                origen, row["estado"], ahora(),
            ),
        )
        return row

    def resolve_report(self, report_id: str, estado: str) -> bool:
        return bool(
            self.query(
                "UPDATE reportes SET estado = ? WHERE id = ? RETURNING id", (estado, report_id)
            )
        )

    def alerts(self, id_inmueble: str | None = None) -> list[dict[str, Any]]:
        if id_inmueble:
            return self.query(
                "SELECT * FROM avisos WHERE id_inmueble = ? ORDER BY creado DESC, rowid DESC",
                (id_inmueble,),
            )
        return self.query("SELECT * FROM avisos WHERE estado = 'pendiente' ORDER BY creado")

    def add_alert(self, id_inmueble: str, mensaje: str) -> None:
        """Una casa tiene un solo aviso abierto; si insiste, se actualiza."""
        updated = self.query(
            """UPDATE avisos SET mensaje = ?, creado = ?
               WHERE id_inmueble = ? AND estado = 'pendiente' RETURNING id""",
            (mensaje, ahora(), id_inmueble),
        )
        if not updated:
            self.query(
                "INSERT INTO avisos (id, id_inmueble, mensaje, estado, creado) "
                "VALUES (?, ?, ?, 'pendiente', ?)",
                (secrets.token_hex(8), id_inmueble, mensaje, ahora()),
            )

    def resolve_alert(self, alert_id: str) -> bool:
        return bool(
            self.query(
                "UPDATE avisos SET estado = 'atendido', atendido = ? WHERE id = ? RETURNING id",
                (ahora(), alert_id),
            )
        )
