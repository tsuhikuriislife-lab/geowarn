"""Pydantic response schemas for GeoWarn data-processing REST API."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field


class HealthResponse(BaseModel):
    status: Literal["ok", "degraded"]
    service: str
    version: str
    port: int
    engine: Literal["pyspark", "python-fallback"]
    engine_requested: str
    engine_active: Literal["pyspark", "python-fallback"]
    pyspark_installed: bool
    java_available: bool
    samples_dir: str
    dataset_dir: str
    dataset_available: bool
    records_loaded: dict[str, int] = Field(default_factory=dict)


class BarrioNormalizationItem(BaseModel):
    id_inmueble: str
    raw_value: str
    normalized_value: str


class CoordinateCorrectionItem(BaseModel):
    id_inmueble: str
    raw_latitud: float
    raw_longitud: float
    corrected_latitud: float
    corrected_longitud: float


class AnomalySummary(BaseModel):
    duplicate_rows_removed: int
    duplicate_rows_detected: int
    duplicate_ids: list[str]
    swapped_coordinates_fixed: int
    inverted_coordinates_detected: int
    inverted_coordinates_details: list[CoordinateCorrectionItem]
    uppercase_barrios_normalized: int
    uppercase_barrios_detected: int
    uppercase_barrios_details: list[BarrioNormalizationItem]
    missing_estado_estructural: int
    missing_material_predominante: int
    imputation_value: str
    new_constructions_2026: int
    new_builds_2026_total: int
    new_builds_2026_without_visit: int
    new_builds_2026_with_visit: int


class DataQualityAuditResponse(BaseModel):
    engine: Literal["pyspark", "python-fallback"]
    source_file: str
    total_raw_records: int
    total_cleaned_records: int
    raw_row_count: int
    cleaned_row_count: int
    rows_removed: int
    completeness_pct_after_cleaning: float
    anomalies: AnomalySummary
    cleaning_actions: list[str]


class RiskWeights(BaseModel):
    amenaza: float = 0.35
    vulnerabilidad_fisica: float = 0.35
    vulnerabilidad_social: float = 0.30


class RiskTierDistribution(BaseModel):
    critico: int = 0
    alto: int = 0
    medio: int = 0
    bajo: int = 0


class RiskSummaryCore(BaseModel):
    total_properties: int
    total_households: int
    total_people: int
    risk_distribution: RiskTierDistribution


class VulnerablePopulationsContract(BaseModel):
    menores_5: int
    adultos_mayores: int
    personas_discapacidad: int
    sisben_a_households: int
    informal_properties: int


class VulnerablePopulationTotals(BaseModel):
    total_inmuebles: int
    total_hogares: int
    total_personas: int
    menores_5: int
    adultos_mayores: int
    personas_discapacidad: int
    inmuebles_riesgo_critico_alto: int
    personas_riesgo_critico_alto: int
    construcciones_2026_sin_visita: int


class ZoneRiskBreakdown(BaseModel):
    id_zona: str
    nombre_zona: str
    tipo_amenaza: str
    localidad: str
    umbral_lluvia_mm_h: float | None = None
    properties_count: int
    inmuebles: int
    personas: int
    avg_risk_score: float
    promedio_indice_riesgo: float
    max_indice_riesgo: float
    eventos_historicos: int
    distribucion_riesgo: RiskTierDistribution


class BarrioRiskBreakdown(BaseModel):
    barrio: str
    localidad: str
    inmuebles: int
    personas: int
    menores_5: int
    adultos_mayores: int
    personas_discapacidad: int
    promedio_indice_riesgo: float
    inmuebles_critico_alto: int


class SisbenRiskBreakdown(BaseModel):
    grupo_sisben: str
    hogares: int
    personas: int
    promedio_indice_riesgo_inmueble: float
    hogares_riesgo_critico_alto: int


class RiskSummaryResponse(BaseModel):
    engine: Literal["pyspark", "python-fallback"]
    methodology: str
    weights: RiskWeights
    tier_thresholds: dict[str, str]
    summary: RiskSummaryCore
    overall_distribution: RiskTierDistribution
    average_risk_score: float
    vulnerable_populations: VulnerablePopulationsContract
    vulnerable_population: VulnerablePopulationTotals
    by_zone: list[ZoneRiskBreakdown]
    by_barrio: list[BarrioRiskBreakdown]
    by_sisben: list[SisbenRiskBreakdown]


class GeoJsonPointGeometry(BaseModel):
    type: Literal["Point"] = "Point"
    coordinates: list[float]


class RiskPointFeature(BaseModel):
    type: Literal["Feature"] = "Feature"
    id: str
    geometry: GeoJsonPointGeometry
    properties: dict[str, Any]


class RiskPointsGeoJsonResponse(BaseModel):
    type: Literal["FeatureCollection"] = "FeatureCollection"
    name: str = "geowarn_risk_points"
    metadata: dict[str, Any] = Field(default_factory=dict)
    features: list[RiskPointFeature]


class StationExceedanceSample(BaseModel):
    fecha_hora: str
    lluvia_mm: float
    zonas_en_alerta: list[str]
    umbral_minimo_superado_mm_h: float


class ZoneRainAlert(BaseModel):
    """Hora de más lluvia de una zona que superó su umbral."""

    id_zona: str
    lluvia_mm: float
    umbral_mm_h: float
    fecha_hora: str


class RainfallStationSummary(BaseModel):
    id_estacion: str
    nombre: str
    latitud: float
    longitud: float
    zonas_cubiertas: list[str]
    umbral_alerta_mm_h: float | None = None
    umbral_minimo_mm_h: float | None = None
    horas_registradas: int
    lluvia_total_mm: float
    max_lluvia_mm_h: float
    lluvia_maxima_mm_h: float
    fecha_pico: str | None = None
    exceedances_count: int
    horas_sobre_umbral: int
    alert_status: Literal["normal", "warning", "critical"]
    nivel_alerta: Literal["rojo", "naranja", "amarillo", "verde"]
    eventos_umbral_superado: list[StationExceedanceSample]
    zonas_en_alerta: list[ZoneRainAlert] = []


class RainfallEarlyWarningResponse(BaseModel):
    engine: Literal["pyspark", "python-fallback"]
    period: str
    total_stations: int
    total_hourly_readings: int
    stations_with_threshold_exceedances: int
    stations: list[RainfallStationSummary]
