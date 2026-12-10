# GeoWarn — Arquitectura del Sistema / System Architecture

## 1. Visión General / System Overview

**GeoWarn** es una plataforma modular basada en microservicios para:
1. **Auditar la calidad de datos** territoriales y detectar anomalías en registros catastrales y de riesgo.
2. **Calcular riesgo multifactorial** combinando amenaza física, vulnerabilidad estructural y vulnerabilidad socioeconómica (`nivel_amenaza != riesgo`).
3. **Visualizar el riesgo en un mapa interactivo y un globo 3D**, con el plan de prevención y sus costos.
4. **Generar resúmenes de auditoría y mensajes de alerta temprana empáticos** mediante **Tether QVAC / QVAC Psy** con inferencia local orientada a la privacidad.
5. **Despachar alertas multicanal** (Email, SMS, WhatsApp) respetando preferencias de canal y consentimiento (`acepta_notificaciones`).

### Diagrama de Arquitectura

```mermaid
flowchart LR
    User["Analista / Gestor del Riesgo"] --> FE["frontend (Node.js + Vite :3000)\nMapa + Globo 3D + Plan de prevención"]

    FE -->|HTTP REST| DATA["services/data-processing (:8001)\nFastAPI + PySpark ETL & Risk Engine"]
    FE -->|HTTP REST| AI["services/ai-qvac (:8002)\nTether QVAC + QVAC Psy"]
    FE -->|HTTP REST| NOTIF["services/notifications (:8003)\nEmail / SMS / WhatsApp"]

    FE -->|Correo y contraseña| AUTH["services/auth (:8004)\nPostgreSQL + Redis"]
    DATA -.->|Comprueba la sesión| AUTH

    DATA -->|Read-Only Mount| SAMPLES[("sample_datos_reto_prevencion (1)/\n(/data/samples en Docker)")]
    NOTIF -.->|Read-Only Reference| SAMPLES
    FE -.->|Sample GeoJSON Preview| SAMPLES

    AI -->|stub / local| QVAC["QVAC Psy Runtime\n(On-device / Local Inference)"]
    NOTIF -->|DRY_RUN / Live| CHANNELS["SMTP / Twilio SMS / WhatsApp API"]
```

---

## 2. Modelo de Dominio y Datos / Domain & Data Model

El dataset sintético (`sample_datos_reto_prevencion (1)/`, proyección WGS84 / `EPSG:4326`) relaciona zonas de amenaza geográficas con inmuebles, hogares, eventos históricos y estaciones de lluvia:

```mermaid
erDiagram
    ZONAS_AMENAZA ||--o{ INMUEBLES : "id_zona"
    INMUEBLES ||--o{ HOGARES : "id_inmueble"
    ZONAS_AMENAZA ||--o{ EVENTOS_HISTORICOS : "id_zona"
    ESTACIONES_LLUVIA ||--o{ LLUVIA_HORARIA : "id_estacion"
    ESTACIONES_LLUVIA }o--o{ ZONAS_AMENAZA : "zonas_cubiertas"

    ZONAS_AMENAZA {
        string id_zona PK
        string nombre_zona
        string elemento "zona | cauce"
        string tipo_amenaza "inundacion | deslizamiento | incendio_forestal"
        string nivel_amenaza "alta | media"
        int umbral_lluvia_mm_h
    }

    INMUEBLES {
        string id_inmueble PK
        string id_zona FK
        string barrio
        float latitud
        float longitud
        string nivel_amenaza
        string material_predominante
        string estado_estructural
        string tipo_ocupacion "Formal | Informal"
        int anio_construccion_aprox
        int eventos_previos
        int num_personas
    }

    HOGARES {
        string id_hogar PK
        string id_inmueble FK
        string grupo_sisben "A | B | C | D | Sin encuesta"
        string tenencia
        int menores_5
        int adultos_mayores
        int personas_discapacidad
        string canal_contacto_preferido "WhatsApp | Llamada | SMS | Visita presencial"
        boolean acepta_notificaciones
    }

    EVENTOS_HISTORICOS {
        string id_evento PK
        string id_zona FK
        date fecha
        string tipo_evento
        float lluvia_mm_24h
        int viviendas_afectadas
        int personas_afectadas
    }

    ESTACIONES_LLUVIA {
        string id_estacion PK
        string nombre
        string zonas_cubiertas
    }

    LLUVIA_HORARIA {
        string id_estacion FK
        datetime fecha_hora
        float lluvia_mm
    }
```

