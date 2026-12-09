"""Unit tests for the GeoWarn ETL & data-cleaning pipeline."""

from __future__ import annotations

from pathlib import Path

from app.cleaning import (
    IMPUTATION_VALUE,
    is_inverted_coordinate,
    is_uppercase_barrio,
    normalize_barrio_name,
    run_cleaning_pipeline,
)
from app.config import resolve_samples_dir


def _samples_dir() -> Path:
    path = resolve_samples_dir()
    assert path.exists(), f"Expected sample dataset directory at {path}"
    return path


def test_coordinate_inversion_helper() -> None:
    assert is_inverted_coordinate(-74.773531, 10.963104) is True
    assert is_inverted_coordinate(10.963104, -74.773531) is False
    assert is_inverted_coordinate(None, -74.77) is False


def test_uppercase_barrio_normalization() -> None:
    canonical = {"villa del sol": "Villa del Sol", "la esperanza": "La Esperanza"}
    assert is_uppercase_barrio("VILLA DEL SOL") is True
    assert is_uppercase_barrio("Villa del Sol") is False
    assert normalize_barrio_name("VILLA DEL SOL", canonical) == "Villa del Sol"
    assert normalize_barrio_name("SAN RAFAEL", {}) == "San Rafael"


def test_cleaning_pipeline_detects_all_intentional_anomalies() -> None:
    dataset = run_cleaning_pipeline(_samples_dir(), spark=None)
    report = dataset.quality_report
    anomalies = report.anomalies

    assert report.total_raw_records == 915
    assert report.total_cleaned_records == 910
    assert report.raw_row_count == 915
    assert report.cleaned_row_count == 910
    assert report.rows_removed == 5
    assert anomalies.duplicate_rows_removed == 5
    assert anomalies.duplicate_rows_detected == 5
    assert len(anomalies.duplicate_ids) == 5

    assert anomalies.swapped_coordinates_fixed == 3
    assert anomalies.inverted_coordinates_detected == 3
    assert len(anomalies.inverted_coordinates_details) == 3
    for fix in anomalies.inverted_coordinates_details:
        assert 10.0 <= fix.corrected_latitud <= 12.0
        assert -76.0 <= fix.corrected_longitud <= -74.0

    assert anomalies.uppercase_barrios_normalized == 6
    assert anomalies.uppercase_barrios_detected == 6
    normalized_values = {b.normalized_value for b in anomalies.uppercase_barrios_details}
    assert "Villa del Sol" in normalized_values
    assert "La Esperanza" in normalized_values

    assert anomalies.missing_estado_estructural == 22
    assert anomalies.missing_material_predominante == 15
    assert anomalies.imputation_value == IMPUTATION_VALUE

    assert anomalies.new_constructions_2026 == 41
    assert anomalies.new_builds_2026_total == 41
    assert anomalies.new_builds_2026_without_visit == 30
    assert anomalies.new_builds_2026_with_visit == 11


def test_cleaned_inmuebles_invariants() -> None:
    dataset = run_cleaning_pipeline(_samples_dir(), spark=None)
    ids = [row["id_inmueble"] for row in dataset.inmuebles]
    assert len(ids) == len(set(ids)) == 910

    for row in dataset.inmuebles:
        assert 10.0 <= row["latitud"] <= 12.0
        assert -76.0 <= row["longitud"] <= -74.0
        assert not is_uppercase_barrio(row["barrio"])
        assert row["estado_estructural"] != ""
        assert row["material_predominante"] != ""
