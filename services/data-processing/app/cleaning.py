"""PySpark ETL and data-cleaning pipeline with pure-Python fallback for GeoWarn."""

from __future__ import annotations

import csv
import json
import math
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Literal

from app.schemas import (
    AnomalySummary,
    BarrioNormalizationItem,
    CoordinateCorrectionItem,
    DataQualityAuditResponse,
)

IMPUTATION_VALUE = "Sin dato"
SPANISH_LOWERCASE_PARTICLES = {"de", "del", "la", "las", "el", "los", "y"}

# Expected WGS84 bounding box for the synthetic GeoWarn study area (northern Colombia)
LAT_MIN, LAT_MAX = 0.0, 20.0
LON_MIN, LON_MAX = -85.0, -65.0


@dataclass
class CleanedDataset:
    """In-memory representation of cleaned GeoWarn tables produced by the ETL pipeline."""

    engine: Literal["pyspark", "python-fallback"]
    inmuebles: list[dict[str, Any]]
    hogares: list[dict[str, Any]]
    eventos_historicos: list[dict[str, Any]]
    estaciones_lluvia: list[dict[str, Any]]
    lluvia_horaria: list[dict[str, Any]]
    costos_referencia: list[dict[str, Any]]
    zonas_amenaza: dict[str, dict[str, Any]]
    quality_report: DataQualityAuditResponse


def is_uppercase_barrio(value: str | None) -> bool:
    """Return True if a barrio name is written entirely in UPPERCASE letters."""
    if not value:
        return False
    stripped = value.strip()
    has_alpha = any(ch.isalpha() for ch in stripped)
    return has_alpha and stripped == stripped.upper()


def spanish_title_case(value: str) -> str:
    """Convert an ALL-CAPS Spanish neighborhood name to natural title case."""
    words = value.strip().split()
    formatted: list[str] = []
    for idx, word in enumerate(words):
        lower = word.lower()
        if idx > 0 and lower in SPANISH_LOWERCASE_PARTICLES:
            formatted.append(lower)
        else:
            formatted.append(lower.capitalize())
    return " ".join(formatted)


def build_canonical_barrio_map(barrios: list[str | None]) -> dict[str, str]:
    """Build a lowercase -> canonical mixed-case lookup from properly cased barrios."""
    canonical: dict[str, str] = {}
    for barrio in barrios:
        if not barrio:
            continue
        cleaned = barrio.strip()
        if cleaned and not is_uppercase_barrio(cleaned):
            canonical.setdefault(cleaned.lower(), cleaned)
    return canonical


def normalize_barrio_name(value: str | None, canonical_map: dict[str, str]) -> str:
    """Normalize a barrio name using canonical dataset casing or Spanish title case."""
    if not value or not value.strip():
        return IMPUTATION_VALUE
    cleaned = value.strip()
    if is_uppercase_barrio(cleaned):
        return canonical_map.get(cleaned.lower(), spanish_title_case(cleaned))
    return cleaned


def is_inverted_coordinate(lat: float | None, lon: float | None) -> bool:
    """Detect swapped latitude/longitude pairs (e.g., lat ~ -74.7, lon ~ 10.9)."""
    if lat is None or lon is None:
        return False
    return (LON_MIN <= lat <= LON_MAX) and (LAT_MIN <= lon <= LAT_MAX)


def _to_float(value: Any) -> float | None:
    if value is None:
        return None
    text = str(value).strip()
    if not text:
        return None
    try:
        return float(text)
    except ValueError:
        return None


def _to_int(value: Any, default: int | None = None) -> int | None:
    if value is None:
        return default
    text = str(value).strip()
    if not text:
        return default
    try:
        return int(float(text))
    except ValueError:
        return default


def _to_bool(value: Any) -> bool | None:
    if value is None:
        return None
    if isinstance(value, bool):
        return value
    text = str(value).strip().lower()
    if not text:
        return None
    if text in {"true", "1", "yes", "si", "sí"}:
        return True
    if text in {"false", "0", "no"}:
        return False
    return None


def _clean_str(value: Any) -> str | None:
    if value is None:
        return None
    text = str(value).strip()
    return text if text else None


