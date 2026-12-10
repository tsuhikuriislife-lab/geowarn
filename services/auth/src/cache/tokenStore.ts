import { Redis } from 'ioredis';
import type { UserRole } from '../types/auth.js';

export interface RefreshSessionData {
  userId: string;
  email: string;
  role: UserRole;
  createdAt: string;
}

export interface TokenStore {
  ping(): Promise<boolean>;
  saveRefreshToken(jti: string, data: RefreshSessionData, ttlSeconds: number): Promise<void>;
  getRefreshToken(jti: string): Promise<RefreshSessionData | null>;
  revokeRefreshToken(jti: string, userId?: string): Promise<void>;
  revokeAllUserRefreshTokens(userId: string): Promise<void>;
  blacklistAccessToken(jti: string, ttlSeconds: number): Promise<void>;
  isAccessTokenBlacklisted(jti: string): Promise<boolean>;
  close(): Promise<void>;
}

const REFRESH_PREFIX = 'auth:refresh:';
const USER_SESSIONS_PREFIX = 'auth:user_sessions:';
const BLACKLIST_PREFIX = 'auth:blacklist:';

export class RedisTokenStore implements TokenStore {
  private readonly redis: Redis;

  constructor(redisUrl: string) {
    this.redis = new Redis(redisUrl, {
      maxRetriesPerRequest: 3,
      enableReadyCheck: true,
      lazyConnect: false,
    });
  }

  async ping(): Promise<boolean> {
    try {
      const res = await this.redis.ping();
      return res === 'PONG';
    } catch {
      return false;
    }
  }

  async saveRefreshToken(
    jti: string,
    data: RefreshSessionData,
    ttlSeconds: number,
  ): Promise<void> {
    const pipeline = this.redis.pipeline();
    pipeline.set(`${REFRESH_PREFIX}${jti}`, JSON.stringify(data), 'EX', ttlSeconds);
    pipeline.sadd(`${USER_SESSIONS_PREFIX}${data.userId}`, jti);
    pipeline.expire(`${USER_SESSIONS_PREFIX}${data.userId}`, ttlSeconds);
    await pipeline.exec();
  }

  async getRefreshToken(jti: string): Promise<RefreshSessionData | null> {
    const raw = await this.redis.get(`${REFRESH_PREFIX}${jti}`);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as RefreshSessionData;
    } catch {
      return null;
    }
  }

  async revokeRefreshToken(jti: string, userId?: string): Promise<void> {
    const pipeline = this.redis.pipeline();
    pipeline.del(`${REFRESH_PREFIX}${jti}`);
    if (userId) {
      pipeline.srem(`${USER_SESSIONS_PREFIX}${userId}`, jti);
    }
    await pipeline.exec();
  }

  async revokeAllUserRefreshTokens(userId: string): Promise<void> {
    const setKey = `${USER_SESSIONS_PREFIX}${userId}`;
    const jtis = await this.redis.smembers(setKey);
    const pipeline = this.redis.pipeline();
    for (const jti of jtis) {
      pipeline.del(`${REFRESH_PREFIX}${jti}`);
    }
    pipeline.del(setKey);
    await pipeline.exec();
  }

  async blacklistAccessToken(jti: string, ttlSeconds: number): Promise<void> {
    if (ttlSeconds <= 0) return;
    await this.redis.set(`${BLACKLIST_PREFIX}${jti}`, '1', 'EX', Math.ceil(ttlSeconds));
  }

  async isAccessTokenBlacklisted(jti: string): Promise<boolean> {
    const exists = await this.redis.exists(`${BLACKLIST_PREFIX}${jti}`);
    return exists === 1;
  }

  async close(): Promise<void> {
    await this.redis.quit();
  }
}
