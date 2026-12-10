"""Plan comunitario sin internet: puntos de encuentro, centinelas y códigos por SMS o radio.

Todo son reglas fijas. Los puntos de encuentro y las casas centinela son FICTICIOS: se calculan
solo para la demostración y antes de usarlos alguien tendría que comprobarlos en terreno.
"""

from __future__ import annotations

import json
import math
import re
from pathlib import Path
from typing import Any

PUNTAJE_CENTINELA = 65.0
CASAS_POR_GRUPO = 20
MARGEN_M = 250.0
PASO_M = 15.0
CAMINATA_M_POR_MIN = 60.0
CENTRO = (10.985, -74.81)  # para alejarse del río y del mar
RUMBOS = (
    "norte", "nororiente", "oriente", "suroriente", "sur", "suroccidente", "occidente", "noroccidente",
)
OBSERVAR = {
    "inundacion": "El agua llega a la marca roja pintada en un muro, vista desde un lugar seguro.",
    "deslizamiento": "Aparecen grietas nuevas, crujidos o cae tierra de la ladera.",
    "incendio_forestal": "Se ve humo cerca de las casas o el viento lo trae hacia ellas.",
}
SENALES = {
    "AMARILLO": "2 toques largos de silbato: alístate. Documentos, medicinas y maleta.",
    "ROJO": "3 toques largos de silbato: sal ya hacia el punto de encuentro.",
}
CODIGO = re.compile(r"GW\s+(Z[A-Z])[-\s]?(\d{2})\s+(AMARILLO|ROJO)\s+(OK|BLOQUEADA)")


def _meters(a: tuple[float, float], b: tuple[float, float]) -> tuple[float, float]:
    """Metros hacia el norte y hacia el oriente de `a` a `b` (latitud, longitud)."""
    return (b[0] - a[0]) * 111_320, (b[1] - a[1]) * 111_320 * math.cos(math.radians(a[0]))


def distance(a: tuple[float, float], b: tuple[float, float]) -> float:
    return math.hypot(*_meters(a, b))


def _rings(geometry: dict[str, Any]) -> list[list[tuple[float, float]]]:
    """Anillos o líneas como (latitud, longitud)."""
    kind, coords = geometry["type"], geometry["coordinates"]
    if kind == "Polygon":
        lines = coords
    elif kind == "MultiPolygon":
        lines = [ring for polygon in coords for ring in polygon]
    elif kind == "LineString":
        lines = [coords]
    elif kind == "MultiLineString":
        lines = coords
    else:
        return []
    return [[(p[1], p[0]) for p in line] for line in lines]


def _edge_distance(point: tuple[float, float], a: tuple[float, float], b: tuple[float, float]) -> float:
    ay, ax = _meters(point, a)
    by, bx = _meters(point, b)
    dy, dx = by - ay, bx - ax
    length = dx * dx + dy * dy
    t = 0.0 if length == 0 else max(0.0, min(1.0, -(ax * dx + ay * dy) / length))
    return math.hypot(ax + t * dx, ay + t * dy)


def _inside(point: tuple[float, float], ring: list[tuple[float, float]]) -> bool:
    inside = False
    for (y1, x1), (y2, x2) in zip(ring, ring[1:] + ring[:1]):
        if (y1 > point[0]) != (y2 > point[0]) and point[1] < (x2 - x1) * (point[0] - y1) / (
            y2 - y1
        ) + x1:
            inside = not inside
    return inside


