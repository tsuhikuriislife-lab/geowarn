import "dotenv/config";

export type WhatsAppBackend = "twilio" | "meta";

export interface AppConfig {
  port: number;
  dryRun: boolean;
  logLevel: string;
  corsOrigins: string[];
  samplesDir: string;
  dataApiUrl: string;
  mailpitUiUrl: string;
  auditLogMaxEntries: number;
  smtp: {
    host: string;
    port: number;
    secure: boolean;
    user: string;
    pass: string;
    from: string;
    alwaysSend: boolean;
  };
  twilio: {
    accountSid: string;
    authToken: string;
    smsFrom: string;
    whatsappFrom: string;
  };
  whatsapp: {
    provider: WhatsAppBackend;
    cloudApiToken: string;
    phoneNumberId: string;
    apiVersion: string;
  };
}

function parseBool(value: string | undefined, defaultValue: boolean): boolean {
  if (value === undefined || value.trim() === "") {
    return defaultValue;
  }
  return ["true", "1", "yes", "on"].includes(value.trim().toLowerCase());
}

function parseIntSafe(value: string | undefined, defaultValue: number): number {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : defaultValue;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const cloudApiToken = env.WHATSAPP_CLOUD_API_TOKEN?.trim() ?? "";
  const phoneNumberId = env.WHATSAPP_PHONE_NUMBER_ID?.trim() ?? "";
  const explicitProvider = env.WHATSAPP_PROVIDER?.trim().toLowerCase();

  let whatsappProvider: WhatsAppBackend = "twilio";
  if (explicitProvider === "meta" || (!explicitProvider && cloudApiToken && phoneNumberId)) {
    whatsappProvider = "meta";
  }

  const corsOrigins = (env.CORS_ORIGINS ?? "http://localhost:3000")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);

  return {
    port: parseIntSafe(env.PORT, 8003),
    dryRun: parseBool(env.DRY_RUN, true),
    logLevel: (env.LOG_LEVEL ?? "INFO").toUpperCase(),
    corsOrigins,
    samplesDir: env.SAMPLES_DIR ?? "../../sample_datos_reto_prevencion (1)",
    dataApiUrl: (env.DATA_API_URL ?? "http://localhost:8001").replace(/\/+$/, ""),
    mailpitUiUrl: (env.MAILPIT_UI_URL ?? "http://localhost:8025").replace(/\/+$/, ""),
    auditLogMaxEntries: parseIntSafe(env.AUDIT_LOG_MAX_ENTRIES, 5000),
    smtp: {
      host: env.SMTP_HOST?.trim() || "smtp.example.com",
      port: parseIntSafe(env.SMTP_PORT, 587),
      secure: parseBool(env.SMTP_SECURE, false),
      user: env.SMTP_USER?.trim() ?? "",
      pass: env.SMTP_PASS?.trim() ?? "",
      from: env.SMTP_FROM?.trim() || "alerts@geowarn.local",
      alwaysSend: parseBool(env.SMTP_ALWAYS_SEND, false),
    },
    twilio: {
      accountSid: env.TWILIO_ACCOUNT_SID?.trim() ?? "",
      authToken: env.TWILIO_AUTH_TOKEN?.trim() ?? "",
      smsFrom: env.TWILIO_SMS_FROM?.trim() || "+15550000000",
      whatsappFrom: env.TWILIO_WHATSAPP_FROM?.trim() || "whatsapp:+14155238886",
    },
    whatsapp: {
      provider: whatsappProvider,
      cloudApiToken,
      phoneNumberId,
      apiVersion: env.WHATSAPP_API_VERSION?.trim() || "v21.0",
    },
  };
}
