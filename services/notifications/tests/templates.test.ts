import { describe, expect, it } from "vitest";
import { listAlertTemplates, renderAlertContent } from "../src/templates.js";
import {
  isValidRecipientForChannel,
  normalizeSeverity,
  resolveHouseholdChannel,
} from "../src/validation.js";

describe("Templates & Dataset Channel Mapping", () => {
  it("lists all GeoWarn hazard templates", () => {
    const templates = listAlertTemplates();
    const ids = templates.map((t) => t.id);
    expect(ids).toContain("inundacion_alerta");
    expect(ids).toContain("deslizamiento_alerta");
    expect(ids).toContain("incendio_forestal_alerta");
    expect(ids).toContain("general_alerta");
  });

  it("renders flood template with zone and severity badge", () => {
    const rendered = renderAlertContent({
      templateId: "inundacion_alerta",
      severity: "alta",
      message: "Lluvia supera 25 mm/h.",
      channel: "whatsapp",
      vars: { zone_id: "ZI-01", barrio: "San Isidro" },
    });

    expect(rendered.subject).toContain("ALERTA ALTA");
    expect(rendered.subject).toContain("ZI-01");
    expect(rendered.message).toContain("San Isidro");
    expect(rendered.message).toContain("Lluvia supera 25 mm/h.");
  });

  it("truncates long SMS messages to 320 characters", () => {
    const longMsg = "A".repeat(450);
    const rendered = renderAlertContent({
      severity: "critica",
      message: longMsg,
      channel: "sms",
    });
    expect(rendered.message.length).toBeLessThanOrEqual(320);
    expect(rendered.message.endsWith("...")).toBe(true);
  });

  it("maps hogares.csv canal_contacto_preferido values accurately", () => {
    expect(resolveHouseholdChannel("WhatsApp")).toMatchObject({
      channel: "whatsapp",
      fallbackApplied: false,
      requiresFieldVisit: false,
    });
    expect(resolveHouseholdChannel("SMS")).toMatchObject({
      channel: "sms",
      fallbackApplied: false,
      requiresFieldVisit: false,
    });
    expect(resolveHouseholdChannel("Llamada")).toMatchObject({
      channel: "sms",
      fallbackApplied: true,
      requiresFieldVisit: false,
    });
    expect(resolveHouseholdChannel("Visita presencial")).toMatchObject({
      channel: null,
      fallbackApplied: false,
      requiresFieldVisit: true,
    });
  });

  it("validates E.164, masked dataset phones, and emails", () => {
    expect(isValidRecipientForChannel("email", "ops@geowarn.local")).toBe(true);
    expect(isValidRecipientForChannel("email", "not-an-email")).toBe(false);
    expect(isValidRecipientForChannel("whatsapp", "+573001234567")).toBe(true);
    expect(isValidRecipientForChannel("sms", "300***1234")).toBe(true);
    expect(isValidRecipientForChannel("sms", "abc")).toBe(false);
  });

  it("normalizes Spanish and English severities", () => {
    expect(normalizeSeverity("high")).toBe("alta");
    expect(normalizeSeverity("crítica")).toBe("critica");
    expect(normalizeSeverity("low")).toBe("baja");
    expect(normalizeSeverity(undefined)).toBe("media");
  });
});
