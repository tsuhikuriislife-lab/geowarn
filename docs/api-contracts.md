# GeoWarn — Contratos de API / API Contracts

Este documento define las convenciones compartidas y los contratos REST de los microservicios de **GeoWarn**.

## 1. Convenciones Generales

- **Protocolo y Formato:** HTTP/1.1 JSON (`Content-Type: application/json; charset=utf-8`), salvo respuestas GeoJSON (`application/geo+json` o `application/json`).
- **CORS:** Todos los microservicios habilitan CORS para `CORS_ORIGINS` (por defecto `http://localhost:3000` y `http://127.0.0.1:3000`).
- **Versionado:** Rutas de negocio bajo prefijo `/api/v1/...`.
- **Health Check Obligatorio:** Todos los servicios exponen `GET /health` retornando HTTP `200 OK` cuando están operativos.

### URLs Base por Defecto

| Servicio | Variable en Frontend | URL Local | URL Interna Docker |
| :--- | :--- | :--- | :--- |
| `data-processing` | `VITE_DATA_API_URL` | `http://localhost:8001` | `http://data-processing:8001` |
| `ai-qvac` | `VITE_AI_API_URL` | `http://localhost:8002` | `http://ai-qvac:8002` |
| `notifications` | `VITE_NOTIFICATIONS_API_URL` | `http://localhost:8003` | `http://notifications:8003` |
| `auth` | `VITE_AUTH_API_URL` | `http://localhost:8004` | `http://auth:8004` |

### Formato Estándar de Error

```json
{
  "error": "validation_error",
  "message": "Descripción legible del error",
  "details": {}
}
```

---

## 2. Data Processing Service (`services/data-processing` — Puerto `8001`)

### `GET /health`
Verifica disponibilidad del servicio y estado del motor de procesamiento (PySpark / fallback).

**Response `200 OK`:**
```json
{
  "status": "ok",
  "service": "data-processing",
  "engine": "pyspark",
  "samples_dir": "/data/samples"
}
```

### Acceso por usuario (clave)

Las rutas privadas exigen la cookie de sesión `geowarn_access_token` (equipo y campo, ver sección 5) o el encabezado `X-GeoWarn-Key` (Ley 1581 de 2012): responden `401` sin una clave válida y `403` si ese usuario no tiene permiso.

- **Equipo responsable y funcionario de campo:** en la página, con correo y contraseña; para llamar a la API, también con claves en `GEOWARN_KEYS="equipo:clave,campo:clave"`. El nombre anterior, `funcionario`, se acepta como `equipo`.
- **Familia:** `casa:clave`, por ejemplo `483:ABCD-2345`. El servidor genera una clave distinta por casa; el equipo la consulta con `GET /api/v1/family/key/{id}`.

| Ruta | Público | Familia | Campo | Equipo |
| :--- | :---: | :---: | :---: | :---: |
| `GET /api/v1/prevention-plan` | Sí | Sí | Sí | Sí |
| `GET /api/v1/public/property/{id}` | Sí | Sí | Sí | Sí |
| `GET /api/v1/early-warning/rainfall` | Sí | Sí | Sí | Sí |
| `GET /api/v1/history/zone/{id}` | Sí | Sí | Sí | Sí |
| `POST /api/v1/reports` | Sí | Sí | Sí | Sí |
| `GET /api/v1/session` | No | Sí | Sí | Sí |
| `GET /api/v1/history/property/{id}` | No | Sí | No | Sí |
| `GET /api/v1/family/home`, `POST /api/v1/family/alert` | No | Sí, solo su casa | No | No |
| `GET /api/v1/visits`, `PUT /api/v1/visits/{id}` | No | No | Sí | Sí |
| `GET /api/v1/records` | No | No | Sí, sus casas | Sí |
| `GET /api/v1/reports` | No | No | Solo aprobados | Sí |
| `GET /api/v1/alerts`, `POST /api/v1/alerts/{id}/resolve` | No | No | Sí | Sí |
| `GET /api/v1/prevention-plan/properties` | No | No | Sí, sin datos sociales | Sí |
| `POST /api/v1/reports/{id}/resolve`, `GET /api/v1/family/key/{id}` | No | No | No | Sí |
| `GET /api/v1/audit/data-quality`, `GET /api/v1/geojson/risk-points` | No | No | No | Sí |

