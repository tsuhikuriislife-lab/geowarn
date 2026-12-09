import type { HistoryQuery, NotificationRecord } from "../types.js";

export class AuditLogStore {
  private readonly records: NotificationRecord[] = [];
  private readonly maxEntries: number;

  constructor(maxEntries = 5000) {
    this.maxEntries = maxEntries;
  }

  append(record: NotificationRecord): void {
    this.records.push(record);
    if (this.records.length > this.maxEntries) {
      this.records.splice(0, this.records.length - this.maxEntries);
    }
  }

  query(filter: HistoryQuery = {}): { total: number; items: NotificationRecord[] } {
    const filtered = this.records.filter((record) => {
      if (filter.channel && record.channel !== filter.channel) {
        return false;
      }
      if (filter.status && record.status !== filter.status) {
        return false;
      }
      if (filter.severity && record.severity !== filter.severity) {
        return false;
      }
      if (filter.id_hogar && record.metadata?.id_hogar !== filter.id_hogar) {
        return false;
      }
      return true;
    });

    // Return newest first for auditing convenience
    const ordered = [...filtered].reverse();
    const limit = filter.limit ?? 100;
    return {
      total: filtered.length,
      items: ordered.slice(0, limit),
    };
  }

  clear(): void {
    this.records.length = 0;
  }

  size(): number {
    return this.records.length;
  }
}
