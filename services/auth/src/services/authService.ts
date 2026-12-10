import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import type { CookieOptions } from 'express';
import type { AuthConfig } from '../config.js';
import type { TokenStore } from '../cache/tokenStore.js';
import type { UserRepository } from '../db/userRepository.js';
import {
  toPublicUser,
  type AccessTokenPayload,
  type LoginRequest,
  type PublicUser,
  type RefreshTokenPayload,
  type RegisterRequest,
} from '../types/auth.js';

export const ACCESS_COOKIE_NAME = 'geowarn_access_token';
export const REFRESH_COOKIE_NAME = 'geowarn_refresh_token';

export class AuthError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
    public readonly code: string = 'AUTH_ERROR',
  ) {
    super(message);
    this.name = 'AuthError';
  }
}

export interface IssuedTokens {
  accessToken: string;
  refreshToken: string;
  user: PublicUser;
}

export class AuthService {
  constructor(
    private readonly config: AuthConfig,
    private readonly users: UserRepository,
    private readonly tokens: TokenStore,
  ) {}

  async initialize(): Promise<void> {
    await this.users.initialize();

    if (this.config.seedDemoUsers) {
      const staffHash = await bcrypt.hash('GeoWarn2026!', this.config.bcryptRounds);
      const fieldHash = await bcrypt.hash('GeoWarn2026!', this.config.bcryptRounds);

      await this.users.seedUserIfMissing({
        email: 'funcionario@geowarn.local',
        password_hash: staffHash,
        full_name: 'Funcionario Gestión del Riesgo',
        role: 'funcionario',
      });

      await this.users.seedUserIfMissing({
        email: 'campo@geowarn.local',
        password_hash: fieldHash,
        full_name: 'Equipo de Campo Territorio',
        role: 'campo',
      });
    }
  }

  getAccessCookieOptions(): CookieOptions {
    return {
      httpOnly: true,
      secure: this.config.cookieSecure,
      sameSite: this.config.cookieSameSite,
      path: '/',
      maxAge: this.config.jwtAccessTtlSeconds * 1000,
    };
  }

  getRefreshCookieOptions(): CookieOptions {
    return {
      httpOnly: true,
      secure: this.config.cookieSecure,
      sameSite: this.config.cookieSameSite,
      path: '/api/v1/auth',
      maxAge: this.config.jwtRefreshTtlSeconds * 1000,
    };
  }

  getClearAccessCookieOptions(): CookieOptions {
    return {
      httpOnly: true,
      secure: this.config.cookieSecure,
      sameSite: this.config.cookieSameSite,
      path: '/',
    };
  }

  getClearRefreshCookieOptions(): CookieOptions {
    return {
      httpOnly: true,
      secure: this.config.cookieSecure,
      sameSite: this.config.cookieSameSite,
      path: '/api/v1/auth',
    };
  }

  private async issueTokenPair(user: PublicUser): Promise<IssuedTokens> {
    const accessJti = crypto.randomUUID();
    const refreshJti = crypto.randomUUID();

    const accessPayload: AccessTokenPayload = {
      sub: user.id,
      email: user.email,
      full_name: user.full_name,
      role: user.role,
      jti: accessJti,
      type: 'access',
    };

    const refreshPayload: RefreshTokenPayload = {
      sub: user.id,
      email: user.email,
      role: user.role,
      jti: refreshJti,
      type: 'refresh',
    };

    const accessToken = jwt.sign(accessPayload, this.config.jwtAccessSecret, {
      expiresIn: this.config.jwtAccessTtlSeconds,
    });

    const refreshToken = jwt.sign(refreshPayload, this.config.jwtRefreshSecret, {
      expiresIn: this.config.jwtRefreshTtlSeconds,
    });

    await this.tokens.saveRefreshToken(
      refreshJti,
      {
        userId: user.id,
        email: user.email,
        role: user.role,
        createdAt: new Date().toISOString(),
      },
      this.config.jwtRefreshTtlSeconds,
    );

    return { accessToken, refreshToken, user };
  }

  async register(input: RegisterRequest): Promise<IssuedTokens> {
    const existing = await this.users.findByEmail(input.email);
    if (existing) {
      throw new AuthError(409, 'Ya existe una cuenta registrada con ese correo.', 'EMAIL_EXISTS');
    }

    const passwordHash = await bcrypt.hash(input.password, this.config.bcryptRounds);
    const created = await this.users.create({
      email: input.email,
      password_hash: passwordHash,
      full_name: input.full_name,
      role: input.role,
    });

    return this.issueTokenPair(toPublicUser(created));
  }

