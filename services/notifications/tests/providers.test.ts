import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";
import { EmailProvider } from "../src/providers/emailProvider.js";
import { SmsProvider } from "../src/providers/smsProvider.js";
import { WhatsAppProvider } from "../src/providers/whatsappProvider.js";

describe("Notification Providers (DRY_RUN mode)", () => {
  const dryRunConfig = loadConfig({ DRY_RUN: "true" });

  it("EmailProvider simulates SMTP delivery in DRY_RUN mode", async () => {
    const provider = new EmailProvider(dryRunConfig);
    expect(provider.isConfigured()).toBe(true);

    const res = await provider.send({
      recipient: "coordinador@geowarn.local",
      subject: "Alerta de prueba",
      message: "Prueba de correo GeoWarn",
      severity: "alta",
    });

    expect(res.simulated).toBe(true);
    expect(res.provider).toBe("smtp-nodemailer");
    expect(res.providerMessageId).toMatch(/^dryrun-email-/);
  });

  it("SmsProvider simulates Twilio SMS delivery in DRY_RUN mode", async () => {
    const provider = new SmsProvider(dryRunConfig);
    expect(provider.isConfigured()).toBe(true);

    const res = await provider.send({
      recipient: "+573001234567",
      message: "Alerta SMS GeoWarn",
      severity: "alta",
    });

    expect(res.simulated).toBe(true);
    expect(res.provider).toBe("twilio-sms");
    expect(res.providerMessageId).toMatch(/^dryrun-sms-/);
  });

  it("WhatsAppProvider simulates Twilio WhatsApp delivery in DRY_RUN mode", async () => {
    const provider = new WhatsAppProvider(dryRunConfig);
    expect(provider.isConfigured()).toBe(true);
    expect(provider.providerName).toBe("twilio-whatsapp");

    const res = await provider.send({
      recipient: "+573001234567",
      message: "Alerta WhatsApp GeoWarn",
      severity: "critica",
    });

    expect(res.simulated).toBe(true);
    expect(res.provider).toBe("twilio-whatsapp");
    expect(res.providerMessageId).toMatch(/^dryrun-wa-/);
  });

  it("WhatsAppProvider supports Meta WhatsApp Cloud API selection", async () => {
    const metaConfig = loadConfig({
      DRY_RUN: "true",
      WHATSAPP_PROVIDER: "meta",
    });
    const provider = new WhatsAppProvider(metaConfig);
    expect(provider.providerName).toBe("meta-whatsapp-cloud");

    const res = await provider.send({
      recipient: "300***1234",
      message: "Alerta Meta WA",
      severity: "media",
    });

    expect(res.simulated).toBe(true);
    expect(res.provider).toBe("meta-whatsapp-cloud");
  });

  it("Providers report unconfigured when DRY_RUN=false and credentials are missing", () => {
    const liveConfig = loadConfig({
      DRY_RUN: "false",
      TWILIO_ACCOUNT_SID: "",
      TWILIO_AUTH_TOKEN: "",
      WHATSAPP_PROVIDER: "meta",
      WHATSAPP_CLOUD_API_TOKEN: "",
      WHATSAPP_PHONE_NUMBER_ID: "",
    });

    expect(new SmsProvider(liveConfig).isConfigured()).toBe(false);
    expect(new WhatsAppProvider(liveConfig).isConfigured()).toBe(false);
  });
});
