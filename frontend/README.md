# GeoWarn · Frontend

Página web de GeoWarn: mapa de riesgo, plan de prevención y alertas. Usa **React, TypeScript, Vite, Leaflet** (mapa) y **Three.js** (globo 3D).

## Qué incluye

- **Cuatro vistas según quién entra:**
  - **Público**, sin clave: totales por zona, plan de prevención, consulta de una casa por su código y reporte anónimo de lo que falta en el mapa.
  - **Familia:** solo su casa, su próxima visita y el historial de su casa y su zona.
  - **Funcionario de campo:** registra y agenda visitas a casas y zonas, también sin internet.
  - **Equipo responsable de la prevención del riesgo:** todas las casas, los datos, las alertas y los reportes ciudadanos.
- **Registros** (`RecordsPanel`): histórico de eventos y visitas por zonas e inmuebles, con buscador y filtros.
- **Emergencia:** botón para llamar al 123; las familias también pueden avisar al equipo.
- **Mapa** (`MapPanel`): zonas de amenaza y casas por nivel de riesgo, con capas, varios mapas de fondo y simulación de emergencia.
- **Globo 3D** (`GlobeView`): la Tierra gira una vez cada 1:45, con animación de zoom entre el mapa y el globo.
- **Panel lateral:** se puede ocultar o ampliar a toda la pantalla con «Ampliar».
- **Plan de prevención** (`PlanPanel`): medidas, costos y orden de atención.
- **Accesibilidad:** modo claro y oscuro, dos modos para daltonismo (letras y figuras) y tutorial.

## Cómo ejecutarlo

Necesita Node 20 o superior.

```bash
npm ci
npm run dev
```

Abre `http://localhost:3000`. Si los servicios no están en sus puertos habituales, copia `.env.example` a `.env` y cambia las direcciones.

## Comandos

| Comando | Para qué sirve |
| :--- | :--- |
| `npm run dev` | Inicia la página en el puerto `3000` |
| `npm run build` | Revisa los tipos y genera la versión final en `dist/` |
| `npm run start` | Sirve `dist/` en el puerto `3000` |
| `npm run typecheck` | Solo revisa los tipos |
| `npm test` | Ejecuta las pruebas |

Con `dev`, `preview` y `start`, `GET /health` responde si el servicio está activo.

## Cómo funciona el globo

- **Se crea una sola vez.** `MapPanel` lo prepara poco después de cargar las zonas. Al cerrarlo se oculta, pero no se destruye, para que abrirlo sea inmediato.
- **No congela la página.** `utils/globe.worker.ts` pinta el mapamundi en un proceso aparte. Al cambiar de modo, la tarjeta gráfica solo cambia los colores (`utils/globeScene.ts`).
- **No descarga nada de otros sitios.** El contorno de los continentes está en `public/data/continentes.json` y viene de [Natural Earth](https://www.naturalearthdata.com/), de dominio público.
- Si el equipo no puede mostrar 3D, aparece un aviso y el mapa sigue funcionando.