`GET /api/v1/audit/risk-summary` es público sin filtros; con filtros, solo para el equipo.

### `GET /api/v1/session`
Devuelve quién es: `{"rol": "equipo", "id_inmueble": null}`. El rol puede ser `equipo`, `campo` o `familia`; en este último, `id_inmueble` es su casa.

### Visitas, reportes y avisos
Se guardan en SQLite (`GEOWARN_DB`).

- `PUT /api/v1/visits/{id}`: crea o cambia una visita. El `id` lo genera quien registra (de 8 a 64 caracteres), así que reenviarla no la duplica. Cuerpo: `tipo` (`inmueble` o `zona`), `objetivo`, `estado` (`agendada`, `hecha` o `cancelada`), `fecha` (`AAAA-MM-DD HH:MM`), `resultado` y `nota`.
- `POST /api/v1/reports`: `tipo`, `latitud`, `longitud` y `descripcion` (de 10 a 300 caracteres). Máximo 5 por conexión cada 10 minutos. Queda `pendiente` hasta que el equipo envía `{"estado": "aprobado"}` o `"descartado"`.
- `POST /api/v1/family/alert`: `mensaje` opcional. Cada casa tiene un solo aviso abierto.

### Historial
`GET /api/v1/family/home`, `/history/zone/{id}` y `/history/property/{id}` nunca incluyen integrantes del hogar, notas de las visitas ni visitas a otras casas.

### Comunidad y familias
| Ruta | Quién | Qué hace |
| :--- | :--- | :--- |
| `GET /api/v1/community` | equipo, campo | Zonas por predicción, con plan y estado (campo no ve las casas centinela) |
| `GET /api/v1/community/zones/{id}` | público | Qué hacer en la zona, sin mencionar casas |
| `POST /api/v1/community/codes` | equipo, campo | `{codigo, simulacro}`; `422` si el código no es válido |
| `POST /api/v1/community/zones/{id}/close` | equipo, campo | Cierra la alerta de la zona |
| `GET /api/v1/emergencies` | público | Alertas activas, sin confirmar (vencen a los 30 minutos); SMS simulados |
| `POST /api/v1/emergencies` | público | `{id_zona}`; una familia solo alerta su zona; `429` si abusa |
| `POST /api/v1/emergencies/{id}/close` | equipo, campo | Cierra la alerta |
| `PUT /api/v1/family/volunteer` | familia | `{activo}`: se inscribe o se retira como voluntaria |
| `GET /api/v1/families` | equipo, campo | Casas agregadas |
| `POST /api/v1/families` | equipo | `{id_inmueble}` o `{nueva: {barrio, latitud, longitud}}` → `{id_inmueble, clave}` |

El registro de cuentas (`/api/v1/auth/register`) está cerrado: responde `403` salvo con `ALLOW_REGISTRATION=true`.

### `GET /api/v1/predictive/catastrophes`
Solo equipo. Probabilidad de un evento por zona en 90 días, de mayor a menor `prioridad` (probabilidad × personas expuestas). Ver [prediccion-y-comunidad.md](prediccion-y-comunidad.md).

- `comprobacion`: `comparaciones`, `estimado_pct` y `ocurrido_pct` de la prueba con la historia.
- `zonas[]`: `id_zona`, `probabilidad_pct`, `veces_lo_normal`, `eventos_historicos`, `casas_expuestas`, `personas_expuestas`, `prioridad` y `orden_predictivo`.

### `GET /api/v1/prevention-plan`
Plan por zona, solo con totales: `supuestos`, `meta` (antes y después), `medidas` (`reubicar`, `mitigar`, `vigilar`, `comunicar`) y `zonas` ordenadas por prioridad, cada una con su medida principal y justificación.

