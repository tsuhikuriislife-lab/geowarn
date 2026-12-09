import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";

describe("GeoWarn Notifications REST API", () => {
  function buildTestApp() {
    const config = loadConfig({
      PORT: "8003",
      DRY_RUN: "true",
      CORS_ORIGINS: "http://localhost:3000",
    });
    return createApp({ config });
  }

  it("GET /health reports enabled channels and dry_run status", async () => {
    const { app } = buildTestApp();
    const res = await request(app).get("/health");

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      status: "ok",
      service: "notifications",
      dry_run: true,
      channels: {
        email: true,
        sms: true,
        whatsapp: true,
      },
    });
  });

  it("POST /api/v1/notifications/send dispatches email, sms, and whatsapp in DRY_RUN", async () => {
    const { app } = buildTestApp();

    const emailRes = await request(app).post("/api/v1/notifications/send").send({
      channel: "email",
      recipient: "alcaldia@geowarn.local",
      subject: "Alerta preventiva ZI-01",
      message: "Se activa alerta por lluvias intensas.",
      severity: "alta",
      metadata: { id_zona: "ZI-01" },
    });
    expect(emailRes.status).toBe(201);
    expect(emailRes.body).toMatchObject({
      channel: "email",
      recipient: "alcaldia@geowarn.local",
      status: "simulated",
      dry_run: true,
    });

    const smsRes = await request(app).post("/api/v1/notifications/send").send({
      channel: "sms",
      recipient: "+573104427000",
      message: "Alerta temprana GeoWarn: posible desbordamiento.",
      severity: "alta",
      metadata: { id_hogar: "HOG-00014" },
    });
    expect(smsRes.status).toBe(201);
    expect(smsRes.body).toMatchObject({
      channel: "sms",
      status: "simulated",
      dry_run: true,
    });

    const waRes = await request(app).post("/api/v1/notifications/send").send({
      channel: "whatsapp",
      recipient: "+573049166000",
      message: "Mantenga la calma. Lluvias intensas en su sector.",
      severity: "critica",
      template_id: "inundacion_alerta",
      template_vars: { zone_id: "ZI-01", barrio: "San Isidro" },
      metadata: { id_hogar: "HOG-00003", id_zona: "ZI-01" },
    });
    expect(waRes.status).toBe(201);
    expect(waRes.body).toMatchObject({
      channel: "whatsapp",
      status: "simulated",
      dry_run: true,
    });
    expect(waRes.body.message).toContain("San Isidro");
  });

  it("POST /api/v1/notifications/send rejects invalid payloads with standard error format", async () => {
    const { app } = buildTestApp();

    const res = await request(app).post("/api/v1/notifications/send").send({
      channel: "email",
      recipient: "not-valid-email",
      message: "Test",
    });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("validation_error");
  });

  it("POST /api/v1/notifications/broadcast handles channels, habeas data opt-out, Llamada fallback, and Visita presencial", async () => {
    const { app } = buildTestApp();

    const res = await request(app)
      .post("/api/v1/notifications/broadcast")
      .send({
        severity: "alta",
        zone_id: "ZI-01",
        hazard_type: "inundacion",
        subject: "Alerta temprana — Zona ZI-01",
        message: "Se recomienda evacuación preventiva hacia el punto seguro.",
        recipients: [
          {
            id_hogar: "HOG-00003",
            channel: "WhatsApp",
            address: "304***9166",
            acepta_notificaciones: true,
          },
          {
            id_hogar: "HOG-00002",
            channel: "SMS",
            address: "307***4750",
            acepta_notificaciones: false,
          },
          {
            id_hogar: "HOG-00005",
            canal_contacto_preferido: "Llamada",
            telefono_enmascarado: "323***8927",
            acepta_notificaciones: true,
          },
          {
            id_hogar: "HOG-00001",
            canal_contacto_preferido: "Visita presencial",
            telefono_enmascarado: "314***6696",
            acepta_notificaciones: true,
          },
          {
            id_hogar: "COORD-01",
            channel: "email",
            address: "gestionriesgo@geowarn.local",
            acepta_notificaciones: true,
          },
        ],
      });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      dry_run: true,
      severity: "alta",
      total: 5,
      sent: 3,
      skipped: 2,
      failed: 0,
    });

    const byId = Object.fromEntries(
      res.body.results.map((r: { id_hogar: string }) => [r.id_hogar, r]),
    );

    expect(byId["HOG-00003"]).toMatchObject({
      resolved_channel: "whatsapp",
      status: "simulated",
    });
    expect(byId["HOG-00002"]).toMatchObject({
      status: "skipped",
      reason: "habeas_data_opt_out",
    });
    expect(byId["HOG-00005"]).toMatchObject({
      resolved_channel: "sms",
      status: "simulated",
    });
    expect(byId["HOG-00001"]).toMatchObject({
      status: "skipped",
      reason: "requires_field_visit",
      manual_escalation: true,
    });
    expect(byId["COORD-01"]).toMatchObject({
      resolved_channel: "email",
      status: "simulated",
    });

    // Audit history should contain the 3 dispatched notifications
    const histRes = await request(app).get("/api/v1/notifications/history");
    expect(histRes.status).toBe(200);
    expect(histRes.body.total).toBe(3);

    const waHistRes = await request(app).get(
      "/api/v1/notifications/history?channel=whatsapp&limit=10",
    );
    expect(waHistRes.status).toBe(200);
    expect(waHistRes.body.total).toBe(1);
    expect(waHistRes.body.items[0].metadata.id_hogar).toBe("HOG-00003");
  });

  it("GET /api/v1/notifications/templates returns available alert templates", async () => {
    const { app } = buildTestApp();
    const res = await request(app).get("/api/v1/notifications/templates");
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.templates)).toBe(true);
    expect(res.body.templates.length).toBeGreaterThanOrEqual(4);
  });
});
