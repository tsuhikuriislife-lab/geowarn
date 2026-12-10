# GeoWarn

> **Plataforma de prevención de desastres, auditoría de riesgo socioeconómico y alertas tempranas**  
> *Disaster prevention, socioeconomic risk auditing, and early-warning platform*

GeoWarn integra un mapa de riesgo interactivo con globo 3D, procesamiento y limpieza de datos con PySpark, comunicación de riesgo asistida por IA local (**Tether QVAC / QVAC Psy**) y despacho multicanal de alertas (**Email, SMS y WhatsApp**), utilizando el dataset sintético del reto **"Territorio Previene"** (`sample_datos_reto_prevencion (1)/`).

---

## Arquitectura y Servicios / Services Overview

| Servicio / Service | Ruta / Path | Tecnología / Stack | Puerto / Port | Health Check |
| :--- | :--- | :--- | :---: | :--- |
| **Frontend** | `frontend/` | React + Vite + Leaflet + Three.js | `3000` | `GET /health` *(o UI en `/`)* |
| **Data Processing** | `services/data-processing/` | Python + FastAPI + PySpark | `8001` | `GET http://localhost:8001/health` |
| **AI (Tether QVAC)** | `services/ai-qvac/` | Tether QVAC + QVAC Psy (`stub` / `local`) | `8002` | `GET http://localhost:8002/health` |
| **Auth** | `services/auth/` | Express + PostgreSQL + Redis (cookies `HttpOnly`) | `8004` | `GET http://localhost:8004/health` |
| **Notifications** | `services/notifications/` | Multi-channel (Email / SMS / WhatsApp, `DRY_RUN=true`) | `8003` | `GET http://localhost:8003/health` |

Para el diseño detallado, diagramas y decisiones técnicas, consulta:
- [docs/architecture.md](docs/architecture.md) — Arquitectura del sistema, modelo de datos y cálculo de riesgo multifactorial.
- [docs/api-contracts.md](docs/api-contracts.md) — Contratos REST, endpoints, payloads y convenciones entre servicios.
- [docs/prediccion-y-comunidad.md](docs/prediccion-y-comunidad.md) — Predicción, módulo de comunidad, botón de emergencia y familias.

---

## Entregables del reto