---

## 3. Modelo de Riesgo Multifactorial (`nivel_amenaza != riesgo`)

Un principio central de GeoWarn es distinguir entre **amenaza del sitio** (`nivel_amenaza`) y **riesgo real**, el cual integra tres dimensiones explicables:

1. **Amenaza (Hazard):**
   - `nivel_amenaza` (`alta`, `media`, `baja`)
   - Proximidad y topografía: `distancia_cauce_m` (inundación), `distancia_vegetacion_m` (incendio), `pendiente_terreno_pct` (deslizamiento)
   - Historial de la zona en `eventos_historicos.csv` y umbrales de lluvia (`umbral_lluvia_mm_h`)
2. **Vulnerabilidad Física (Physical Vulnerability):**
   - `material_predominante` (e.g., *Materiales recuperados*, *Madera*, *Bahareque* vs. *Bloque/concreto*)
   - `estado_estructural` (*Malo*, *Regular*, *Bueno*)
   - `tipo_ocupacion` (*Informal* vs. *Formal*)
   - Mitigación existente: `tiene_alcantarillado`, `tiene_muro_contencion`
   - Recurrencia: `eventos_previos`, nuevas construcciones sin visita técnica (`anio_construccion_aprox = 2026`, `fecha_ultima_visita` vacío)
3. **Vulnerabilidad Social y Exposición (Social Vulnerability & Exposure):**
   - Densidad y composición: `num_personas`, `menores_5`, `adultos_mayores`, `personas_discapacidad`
   - Capacidad socioeconómica: `grupo_sisben` (especialmente grupos `A` y `B`), `estrato`, `tenencia`

---

## 4. Responsabilidades por Componente

### 4.1 `frontend/` (Puerto `3000`)
- **Mapa Interactivo:** Renderiza `zonas_amenaza.geojson` (inundación, deslizamiento, incendio forestal y cauces) y puntos de riesgo enriquecidos (`GET /api/v1/geojson/risk-points`) con capas activables/desactivables.
- **Globo 3D (Three.js):** La Tierra en rotación, con animación de zoom hacia el mapa. Se crea una sola vez y se pinta fuera del hilo principal (Web Worker), para no congelar la página.
- **Vistas por rol:** Público (datos agregados y reportes), Familia (su casa e historial), Funcionario de campo (visitas y registros) y Equipo responsable (todo). Las visitas hechas sin internet se envían al volver la conexión.
- **Comunidad y emergencias:** Puntos de encuentro y caminos ficticios, códigos por SMS o radio, fichas imprimibles, voluntarios y botón de emergencia. La página consulta las alertas activas cada 8 segundos. Detalle en [prediccion-y-comunidad.md](prediccion-y-comunidad.md).
- **Plan de prevención y accesibilidad:** Medidas, costos y orden de atención; panel ampliable a toda la pantalla, modo oscuro y modos para daltonismo.
- **Panel de Auditoría Socioeconómica y Alertas:** Consume los microservicios vía `VITE_DATA_API_URL`, `VITE_AI_API_URL` y `VITE_NOTIFICATIONS_API_URL`, con fallback local para operar incluso sin backends activos.

### 4.2 `services/data-processing/` (Puerto `8001`)
- **Predicción:** Probabilidad de un evento por zona en 90 días, comprobada con la historia.
- **Registros compartidos (SQLite):** Visitas, reportes ciudadanos, avisos y alertas de emergencia, códigos de centinela, voluntarios y casas agregadas. Los permisos de cada usuario se comprueban aquí.
- **Motor ETL con PySpark:** Ingesta y limpieza reproducible del dataset sintético, detectando y corrigiendo:
  - 5 filas duplicadas en `inmuebles.csv`
  - 3 pares de coordenadas `latitud`/`longitud` invertidas
  - 6 nombres de `barrio` en MAYÚSCULAS (normalización)
  - Valores nulos en `estado_estructural` (22) y `material_predominante` (15)
  - 41 construcciones nuevas (`anio_construccion_aprox = 2026`) en zonas de amenaza
