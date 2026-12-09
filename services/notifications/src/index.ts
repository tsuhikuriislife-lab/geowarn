import { createApp } from "./app.js";

const { app, config } = createApp();

app.listen(config.port, "0.0.0.0", () => {
  console.log(
    JSON.stringify({
      level: config.logLevel,
      service: "notifications",
      message: `GeoWarn Notifications Service listening on port ${config.port}`,
      port: config.port,
      dry_run: config.dryRun,
      whatsapp_provider: config.whatsapp.provider,
    }),
  );
});
