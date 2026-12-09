import crypto from "node:crypto";
import twilio from "twilio";

type TwilioClient = ReturnType<typeof twilio>;
import type { AppConfig } from "../config.js";
import type {
  NotificationProvider,
  ProviderSendRequest,
  ProviderSendResult,
} from "./types.js";

export class SmsProvider implements NotificationProvider {
  readonly channel = "sms" as const;
  readonly providerName = "twilio-sms";

  private readonly config: AppConfig;
  private client: TwilioClient | null = null;

  constructor(config: AppConfig) {
    this.config = config;
  }

  isConfigured(): boolean {
    if (this.config.dryRun) {
      return true;
    }
    return Boolean(
      this.config.twilio.accountSid &&
        this.config.twilio.authToken &&
        this.config.twilio.smsFrom,
    );
  }

  private getClient(): TwilioClient {
    if (!this.client) {
      this.client = twilio(this.config.twilio.accountSid, this.config.twilio.authToken);
    }
    return this.client;
  }

  async send(request: ProviderSendRequest): Promise<ProviderSendResult> {
    if (this.config.dryRun) {
      return {
        provider: this.providerName,
        providerMessageId: `dryrun-sms-${crypto.randomUUID()}`,
        simulated: true,
      };
    }

    if (!this.isConfigured()) {
      throw new Error(
        "Twilio SMS provider is not configured (missing TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, or TWILIO_SMS_FROM)",
      );
    }

    const client = this.getClient();
    const response = await client.messages.create({
      from: this.config.twilio.smsFrom,
      to: request.recipient,
      body: request.message,
    });

    return {
      provider: this.providerName,
      providerMessageId: response.sid,
      simulated: false,
    };
  }
}
