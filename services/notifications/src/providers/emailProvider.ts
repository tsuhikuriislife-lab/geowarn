import crypto from "node:crypto";
import nodemailer, { type Transporter } from "nodemailer";
import type { AppConfig } from "../config.js";
import type {
  NotificationProvider,
  ProviderSendRequest,
  ProviderSendResult,
} from "./types.js";

export class EmailProvider implements NotificationProvider {
  readonly channel = "email" as const;
  readonly providerName = "smtp-nodemailer";

  private readonly config: AppConfig;
  private transporter: Transporter | null = null;

  constructor(config: AppConfig) {
    this.config = config;
  }

  isConfigured(): boolean {
    if (this.config.dryRun) {
      return true;
    }
    return Boolean(this.config.smtp.host && this.config.smtp.from);
  }

  private getTransporter(): Transporter {
    if (!this.transporter) {
      this.transporter = nodemailer.createTransport({
        host: this.config.smtp.host,
        port: this.config.smtp.port,
        secure: this.config.smtp.secure,
        auth:
          this.config.smtp.user && this.config.smtp.pass
            ? {
                user: this.config.smtp.user,
                pass: this.config.smtp.pass,
              }
            : undefined,
      });
    }
    return this.transporter;
  }

  async send(request: ProviderSendRequest): Promise<ProviderSendResult> {
    if (this.config.dryRun && !this.config.smtp.alwaysSend) {
      return {
        provider: this.providerName,
        providerMessageId: `dryrun-email-${crypto.randomUUID()}`,
        simulated: true,
      };
    }

    if (!this.isConfigured()) {
      throw new Error("SMTP email provider is not configured (missing SMTP_HOST or SMTP_FROM)");
    }

    const transporter = this.getTransporter();
    const info = await transporter.sendMail({
      from: this.config.smtp.from,
      to: request.recipient,
      subject: request.subject ?? `[GeoWarn] Alerta (${request.severity.toUpperCase()})`,
      text: request.message,
    });

    return {
      provider: this.providerName,
      providerMessageId: info.messageId || `smtp-${crypto.randomUUID()}`,
      simulated: false,
    };
  }
}
