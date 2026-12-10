import { Redis } from 'ioredis';
import type { AligeoChatMessage, AligeoRole } from '../types/qvac.js';

export interface ChatCache {
  getHistory(role: AligeoRole, sessionId: string): Promise<AligeoChatMessage[]>;
  appendTurns(
    role: AligeoRole,
    sessionId: string,
    turns: AligeoChatMessage[],
    ttlSeconds?: number,
  ): Promise<AligeoChatMessage[]>;
  clearHistory(role: AligeoRole, sessionId: string): Promise<void>;
  ping(): Promise<boolean>;
  close(): Promise<void>;
}

const KEY_PREFIX = 'aligeo:chat:';
const MAX_STORED_TURNS = 24;

function cacheKey(role: AligeoRole, sessionId: string): string {
  return `${KEY_PREFIX}${role}:${sessionId}`;
}

export class InMemoryChatCache implements ChatCache {
  private readonly store = new Map<string, AligeoChatMessage[]>();

  async getHistory(role: AligeoRole, sessionId: string): Promise<AligeoChatMessage[]> {
    return [...(this.store.get(cacheKey(role, sessionId)) ?? [])];
  }

  async appendTurns(
    role: AligeoRole,
    sessionId: string,
    turns: AligeoChatMessage[],
  ): Promise<AligeoChatMessage[]> {
    const key = cacheKey(role, sessionId);
    const merged = [...(this.store.get(key) ?? []), ...turns].slice(-MAX_STORED_TURNS);
    this.store.set(key, merged);
    return [...merged];
  }

  async clearHistory(role: AligeoRole, sessionId: string): Promise<void> {
    this.store.delete(cacheKey(role, sessionId));
  }

  async ping(): Promise<boolean> {
    return true;
  }

  async close(): Promise<void> {
    this.store.clear();
  }
}

export class RedisChatCache implements ChatCache {
  private readonly redis: Redis;
  private readonly fallback = new InMemoryChatCache();

  constructor(
    redisUrl: string,
    private readonly defaultTtlSeconds = 86400,
  ) {
    this.redis = new Redis(redisUrl, {
      maxRetriesPerRequest: 2,
      enableReadyCheck: true,
      lazyConnect: true,
    });
  }

  async getHistory(role: AligeoRole, sessionId: string): Promise<AligeoChatMessage[]> {
    try {
      const raw = await this.redis.get(cacheKey(role, sessionId));
      if (!raw) return this.fallback.getHistory(role, sessionId);
      const parsed = JSON.parse(raw) as AligeoChatMessage[];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return this.fallback.getHistory(role, sessionId);
    }
  }

  async appendTurns(
    role: AligeoRole,
    sessionId: string,
    turns: AligeoChatMessage[],
    ttlSeconds = this.defaultTtlSeconds,
  ): Promise<AligeoChatMessage[]> {
    const existing = await this.getHistory(role, sessionId);
    const merged = [...existing, ...turns].slice(-MAX_STORED_TURNS);
    await this.fallback.appendTurns(role, sessionId, turns);
    try {
      await this.redis.set(
        cacheKey(role, sessionId),
        JSON.stringify(merged),
        'EX',
        ttlSeconds,
      );
    } catch {
      // Keep local in-memory fallback if Redis is temporarily unreachable.
    }
    return merged;
  }

  async clearHistory(role: AligeoRole, sessionId: string): Promise<void> {
    await this.fallback.clearHistory(role, sessionId);
    try {
      await this.redis.del(cacheKey(role, sessionId));
    } catch {
      // Ignore Redis errors during cleanup.
    }
  }

  async ping(): Promise<boolean> {
    try {
      const res = await this.redis.ping();
      return res === 'PONG';
    } catch {
      return false;
    }
  }

  async close(): Promise<void> {
    await this.fallback.close();
    try {
      await this.redis.quit();
    } catch {
      this.redis.disconnect();
    }
  }
}