  async login(input: LoginRequest): Promise<IssuedTokens> {
    const user = await this.users.findByEmail(input.email);
    if (!user || !user.is_active) {
      throw new AuthError(401, 'Credenciales inválidas.', 'INVALID_CREDENTIALS');
    }

    const passwordMatches = await bcrypt.compare(input.password, user.password_hash);
    if (!passwordMatches) {
      throw new AuthError(401, 'Credenciales inválidas.', 'INVALID_CREDENTIALS');
    }

    return this.issueTokenPair(toPublicUser(user));
  }

  async refresh(refreshToken: string | undefined): Promise<IssuedTokens> {
    if (!refreshToken) {
      throw new AuthError(401, 'Refresh token faltante.', 'MISSING_REFRESH_TOKEN');
    }

    let payload: RefreshTokenPayload;
    try {
      payload = jwt.verify(refreshToken, this.config.jwtRefreshSecret) as RefreshTokenPayload;
    } catch {
      throw new AuthError(401, 'Refresh token inválido o expirado.', 'INVALID_REFRESH_TOKEN');
    }

    if (payload.type !== 'refresh' || !payload.jti || !payload.sub) {
      throw new AuthError(401, 'Refresh token malformado.', 'INVALID_REFRESH_TOKEN');
    }

    const cachedSession = await this.tokens.getRefreshToken(payload.jti);
    if (!cachedSession) {
      // Possible token reuse after rotation/logout: invalidate all active sessions for safety.
      await this.tokens.revokeAllUserRefreshTokens(payload.sub);
      throw new AuthError(
        401,
        'Sesión revocada o token reutilizado. Inicia sesión de nuevo.',
        'REFRESH_TOKEN_REVOKED',
      );
    }

    // Rotate refresh token: revoke the old jti before issuing a fresh pair.
    await this.tokens.revokeRefreshToken(payload.jti, payload.sub);

    const user = await this.users.findById(payload.sub);
    if (!user || !user.is_active) {
      await this.tokens.revokeAllUserRefreshTokens(payload.sub);
      throw new AuthError(401, 'Usuario inactivo o no encontrado.', 'USER_INACTIVE');
    }

    return this.issueTokenPair(toPublicUser(user));
  }

  async verifyAccessToken(accessToken: string | undefined): Promise<PublicUser> {
    if (!accessToken) {
      throw new AuthError(401, 'Sesión no iniciada.', 'MISSING_ACCESS_TOKEN');
    }

    let payload: AccessTokenPayload;
    try {
      payload = jwt.verify(accessToken, this.config.jwtAccessSecret) as AccessTokenPayload;
    } catch {
      throw new AuthError(401, 'Access token inválido o expirado.', 'INVALID_ACCESS_TOKEN');
    }

    if (payload.type !== 'access' || !payload.jti || !payload.sub) {
      throw new AuthError(401, 'Access token malformado.', 'INVALID_ACCESS_TOKEN');
    }

    const blacklisted = await this.tokens.isAccessTokenBlacklisted(payload.jti);
    if (blacklisted) {
      throw new AuthError(401, 'Token revocado.', 'ACCESS_TOKEN_REVOKED');
    }

    return {
      id: payload.sub,
      email: payload.email,
      full_name: payload.full_name,
      role: payload.role,
    };
  }

  async logout(
    accessToken: string | undefined,
    refreshToken: string | undefined,
  ): Promise<void> {
    if (accessToken) {
      try {
        const decoded = jwt.verify(accessToken, this.config.jwtAccessSecret) as AccessTokenPayload;
        if (decoded.jti && decoded.exp) {
          const remainingSeconds = decoded.exp - Math.floor(Date.now() / 1000);
          if (remainingSeconds > 0) {
            await this.tokens.blacklistAccessToken(decoded.jti, remainingSeconds);
          }
        }
      } catch {
        // Expired or invalid access token does not need blacklisting.
      }
    }

    if (refreshToken) {
      try {
        const decoded = jwt.verify(
          refreshToken,
          this.config.jwtRefreshSecret,
        ) as RefreshTokenPayload;
        if (decoded.jti) {
          await this.tokens.revokeRefreshToken(decoded.jti, decoded.sub);
        }
      } catch {
        // Expired or invalid refresh token can be safely ignored on logout.
      }
    }
  }

  async getHealth(): Promise<{
    postgres: boolean;
    redis: boolean;
  }> {
    const [postgres, redis] = await Promise.all([this.users.ping(), this.tokens.ping()]);
    return { postgres, redis };
  }
}
