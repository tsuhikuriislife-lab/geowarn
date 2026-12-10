import crypto from "node:crypto";
import type { AppConfig } from "../config.js";
import type { ProviderRegistry } from "../providers/index.js";
import type { AuditLogStore } from "../store/auditLog.js";
import { renderAlertContent } from "../templates.js";
import type {
  AutoDispatchInput,
  AutoDispatchSummary,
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
import { loadSampleHouseholdsForZones } from "./sampleDataset.js";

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
      if (item.acepta_notificaciones !== true) {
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

  /** Posición de cada inmueble en la priorización del plan (1 = atender primero). */
  private async fetchRiskOrder(credentials: Record<string, string>): Promise<Map<string, number>> {
    const response = await fetch(`${this.config.dataApiUrl}/api/v1/prevention-plan/properties`, {
      headers: credentials,
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) {
      throw new Error(`No se pudo consultar la priorización (HTTP ${response.status})`);
    }
    const body = (await response.json()) as {
      features: Array<{ properties: { id_inmueble: string; posicion: number } }>;
    };
    return new Map(body.features.map((f) => [f.properties.id_inmueble, f.properties.posicion]));
  }

  async autoDispatch(input: AutoDispatchInput, credentials: Record<string, string> = {}): Promise<AutoDispatchSummary> {
    const broadcastId = `auto-${crypto.randomUUID()}`;
    const mode: "zone" | "rainfall_auto" = input.zone_id ? "zone" : "rainfall_auto";
    let zones: string[] = [];

    if (input.zone_id) {
      zones = [input.zone_id.trim().toUpperCase()];
    } else {
      const response = await fetch(`${this.config.dataApiUrl}/api/v1/early-warning/rainfall`, {
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) {
        throw new Error(`No se pudo consultar estaciones de lluvia (HTTP ${response.status})`);
      }
      const payload = (await response.json()) as {
        stations?: Array<{ zonas_en_alerta?: Array<{ id_zona: string }> }>;
      };
      const zoneSet = new Set<string>();
      for (const st of payload.stations ?? []) {
        for (const z of st.zonas_en_alerta ?? []) zoneSet.add(z.id_zona);
      }
      zones = Array.from(zoneSet);
    }

    const smtpLive = !this.config.dryRun || this.config.smtp.alwaysSend;

    if (zones.length === 0) {
      return {
        broadcast_id: broadcastId,
        mode,
        zones: [],
        severity: input.severity,
        smtp_live: smtpLive,
        mailpit_ui_url: this.config.mailpitUiUrl,
        total_households_in_scope: 0,
        processed: 0,
        sent: 0,
        skipped_habeas_data: 0,
        escalated_field_visit: 0,
        failed: 0,
      };
    }

    const allHouseholds = await loadSampleHouseholdsForZones(this.config.samplesDir, zones);
    const riskOrder = await this.fetchRiskOrder(credentials);
    const position = (h: { id_inmueble: string }) => riskOrder.get(h.id_inmueble) ?? Infinity;
    allHouseholds.sort((a, b) => {
      const pa = position(a);
      const pb = position(b);
      return pa === pb ? 0 : pa - pb;
    });
    const batch = allHouseholds.slice(0, input.limit);

    let sent = 0;
    let skippedHabeasData = 0;
    let escalatedFieldVisit = 0;
    let failed = 0;

    for (const hogar of batch) {
      if (!hogar.acepta_notificaciones) {
        skippedHabeasData += 1;
        continue;
      }

      const resolution = resolveHouseholdChannel(hogar.canal_contacto_preferido);
      if (resolution.requiresFieldVisit) {
        escalatedFieldVisit += 1;
        continue;
      }

      // Por lluvia hay varias zonas: cada hogar recibe el texto de su propia amenaza.
      const own: Partial<AutoDispatchInput> = mode === "zone" ? input : {};
      const hazardLabel = own.hazard_type || hogar.tipo_amenaza || "amenaza";
      const subject =
        own.subject ||
        `[GeoWarn ${input.severity.toUpperCase()}] Alerta preventiva · Zona ${hogar.id_zona}`;
      const baseMessage =
        own.message ||
        `Aviso preventivo GeoWarn para la zona ${hogar.id_zona} (${hazardLabel.replaceAll("_", " ")}). Mantén la calma, ten listos tus documentos y medicamentos esenciales, y sigue las indicaciones de Gestión del Riesgo.`;
      const fullMessage = `${baseMessage}\n\n---\nHogar: ${hogar.id_hogar} | Zona: ${hogar.id_zona} | Canal preferido: ${hogar.canal_contacto_preferido} (mensaje de demostración)`;

      const record = await this.sendSingle({
        channel: "email",
        recipient: hogar.mock_email,
        subject,
        message: fullMessage,
        severity: input.severity,
        metadata: {
          id_hogar: hogar.id_hogar,
          id_zona: hogar.id_zona,
          tipo_amenaza: hazardLabel,
          original_channel: hogar.canal_contacto_preferido,
          broadcast_id: broadcastId,
        },
      });

      if (record.status === "sent" || record.status === "simulated") {
        sent += 1;
      } else {
        failed += 1;
      }
    }

    return {
      broadcast_id: broadcastId,
      mode,
      zones,
      severity: input.severity,
      smtp_live: smtpLive,
      mailpit_ui_url: this.config.mailpitUiUrl,
      total_households_in_scope: allHouseholds.length,
      processed: batch.length,
      sent,
      skipped_habeas_data: skippedHabeasData,
      escalated_field_visit: escalatedFieldVisit,
      failed,
    };
  }
}
