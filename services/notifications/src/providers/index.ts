import type { AppConfig } from "../config.js";
import type { NotificationChannel } from "../types.js";
import { EmailProvider } from "./emailProvider.js";
import { SmsProvider } from "./smsProvider.js";
import type { NotificationProvider } from "./types.js";
import { WhatsAppProvider } from "./whatsappProvider.js";

export type ProviderRegistry = Record<NotificationChannel, NotificationProvider>;

export function createProviderRegistry(config: AppConfig): ProviderRegistry {
  return {
    email: new EmailProvider(config),
    sms: new SmsProvider(config),
    whatsapp: new WhatsAppProvider(config),
  };
}
