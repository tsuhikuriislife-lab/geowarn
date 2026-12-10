"""Exporta los inmuebles con su riesgo a frontend/public/data/inmuebles_riesgo.geojson.

Uso, desde services/data-processing:  python scripts/export_risk_points.py
No necesita Spark ni Java. Omite los datos de hogares (Ley 1581 de 2012).
"""

import json
import re
import sys
from pathlib import Path

SERVICE_DIR = Path(__file__).resolve().parents[1]
REPO_DIR = SERVICE_DIR.parents[1]
sys.path.insert(0, str(SERVICE_DIR))

from app.cleaning import run_cleaning_pipeline  # noqa: E402
from app.risk_analysis import enrich_properties_with_risk  # noqa: E402

FIELDS = [
    "id_inmueble", "id_zona", "barrio", "localidad", "tipo_amenaza",
    "indice_riesgo", "nivel_riesgo",
    "amenaza_score", "vulnerabilidad_fisica_score", "vulnerabilidad_social_score",
]
HOUSEHOLD_DRIVER = re.compile(r"sisben|discapacidad|menores|adultos mayores", re.IGNORECASE)

dataset = run_cleaning_pipeline(REPO_DIR / "sample_datos_reto_prevencion (1)")
features = []
for prop in enrich_properties_with_risk(dataset):
    properties = {k: prop[k] for k in FIELDS}
    properties["elemento"] = "punto_riesgo"
    properties["factores_principales"] = [
        d for d in prop["factores_principales"] if not HOUSEHOLD_DRIVER.search(d)
    ]
    features.append({
        "type": "Feature",
        "properties": properties,
        "geometry": {"type": "Point", "coordinates": [prop["longitud"], prop["latitud"]]},
    })

target = REPO_DIR / "frontend/public/data/inmuebles_riesgo.geojson"
target.write_text(
    json.dumps({"type": "FeatureCollection", "features": features}, ensure_ascii=False, separators=(",", ":")),
    encoding="utf-8",
)
print(f"{len(features)} inmuebles -> {target}")
