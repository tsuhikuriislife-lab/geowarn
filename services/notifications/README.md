# GeoWarn — Notifications Service (`services/notifications`)

Multi-channel disaster prevention and early-warning notifications microservice for **GeoWarn** (Port `8003`).

Built with **Node.js + TypeScript + Express + Zod + Nodemailer + Twilio SDK** and designed to align with the GeoWarn synthetic household dataset (`sample_datos_reto_prevencion (1)/hogares.csv`).

## Dataset Alignment (`hogares.csv`)

In `hogares.csv` (1,220 households), contact preferences and consent are modeled with:
- `canal_contacto_preferido`:
  - `WhatsApp` (654 households) -> routed to `whatsapp`
  - `SMS` (169 households) -> routed to `sms`
  - `Llamada` (206 households) -> automated fallback to `sms` (recording `original_channel: "Llamada"` in metadata)
  - `Visita presencial` (191 households) -> flagged as `skipped` with `reason: "requires_field_visit"` and `manual_escalation: true` so municipal risk-management teams can dispatch field crews
- `telefono_enmascarado`: e.g. `300***1234` (accepted alongside E.164 numbers like `+573001234567` for safe local dry-run testing)
- `acepta_notificaciones`: Habeas Data consent flag (`True` = 992, `False` = 228). Households with `acepta_notificaciones=false` are automatically skipped (`reason: "habeas_data_opt_out"`); there is no override.
- `email`: Supported for institutional/municipal coordinators and households with email addresses.

## Pluggable Channel Providers

All three channels default to **`DRY_RUN=true`** so alerts can be tested, logged, and audited locally without real SMTP, Twilio, or Meta credentials:

1. **Email** (`src/providers/emailProvider.ts`): SMTP via `nodemailer`
2. **SMS** (`src/providers/smsProvider.ts`): Twilio Programmable SMS via `twilio` SDK
3. **WhatsApp** (`src/providers/whatsappProvider.ts`): Supports both **Twilio WhatsApp** (`WHATSAPP_PROVIDER=twilio`) and **Meta WhatsApp Cloud API** (`WHATSAPP_PROVIDER=meta`)

## REST Endpoints

- `GET /health` — Reports service status, `dry_run` flag, enabled channels (`email`, `sms`, `whatsapp`), and active provider adapters.
- `POST /api/v1/notifications/send` — Validates and dispatches a single notification to `email`, `sms`, or `whatsapp`, recording an auditable delivery entry.
- `POST /api/v1/notifications/auto-dispatch` — Alerts sample households by zone or rainfall. All routes need a team session cookie or `X-GeoWarn-Key`.
- `POST /api/v1/notifications/broadcast` — Dispatches a multi-channel alert to a list of households/recipients respecting preferred channel, severity, templates, and Habeas Data consent (`acepta_notificaciones`).
- `GET /api/v1/notifications/history` — Returns the auditable delivery log with optional query filters (`channel`, `status`, `severity`, `id_hogar`, `limit`).
- `GET /api/v1/notifications/templates` — Lists built-in Spanish GeoWarn disaster alert templates (`inundacion_alerta`, `deslizamiento_alerta`, `incendio_forestal_alerta`, `general_alerta`).

## Running Locally

```bash
cd services/notifications
cp .env.example .env
npm install
npm run dev
```

## Build & Automated Tests

```bash
npm run typecheck
npm run build
npm test
```

## Docker

```bash
docker build -t geowarn-notifications .
docker run -p 8003:8003 -e DRY_RUN=true geowarn-notifications
```