def _load_zonas_metadata(samples_dir: Path) -> dict[str, dict[str, Any]]:
    """Load zone-level metadata from zonas_amenaza.geojson keyed by id_zona."""
    geojson_path = samples_dir / "zonas_amenaza.geojson"
    if not geojson_path.exists():
        return {}
    with geojson_path.open("r", encoding="utf-8") as fh:
        payload = json.load(fh)

    zones: dict[str, dict[str, Any]] = {}
    for feature in payload.get("features", []):
        props = feature.get("properties") or {}
        if props.get("elemento") != "zona":
            continue
        zone_id = props.get("id_zona")
        if not zone_id:
            continue
        existing = zones.get(zone_id)
        if existing is None:
            zones[zone_id] = {
                "id_zona": zone_id,
                "nombre_zona": props.get("nombre_zona") or zone_id,
                "tipo_amenaza": props.get("tipo_amenaza") or "",
                "fuente": props.get("fuente") or "",
                "localidad": props.get("localidad") or "",
                "barrios": props.get("barrios") or "",
                "umbral_lluvia_mm_h": _to_float(props.get("umbral_lluvia_mm_h")),
            }
        elif existing.get("umbral_lluvia_mm_h") is None and props.get("umbral_lluvia_mm_h") is not None:
            existing["umbral_lluvia_mm_h"] = _to_float(props.get("umbral_lluvia_mm_h"))
    for feature in payload.get("features", []):
        props = feature.get("properties") or {}
        zone = zones.get(props.get("id_zona"))
        if zone and feature["geometry"]["type"] == "LineString":
            coords = feature["geometry"]["coordinates"]
            length = sum(_distance_m(a, b) for a, b in zip(coords, coords[1:]))
            zone["longitud_cauce_m"] = zone.get("longitud_cauce_m", 0.0) + length
    return zones


def _distance_m(a: list[float], b: list[float]) -> float:
    """Metros entre dos puntos [lon, lat]; basta la aproximación plana a esta escala."""
    meters_per_degree = 111_195
    dx = (b[0] - a[0]) * math.cos(math.radians((a[1] + b[1]) / 2))
    return math.hypot(dx, b[1] - a[1]) * meters_per_degree


def _read_csv_dicts(path: Path) -> list[dict[str, str]]:
    if not path.exists():
        return []
    with path.open("r", encoding="utf-8-sig", newline="") as fh:
        return list(csv.DictReader(fh))