### `GET /api/v1/prevention-plan/properties`
`FeatureCollection` con puntaje, posición, medida y motivo de cada inmueble. Solo el equipo recibe la composición del hogar y el puntaje estimado después del plan.

### `GET /api/v1/public/property/{id}`
Acepta `INM-00483` o `483`. Devuelve solo zona, amenaza, `nivel_riesgo` y `que_hacer`; `404` si no existe.

### `GET /api/v1/audit/data-quality`
Retorna el reporte de auditoría de calidad de datos tras ejecutar el pipeline de detección y limpieza sobre `inmuebles.csv` y tablas relacionadas.

**Response `200 OK`:**
```json
{
  "total_raw_records": 915,
  "total_cleaned_records": 910,
  "anomalies": {
    "duplicate_rows_removed": 5,
    "swapped_coordinates_fixed": 3,
    "uppercase_barrios_normalized": 6,
    "missing_estado_estructural": 22,
    "missing_material_predominante": 15,
    "new_constructions_2026": 41
  }
}
```

### `GET /api/v1/audit/risk-summary`
Retorna la distribución del riesgo multifactorial (amenaza + vulnerabilidad física + vulnerabilidad social/exposición) agregado por zona, barrio, grupo SISBEN y poblaciones vulnerables.

**Query params opcionales:** `tipo_amenaza`, `nivel_riesgo`, `id_zona`, `barrio`.

**Response `200 OK`:**
```json
{
  "summary": {
    "total_properties": 910,
    "total_households": 1220,
    "total_people": 4120,
    "risk_distribution": {
      "critico": 120,
      "alto": 280,
      "medio": 350,
      "bajo": 160
    }
  },
  "by_zone": [],
  "by_barrio": [],
  "by_sisben": [],
  "vulnerable_populations": {
    "menores_5": 0,
    "adultos_mayores": 0,
    "personas_discapacidad": 0
  }
}
```

### `GET /api/v1/geojson/risk-points`
Retorna los inmuebles limpios y enriquecidos con puntaje de riesgo y atributos socioeconómicos como un `FeatureCollection` GeoJSON (WGS84).

**Query params opcionales:** `id_zona`, `tipo_amenaza`, `min_risk_score`, `limit`.

**Response `200 OK` (`application/geo+json` o `application/json`):**
```json
{
  "type": "FeatureCollection",
  "features": [
    {
      "type": "Feature",
      "geometry": {
        "type": "Point",
        "coordinates": [-74.7765, 10.9655]
      },
      "properties": {
        "id_inmueble": "INM-00001",
        "id_zona": "ZI-01",
        "barrio": "San Isidro",
        "tipo_amenaza": "inundacion",
        "nivel_amenaza": "alta",
        "risk_score": 0.84,
        "risk_level": "critico",
        "num_personas": 7,
        "menores_5": 1,
        "adultos_mayores": 1,
        "personas_discapacidad": 0,
        "grupo_sisben": "A"
      }
    }
  ]
}
```

### `GET /api/v1/early-warning/rainfall`
Retorna el resumen pluviométrico a partir de `estaciones_lluvia.csv` y `lluvia_horaria_sep2026.csv`, comparando lecturas contra `umbral_lluvia_mm_h` de `zonas_amenaza.geojson`.

**Response `200 OK`:**
```json
{
  "stations": [
    {
      "id_estacion": "EST-01",
      "nombre": "Estación Suroriente",
      "zonas_cubiertas": ["ZI-01", "ZI-02"],
      "max_lluvia_mm_h": 34.2,
      "exceedances_count": 3,
      "alert_status": "warning",
      "zonas_en_alerta": [
        { "id_zona": "ZI-01", "lluvia_mm": 34.2, "umbral_mm_h": 25, "fecha_hora": "2026-09-16 14:00" }
      ]
    }
  ]
}
```

`zonas_en_alerta` trae solo las zonas que superaron **su propio** umbral, con su hora de más lluvia.

