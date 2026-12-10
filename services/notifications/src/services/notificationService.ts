import crypto from "node:crypto";
import type { AppConfig } from "../config.js";
import type { ProviderRegistry } from "../providers/index.js";
import type { AuditLogStore } from "../store/auditLog.js";
import { renderAlertContent } from "../templates.js";
import type {
  BroadcastInput,
  BroadcastRecipientResult,
  BroadcastSummary,
  HistoryQuery,
  NotificationChannel,
  NotificationMetadata,
  NotificationRecord,
  SendNotificationInput,
} from "../types.js";
import { isValidRecipientForChannel, resolveHouseholdChannel } from "../validation.js";

export class NotificationService {
  private readonly config: AppConfig;
  private readonly providers: ProviderRegistry;
  private readonly auditLog: AuditLogStore;

  constructor(
    config: AppConfig,
    providers: ProviderRegistry,
    auditLog: AuditLogStore,
  ) {
    this.config = config;
    this.providers = providers;
    this.auditLog = auditLog;
  }

  getHealthStatus() {
    return {
      status: "ok" as const,
      service: "notifications" as const,
      dry_run: this.config.dryRun,
      channels: {
        email: this.providers.email.isConfigured(),
        sms: this.providers.sms.isConfigured(),
        whatsapp: this.providers.whatsapp.isConfigured(),
      },
      providers: {
        email: this.providers.email.providerName,
        sms: this.providers.sms.providerName,
        whatsapp: this.providers.whatsapp.providerName,
      },
    };
  }

  async sendSingle(input: SendNotificationInput): Promise<NotificationRecord> {
    const provider = this.providers[input.channel];
    const rendered = renderAlertContent({
      templateId: input.template_id,
      severity: input.severity,
      subject: input.subject,
      message: input.message,
      channel: input.channel,
      vars: input.template_vars,
    });

    const id = `notif-${crypto.randomUUID()}`;
    const timestamp = new Date().toISOString();

    try {
      const result = await provider.send({
        recipient: input.recipient,
        subject: rendered.subject,
        message: rendered.message,
        severity: input.severity,
        metadata: input.metadata,
      });

      const record: NotificationRecord = {
        id,
        channel: input.channel,
        recipient: input.recipient,
        severity: input.severity,
        subject: rendered.subject,
        message: rendered.message,
        status: result.simulated ? "simulated" : "sent",
        dry_run: this.config.dryRun,
        provider: result.provider,
        provider_message_id: result.providerMessageId,
        timestamp,
        metadata: input.metadata,
      };

      this.auditLog.append(record);
      return record;
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      const record: NotificationRecord = {
        id,
        channel: input.channel,
        recipient: input.recipient,
        severity: input.severity,
        subject: rendered.subject,
        message: rendered.message,
        status: "failed",
        dry_run: this.config.dryRun,
        provider: provider.providerName,
        error_message: errorMessage,
        timestamp,
        metadata: input.metadata,
      };

      this.auditLog.append(record);
      return record;
    }
  }

  async broadcast(input: BroadcastInput): Promise<BroadcastSummary> {
    const broadcastId = `bcast-${crypto.randomUUID()}`;
    const results: BroadcastRecipientResult[] = [];

    let sent = 0;
    let skipped = 0;
    let failed = 0;

    for (const item of input.recipients) {
      const rawChannel = item.channel ?? item.canal_contacto_preferido ?? "";
      const resolution = resolveHouseholdChannel(rawChannel);

      // 1. Habeas Data consent check (`acepta_notificaciones` in hogares.csv)
      // Sin autorización explícita no se envía (Ley 1581 de 2012)
      const consentDenied = item.acepta_notificaciones !== true;
      const allowConsentOverride =
        input.override_consent_for_critical === true && input.severity === "critica";

      if (consentDenied && !allowConsentOverride) {
        skipped += 1;
        results.push({
          id_hogar: item.id_hogar,
          channel: rawChannel || "unknown",
          resolved_channel: resolution.channel ?? undefined,
          status: "skipped",
          reason: "habeas_data_opt_out",
        });
        continue;
      }

      // 2. Households preferring "Visita presencial" require field team escalation
      if (resolution.requiresFieldVisit) {
        skipped += 1;
        results.push({
          id_hogar: item.id_hogar,
          channel: rawChannel,
          status: "skipped",
          reason: "requires_field_visit",
          manual_escalation: true,
        });
        continue;
      }

      // 3. Unsupported channel
      if (!resolution.channel) {
        failed += 1;
        results.push({
          id_hogar: item.id_hogar,
          channel: rawChannel || "unknown",
          status: "failed",
          reason: "unsupported_channel",
        });
        continue;
      }

      const resolvedChannel: NotificationChannel = resolution.channel;
      const recipientAddress = (
        item.address ??
        item.recipient ??
        (resolvedChannel === "email" ? item.email : item.telefono_enmascarado) ??
        ""
      ).trim();

      if (!recipientAddress || !isValidRecipientForChannel(resolvedChannel, recipientAddress)) {
        failed += 1;
        results.push({
          id_hogar: item.id_hogar,
          channel: rawChannel,
          resolved_channel: resolvedChannel,
          recipient: recipientAddress || undefined,
          status: "failed",
          reason: "invalid_or_missing_address",
        });
        continue;
      }

      const metadata: NotificationMetadata = {
        ...item.metadata,
        id_hogar: item.id_hogar,
        id_zona: input.zone_id ?? item.metadata?.id_zona,
        tipo_amenaza: input.hazard_type ?? item.metadata?.tipo_amenaza,
        broadcast_id: broadcastId,
        ...(resolution.fallbackApplied ? { original_channel: resolution.original } : {}),
      };

      const record = await this.sendSingle({
        channel: resolvedChannel,
        recipient: recipientAddress,
        subject: input.subject,
        message: input.message,
        severity: input.severity,
        template_id: input.template_id,
        template_vars: {
          ...(input.zone_id ? { zone_id: input.zone_id } : {}),
          ...input.template_vars,
        },
        metadata,
      });

      if (record.status === "sent" || record.status === "simulated") {
        sent += 1;
      } else if (record.status === "skipped") {
        skipped += 1;
      } else {
        failed += 1;
      }

      results.push({
        id_hogar: item.id_hogar,
        notification_id: record.id,
        channel: rawChannel || resolvedChannel,
        resolved_channel: resolvedChannel,
        recipient: recipientAddress,
        status: record.status,
        ...(record.error_message ? { reason: record.error_message } : {}),
      });
    }

    return {
      broadcast_id: broadcastId,
      dry_run: this.config.dryRun,
      severity: input.severity,
      total: input.recipients.length,
      sent,
      skipped,
      failed,
      results,
    };
  }

  getHistory(query: HistoryQuery = {}) {
    return this.auditLog.query(query);
  }
}
