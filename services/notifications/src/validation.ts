import { z } from "zod";
import type {
  NotificationChannel,
  NotificationSeverity,
  NotificationStatus,
} from "./types.js";

const SEVERITY_MAP: Record<string, NotificationSeverity> = {
  baja: "baja",
  low: "baja",
  media: "media",
  medium: "media",
  alta: "alta",
  high: "alta",
  critica: "critica",
  crítica: "critica",
  critico: "critica",
  crítico: "critica",
  critical: "critica",
};

export function normalizeSeverity(value: string | undefined): NotificationSeverity {
  if (!value) {
    return "media";
  }
  const normalized = SEVERITY_MAP[value.trim().toLowerCase()];
  if (!normalized) {
    throw new Error(
      `Unsupported severity '${value}'. Expected one of: baja, media, alta, critica (or low, medium, high, critical).`,
    );
  }
  return normalized;
}

export interface ChannelResolution {
  channel: NotificationChannel | null;
  original: string;
  fallbackApplied: boolean;
  requiresFieldVisit: boolean;
}

/**
 * Maps dataset values from `hogares.csv` (`canal_contacto_preferido`:
 * "WhatsApp" | "SMS" | "Llamada" | "Visita presencial") as well as direct API
 * channel names ("email" | "sms" | "whatsapp") into a dispatchable channel.
 */
export function resolveHouseholdChannel(rawChannel: string | undefined): ChannelResolution {
  const original = (rawChannel ?? "").trim();
  const key = original.toLowerCase();

  if (key === "whatsapp" || key === "wa") {
    return {
      channel: "whatsapp",
      original,
      fallbackApplied: false,
      requiresFieldVisit: false,
    };
  }

  if (key === "sms" || key === "texto") {
    return {
      channel: "sms",
      original,
      fallbackApplied: false,
      requiresFieldVisit: false,
    };
  }

  if (key === "email" || key === "correo" || key === "e-mail") {
    return {
      channel: "email",
      original,
      fallbackApplied: false,
      requiresFieldVisit: false,
    };
  }

  if (key === "llamada" || key === "voz" || key === "call" || key === "phone") {
    // Voice call preference falls back to SMS for automated early-warning reach
    return {
      channel: "sms",
      original,
      fallbackApplied: true,
      requiresFieldVisit: false,
    };
  }

  if (key === "visita presencial" || key === "visita" || key === "presencial") {
    return {
      channel: null,
      original,
      fallbackApplied: false,
      requiresFieldVisit: true,
    };
  }

  return {
    channel: null,
    original,
    fallbackApplied: false,
    requiresFieldVisit: false,
  };
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// Accepts E.164 (+573001234567), local digits (3001234567), whatsapp:+57..., or masked dataset format (300***1234)
const PHONE_OR_MASKED_REGEX = /^(whatsapp:)?\+?[0-9*]{7,15}$/;

export function isValidRecipientForChannel(
  channel: NotificationChannel,
  recipient: string,
): boolean {
  const trimmed = recipient.trim();
  if (!trimmed) {
    return false;
  }
  if (channel === "email") {
    return EMAIL_REGEX.test(trimmed);
  }
  const compact = trimmed.replace(/[\s()-]/g, "");
  return PHONE_OR_MASKED_REGEX.test(compact);
}

const severitySchema = z
  .string()
  .optional()
  .transform((val, ctx) => {
    try {
      return normalizeSeverity(val);
    } catch (err) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: err instanceof Error ? err.message : "Invalid severity",
      });
      return z.NEVER;
    }
  });

const metadataSchema = z.record(z.unknown()).optional();
const templateVarsSchema = z
  .record(z.union([z.string(), z.number(), z.boolean()]))
  .optional();

export const sendNotificationSchema = z
  .object({
    channel: z.enum(["email", "sms", "whatsapp"]),
    recipient: z.string().trim().min(1, "recipient is required"),
    subject: z.string().trim().max(200).optional(),
    message: z.string().trim().min(1, "message is required").max(4000),
    severity: severitySchema,
    template_id: z.string().trim().optional(),
    template_vars: templateVarsSchema,
    metadata: metadataSchema,
  })
  .superRefine((data, ctx) => {
    if (!isValidRecipientForChannel(data.channel, data.recipient)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["recipient"],
        message:
          data.channel === "email"
            ? "recipient must be a valid email address"
            : "recipient must be a valid phone number (E.164, local, or masked dataset format)",
      });
    }
  });

export const broadcastRecipientSchema = z.object({
  id_hogar: z.string().trim().optional(),
  channel: z.string().trim().optional(),
  canal_contacto_preferido: z.string().trim().optional(),
  address: z.string().trim().optional(),
  recipient: z.string().trim().optional(),
  telefono_enmascarado: z.string().trim().optional(),
  email: z.string().trim().optional(),
  acepta_notificaciones: z.boolean().optional(),
  metadata: metadataSchema,
});

export const broadcastSchema = z.object({
  severity: severitySchema,
  subject: z.string().trim().max(200).optional(),
  message: z.string().trim().min(1, "message is required").max(4000),
  hazard_type: z.string().trim().optional(),
  zone_id: z.string().trim().optional(),
  template_id: z.string().trim().optional(),
  template_vars: templateVarsSchema,
  override_consent_for_critical: z.boolean().optional().default(false),
  recipients: z
    .array(broadcastRecipientSchema)
    .min(1, "recipients must contain at least one entry")
    .max(5000),
});

export const historyQuerySchema = z.object({
  channel: z.enum(["email", "sms", "whatsapp"]).optional(),
  status: z.enum(["simulated", "sent", "skipped", "failed"]).optional(),
  severity: z
    .string()
    .optional()
    .transform((val, ctx) => {
      if (!val) return undefined;
      try {
        return normalizeSeverity(val);
      } catch (err) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: err instanceof Error ? err.message : "Invalid severity",
        });
        return z.NEVER;
      }
    }),
  id_hogar: z.string().trim().optional(),
  limit: z
    .string()
    .optional()
    .transform((val) => {
      if (!val) return 100;
      const parsed = Number.parseInt(val, 10);
      if (!Number.isFinite(parsed) || parsed < 1) return 100;
      return Math.min(parsed, 1000);
    }),
});

export const autoDispatchSchema = z.object({
  zone_id: z.string().trim().min(1).max(32).optional(),
  severity: severitySchema,
  subject: z.string().trim().max(200).optional(),
  message: z.string().trim().min(1).max(4000).optional(),
  hazard_type: z.string().trim().max(64).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional().default(25),
  override_consent_for_critical: z.boolean().optional().default(false),
});

export type ValidatedHistoryQuery = {
  channel?: NotificationChannel;
  status?: NotificationStatus;
  severity?: NotificationSeverity;
  id_hogar?: string;
  limit: number;
};