---

## 3. AI Service — Tether QVAC & QVAC Psy (`services/ai-qvac` — Puerto `8002`)

### `GET /health`
Reporta el estado del servicio, el modo de ejecución QVAC (`stub` | `local`) y la disponibilidad del modelo.

**Response `200 OK`:**
```json
{
  "status": "ok",
  "service": "ai-qvac",
  "runtime_mode": "stub",
  "model_id": "qvac-psy",
  "model_ready": true
}
```

### `GET /api/v1/models`
Lista el modelo QVAC Psy configurado, sus capacidades y estado de carga.

**Response `200 OK`:**
```json
{
  "runtime_mode": "stub",
  "models": [
    {
      "id": "qvac-psy",
      "provider": "tether-qvac",
      "capabilities": ["risk-brief", "empathetic-alert-crafting"],
      "ready": true
    }
  ]
}
```

### `POST /api/v1/analyze/risk-brief`
Genera un resumen ejecutivo y comunitario en lenguaje claro con recomendaciones preventivas a partir de métricas de amenaza y vulnerabilidad socioeconómica.

**Request Body:**
```json
{
  "zone_id": "ZI-01",
  "zone_name": "Zona Inundación Cauce Norte",
  "hazard_type": "inundacion",
  "risk_level": "critico",
  "metrics": {
    "properties_count": 65,
    "households_count": 88,
    "menores_5": 24,
    "adultos_mayores": 19,
    "personas_discapacidad": 6,
    "sisben_a_b_pct": 78.5
  },
  "language": "es"
}
```

**Response `200 OK`:**
```json
{
  "model_id": "qvac-psy",
  "runtime_mode": "stub",
  "summary": "Resumen claro y empático de la situación de riesgo en ZI-01...",
  "recommendations": [
    "Priorizar visitas técnicas en viviendas con adultos mayores y menores de 5 años.",
    "Activar puntos de encuentro seguros y rutas de evacuación accesibles."
  ]
}
```

### `POST /api/v1/alerts/craft-message`
Redacta mensajes de alerta temprana accesibles y orientados a reducir el pánico, adaptados al perfil del hogar vulnerable y al canal de entrega (`whatsapp`, `sms`, `email`).

**Request Body:**
```json
{
  "zone_id": "ZI-01",
  "hazard_type": "inundacion",
  "severity": "alta",
  "channel": "whatsapp",
  "household_profile": {
    "menores_5": 1,
    "adultos_mayores": 1,
    "personas_discapacidad": 0,
    "language": "es"
  },
  "action_instructions": "Desplazarse al punto de encuentro del colegio comunitario."
}
```

**Response `200 OK`:**
```json
{
  "model_id": "qvac-psy",
  "runtime_mode": "stub",
  "channel": "whatsapp",
  "subject": "Alerta preventiva de inundación — Zona ZI-01",
  "message": "Mantenga la calma. Se registran lluvias fuertes en su sector...",
  "tone": "calm_supportive"
}
```

---

## 4. Notifications Service (`services/notifications` — Puerto `8003`)

### `GET /health`
Reporta los canales habilitados y el estado de `DRY_RUN`.

**Response `200 OK`:**
```json
{
  "status": "ok",
  "service": "notifications",
  "dry_run": true,
  "channels": {
    "email": true,
    "sms": true,
    "whatsapp": true
  }
}
```

### Acceso
Todas las rutas `/api/v1/notifications/*` exigen la `X-GeoWarn-Key` del **equipo**. El servicio la comprueba con `GET /api/v1/session` del servicio de datos: `401` sin clave válida, `403` para otro rol y `503` si no se puede comprobar.

### `POST /api/v1/notifications/send`
Envía una notificación individual por `email`, `sms` o `whatsapp` y registra el resultado para auditoría.

