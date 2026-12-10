export type NotificationChannel = "email" | "sms" | "whatsapp";

export type NotificationSeverity = "baja" | "media" | "alta" | "critica";

export type NotificationStatus = "simulated" | "sent" | "skipped" | "failed";

export interface NotificationMetadata {
  id_hogar?: string;
  id_inmueble?: string;
  id_zona?: string;
  tipo_amenaza?: string;
  grupo_sisben?: string;
  original_channel?: string;
  broadcast_id?: string;
  [key: string]: unknown;
}

export interface SendNotificationInput {
  channel: NotificationChannel;
  recipient: string;
  subject?: string;
  message: string;
  severity: NotificationSeverity;
  template_id?: string;
  template_vars?: Record<string, string | number | boolean>;
  metadata?: NotificationMetadata;
}

export interface NotificationRecord {
  id: string;
  channel: NotificationChannel;
  recipient: string;
  severity: NotificationSeverity;
  subject?: string;
  message: string;
  status: NotificationStatus;
  dry_run: boolean;
  provider: string;
  provider_message_id?: string;
  error_message?: string;
  timestamp: string;
  metadata?: NotificationMetadata;
}

export interface BroadcastRecipientInput {
  id_hogar?: string;
  channel?: string;
  canal_contacto_preferido?: string;
  address?: string;
  recipient?: string;
  telefono_enmascarado?: string;
  email?: string;
  acepta_notificaciones?: boolean;
  metadata?: NotificationMetadata;
}

export interface BroadcastInput {
  severity: NotificationSeverity;
  subject?: string;
  message: string;
  hazard_type?: string;
  zone_id?: string;
  template_id?: string;
  template_vars?: Record<string, string | number | boolean>;
  override_consent_for_critical?: boolean;
  recipients: BroadcastRecipientInput[];
}

export interface BroadcastRecipientResult {
  id_hogar?: string;
  notification_id?: string;
  channel: string;
  resolved_channel?: NotificationChannel;
  recipient?: string;
  status: NotificationStatus;
  reason?: string;
  manual_escalation?: boolean;
}

export interface BroadcastSummary {
  broadcast_id: string;
  dry_run: boolean;
  severity: NotificationSeverity;
  total: number;
  sent: number;
  skipped: number;
  failed: number;
  results: BroadcastRecipientResult[];
}

export interface HistoryQuery {
  channel?: NotificationChannel;
  status?: NotificationStatus;
  severity?: NotificationSeverity;
  id_hogar?: string;
  limit?: number;
}

export interface AutoDispatchInput {
  zone_id?: string;
  severity: NotificationSeverity;
  subject?: string;
  message?: string;
  hazard_type?: string;
  limit: number;
  override_consent_for_critical: boolean;
}

export interface AutoDispatchSummary {
  broadcast_id: string;
  mode: "zone" | "rainfall_auto";
  zones: string[];
  severity: NotificationSeverity;
  smtp_live: boolean;
  mailpit_ui_url: string;
  total_households_in_scope: number;
  processed: number;
  sent: number;
  skipped_habeas_data: number;
  escalated_field_visit: number;
  failed: number;
}
