import crypto from "node:crypto";
import twilio from "twilio";

type TwilioClient = ReturnType<typeof twilio>;
import type { AppConfig } from "../config.js";
import type {
  NotificationProvider,
  ProviderSendRequest,
  ProviderSendResult,
} from "./types.js";

function normalizeTwilioWhatsAppAddress(recipient: string): string {
  const trimmed = recipient.trim();
  return trimmed.startsWith("whatsapp:") ? trimmed : `whatsapp:${trimmed}`;
}

function normalizeMetaWhatsAppNumber(recipient: string): string {
  return recipient
    .trim()
    .replace(/^whatsapp:/i, "")
    .replace(/[^\d]/g, "");
}

/**
 * Pluggable WhatsApp provider supporting both:
 *  - Twilio WhatsApp Sandbox / Business API (`WHATSAPP_PROVIDER=twilio`)
 *  - Meta WhatsApp Cloud API (`WHATSAPP_PROVIDER=meta`)
 */
export class WhatsAppProvider implements NotificationProvider {
  readonly channel = "whatsapp" as const;
  readonly providerName: string;

  private readonly config: AppConfig;
  private twilioClient: TwilioClient | null = null;

  constructor(config: AppConfig) {
    this.config = config;
    this.providerName =
      config.whatsapp.provider === "meta" ? "meta-whatsapp-cloud" : "twilio-whatsapp";
  }

  isConfigured(): boolean {
    if (this.config.dryRun) {
      return true;
    }
    if (this.config.whatsapp.provider === "meta") {
      return Boolean(
        this.config.whatsapp.cloudApiToken && this.config.whatsapp.phoneNumberId,
      );
    }
    return Boolean(
      this.config.twilio.accountSid &&
        this.config.twilio.authToken &&
        this.config.twilio.whatsappFrom,
    );
  }

  private getTwilioClient(): TwilioClient {
    if (!this.twilioClient) {
      this.twilioClient = twilio(
        this.config.twilio.accountSid,
        this.config.twilio.authToken,
      );
    }
    return this.twilioClient;
  }

  async send(request: ProviderSendRequest): Promise<ProviderSendResult> {
    if (this.config.dryRun) {
      return {
        provider: this.providerName,
        providerMessageId: `dryrun-wa-${crypto.randomUUID()}`,
        simulated: true,
      };
    }

    if (this.config.whatsapp.provider === "meta") {
      return this.sendViaMetaCloudApi(request);
    }

    return this.sendViaTwilio(request);
  }

  private async sendViaTwilio(request: ProviderSendRequest): Promise<ProviderSendResult> {
    if (!this.isConfigured()) {
      throw new Error(
        "Twilio WhatsApp provider is not configured (missing TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, or TWILIO_WHATSAPP_FROM)",
      );
    }

    const client = this.getTwilioClient();
    const response = await client.messages.create({
      from: normalizeTwilioWhatsAppAddress(this.config.twilio.whatsappFrom),
      to: normalizeTwilioWhatsAppAddress(request.recipient),
      body: request.message,
    });

    return {
      provider: this.providerName,
      providerMessageId: response.sid,
      simulated: false,
    };
  }

  private async sendViaMetaCloudApi(
    request: ProviderSendRequest,
  ): Promise<ProviderSendResult> {
    if (!this.isConfigured()) {
      throw new Error(
        "Meta WhatsApp Cloud API provider is not configured (missing WHATSAPP_CLOUD_API_TOKEN or WHATSAPP_PHONE_NUMBER_ID)",
      );
    }

    const url = `https://graph.facebook.com/${this.config.whatsapp.apiVersion}/${this.config.whatsapp.phoneNumberId}/messages`;
    const response = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.config.whatsapp.cloudApiToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: normalizeMetaWhatsAppNumber(request.recipient),
        type: "text",
        text: {
          preview_url: false,
          body: request.message,
        },
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(
        `Meta WhatsApp Cloud API error (${response.status}): ${errorText.slice(0, 300)}`,
      );
    }

    const payload = (await response.json()) as {
      messages?: Array<{ id?: string }>;
    };
    const messageId = payload.messages?.[0]?.id ?? `meta-wa-${crypto.randomUUID()}`;

    return {
      provider: this.providerName,
      providerMessageId: messageId,
      simulated: false,
    };
  }
}