| Entregable | Dónde está |
| :--- | :--- |
| 1. Prototipo | Este repositorio; ver [Inicio rápido](#inicio-rápido--quick-start) |
| 2. Modelo de riesgo | `entregables/Modelo_de_riesgo_GeoWarn.pdf` (igual a [docs/modelo-y-plan.md](docs/modelo-y-plan.md)) y `entregables/resultados_riesgo.csv` |
| 3. Plan por zona | Pestaña «Plan» y `entregables/plan_prevencion.csv` |
| 4. Integración | `entregables/Documento_de_integracion_GeoWarn.pdf` (y `.docx`) |

### Innovación: predice, prepara y actúa sin internet

La inteligencia trabaja antes de la emergencia; durante la emergencia, trabaja la comunidad.

1. **Predice:** estima la probabilidad de un nuevo evento en 90 días y ordena las zonas. Comprobado con la historia 2019-2026 (1.302 comparaciones): estimó 17,3 % y ocurrió 17,8 %.
2. **Prepara:** la pestaña «Comunidad» da a cada zona un punto de encuentro, señales de silbato y una ficha para imprimir.
3. **Actúa:** un código corto por SMS o radio, como `GW ZI-04 ROJO OK`, actualiza el tablero.
4. **Alerta:** cualquier persona puede pulsar «Emergencia»; todos ven la zona animada y la ruta ficticia al punto de encuentro. Las familias pueden inscribirse como voluntarias.

Detalle y límites: [docs/prediccion-y-comunidad.md](docs/prediccion-y-comunidad.md).

Los puntos de encuentro, los caminos y las casas centinela son **ficticios, solo para la demostración**. La página no envía ni recibe SMS: el equipo o campo escribe el código recibido.

**Bonus:** alertas por zona y a hogares (simuladas), aviso por lluvia, ficha imprimible, costeo, construcciones nuevas, agenda de visitas, vista para familias, reportes ciudadanos y avisos de emergencia.

---

## Dataset Sintético / Sample Dataset (Read-Only)

El directorio `sample_datos_reto_prevencion (1)/` es **de solo lectura** y contiene datos 100% sintéticos en WGS84 (`EPSG:4326`), UTF-8:

| Archivo | Registros | Propósito |
| :--- | :---: | :--- |
| `inmuebles.csv` | 915 *(910 + 5 duplicados)* | Ubicación, amenaza, vulnerabilidad física y exposición por inmueble. |
| `hogares.csv` | 1.220 | Composición del hogar, grupo SISBEN, tenencia, canal preferido y `acepta_notificaciones`. |
| `zonas_amenaza.geojson` | 35 features | 14 zonas (7 inundación, 5 deslizamiento, 2 incendio forestal) con polígonos alta/media y cauces. |
| `eventos_historicos.csv` | 140 | Emergencias históricas (2015–2026) con lluvia 24h y afectaciones. |
| `estaciones_lluvia.csv` | 4 | Estaciones pluviométricas y zonas cubiertas. |
| `lluvia_horaria_sep2026.csv` | 2.880 | Series horarias de precipitación para alertas tempranas. |
| `costos_referencia.csv` | 8 | Costos ficticios de mitigación vs. reubicación. |
| `diccionario_de_datos.csv` | — | Diccionario oficial de campos. |

### Anomalías de Calidad de Datos (Auditadas por `data-processing`)
El dataset incluye errores intencionales que el pipeline de PySpark detecta, reporta y corrige:
1. **5 filas duplicadas** en `inmuebles.csv`.
2. **3 inmuebles** con latitud y longitud invertidas.
3. **6 barrios** escritos en MAYÚSCULAS.
4. **Valores faltantes** en `estado_estructural` (22) y `material_predominante` (15).
5. **41 inmuebles** con `anio_construccion_aprox = 2026` (construcciones nuevas en zona de amenaza, en su mayoría sin visita técnica).

---

## Inicio Rápido / Quick Start

### 1. Variables de entorno / Environment Setup

Copia el archivo de ejemplo en la raíz del repositorio:

```bash
cp .env.example .env
```

En PowerShell (Windows):

```powershell
Copy-Item .env.example .env
```

> **Nota:** Por defecto, `QVAC_RUNTIME_MODE=stub` y `DRY_RUN=true` están habilitados para ejecutar toda la plataforma localmente sin descargar pesos de modelos ni requerir credenciales reales de SMTP/Twilio/WhatsApp.

### 2. Ejecutar con Docker Compose / Run with Docker Compose

Asegúrate de tener Docker Desktop / Docker Engine con Compose v2 instalado:

```bash
docker compose up --build
```

El dataset sintético se monta automáticamente en modo solo lectura en `/data/samples` dentro de los contenedores.

Una vez iniciados los servicios:
- **Frontend (mapa, globo 3D y plan de prevención):** `http://localhost:3000`
- **Data Processing API:** `http://localhost:8001/health`
- **AI QVAC API:** `http://localhost:8002/health`
- **Notifications API:** `http://localhost:8003/health`
- **Auth API:** `http://localhost:8004/health`

### Cómo entrar

| Usuario | Cómo entra |
| :--- | :--- |
| Público | Sin cuenta |
| Familia | Entrar → Soy familia: código de la casa y clave. El equipo la crea en «Casas» → «Agregar familia» |
| Equipo y campo | Entrar → Equipo o campo: `equipo@geowarn.local` o `campo@geowarn.local`, con la contraseña del equipo del proyecto |

Las cuentas de demostración se crean al iniciar (`SEED_DEMO_USERS`) y el registro público está cerrado. Antes de un uso real hay que cambiar sus contraseñas y los secretos `JWT_*`.

### Sin Docker (Linux o macOS)

Hace falta Python 3.10+ y Node 20+. Java no es necesario. Abre una terminal por servicio, desde la raíz del repositorio:

```bash
# 1. Datos y riesgo (puerto 8001)
cd services/data-processing
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
printf 'ENGINE_MODE=python\nGEOWARN_KEYS=equipo:ELIGE-UNA,campo:ELIGE-OTRA\n' > .env   # solo la primera vez
.venv/bin/uvicorn app.main:app --env-file .env --port 8001
```

```bash
# 2. Página web (puerto 3000)
cd frontend && npm ci && npm run dev
```

```bash
# 3. Notificaciones, en modo de prueba (puerto 8003)
cd services/notifications && npm ci && npm run dev
```

```bash
# 4. Textos con IA, opcional (puerto 8002)
cd services/ai-qvac && npm ci && npm run dev
```

Abre `http://localhost:3000`. Así funciona la vista pública. El equipo y campo entran con correo y contraseña, así que necesitan además el servicio `services/auth` con PostgreSQL y Redis; lo más simple es usar Docker. Las claves de `GEOWARN_KEYS` sirven para llamar a la API directamente.

### 3. Ejecución Local por Servicio / Local Development

Cada servicio cuenta con su propio `README.md` y `.env.example` en su directorio:

- **Frontend (`frontend/`):** Node.js 20+ (`npm ci && npm run dev` en puerto `3000`).
- **Data Processing (`services/data-processing/`):** Python 3.10+, FastAPI, Uvicorn y PySpark (Java 11/17 requerido para Spark; incluye soporte local/fallback para pruebas en Windows).
- **AI QVAC (`services/ai-qvac/`):** Puerto `8002`, modo `stub` por defecto o `local` con modelo QVAC Psy.
- **Notifications (`services/notifications/`):** Puerto `8003`, modo `DRY_RUN=true` por defecto.

---

## Estructura del Proyecto / Repository Structure

```text
geowarn/
├── .env.example                          # Plantilla global de variables de entorno
├── .gitignore                            # Exclusiones de Git (Node, Python, Spark, modelos, .env)
├── docker-compose.yml                    # Orquestación de todos los servicios + volumen /data/samples
├── README.md                             # Guía principal del proyecto
├── docs/
│   ├── architecture.md                   # Arquitectura, diagramas y modelo de riesgo
│   ├── modelo-y-plan.md                  # Modelo de riesgo y plan
│   ├── prediccion-y-comunidad.md         # Predicción, comunidad y emergencias
│   └── api-contracts.md                  # Especificación de contratos REST entre servicios
├── frontend/                             # Aplicación web (mapa, globo 3D y plan de prevención)
├── services/
│   ├── data-processing/                  # Microservicio Python + FastAPI + PySpark (puerto 8001)
│   ├── ai-qvac/                          # Microservicio Tether QVAC + QVAC Psy (puerto 8002)
│   ├── auth/                             # Inicio de sesión (puerto 8004)
│   └── notifications/                    # Microservicio Email, SMS y WhatsApp (puerto 8003)
└── sample_datos_reto_prevencion (1)/     # Dataset sintético (SOLO LECTURA)
```

---

## Principios de Privacidad y Datos / Privacy & Habeas Data

- Todos los datos en `sample_datos_reto_prevencion (1)/` son **100% sintéticos** y no contienen PII real (`telefono_enmascarado`).
- El despacho de alertas respeta el campo `acepta_notificaciones` (habeas data) definido en `hogares.csv`.
- La integración con **Tether QVAC / QVAC Psy** prioriza la inferencia local/on-device para evitar exponer datos socioeconómicos sensibles a APIs externas.
