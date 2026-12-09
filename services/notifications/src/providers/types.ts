import type {
  NotificationChannel,
  NotificationMetadata,
  NotificationSeverity,
} from "../types.js";

export interface ProviderSendRequest {
  recipient: string;
  subject?: string;
  message: string;
  severity: NotificationSeverity;
  metadata?: NotificationMetadata;
}

export interface ProviderSendResult {
  provider: string;
  providerMessageId: string;
  simulated: boolean;
}

export interface NotificationProvider {
  readonly channel: NotificationChannel;
  readonly providerName: string;
  isConfigured(): boolean;
  send(request: ProviderSendRequest): Promise<ProviderSendResult>;
}