class Hazards:
    """Zonas de amenaza y cauces, para saber qué lugares están lejos del peligro."""

    def __init__(self, samples_dir: Path) -> None:
        payload = json.loads((samples_dir / "zonas_amenaza.geojson").read_text(encoding="utf-8"))
        self.areas: list[list[tuple[float, float]]] = []
        self.lines: list[list[tuple[float, float]]] = []
        self.zones: dict[str, list[tuple[float, float]]] = {}
        self.zone_rings: dict[str, list[list[tuple[float, float]]]] = {}
        for feature in payload["features"]:
            props, geometry = feature["properties"], feature["geometry"]
            rings = _rings(geometry)
            (self.areas if "Polygon" in geometry["type"] else self.lines).extend(rings)
            if props.get("elemento") == "zona":
                self.zones.setdefault(props["id_zona"], rings[0])
                self.zone_rings.setdefault(props["id_zona"], []).extend(rings)

    def _walkable(self, path: list[tuple[float, float]]) -> bool:
        for a, b in zip(path, path[1:]):
            steps = max(1, round(distance(a, b) / PASO_M))
            for i in range(steps + 1):
                p = (a[0] + (b[0] - a[0]) * i / steps, a[1] + (b[1] - a[1]) * i / steps)
                if any(_inside(p, ring) for ring in self.areas):
                    return False
                if any(
                    _edge_distance(p, c, d) < PASO_M
                    for line in self.lines
                    for c, d in zip(line, line[1:])
                ):
                    return False
        return True

    def route(self, zone_id: str, end: tuple[float, float]) -> list[tuple[float, float]]:
        """Camino ficticio desde el borde de la zona, sin cruzar arroyos ni amenazas."""
        starts = []
        for ring in self.zone_rings.get(zone_id, []):
            middle = (sum(p[0] for p in ring) / len(ring), sum(p[1] for p in ring) / len(ring))
            for a, b in zip(ring, ring[1:]):
                steps = max(1, round(distance(a, b) / 60))
                for i in range(steps):
                    p = (a[0] + (b[0] - a[0]) * i / steps, a[1] + (b[1] - a[1]) * i / steps)
                    # Un poco por fuera del borde
                    away = max(1.0, distance(middle, p))
                    k = 1 + 12 / away
                    starts.append(
                        (middle[0] + (p[0] - middle[0]) * k, middle[1] + (p[1] - middle[1]) * k)
                    )
        for start in sorted(starts, key=lambda p: distance(p, end)):
            mid_lat, mid_lng = (start[0] + end[0]) / 2, (start[1] + end[1]) / 2
            for corners in (
                [(mid_lat, start[1]), (mid_lat, end[1])],
                [(start[0], mid_lng), (end[0], mid_lng)],
                [(end[0], start[1])],
                [(start[0], end[1])],
                [],
            ):
                path = [start, *corners, end]
                if self._walkable(path):
                    return [(round(lat, 6), round(lng, 6)) for lat, lng in path]
        return []

    def is_safe(self, point: tuple[float, float], margin: float = MARGEN_M) -> bool:
        if any(_inside(point, ring) for ring in self.areas):
            return False
        return all(
            _edge_distance(point, a, b) >= margin
            for line in self.areas + self.lines
            for a, b in zip(line, line[1:])
        )

    def meeting_point(self, zone_id: str) -> dict[str, Any] | None:
        """El lugar más cercano a la zona que queda fuera de todas las amenazas."""
        ring = self.zones.get(zone_id)
        if not ring:
            return None
        center = (sum(p[0] for p in ring) / len(ring), sum(p[1] for p in ring) / len(ring))
        options = []
        for radius in range(300, 4000, 100):
            for step in range(24):
                angle = math.radians(step * 15)
                point = (
                    center[0] + radius * math.cos(angle) / 111_320,
                    center[1]
                    + radius * math.sin(angle) / (111_320 * math.cos(math.radians(center[0]))),
                )
                options.append((radius + 0.6 * distance(point, CENTRO), step, radius, point))
        for _, step, radius, point in sorted(options):
            if self.is_safe(point):
                return {
                    "latitud": round(point[0], 6),
                    "longitud": round(point[1], 6),
                    "metros": radius,
                    "minutos": math.ceil(radius / CAMINATA_M_POR_MIN),
                    "rumbo": RUMBOS[round(step * 15 / 45) % 8],
                }
        return None


def sentinel_groups(property_plan: list[dict[str, Any]], zone_id: str) -> list[dict[str, Any]]:
    """Grupos de hasta 20 casas vecinas. Sugiere como centinelas los hogares que menos ayuda necesitan."""

    def needs_help(prop: dict[str, Any]) -> int:
        return sum(int(prop[k] or 0) for k in ("menores_5", "adultos_mayores", "personas_discapacidad"))

    houses = sorted(
        (
            p for p in property_plan
            if p["id_zona"] == zone_id and p["indice_riesgo"] >= PUNTAJE_CENTINELA
        ),
        key=lambda p: (p["longitud"], p["latitud"]),
    )
    groups = []
    for start in range(0, len(houses), CASAS_POR_GRUPO):
        group = houses[start : start + CASAS_POR_GRUPO]
        ranked = sorted(group, key=lambda p: (needs_help(p), p["id_inmueble"]))
        groups.append(
            {
                "casas": len(group),
                "principal": ranked[0]["id_inmueble"],
                "suplente": ranked[1]["id_inmueble"] if len(ranked) > 1 else None,
            }
        )
    return groups


def parse_code(text: str, zones: set[str]) -> dict[str, str] | None:
    """`GW ZI-04 ROJO OK` → sus partes; None si no es válido."""
    match = CODIGO.fullmatch(" ".join(text.upper().split()))
    if match is None:
        return None
    zone_id = f"{match[1]}-{match[2]}"
    if zone_id not in zones:
        return None
    return {"id_zona": zone_id, "nivel": match[3].lower(), "ruta": match[4].lower()}


def zone_plan(hazards: Hazards, zone_id: str, zone: dict[str, Any]) -> dict[str, Any]:
    """Lo que necesita saber la gente de una zona. No menciona ninguna casa."""
    kind = str(zone.get("tipo_amenaza") or "")
    point = hazards.meeting_point(zone_id)
    return {
        "id_zona": zone_id,
        "nombre_zona": zone.get("nombre_zona") or zone_id,
        "tipo_amenaza": kind,
        "ficticio": True,
        "punto": point,
        "ruta": hazards.route(zone_id, (point["latitud"], point["longitud"])) if point else [],
        "umbral_lluvia_mm_h": zone.get("umbral_lluvia_mm_h"),
        "observar": OBSERVAR.get(kind, "Cualquier señal de peligro."),
        "senales": SENALES,
        "codigo": f"GW {zone_id} ROJO OK",
    }