**Request Body:**
```json
{
  "channel": "whatsapp",
  "recipient": "+573000001234",
  "subject": "Alerta preventiva GeoWarn",
  "message": "Mantenga la calma. Lluvias intensas en Zona ZI-01.",
  "severity": "alta",
  "metadata": {
    "id_hogar": "HOG-00001",
    "id_zona": "ZI-01"
  }
}
```

**Response `200 OK` (o `201 Created`):**
```json
{
  "id": "notif-uuid",
  "channel": "whatsapp",
  "recipient": "+573000001234",
  "status": "simulated",
  "dry_run": true,
  "timestamp": "2026-09-03T15:05:00Z"
}
```

### `POST /api/v1/notifications/broadcast`
Despacha una alerta masiva multicanal a una lista de hogares/destinatarios respetando su canal preferido y nivel de severidad, retornando el estado por destinatario.

**Request Body:**
```json
{
  "severity": "alta",
  "subject": "Alerta temprana — Zona ZI-01",
  "message": "Se recomienda evacuación preventiva hacia el punto seguro.",
  "recipients": [
    {
      "id_hogar": "HOG-00001",
      "channel": "whatsapp",
      "address": "+573000001234",
      "acepta_notificaciones": true
    },
    {
      "id_hogar": "HOG-00002",
      "channel": "sms",
      "address": "+573000005678",
      "acepta_notificaciones": true
    }
  ]
}
```

**Response `200 OK`:**
```json
{
  "broadcast_id": "bcast-uuid",
  "dry_run": true,
  "total": 2,
  "sent": 2,
  "skipped": 0,
  "failed": 0,
  "results": [
    {
      "id_hogar": "HOG-00001",
      "channel": "whatsapp",
      "status": "simulated"
    },
    {
      "id_hogar": "HOG-00002",
      "channel": "sms",
      "status": "simulated"
    }
  ]
}
```

### `POST /api/v1/notifications/auto-dispatch`
Avisa a hogares de prueba, por zona (`zone_id`) o, sin ella, a las zonas cuya lluvia superó su umbral.

**Request Body:** `{ "zone_id": "ZI-01", "severity": "alta", "limit": 25 }`

Empieza por las viviendas de mayor riesgo, omite siempre a quien no aceptó avisos y cuenta aparte a quien prefiere visita.

### `GET /api/v1/notifications/history`
Retorna el historial auditable de notificaciones enviadas o simuladas.

**Query params opcionales:** `channel`, `status`, `limit`.

**Response `200 OK`:**
```json
{
  "total": 2,
  "items": [
    {
      "id": "notif-uuid",
      "channel": "whatsapp",
      "recipient": "+573000001234",
      "severity": "alta",
      "status": "simulated",
      "dry_run": true,
      "timestamp": "2026-09-03T15:05:00Z"
    }
  ]
}
```

---

## 5. Auth Service (`services/auth` — Puerto `8004`)

Cuentas en PostgreSQL con contraseña cifrada (bcrypt) y sesiones en Redis. Rol `funcionario` = equipo; rol `campo` = funcionario de campo.

| Ruta | Qué hace |
| :--- | :--- |
| `GET /health` | Estado del servicio |
| `POST /api/v1/auth/login` | `{email, password}`; deja las cookies `HttpOnly` |
| `POST /api/v1/auth/refresh` | Renueva la sesión |
| `POST /api/v1/auth/logout` | Cierra la sesión |
| `GET /api/v1/auth/me` | Usuario de la sesión |
| `POST /api/v1/auth/register` | Cerrado: `403 REGISTRATION_CLOSED`, salvo con `ALLOW_REGISTRATION=true` |

## 6. Aligeo (asistente, en `services/ai-qvac`)

- `POST /api/v1/aligeo/chat`: pregunta al asistente.
- `GET /api/v1/aligeo/history/{role}/{sessionId}`: conversación guardada.
- `POST /api/v1/aligeo/translate` y `/transcribe`: traducción y voz a texto.

`POST /api/v1/analyze/predictive-viability` sigue en el servicio, pero la página ya no lo usa: dependía de la cuenta regresiva que se retiró de la predicción.
