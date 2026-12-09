# GeoWarn AI Microservice (`services/ai-qvac`)

Backend AI microservice for **GeoWarn** built around **Tether QVAC** and the **QVAC Psy** local-first model family. It provides plain-language socioeconomic disaster-risk briefs and panic-reducing, accessible early-warning alert crafting on port `8002`.

## Why Tether QVAC & QVAC Psy?

- **On-Device, Zero-Cloud Privacy:** Tether QVAC runs open-weight models locally without external cloud APIs or API keys. For GeoWarn, this ensures sensitive household vulnerability data (SISBEN group, minors, older adults, disabilities, informal occupancy) never leaves municipal or edge infrastructure.
- **Disaster Resilience:** Because QVAC executes locally via **QVAC Fabric** (a `llama.cpp` / `ggml`-based runtime supporting Metal, Vulkan, CUDA, ROCm, and CPU) with **TurboQuant** KV-cache compression (`TBQ3_0` / `TBQ4_0`), risk communication remains operational even during disaster-induced internet outages.
- **QVAC Psy Model Family:** Tether's **QVAC Psy** umbrella includes compact, high-efficiency local models such as **BotPsy** (800M agentic/tool-calling), **MedPsy** (1.7B/4B), **VisionPsy**, **TranslatePsy**, and **TranscribePsy** — well-suited for edge disaster prevention and empathetic risk communication.

## Why Node.js + TypeScript?

1. **First-Class `@qvac/sdk` Ecosystem:** Tether's primary QVAC SDK distribution (`@qvac/sdk` from `tetherto/qvac`) targets Node.js/TypeScript and the Bare/Holepunch P2P ecosystem, using a two-tier Client–Worker architecture over QVAC Fabric.
2. **Contract Safety:** Strict TypeScript + Zod schemas guarantee clean request/response contracts with GeoWarn's `frontend` (Node.js/TS) and `services/notifications`.
3. **Flexible Local Inference Hooks:** Supports both embedded `@qvac/sdk` (`QVACClient`) and QVAC's local OpenAI-compatible worker (`qvac serve openai` via `QVAC_OPENAI_COMPAT_URL`), plus a deterministic `stub` mode for zero-weight local development and CI testing.

## Architecture

```text
services/ai-qvac/
├── src/
│   ├── config.ts                    # Environment configuration & validation
│   ├── index.ts                     # HTTP server entrypoint (port 8002)
│   ├── app.ts                       # Express app, CORS, Zod & QVAC error handlers
│   ├── types/qvac.ts                # QvacPsyProvider interface & Zod request/response schemas
│   ├── providers/
│   │   ├── factory.ts               # Selects stub vs local QVAC Psy provider
│   │   ├── prompts.ts               # System & user prompt templates for QVAC Psy
│   │   ├── stubProvider.ts          # Deterministic offline stub (no multi-GB weights needed)
│   │   └── localQvacProvider.ts     # Real Tether QVAC adapter (@qvac/sdk + OpenAI-compat bridge)
│   └── routes/
│       ├── health.ts                # GET /health
│       ├── models.ts                # GET /api/v1/models
│       ├── analyze.ts               # POST /api/v1/analyze/risk-brief
│       └── alerts.ts                # POST /api/v1/alerts/craft-message
├── tests/
│   ├── provider.test.ts             # Provider, config & local bridge unit tests
│   └── api.test.ts                  # REST API integration tests
├── .env.example
├── Dockerfile
└── package.json
```

## Endpoints

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/health` | Service health + QVAC runtime mode, model status, Fabric backend & TurboQuant config |
| `GET` | `/api/v1/models` | Configured QVAC Psy model metadata, capabilities & readiness |
| `POST` | `/api/v1/analyze/risk-brief` | Generates plain-language, empathetic disaster-prevention audit summaries & recommendations from hazard + socioeconomic metrics |
| `POST` | `/api/v1/alerts/craft-message` | Crafts calm, panic-reducing early-warning messages tailored to vulnerable households (elderly, children <5, disabilities, SISBEN A/B), including `notifications_payload_preview` ready for `services/notifications` |

## Environment Variables

Copy `.env.example` to `.env`:

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `8002` | HTTP listening port |
| `QVAC_RUNTIME_MODE` | `stub` | `stub` (deterministic offline mode) or `local` (real QVAC inference) |
| `QVAC_MODEL_ID` | `qvac-psy` | Configured QVAC Psy model identifier (e.g., `qvac-botpsy-800m`) |
| `QVAC_MODEL_PATH` | `/models/qvac-psy` | Local path to mounted GGUF model weights |
| `QVAC_FABRIC_BACKEND` | `auto` | QVAC Fabric backend (`auto`, `cpu`, `vulkan`, `metal`, `cuda`, `rocm`) |
| `QVAC_TURBOQUANT_MODE` | `TBQ4_0` | KV-cache compression (`TBQ3_0`, `TBQ4_0`, `none`) |
| `QVAC_OPENAI_COMPAT_URL` | *(empty)* | Optional local `qvac serve openai` base URL (e.g. `http://127.0.0.1:8080/v1`) |
| `CORS_ORIGINS` | `http://localhost:3000` | Comma-separated allowed origins |

## Running Locally & Testing

```bash
cd services/ai-qvac
npm install
npm run typecheck
npm run lint
npm test
npm run build
npm start
```

### Switching to Real Local QVAC Psy Inference

1. Mount your QVAC Psy GGUF weights at `QVAC_MODEL_PATH` (or run `qvac serve openai` locally).
2. Opt in to the embedded QVAC Fabric runtime by installing `@qvac/sdk` (`npm install @qvac/sdk`, loaded dynamically by `LocalQvacPsyProvider`), **or** set `QVAC_OPENAI_COMPAT_URL=http://127.0.0.1:8080/v1` to connect to a local QVAC OpenAI-compatible worker.
3. Set `QVAC_RUNTIME_MODE=local` and restart the service.
