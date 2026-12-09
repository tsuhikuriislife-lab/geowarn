import type { NotificationChannel, NotificationSeverity } from "./types.js";

export interface AlertTemplate {
  id: string;
  hazard_type: string;
  name: string;
  default_subject: string;
  body_template: string;
  supported_channels: NotificationChannel[];
}

const SEVERITY_BADGES: Record<NotificationSeverity, string> = {
  baja: "INFORMATIVA",
  media: "PREVENTIVA",
  alta: "ALERTA ALTA",
  critica: "EMERGENCIA CRÍTICA",
};

export const ALERT_TEMPLATES: Record<string, AlertTemplate> = {
  inundacion_alerta: {
    id: "inundacion_alerta",
    hazard_type: "inundacion",
    name: "Alerta Temprana por Inundación",
    default_subject: "[GeoWarn {{severity_badge}}] Alerta de inundación — Zona {{zone_id}}",
    body_template:
      "GeoWarn ({{severity_badge}}): Riesgo de inundación en zona {{zone_id}} ({{barrio}}). {{message}} Mantenga la calma, proteja documentos y acuda al punto de encuentro seguro.",
    supported_channels: ["whatsapp", "sms", "email"],
  },
  deslizamiento_alerta: {
    id: "deslizamiento_alerta",
    hazard_type: "deslizamiento",
    name: "Alerta Temprana por Deslizamiento",
    default_subject: "[GeoWarn {{severity_badge}}] Alerta de deslizamiento — Zona {{zone_id}}",
    body_template:
      "GeoWarn ({{severity_badge}}): Riesgo de deslizamiento en zona {{zone_id}} ({{barrio}}). {{message}} Aléjese de laderas inestables y siga las indicaciones de Gestión del Riesgo.",
    supported_channels: ["whatsapp", "sms", "email"],
  },
  incendio_forestal_alerta: {
    id: "incendio_forestal_alerta",
    hazard_type: "incendio_forestal",
    name: "Alerta Temprana por Incendio Forestal",
    default_subject:
      "[GeoWarn {{severity_badge}}] Alerta de incendio forestal — Zona {{zone_id}}",
    body_template:
      "GeoWarn ({{severity_badge}}): Riesgo de incendio forestal en zona {{zone_id}} ({{barrio}}). {{message}} Cierre ventanas, proteja a niños y adultos mayores del humo y evacúe si se indica.",
    supported_channels: ["whatsapp", "sms", "email"],
  },
  general_alerta: {
    id: "general_alerta",
    hazard_type: "general",
    name: "Alerta Preventiva General GeoWarn",
    default_subject: "[GeoWarn {{severity_badge}}] Alerta preventiva — {{zone_id}}",
    body_template: "GeoWarn ({{severity_badge}}): {{message}}",
    supported_channels: ["whatsapp", "sms", "email"],
  },
};

function interpolate(
  template: string,
  vars: Record<string, string | number | boolean | undefined>,
): string {
  return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_match, key: string) => {
    const value = vars[key];
    return value !== undefined && value !== "" ? String(value) : "N/A";
  });
}

export function renderAlertContent(options: {
  templateId?: string;
  severity: NotificationSeverity;
  subject?: string;
  message: string;
  channel: NotificationChannel;
  vars?: Record<string, string | number | boolean>;
}): { subject: string; message: string } {
  const severityBadge = SEVERITY_BADGES[options.severity];
  const vars: Record<string, string | number | boolean | undefined> = {
    zone_id: "General",
    barrio: "su sector",
    ...options.vars,
    severity: options.severity,
    severity_badge: severityBadge,
    message: options.message,
  };

  const template = options.templateId ? ALERT_TEMPLATES[options.templateId] : undefined;

  let subject =
    options.subject ??
    (template
      ? interpolate(template.default_subject, vars)
      : `[GeoWarn ${severityBadge}] Alerta preventiva`);

  let message = template ? interpolate(template.body_template, vars) : options.message;

  // Keep SMS concise (<= 320 chars / 2 segments) while preserving core safety guidance
  if (options.channel === "sms" && message.length > 320) {
    message = `${message.slice(0, 317)}...`;
  }

  subject = subject.trim();
  message = message.trim();

  return { subject, message };
}

export function listAlertTemplates(): AlertTemplate[] {
  return Object.values(ALERT_TEMPLATES);
}
