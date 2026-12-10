# GeoWarn — Data Processing Microservice (`services/data-processing`)

Microservicio backend en **Python + FastAPI + PySpark** (puerto `8001`) encargado de la limpieza ETL, auditoría de calidad de datos, cálculo explicable de riesgo socioeconómico y resumen de alerta temprana por lluvias sobre el dataset sintético de GeoWarn (`sample_datos_reto_prevencion (1)/`).

## Arquitectura del motor (PySpark + Fallback Python)

- **Motor primario (`ENGINE_MODE=pyspark` / `auto`)**: ejecuta las transformaciones de limpieza y auditoría mediante DataFrames de **PySpark** (`app/spark_session.py`, `app/cleaning.py`), usando `dropDuplicates`, expresiones columnares (`F.when`, `F.between`, `F.upper`, `F.trim`) y agregaciones en modo `local[*]`.
- **Fallback puro en Python (`ENGINE_MODE=python` / `auto`)**: replica exactamente las mismas reglas de limpieza y auditoría utilizando únicamente la librería estándar de Python. Esto permite ejecutar pruebas unitarias y desarrollo local en Windows sin requerir `Java` ni Hadoop `winutils.exe`.

> **Nota sobre el entorno local verificado**: En el host Windows actual no se encontraron `python` ni `java` preinstalados en `PATH` (solo los alias de Microsoft Store para `python.exe`/`python3.exe` y sin distribución WSL activa). Para ejecución completa con PySpark se recomienda Docker (`Dockerfile` con Python 3.11 + OpenJDK 17) o instalar Python 3.11+ y OpenJDK 17 localmente.

## Anomalías intencionales detectadas y tratadas (`inmuebles.csv`)

1. **5 filas duplicadas** por `id_inmueble` (`INM-00033`, `INM-00122`, `INM-00210`, `INM-00307`, `INM-00739`): eliminadas (`915 -> 910` inmuebles únicos).
2. **3 inmuebles con latitud/longitud invertidas** (`INM-00067`, `INM-00142`, `INM-00259`): detectados por rango WGS84, intercambiados y marcados con `coordenadas_corregidas=true`.
3. **6 registros con `barrio` en MAYÚSCULAS** (`LA ESPERANZA` x2, `VILLA DEL SOL`, `VILLA PARAÍSO`, `ALTO BONITO`, `LOMA VERDE`): normalizados contra el catálogo canónico (`Villa del Sol`, `La Esperanza`, etc.) y marcados con `barrio_normalizado=true`.
4. **Vacíos en `estado_estructural` (22) y `material_predominante` (15)**: imputados de forma transparente con `"Sin dato"` y marcados con banderas de auditoría (`*_imputado=true`).
5. **41 construcciones nuevas (`anio_construccion_aprox = 2026`)**: marcadas con `es_construccion_nueva_2026=true` y `sin_visita_tecnica=true` (30 de 41 sin visita técnica registrada) para priorización de inspección en campo.

## Modelo explicable de riesgo socioeconómico (`0–100`)

| Componente | Peso | Variables integradas |
| --- | :---: | --- |
| **Amenaza** | **35%** | `nivel_amenaza`, `distancia_cauce_m` (inundación), `pendiente_terreno_pct` (deslizamiento), `distancia_vegetacion_m` (incendio), recurrencia e impacto en `eventos_historicos.csv`. |
| **Vulnerabilidad física** | **35%** | `material_predominante`, `estado_estructural`, `tipo_ocupacion`, `tiene_alcantarillado`, `tiene_muro_contencion`, `eventos_previos`. |
| **Vulnerabilidad social y exposición** | **30%** | `grupo_sisben`, `tenencia`, `num_personas`, `menores_5`, `adultos_mayores`, `personas_discapacidad` (cruce con `hogares.csv`). |

**Niveles de riesgo**: `critico` (`>= 75`), `alto` (`55–74.99`), `medio` (`35–54.99`), `bajo` (`< 35`). Cada inmueble incluye `factores_principales` con las razones explicables de su puntaje.

## Endpoints REST (`:8001`)

| Método | Ruta | Descripción |
| --- | --- | --- |
| `GET` | `/health` | Estado del servicio, motor activo (`pyspark` / `python-fallback`), disponibilidad de Java/PySpark y conteo de registros cargados. |
| `GET` | `/api/v1/prevention-plan` | Plan de prevención por zona, solo totales (público). |
| `GET` | `/api/v1/prevention-plan/properties` | Medida por inmueble (clave de campo o del equipo). |
| `GET` `PUT` | `/api/v1/visits` | Visitas hechas y agendadas (campo y equipo). |
| `GET` | `/api/v1/records` | Histórico de zonas e inmuebles (campo y equipo). |
| `GET` | `/api/v1/family/home` | Casa e historial de una familia. |
| `GET` | `/api/v1/predictive/catastrophes` | Predicción por zona a 90 días (equipo). |
| `GET` | `/api/v1/community` | Plan comunitario por zona (campo y equipo). |
| `GET` `POST` | `/api/v1/emergencies` | Alertas de zona (público). |
| `POST` | `/api/v1/families` | Crea el acceso de una familia (equipo). |
| `POST` | `/api/v1/reports` | Reporte anónimo de algo que falta en el mapa. |
| `GET` | `/api/v1/public/property/{id}` | Nivel de riesgo y qué hacer (público). |
| `GET` | `/api/v1/session` | Rol de la clave enviada en `X-GeoWarn-Key`. |
| `GET` | `/api/v1/audit/data-quality` | Reporte completo de anomalías detectadas y corregidas en `inmuebles.csv`. |
| `GET` | `/api/v1/audit/risk-summary` | Distribución de riesgo global, por zona, por barrio, por grupo SISBEN y población vulnerable. |
| `GET` | `/api/v1/geojson/risk-points` | GeoJSON `FeatureCollection` de inmuebles limpios enriquecidos con puntajes de riesgo y atributos socioeconómicos (soporta filtros `tipo_amenaza`, `nivel_riesgo`, `id_zona`, `barrio`, `solo_construcciones_2026`, `limit`). |
| `GET` | `/api/v1/early-warning/rainfall` | Resumen de lluvias horarias (sep 2026) por estación pluviométrica frente a los umbrales `umbral_lluvia_mm_h` de `zonas_amenaza.geojson`. |

## Ejecución local y pruebas

```bash
# 1. Crear entorno virtual e instalar dependencias
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt

# 2. Ejecutar servidor (usa PySpark si Java está disponible, o fallback Python automáticamente)
uvicorn app.main:app --host 0.0.0.0 --port 8001 --reload

# 3. Ejecutar suite de pruebas unitarias y de API
pytest -v
```

## Ejecución con Docker (Python 3.11 + OpenJDK 17 + PySpark)

```bash
docker build -t geowarn-data-processing .
docker run -p 8001:8001 \
  -v "${PWD}/../../sample_datos_reto_prevencion (1):/data/samples:ro" \
  geowarn-data-processing
```

Los permisos de cada ruta están en [docs/api-contracts.md](../../docs/api-contracts.md).

## Claves y archivos de resultados

`data-quality`, `risk-points` y `risk-summary` con filtros exigen la clave del equipo en `X-GeoWarn-Key`. Defínela en `GEOWARN_KEYS` dentro de `.env` (ver `.env.example`).

Las visitas, los reportes y los avisos se guardan en `registros/geowarn.db` (cámbialo con `GEOWARN_DB`). Borrar ese archivo también cambia las claves de las familias.

Para regenerar `entregables/` y el respaldo público del frontend: `python scripts/export_results.py`.
