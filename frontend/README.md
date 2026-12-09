# GeoWarn Frontend

GeoJSON.io-inspired disaster prevention map studio and socioeconomic risk audit frontend built with **Vite + React + TypeScript + Leaflet + Turf.js + RFC 7946 GeoJSON validator**.

## Features

- **Interactive Hazard Map (`MapPanel`)**: Color-coded rendering of `zonas_amenaza.geojson` (`inundacion`, `deslizamiento`, `incendio_forestal`, `cauce`, `nivel_amenaza` `alta`/`media`) with toggleable layers, basemap switcher, feature popups, and click-to-add GeoJSON points.
- **Live GeoJSON Code Editor & Validator (`GeoJsonEditorPanel`)**: Bidirectional sync with the map, real-time RFC 7946 schema & WGS84 coordinate validation, live geospatial metrics via `@turf/turf` (feature count, hazard area km², waterway length km, WGS84 bounding box), prettify/format, drag-and-drop `.geojson` import, and `.geojson` export.
- **Interactive Feature Table (`FeatureTablePanel`)**: Searchable GeoJSON.io-style attribute table with click-to-zoom, inline property editing (`nivel_amenaza`, `umbral_lluvia_mm_h`), and feature deletion.
- **Audit & Socioeconomic Risk Panel (`AuditRiskPanel`)**: Consumes all 3 GeoWarn microservices (`VITE_DATA_API_URL`, `VITE_AI_API_URL`, `VITE_NOTIFICATIONS_API_URL`) with graceful fallback preview so the UI works immediately even before backends are running.
- **Health Endpoint**: Exposes `GET /health` on port `3000` in dev, preview, and production (`server.mjs`).

## Quick Start

```bash
cp .env.example .env
npm install
npm run dev
```

App runs on `http://localhost:3000` (health check at `http://localhost:3000/health`).

## Scripts

- `npm run dev` — Start Vite dev server on port `3000`
- `npm run build` — Run TypeScript typecheck (`tsc --noEmit`) + production Vite bundle
- `npm run start` — Serve built `dist/` + `GET /health` via Node.js (`server.mjs`) on port `3000`
- `npm run typecheck` — TypeScript check only
- `npm test` — Run Vitest unit tests