def _normalize_inmueble_dict(
    row: dict[str, Any],
    canonical_barrios: dict[str, str],
) -> tuple[dict[str, Any], CoordinateCorrectionItem | None, BarrioNormalizationItem | None]:
    """Normalize a single deduplicated inmueble record and return any anomaly records."""
    inm_id = str(row.get("id_inmueble") or "").strip()

    raw_lat = _to_float(row.get("latitud"))
    raw_lon = _to_float(row.get("longitud"))
    coord_fix: CoordinateCorrectionItem | None = None
    if is_inverted_coordinate(raw_lat, raw_lon):
        assert raw_lat is not None and raw_lon is not None
        lat, lon = raw_lon, raw_lat
        coord_fix = CoordinateCorrectionItem(
            id_inmueble=inm_id,
            raw_latitud=raw_lat,
            raw_longitud=raw_lon,
            corrected_latitud=lat,
            corrected_longitud=lon,
        )
    else:
        lat, lon = raw_lat, raw_lon

    raw_barrio = _clean_str(row.get("barrio")) or IMPUTATION_VALUE
    barrio_fix: BarrioNormalizationItem | None = None
    if is_uppercase_barrio(raw_barrio):
        barrio = normalize_barrio_name(raw_barrio, canonical_barrios)
        barrio_fix = BarrioNormalizationItem(
            id_inmueble=inm_id,
            raw_value=raw_barrio,
            normalized_value=barrio,
        )
    else:
        barrio = raw_barrio

    raw_estado = _clean_str(row.get("estado_estructural"))
    estado_imputed = raw_estado is None
    estado_estructural = raw_estado or IMPUTATION_VALUE

    raw_material = _clean_str(row.get("material_predominante"))
    material_imputed = raw_material is None
    material_predominante = raw_material or IMPUTATION_VALUE

    anio = _to_int(row.get("anio_construccion_aprox"))
    fecha_visita = _clean_str(row.get("fecha_ultima_visita"))
    is_new_2026 = anio == 2026
    without_visit = fecha_visita is None

    cleaned = {
        "id_inmueble": inm_id,
        "codigo_predial": _clean_str(row.get("codigo_predial")),
        "direccion_aprox": _clean_str(row.get("direccion_aprox")) or "",
        "barrio": barrio,
        "localidad": _clean_str(row.get("localidad")) or "",
        "latitud": lat,
        "longitud": lon,
        "id_zona": _clean_str(row.get("id_zona")) or "",
        "tipo_amenaza": (_clean_str(row.get("tipo_amenaza")) or "").lower(),
        "fuente_amenaza": _clean_str(row.get("fuente_amenaza")) or "",
        "nivel_amenaza": (_clean_str(row.get("nivel_amenaza")) or "").lower(),
        "distancia_cauce_m": _to_float(row.get("distancia_cauce_m")),
        "distancia_vegetacion_m": _to_float(row.get("distancia_vegetacion_m")),
        "pendiente_terreno_pct": _to_float(row.get("pendiente_terreno_pct")),
        "uso": _clean_str(row.get("uso")) or "Residencial",
        "estrato": _to_int(row.get("estrato"), default=1),
        "tipo_ocupacion": _clean_str(row.get("tipo_ocupacion")) or "Formal",
        "material_predominante": material_predominante,
        "num_pisos": _to_int(row.get("num_pisos"), default=1),
        "anio_construccion_aprox": anio,
        "estado_estructural": estado_estructural,
        "area_construida_m2": _to_float(row.get("area_construida_m2")),
        "tiene_alcantarillado": _to_bool(row.get("tiene_alcantarillado")),
        "tiene_muro_contencion": _to_bool(row.get("tiene_muro_contencion")),
        "eventos_previos": _to_int(row.get("eventos_previos"), default=0) or 0,
        "fecha_ultimo_evento": _clean_str(row.get("fecha_ultimo_evento")),
        "num_hogares": _to_int(row.get("num_hogares"), default=0) or 0,
        "num_personas": _to_int(row.get("num_personas"), default=0) or 0,
        "menores_5": _to_int(row.get("menores_5"), default=0) or 0,
        "adultos_mayores": _to_int(row.get("adultos_mayores"), default=0) or 0,
        "personas_discapacidad": _to_int(row.get("personas_discapacidad"), default=0) or 0,
        "avaluo_catastral_cop": _to_float(row.get("avaluo_catastral_cop")),
        "fecha_ultima_visita": fecha_visita,
        # Audit & data-quality provenance flags
        "coordenadas_corregidas": coord_fix is not None,
        "barrio_normalizado": barrio_fix is not None,
        "estado_estructural_imputado": estado_imputed,
        "material_predominante_imputado": material_imputed,
        "es_construccion_nueva_2026": is_new_2026,
        "sin_visita_tecnica": without_visit,
    }
    return cleaned, coord_fix, barrio_fix


