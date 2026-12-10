"""Acceso e historial para las familias, sin datos de los integrantes de ningún hogar."""

from __future__ import annotations

import base64
import hashlib
import hmac
import re
from collections import Counter
from typing import Any

from app.cleaning import CleanedDataset
from app.prevention_plan import build_public_property, normalize_property_id
from app.records import hoy

RECIENTES = 8


def family_key(secret: str, property_id: str) -> str:
    """Clave única de una casa, p. ej. `K7MQ-4P2X`. Sin el secreto no se puede deducir."""
    digest = hmac.new(secret.encode(), property_id.encode(), hashlib.sha256).digest()
    code = base64.b32encode(digest).decode()[:8]
    return f"{code[:4]}-{code[4:]}"


def check_family_key(secret: str, raw: str) -> str | None:
    """Recibe `casa:clave` y devuelve el código de la casa si la clave es la suya."""
    house, _, key = raw.partition(":")
    property_id = normalize_property_id(house)
    given = re.sub(r"[^A-Z0-9]", "", key.upper())
    expected = family_key(secret, property_id).replace("-", "")
    return property_id if hmac.compare_digest(given, expected) else None


def past_events(dataset: CleanedDataset, zone_id: str | None = None) -> list[dict[str, Any]]:
    """Eventos ya ocurridos, del más reciente al más antiguo. La muestra trae fechas futuras."""
    today = hoy()
    events = [
        e for e in dataset.eventos_historicos
        if e["fecha"] and e["fecha"] <= today and zone_id in (None, e["id_zona"])
    ]
    return sorted(events, key=lambda e: e["fecha"], reverse=True)


def zone_history(
    dataset: CleanedDataset, plan: dict[str, Any], zone_id: str
) -> dict[str, Any] | None:
    zone = next((z for z in plan["zonas"] if z["id_zona"] == zone_id), None)
    if zone is None:
        return None
    events = past_events(dataset, zone_id)
    return {
        "id_zona": zone_id,
        "nombre_zona": zone["nombre_zona"],
        "tipo_amenaza": zone["tipo_amenaza"],
        "nivel_zona": zone["nivel_zona"],
        "total_eventos": len(events),
        "por_tipo": dict(Counter(e["tipo_evento"] for e in events).most_common()),
        "recientes": [
            {key: e[key] for key in ("fecha", "tipo_evento", "barrio", "viviendas_afectadas")}
            for e in events[:RECIENTES]
        ],
    }


def property_history(
    dataset: CleanedDataset,
    plan: dict[str, Any],
    property_plan: list[dict[str, Any]],
    raw_id: str,
) -> dict[str, Any] | None:
    """Resumen de una casa: riesgo, eventos que ha tenido y los de su zona."""
    house = build_public_property(dataset, property_plan, raw_id)
    if house is None:
        return None
    prop = next(p for p in property_plan if p["id_inmueble"] == house["id_inmueble"])
    return {
        "casa": {
            **house,
            "barrio": prop["barrio"],
            "eventos_previos": prop["eventos_previos"],
            "fecha_ultimo_evento": past_date(prop["fecha_ultimo_evento"]),
        },
        "zona": zone_history(dataset, plan, house["id_zona"]),
    }


def past_date(value: str | None) -> str | None:
    return value if value and value <= hoy() else None


def _day(value: str) -> str:
    """`2026-12-18 09:30` → `18/12/2026, 09:30`."""
    day, _, time = value.partition(" ")
    year, month, number = day.split("-")
    return f"{number}/{month}/{year}" + (f", {time}" if time else "")


def _visit_history(
    visits: list[dict[str, Any]], changes: list[dict[str, Any]], scope: str, target: str
) -> list[dict[str, Any]]:
    """Visitas hechas y cada cambio de agenda, sin las notas internas."""

    def mine(row: dict[str, Any]) -> bool:
        return row["tipo"] == scope and row["objetivo"] == target

    where = " a la zona" if scope == "zona" else ""
    out = [
        {"fecha": v["fecha"], "titulo": f"Visita{where} hecha", "detalle": v["resultado"]}
        for v in visits
        if mine(v) and v["estado"] == "hecha"
    ]
    for c in reversed(changes):  # lo más nuevo primero, aun en el mismo minuto
        if not mine(c) or c["cambio"] == "hecha":
            continue
        title, detail = {
            "agendada": ("agendada", f"Para el {_day(c['fecha'])}"),
            "cancelada": ("cancelada", f"Era para el {_day(c['fecha'])}"),
            "movida": (
                "cambiada de fecha",
                f"Del {_day(c['fecha_anterior'] or c['fecha'])} al {_day(c['fecha'])}",
            ),
        }[c["cambio"]]
        out.append({"fecha": c["cuando"], "titulo": f"Visita{where} {title}", "detalle": detail})
    return out


