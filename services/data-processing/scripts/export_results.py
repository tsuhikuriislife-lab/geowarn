"""Genera los archivos derivados del modelo.

- entregables/resultados_riesgo.csv: id_inmueble, puntaje, nivel y posición (entregable 2).
- entregables/plan_prevencion.csv: el plan por zona (entregable 3).
- frontend/public/data/respaldo.json: totales públicos para cuando el backend está apagado.

Uso, desde services/data-processing:  python scripts/export_results.py
No necesita Spark ni Java.
"""

import csv
import json
import sys
from pathlib import Path

SERVICE_DIR = Path(__file__).resolve().parents[1]
REPO_DIR = SERVICE_DIR.parents[1]
sys.path.insert(0, str(SERVICE_DIR))

from app.cleaning import run_cleaning_pipeline  # noqa: E402
from app.prevention_plan import MEDIDAS, build_prevention_plan, build_property_plan  # noqa: E402
from app.risk_analysis import enrich_properties_with_risk  # noqa: E402

dataset = run_cleaning_pipeline(REPO_DIR / "sample_datos_reto_prevencion (1)")
properties = build_property_plan(dataset, enrich_properties_with_risk(dataset))
plan = build_prevention_plan(dataset, properties)

out = REPO_DIR / "entregables"
out.mkdir(exist_ok=True)
with (out / "resultados_riesgo.csv").open("w", encoding="utf-8", newline="") as fh:
    writer = csv.writer(fh)
    writer.writerow(["id_inmueble", "puntaje", "nivel", "posicion", "medida"])
    for p in properties:
        writer.writerow(
            [p["id_inmueble"], p["indice_riesgo"], p["nivel_riesgo"], p["posicion"], p["medida"]]
        )

costs = ("plan", "canalizacion", "reubicar_todo")


def plan_row(head: list, data: dict, antes: int, obra: str, justificacion: str) -> list:
    """Misma forma para una zona y para el total."""
    return (
        head
        + [sum(m["inmuebles"] for m in data["medidas"].values())]
        + [sum(m["personas"] for m in data["medidas"].values())]
        + [data["medidas"][m][k] for m in MEDIDAS for k in ("inmuebles", "personas")]
        + [obra, antes, data["criticos_despues"]]
        + [data["inmuebles_que_bajan"], data["personas_que_bajan"]]
        + [data["costos"][k] for k in costs]
        + [justificacion]
    )


# utf-8-sig y fin de línea simple: Excel muestra bien las tildes y git no se queja
with (out / "plan_prevencion.csv").open("w", encoding="utf-8-sig", newline="") as fh:
    writer = csv.writer(fh, lineterminator="\n")
    writer.writerow(
        ["orden", "id_zona", "nombre_zona", "nivel_zona", "medida_principal", "inmuebles", "personas"]
        + [f"{k}_{m}" for m in MEDIDAS for k in ("inmuebles", "personas")]
        + ["obra_propuesta", "criticos_antes", "criticos_despues"]
        + ["inmuebles_que_bajan", "personas_que_bajan"]
        + ["costo_plan_cop", "costo_canalizacion_cop", "costo_reubicar_todo_cop", "justificacion"]
    )
    for z in plan["zonas"]:
        head = [z["orden"], z["id_zona"], z["nombre_zona"], z["nivel_zona"], z["medida_principal"]]
        writer.writerow(plan_row(head, z, z["antes"]["critico"], z["obra"], z["justificacion"]))
    meta = plan["meta"]
    total = {**meta, "medidas": plan["medidas"], "costos": plan["costos"]}
    writer.writerow(plan_row(["", "TOTAL", "", "", ""], total, meta["criticos_antes"], "", ""))

target = REPO_DIR / "frontend/public/data/respaldo.json"
target.write_text(
    json.dumps({"plan": plan}, ensure_ascii=False, separators=(",", ":")),
    encoding="utf-8",
)
print(f"{len(properties)} inmuebles y {len(plan['zonas'])} zonas exportados")
