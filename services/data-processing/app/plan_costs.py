"""Costo estimado del plan: los precios salen de costos_referencia.csv (ficticios)."""

from __future__ import annotations

from typing import Any

from app.cleaning import CleanedDataset

REUBICAR = "Reubicación de vivienda (VIP/VIS)"
MEJORAR = "Mejoramiento estructural de vivienda"
MURO = "Muro de contención en ladera"
DRENAJE = "Drenaje y manejo de aguas en ladera"
CANALIZAR = "Obra de control de inundaciones (canalización de cauce)"
LIMPIAR = "Limpieza y mantenimiento de cauce"
CORTAFUEGO = "Franja cortafuego y limpieza de vegetación"
VISITA = "Visita técnica de evaluación"

# El sample no trae las cantidades de obra por casa: son supuestos visibles en la app.
METROS_LADERA_POR_CASA = 10
HECTAREAS_CORTAFUEGO_POR_CASA = 0.1

SUPUESTOS_COSTO = [
    "Precios ficticios de costos_referencia.csv, solo para comparar.",
    "Cada casa a mitigar recibe un mejoramiento estructural.",
    f"En laderas: {METROS_LADERA_POR_CASA} m de muro y de drenaje por casa a mitigar.",
    "En incendio: 0,1 hectáreas de cortafuego por casa a mitigar.",
    "En inundación: el largo real del cauce de cada zona, con un año de limpieza.",
    "La limpieza sola no baja la amenaza; canalizar el cauce sí, y por eso va aparte.",
]


def zone_costs(dataset: CleanedDataset, zone_id: str, props: list[dict[str, Any]]) -> dict[str, Any]:
    """Costo de una zona: plan base, canalización aparte y reubicar las mismas casas."""
    prices = {c["intervencion"]: c["costo_referencia_cop"] for c in dataset.costos_referencia}
    zone = dataset.zonas_amenaza.get(zone_id, {})
    count = {m: sum(p["medida"] == m for p in props) for m in ("reubicar", "mitigar", "vigilar")}
    tipo = props[0]["tipo_amenaza"]
    river = zone.get("longitud_cauce_m", 0) if count["mitigar"] else 0

    items: list[tuple[str, float]] = [
        (REUBICAR, count["reubicar"]),
        (MEJORAR, count["mitigar"]),
        (VISITA, count["vigilar"]),
    ]
    if tipo == "inundacion":
        items.append((LIMPIAR, river))
    elif tipo == "deslizamiento":
        items += [(w, count["mitigar"] * METROS_LADERA_POR_CASA) for w in (MURO, DRENAJE)]
    elif tipo == "incendio_forestal":
        items.append((CORTAFUEGO, count["mitigar"] * HECTAREAS_CORTAFUEGO_POR_CASA))

    homes = count["reubicar"] + count["mitigar"]
    return {
        "plan": round(sum(prices[name] * amount for name, amount in items)),
        "canalizacion": round(prices[CANALIZAR] * river) if tipo == "inundacion" else 0,
        "casas_a_intervenir": homes,
        "reubicar_todo": prices[REUBICAR] * homes,
    }


def total_costs(zones: list[dict[str, Any]], plan: list[dict[str, Any]]) -> dict[str, Any]:
    keys = ("plan", "canalizacion", "casas_a_intervenir", "reubicar_todo")
    return {
        **{key: sum(z["costos"][key] for z in zones) for key in keys},
        "criticos_sin_canalizar": sum(
            p["nivel_sin_obra"] == "critico" for p in plan
        ),
        "supuestos": SUPUESTOS_COSTO,
    }
