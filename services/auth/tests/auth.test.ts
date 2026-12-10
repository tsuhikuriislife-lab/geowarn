import crypto from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import type { RefreshSessionData, TokenStore } from '../src/cache/tokenStore.js';
import { loadConfig } from '../src/config.js';
import type { CreateUserInput, UserRepository } from '../src/db/userRepository.js';
import { AuthService } from '../src/services/authService.js';
import type { UserRecord } from '../src/types/auth.js';

class InMemoryUserRepository implements UserRepository {
  private readonly rows = new Map<string, UserRecord>();

  async initialize(): Promise<void> {}
  async ping(): Promise<boolean> {
    return true;
  }

  async findByEmail(email: string): Promise<UserRecord | null> {
    const normalized = email.trim().toLowerCase();
    for (const user of this.rows.values()) {
      if (user.email === normalized) return user;
    }
    return null;
  }

  async findById(id: string): Promise<UserRecord | null> {
    return this.rows.get(id) ?? null;
  }

  async create(input: CreateUserInput): Promise<UserRecord> {
    const now = new Date().toISOString();
    const record: UserRecord = {
      id: crypto.randomUUID(),
      email: input.email.trim().toLowerCase(),
      password_hash: input.password_hash,
      full_name: input.full_name.trim(),
      role: input.role,
      is_active: true,
      created_at: now,
      updated_at: now,
    };
    this.rows.set(record.id, record);
    return record;
  }

  async seedUserIfMissing(input: CreateUserInput): Promise<void> {
    const existing = await this.findByEmail(input.email);
    if (!existing) {
      await this.create(input);
    }
  }

  async close(): Promise<void> {}
}

class InMemoryTokenStore implements TokenStore {
  private readonly refreshTokens = new Map<string, RefreshSessionData>();
  private readonly userSessions = new Map<string, Set<string>>();
  private readonly blacklist = new Set<string>();

  async ping(): Promise<boolean> {
    return true;
  }

  async saveRefreshToken(jti: string, data: RefreshSessionData): Promise<void> {
    this.refreshTokens.set(jti, data);
    const set = this.userSessions.get(data.userId) ?? new Set<string>();
    set.add(jti);
    this.userSessions.set(data.userId, set);
  }

  async getRefreshToken(jti: string): Promise<RefreshSessionData | null> {
    return this.refreshTokens.get(jti) ?? null;
  }

  async revokeRefreshToken(jti: string, userId?: string): Promise<void> {
    this.refreshTokens.delete(jti);
    if (userId) {
      this.userSessions.get(userId)?.delete(jti);
    }
  }

  async revokeAllUserRefreshTokens(userId: string): Promise<void> {
    const set = this.userSessions.get(userId);
    if (set) {
      for (const jti of set) {
        this.refreshTokens.delete(jti);
      }
      this.userSessions.delete(userId);
    }
  }

  async blacklistAccessToken(jti: string): Promise<void> {
    this.blacklist.add(jti);
  }

  async isAccessTokenBlacklisted(jti: string): Promise<boolean> {
    return this.blacklist.has(jti);
  }

  async close(): Promise<void> {}
}

async function createTestApp(env: Record<string, string> = {}) {
  const config = loadConfig({
    PORT: '8004',
    JWT_ACCESS_SECRET: 'test-access-secret',
    JWT_REFRESH_SECRET: 'test-refresh-secret',
    BCRYPT_ROUNDS: '4',
    SEED_DEMO_USERS: 'true',
    ...env,
  });
  const users = new InMemoryUserRepository();
  const tokens = new InMemoryTokenStore();
  const authService = new AuthService(config, users, tokens);
  await authService.initialize();
  return { app: createApp(config, authService), users, tokens };
}

function getSetCookies(res: request.Response): string[] {
  const raw = res.headers['set-cookie'];
  if (!raw) return [];
  return Array.isArray(raw) ? raw : [raw];
}

describe('GeoWarn Auth Service', () => {
  it('returns healthy status with postgres and redis connected', async () => {
    const { app } = await createTestApp();
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.security.password_hashing).toBe('bcrypt');
    expect(res.body.security.cookies).toBe('HttpOnly');
  });

  it('does not let anyone create an account unless it is allowed', async () => {
    const { app, users } = await createTestApp();
    const res = await request(app).post('/api/v1/auth/register').send({
      email: 'intruso@example.com',
      password: 'PasswordSegura123',
      full_name: 'Intruso',
      role: 'funcionario',
    });
    expect(res.status).toBe(403);
    expect(await users.findByEmail('intruso@example.com')).toBeNull();
  });

  it('registers a user with bcrypt hash, sets HttpOnly access+refresh cookies, and verifies /me', async () => {
    const { app, users } = await createTestApp({ ALLOW_REGISTRATION: 'true' });

    const registerRes = await request(app).post('/api/v1/auth/register').send({
      email: 'ana@territorio.gov.co',
      password: 'PasswordSegura123',
      full_name: 'Ana Gómez',
      role: 'funcionario',
    });

    expect(registerRes.status).toBe(201);
    expect(registerRes.body.user.role).toBe('funcionario');

    const stored = await users.findByEmail('ana@territorio.gov.co');
    expect(stored).not.toBeNull();
    expect(stored!.password_hash).not.toBe('PasswordSegura123');
    expect(stored!.password_hash.startsWith('$2')).toBe(true);

    const cookies = getSetCookies(registerRes);
    expect(cookies.some((c) => c.startsWith('geowarn_access_token=') && c.includes('HttpOnly'))).toBe(true);
    expect(cookies.some((c) => c.startsWith('geowarn_refresh_token=') && c.includes('HttpOnly'))).toBe(true);

    const meRes = await request(app).get('/api/v1/auth/me').set('Cookie', cookies);
    expect(meRes.status).toBe(200);
    expect(meRes.body.user.email).toBe('ana@territorio.gov.co');
  });

  it('rotates refresh token on /refresh and detects reuse of old refresh token', async () => {
    const { app } = await createTestApp();

    const loginRes = await request(app).post('/api/v1/auth/login').send({
      email: 'funcionario@geowarn.local',
      password: 'GeoWarn2026!',
    });
    expect(loginRes.status).toBe(200);
    const initialCookies = getSetCookies(loginRes);

    const refreshRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', initialCookies);
    expect(refreshRes.status).toBe(200);
    const rotatedCookies = getSetCookies(refreshRes);

    // Reusing the old refresh cookie must fail and revoke active sessions.
    const reuseRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', initialCookies);
    expect(reuseRes.status).toBe(401);

    // The rotated refresh cookie is also revoked due to reuse detection.
    const afterReuseRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', rotatedCookies);
    expect(afterReuseRes.status).toBe(401);
  });

  it('blacklists access token in Redis and clears cookies on /logout', async () => {
    const { app } = await createTestApp();

    const loginRes = await request(app).post('/api/v1/auth/login').send({
      email: 'campo@geowarn.local',
      password: 'GeoWarn2026!',
    });
    const cookies = getSetCookies(loginRes);

    const logoutRes = await request(app).post('/api/v1/auth/logout').set('Cookie', cookies);
    expect(logoutRes.status).toBe(200);

    // Presenting the old access cookie after logout must be rejected by Redis blacklist.
    const meAfterLogout = await request(app).get('/api/v1/auth/me').set('Cookie', cookies);
    expect(meAfterLogout.status).toBe(401);
  });
});