def _clean_inmuebles_pyspark(spark: Any, inmuebles_path: Path) -> tuple[list[dict[str, Any]], DataQualityAuditResponse]:
    """Primary PySpark DataFrame ETL pipeline for cleaning and auditing inmuebles.csv."""
    from pyspark.sql import functions as F
    from pyspark.sql.types import DoubleType

    raw_df = (
        spark.read.option("header", "true")
        .option("encoding", "UTF-8")
        .option("emptyValue", "")
        .csv(str(inmuebles_path))
    )
    raw_count = raw_df.count()

    # 1. Detect and remove duplicate id_inmueble rows
    dup_rows = (
        raw_df.groupBy("id_inmueble")
        .count()
        .filter(F.col("count") > 1)
        .orderBy("id_inmueble")
        .collect()
    )
    duplicate_ids = [r["id_inmueble"] for r in dup_rows]
    dedup_df = raw_df.dropDuplicates(["id_inmueble"]).orderBy("id_inmueble")
    cleaned_count = dedup_df.count()
    duplicates_removed = raw_count - cleaned_count

    # 2. Cast coordinates and detect/fix inverted lat/lon with Spark expressions
    with_coords = dedup_df.withColumn("_raw_lat", F.col("latitud").cast(DoubleType())).withColumn(
        "_raw_lon", F.col("longitud").cast(DoubleType())
    )
    inverted_cond = (
        F.col("_raw_lat").between(LON_MIN, LON_MAX) & F.col("_raw_lon").between(LAT_MIN, LAT_MAX)
    )

    inverted_rows = (
        with_coords.filter(inverted_cond)
        .select("id_inmueble", "_raw_lat", "_raw_lon")
        .orderBy("id_inmueble")
        .collect()
    )
    coord_fixes = [
        CoordinateCorrectionItem(
            id_inmueble=r["id_inmueble"],
            raw_latitud=float(r["_raw_lat"]),
            raw_longitud=float(r["_raw_lon"]),
            corrected_latitud=float(r["_raw_lon"]),
            corrected_longitud=float(r["_raw_lat"]),
        )
        for r in inverted_rows
    ]

    fixed_coords_df = (
        with_coords.withColumn(
            "latitud", F.when(inverted_cond, F.col("_raw_lon")).otherwise(F.col("_raw_lat"))
        )
        .withColumn(
            "longitud", F.when(inverted_cond, F.col("_raw_lat")).otherwise(F.col("_raw_lon"))
        )
        .withColumn("coordenadas_corregidas", inverted_cond)
    )

    # 3. Detect uppercase barrio names and normalize using canonical dataset lookup
    distinct_barrios = [
        r["barrio"]
        for r in fixed_coords_df.select(F.trim(F.col("barrio")).alias("barrio")).distinct().collect()
    ]
    canonical_map = build_canonical_barrio_map(distinct_barrios)
    upper_cond = (
        F.col("barrio").isNotNull()
        & (F.trim(F.col("barrio")) != "")
        & (F.trim(F.col("barrio")) == F.upper(F.trim(F.col("barrio"))))
        & F.trim(F.col("barrio")).rlike("[A-ZÁÉÍÓÚÑ]")
    )
    upper_rows = (
        fixed_coords_df.filter(upper_cond)
        .select("id_inmueble", F.trim(F.col("barrio")).alias("raw_barrio"))
        .orderBy("id_inmueble")
        .collect()
    )
    barrio_fixes = [
        BarrioNormalizationItem(
            id_inmueble=r["id_inmueble"],
            raw_value=r["raw_barrio"],
            normalized_value=normalize_barrio_name(r["raw_barrio"], canonical_map),
        )
        for r in upper_rows
    ]

    # Build a Spark expression for barrio normalization
    barrio_expr = F.trim(F.col("barrio"))
    for item in {b.raw_value: b.normalized_value for b in barrio_fixes}.items():
        raw_val, norm_val = item
        barrio_expr = F.when(F.trim(F.col("barrio")) == F.lit(raw_val), F.lit(norm_val)).otherwise(
            barrio_expr
        )

    # 4. Count and impute missing estado_estructural & material_predominante
    missing_estado_cond = F.col("estado_estructural").isNull() | (
        F.trim(F.col("estado_estructural")) == ""
    )
    missing_material_cond = F.col("material_predominante").isNull() | (
        F.trim(F.col("material_predominante")) == ""
    )
    missing_estado_count = fixed_coords_df.filter(missing_estado_cond).count()
    missing_material_count = fixed_coords_df.filter(missing_material_cond).count()

    # 5. Flag 2026 new constructions and missing technical inspections
    is_2026_cond = F.col("anio_construccion_aprox").cast("int") == F.lit(2026)
    no_visit_cond = F.col("fecha_ultima_visita").isNull() | (
        F.trim(F.col("fecha_ultima_visita")) == ""
    )
    new_2026_total = fixed_coords_df.filter(is_2026_cond).count()
    new_2026_no_visit = fixed_coords_df.filter(is_2026_cond & no_visit_cond).count()

    cleaned_df = (
        fixed_coords_df.withColumn("barrio", barrio_expr)
        .withColumn("barrio_normalizado", upper_cond)
        .withColumn("estado_estructural_imputado", missing_estado_cond)
        .withColumn(
            "estado_estructural",
            F.when(missing_estado_cond, F.lit(IMPUTATION_VALUE)).otherwise(
                F.trim(F.col("estado_estructural"))
            ),
        )
        .withColumn("material_predominante_imputado", missing_material_cond)
        .withColumn(
            "material_predominante",
            F.when(missing_material_cond, F.lit(IMPUTATION_VALUE)).otherwise(
                F.trim(F.col("material_predominante"))
            ),
        )
        .withColumn("es_construccion_nueva_2026", is_2026_cond)
        .withColumn("sin_visita_tecnica", no_visit_cond)
        .drop("_raw_lat", "_raw_lon")
    )

    # Convert Spark DataFrame rows to typed Python dicts for downstream risk/API layers
    records: list[dict[str, Any]] = []
    for row in cleaned_df.collect():
        row_dict = row.asDict()
        normalized, _, _ = _normalize_inmueble_dict(row_dict, canonical_map)
        # Preserve Spark-computed provenance flags explicitly
        normalized["coordenadas_corregidas"] = bool(row_dict["coordenadas_corregidas"])
        normalized["barrio_normalizado"] = bool(row_dict["barrio_normalizado"])
        normalized["estado_estructural_imputado"] = bool(row_dict["estado_estructural_imputado"])
        normalized["material_predominante_imputado"] = bool(
            row_dict["material_predominante_imputado"]
        )
        normalized["es_construccion_nueva_2026"] = bool(row_dict["es_construccion_nueva_2026"])
        normalized["sin_visita_tecnica"] = bool(row_dict["sin_visita_tecnica"])
        records.append(normalized)

    report = _build_quality_report(
        engine="pyspark",
        source_file=inmuebles_path.name,
        raw_count=raw_count,
        cleaned_count=cleaned_count,
        duplicates_removed=duplicates_removed,
        duplicate_ids=duplicate_ids,
        coord_fixes=coord_fixes,
        barrio_fixes=barrio_fixes,
        missing_estado=missing_estado_count,
        missing_material=missing_material_count,
        new_2026_total=new_2026_total,
        new_2026_no_visit=new_2026_no_visit,
    )
    return records, report