def family_home(
    dataset: CleanedDataset,
    plan: dict[str, Any],
    property_plan: list[dict[str, Any]],
    property_id: str,
    visits: list[dict[str, Any]],
    changes: list[dict[str, Any]],
    alerts: list[dict[str, Any]],
) -> dict[str, Any] | None:
    """Lo que ve una familia: su casa, su historia y la de su zona."""
    summary = property_history(dataset, plan, property_plan, property_id)
    if summary is None:
        return None
    prop = next(p for p in property_plan if p["id_inmueble"] == property_id)
    own = [v for v in visits if v["tipo"] == "inmueble" and v["objetivo"] == property_id]
    upcoming = sorted(
        v["fecha"] for v in own if v["estado"] == "agendada" and v["fecha"][:10] >= hoy()
    )
    history = _visit_history(visits, changes, "inmueble", property_id)
    if last_visit := past_date(prop["fecha_ultima_visita"]):
        history.append({"fecha": last_visit, "titulo": "Visita técnica", "detalle": ""})
    if last_event := past_date(prop["fecha_ultimo_evento"]):
        total = prop["eventos_previos"]
        detail = f"La casa ha tenido {total} {'evento' if total == 1 else 'eventos'} en total"
        history.append(
            {"fecha": last_event, "titulo": "Último evento en la casa", "detalle": detail}
        )
    for alert in alerts:
        attended = alert["estado"] == "atendido"
        detail = "" if attended else "Sin atender todavía"
        history.append(
            {"fecha": alert["creado"], "titulo": "Aviso de emergencia enviado", "detalle": detail}
        )
        if attended:
            history.append(
                {
                    "fecha": alert["atendido"],
                    "titulo": "Aviso de emergencia atendido",
                    "detalle": f"Enviado el {_day(alert['creado'])}",
                }
            )
    zone_visits = _visit_history(visits, changes, "zona", prop["id_zona"])
    return {
        **summary,
        "proxima_visita": upcoming[0] if upcoming else None,
        "historial": sorted(history, key=lambda h: h["fecha"], reverse=True),
        "visitas_zona": sorted(zone_visits, key=lambda h: h["fecha"], reverse=True),
        "aviso_pendiente": any(a["estado"] == "pendiente" for a in alerts),
        "geojson": {
            "type": "Feature",
            "id": property_id,
            "geometry": {"type": "Point", "coordinates": [prop["longitud"], prop["latitud"]]},
            "properties": {
                key: prop[key]
                for key in ("id_inmueble", "barrio", "id_zona", "tipo_amenaza", "nivel_riesgo")
            },
        },
    }


def added_property(
    dataset: CleanedDataset, plan: dict[str, Any], house: dict[str, Any]
) -> dict[str, Any]:
    """Casa agregada por el equipo: sin datos para un puntaje, toma el nivel de su zona."""
    zone = next(z for z in plan["zonas"] if z["id_zona"] == house["id_zona"])
    return {
        **house,
        "tipo_amenaza": zone["tipo_amenaza"],
        "nivel_riesgo": zone["nivel_zona"],
        "eventos_previos": 0,
        "fecha_ultimo_evento": None,
        "fecha_ultima_visita": None,
    }


def _count(total: int, one: str, many: str) -> str:
    return f"{total} {one if total == 1 else many}"


def build_records(
    dataset: CleanedDataset,
    property_plan: list[dict[str, Any]],
    visible: set[str] | None,
    visits: list[dict[str, Any]],
    reports: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Histórico único de zonas e inmuebles para el personal. `visible` limita los inmuebles."""
    props = {p["id_inmueble"]: p for p in property_plan}

    def entry(scope: str, target: str, kind: str, when: str, title: str, detail: str) -> dict:
        prop = props.get(target, {})
        zone_id = prop.get("id_zona", target if scope == "zona" else "")
        zone = dataset.zonas_amenaza.get(zone_id, {})
        return {
            "ambito": scope,
            "objetivo": target,
            "id_zona": zone_id,
            "nombre": zone.get("nombre_zona") or zone_id,
            "barrio": prop.get("barrio", ""),
            "clase": kind,
            "fecha": when,
            "titulo": title,
            "detalle": detail,
        }

    out = []
    for e in past_events(dataset):
        detail = " · ".join(
            filter(
                None,
                [
                    e["barrio"],
                    _count(e["viviendas_afectadas"], "vivienda afectada", "viviendas afectadas"),
                    e["viviendas_destruidas"]
                    and _count(e["viviendas_destruidas"], "destruida", "destruidas"),
                    e["atendido_por"] and f"atendió {e['atendido_por']}",
                ],
            )
        )
        out.append(entry("zona", e["id_zona"], "evento", e["fecha"], e["tipo_evento"], detail))
    for p in property_plan:
        target = p["id_inmueble"]
        if visible is not None and target not in visible:
            continue
        if when := past_date(p["fecha_ultimo_evento"]):
            detail = f"{p['eventos_previos']} en total"
            out.append(entry("inmueble", target, "evento", when, "Último evento", detail))
        if when := past_date(p["fecha_ultima_visita"]):
            out.append(entry("inmueble", target, "visita", when, "Visita técnica", ""))
    for v in visits:
        if v["estado"] == "cancelada":
            continue
        done = v["estado"] == "hecha"
        detail = " · ".join(filter(None, [v["resultado"], v["nota"]]))
        title = "Visita hecha" if done else "Visita agendada"
        kind = "visita" if done else "agendada"
        out.append(entry(v["tipo"], v["objetivo"], kind, v["fecha"], title, detail))
    for r in reports:
        target = "Reporte ciudadano"
        out.append(
            {
                **entry(r["tipo"], target, "reporte", r["creado"], target, r["descripcion"]),
                "id_zona": "",
                "nombre": f"Por evaluar · {r['estado']}",
            }
        )
    return sorted(out, key=lambda x: x["fecha"], reverse=True)