- **Motor de Auditoría y Riesgo:** Calcula puntajes de riesgo explicables, resúmenes agregados por zona/barrio/SISBEN y exporta `FeatureCollection` GeoJSON.
- **Monitoreo Pluviométrico:** Cruza `estaciones_lluvia.csv`, `lluvia_horaria_sep2026.csv` y `umbral_lluvia_mm_h` para emitir indicadores de alerta temprana.

### 4.3 `services/ai-qvac/` (Puerto `8002`)
- **Integración con Tether QVAC y QVAC Psy:** Diseñado bajo un paradigma de inferencia local / peer-to-peer / on-device para preservar la privacidad de datos socioeconómicos y comunitarios.
- **Modos de Ejecución:**
  - `QVAC_RUNTIME_MODE=stub`: Modo determinista y ligero para desarrollo y CI/CD sin descargar pesos de modelos.
  - `QVAC_RUNTIME_MODE=local`: Adaptador listo para conectar el runtime local de QVAC y los pesos configurados en `QVAC_MODEL_PATH` (`QVAC_MODEL_ID=qvac-psy`).
- **Capacidades:**
  - Generación de resúmenes ejecutivos y comunitarios de auditoría de riesgo en lenguaje claro.
  - Redacción de mensajes de alerta temprana empáticos, accesibles y diseñados para reducir el pánico (adaptados a adultos mayores, hogares con menores de 5 años o personas con discapacidad).

### 4.4 `services/notifications/` (Puerto `8003`)
- **Proveedores Desacoplados (Pluggable Providers):**
  - **Email:** SMTP (Nodemailer / SMTP client)
  - **SMS:** Adaptador Twilio
  - **WhatsApp:** Adaptador Twilio WhatsApp / Meta WhatsApp Cloud API
- **Modo Sandbox por Defecto (`DRY_RUN=true`):** Permite probar envíos individuales y masivos (`broadcast`), registrar resultados en memoria y auditar el historial (`GET /api/v1/notifications/history`) sin credenciales reales ni envíos accidentales.
- **Respeto de Habeas Data:** Soporta filtrado por consentimiento (`acepta_notificaciones`) y enrutamiento por canal preferido del hogar.

### 4.5 `services/auth/` (Puerto `8004`)
- **Inicio de sesión** del equipo y de campo, con cookies `HttpOnly`, cuentas en PostgreSQL y sesiones en Redis. El registro público está cerrado.
- `data-processing` y `notifications` comprueban cada sesión antes de responder datos privados.

---

## 5. Flujo End-to-End de Alerta Temprana

```mermaid
sequenceDiagram
    participant FE as Frontend (:3000)
    participant DATA as Data Processing (:8001)
    participant AI as AI QVAC (:8002)
    participant NOTIF as Notifications (:8003)

    FE->>DATA: GET /api/v1/early-warning/rainfall & /audit/risk-summary
    DATA-->>FE: Zonas sobre umbral + hogares vulnerables expuestos
    FE->>AI: POST /api/v1/alerts/craft-message (zona, severidad, perfil hogar)
    AI-->>FE: Mensaje accesible y reductor de pánico (WhatsApp/SMS/Email)
    FE->>NOTIF: POST /api/v1/notifications/broadcast (destinatarios + mensaje)
    NOTIF-->>FE: Reporte de despacho por destinatario (DRY_RUN / live)
    FE->>NOTIF: GET /api/v1/notifications/history
    NOTIF-->>FE: Registro auditable de alertas enviadas
```

---

## 6. Convenciones Operativas y Despliegue

- **Red Docker:** Todos los servicios se ejecutan sobre la red bridge `geowarn-net`.
- **Volumen de Datos:** `SAMPLES_DIR` del host se monta en `/data/samples:ro` (solo lectura) para garantizar integridad del dataset.
- **Puertos Estándar:** `3000` (frontend), `8001` (data-processing), `8002` (ai-qvac), `8003` (notifications), `8004` (auth).
- **Observabilidad Básica:** Cada servicio expone `GET /health` devolviendo estado operativo y metadatos de configuración.