def _clean_inmuebles_python(inmuebles_path: Path) -> tuple[list[dict[str, Any]], DataQualityAuditResponse]:
    """Pure-Python fallback ETL pipeline mirroring the exact PySpark transformations."""
    raw_rows = _read_csv_dicts(inmuebles_path)
    raw_count = len(raw_rows)

    seen: set[str] = set()
    duplicate_ids: list[str] = []
    dedup_rows: list[dict[str, str]] = []
    for row in raw_rows:
        inm_id = (row.get("id_inmueble") or "").strip()
        if inm_id in seen:
            duplicate_ids.append(inm_id)
            continue
        seen.add(inm_id)
        dedup_rows.append(row)

    duplicate_ids = sorted(set(duplicate_ids))
    dedup_rows.sort(key=lambda r: (r.get("id_inmueble") or "").strip())

    canonical_barrios = build_canonical_barrio_map([r.get("barrio") for r in dedup_rows])

    cleaned_records: list[dict[str, Any]] = []
    coord_fixes: list[CoordinateCorrectionItem] = []
    barrio_fixes: list[BarrioNormalizationItem] = []
    missing_estado = 0
    missing_material = 0
    new_2026_total = 0
    new_2026_no_visit = 0

    for row in dedup_rows:
        cleaned, coord_fix, barrio_fix = _normalize_inmueble_dict(row, canonical_barrios)
        cleaned_records.append(cleaned)
        if coord_fix is not None:
            coord_fixes.append(coord_fix)
        if barrio_fix is not None:
            barrio_fixes.append(barrio_fix)
        if cleaned["estado_estructural_imputado"]:
            missing_estado += 1
        if cleaned["material_predominante_imputado"]:
            missing_material += 1
        if cleaned["es_construccion_nueva_2026"]:
            new_2026_total += 1
            if cleaned["sin_visita_tecnica"]:
                new_2026_no_visit += 1

    report = _build_quality_report(
        engine="python-fallback",
        source_file=inmuebles_path.name,
        raw_count=raw_count,
        cleaned_count=len(cleaned_records),
        duplicates_removed=raw_count - len(cleaned_records),
        duplicate_ids=duplicate_ids,
        coord_fixes=coord_fixes,
        barrio_fixes=barrio_fixes,
        missing_estado=missing_estado,
        missing_material=missing_material,
        new_2026_total=new_2026_total,
        new_2026_no_visit=new_2026_no_visit,
    )
    return cleaned_records, report


def _build_quality_report(
    *,
    engine: Literal["pyspark", "python-fallback"],
    source_file: str,
    raw_count: int,
    cleaned_count: int,
    duplicates_removed: int,
    duplicate_ids: list[str],
    coord_fixes: list[CoordinateCorrectionItem],
    barrio_fixes: list[BarrioNormalizationItem],
    missing_estado: int,
    missing_material: int,
    new_2026_total: int,
    new_2026_no_visit: int,
) -> DataQualityAuditResponse:
    return DataQualityAuditResponse(
        engine=engine,
        source_file=source_file,
        total_raw_records=raw_count,
        total_cleaned_records=cleaned_count,
        raw_row_count=raw_count,
        cleaned_row_count=cleaned_count,
        rows_removed=duplicates_removed,
        completeness_pct_after_cleaning=100.0 if cleaned_count > 0 else 0.0,
        anomalies=AnomalySummary(
            duplicate_rows_removed=duplicates_removed,
            duplicate_rows_detected=duplicates_removed,
            duplicate_ids=duplicate_ids,
            swapped_coordinates_fixed=len(coord_fixes),
            inverted_coordinates_detected=len(coord_fixes),
            inverted_coordinates_details=coord_fixes,
            uppercase_barrios_normalized=len(barrio_fixes),
            uppercase_barrios_detected=len(barrio_fixes),
            uppercase_barrios_details=barrio_fixes,
            missing_estado_estructural=missing_estado,
            missing_material_predominante=missing_material,
            imputation_value=IMPUTATION_VALUE,
            new_constructions_2026=new_2026_total,
            new_builds_2026_total=new_2026_total,
            new_builds_2026_without_visit=new_2026_no_visit,
            new_builds_2026_with_visit=new_2026_total - new_2026_no_visit,
        ),
        cleaning_actions=[
            f"Eliminadas {duplicates_removed} filas duplicadas por id_inmueble.",
            f"Corregidas {len(coord_fixes)} coordenadas con latitud/longitud invertidas (WGS84).",
            f"Normalizados {len(barrio_fixes)} nombres de barrio escritos en MAYÚSCULAS.",
            (
                f"Imputados {missing_estado} vacíos en estado_estructural y "
                f"{missing_material} vacíos en material_predominante con '{IMPUTATION_VALUE}' "
                "conservando banderas de auditoría."
            ),
            (
                f"Identificadas {new_2026_total} construcciones nuevas (2026) en zona de amenaza, "
                f"de las cuales {new_2026_no_visit} no tienen visita técnica registrada."
            ),
        ],
    )


def _load_auxiliary_table(spark: Any | None, path: Path) -> list[dict[str, Any]]:
    """Load an auxiliary CSV table via PySpark when active, otherwise pure Python."""
    if not path.exists():
        return []
    if spark is not None:
        df = spark.read.option("header", "true").option("encoding", "UTF-8").csv(str(path))
        return [row.asDict() for row in df.collect()]
    return _read_csv_dicts(path)


def run_cleaning_pipeline(samples_dir: Path, spark: Any | None = None) -> CleanedDataset:
    """Execute the full GeoWarn ETL & cleaning pipeline on the read-only sample dataset."""
    inmuebles_path = samples_dir / "inmuebles.csv"
    if not inmuebles_path.exists():
        raise FileNotFoundError(f"Required dataset file not found: {inmuebles_path}")

    if spark is not None:
        inmuebles, quality_report = _clean_inmuebles_pyspark(spark, inmuebles_path)
        engine: Literal["pyspark", "python-fallback"] = "pyspark"
    else:
        inmuebles, quality_report = _clean_inmuebles_python(inmuebles_path)
        engine = "python-fallback"

    raw_hogares = _load_auxiliary_table(spark, samples_dir / "hogares.csv")
    hogares = [
        {
            "id_hogar": _clean_str(r.get("id_hogar")) or "",
            "id_inmueble": _clean_str(r.get("id_inmueble")) or "",
            "num_personas": _to_int(r.get("num_personas"), default=0) or 0,
            "menores_5": _to_int(r.get("menores_5"), default=0) or 0,
            "adultos_mayores": _to_int(r.get("adultos_mayores"), default=0) or 0,
            "personas_discapacidad": _to_int(r.get("personas_discapacidad"), default=0) or 0,
            "jefe_hogar_sexo": _clean_str(r.get("jefe_hogar_sexo")) or "",
            "jefe_hogar_rango_edad": _clean_str(r.get("jefe_hogar_rango_edad")) or "",
            "grupo_sisben": _clean_str(r.get("grupo_sisben")) or "Sin encuesta",
            "tenencia": _clean_str(r.get("tenencia")) or "Sin dato",
            "canal_contacto_preferido": _clean_str(r.get("canal_contacto_preferido")) or "",
            "telefono_enmascarado": _clean_str(r.get("telefono_enmascarado")) or "",
            "acepta_notificaciones": bool(_to_bool(r.get("acepta_notificaciones"))),
        }
        for r in raw_hogares
    ]

    raw_eventos = _load_auxiliary_table(spark, samples_dir / "eventos_historicos.csv")
    eventos_historicos = [
        {
            "id_evento": _clean_str(r.get("id_evento")) or "",
            "fecha": _clean_str(r.get("fecha")) or "",
            "tipo_evento": _clean_str(r.get("tipo_evento")) or "",
            "id_zona": _clean_str(r.get("id_zona")) or "",
            "barrio": _clean_str(r.get("barrio")) or "",
            "latitud": _to_float(r.get("latitud")),
            "longitud": _to_float(r.get("longitud")),
            "lluvia_mm_24h": _to_float(r.get("lluvia_mm_24h")) or 0.0,
            "viviendas_afectadas": _to_int(r.get("viviendas_afectadas"), default=0) or 0,
            "viviendas_destruidas": _to_int(r.get("viviendas_destruidas"), default=0) or 0,
            "personas_afectadas": _to_int(r.get("personas_afectadas"), default=0) or 0,
            "personas_heridas": _to_int(r.get("personas_heridas"), default=0) or 0,
            "atendido_por": _clean_str(r.get("atendido_por")) or "",
        }
        for r in raw_eventos
    ]

    raw_estaciones = _load_auxiliary_table(spark, samples_dir / "estaciones_lluvia.csv")
    estaciones_lluvia = [
        {
            "id_estacion": _clean_str(r.get("id_estacion")) or "",
            "nombre": _clean_str(r.get("nombre")) or "",
            "latitud": _to_float(r.get("latitud")) or 0.0,
            "longitud": _to_float(r.get("longitud")) or 0.0,
            "zonas_cubiertas": [
                z.strip()
                for z in (_clean_str(r.get("zonas_cubiertas")) or "").split(",")
                if z.strip()
            ],
        }
        for r in raw_estaciones
    ]

    raw_lluvia = _load_auxiliary_table(spark, samples_dir / "lluvia_horaria_sep2026.csv")
    lluvia_horaria = [
        {
            "id_estacion": _clean_str(r.get("id_estacion")) or "",
            "fecha_hora": _clean_str(r.get("fecha_hora")) or "",
            "lluvia_mm": _to_float(r.get("lluvia_mm")) or 0.0,
        }
        for r in raw_lluvia
    ]

    raw_costos = _load_auxiliary_table(spark, samples_dir / "costos_referencia.csv")
    costos_referencia = [
        {
            "intervencion": _clean_str(r.get("intervencion")) or "",
            "unidad": _clean_str(r.get("unidad")) or "",
            "costo_referencia_cop": _to_int(r.get("costo_referencia_cop"), default=0) or 0,
        }
        for r in raw_costos
    ]

    zonas_amenaza = _load_zonas_metadata(samples_dir)

    return CleanedDataset(
        engine=engine,
        inmuebles=inmuebles,
        hogares=hogares,
        eventos_historicos=eventos_historicos,
        estaciones_lluvia=estaciones_lluvia,
        lluvia_horaria=lluvia_horaria,
        costos_referencia=costos_referencia,
        zonas_amenaza=zonas_amenaza,
        quality_report=quality_report,
    )
