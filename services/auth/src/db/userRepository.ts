import { Pool } from 'pg';
import type { UserRecord, UserRole } from '../types/auth.js';

export interface CreateUserInput {
  email: string;
  password_hash: string;
  full_name: string;
  role: UserRole;
}

export interface UserRepository {
  initialize(): Promise<void>;
  ping(): Promise<boolean>;
  findByEmail(email: string): Promise<UserRecord | null>;
  findById(id: string): Promise<UserRecord | null>;
  create(input: CreateUserInput): Promise<UserRecord>;
  seedUserIfMissing(input: CreateUserInput): Promise<void>;
  close(): Promise<void>;
}

const CREATE_USERS_TABLE_SQL = `
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email VARCHAR(255) NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  full_name VARCHAR(120) NOT NULL,
  role VARCHAR(32) NOT NULL CHECK (role IN ('funcionario', 'campo')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_users_email ON users (LOWER(email));
`;

export class PostgresUserRepository implements UserRepository {
  private readonly pool: Pool;

  constructor(databaseUrl: string) {
    this.pool = new Pool({
      connectionString: databaseUrl,
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
    });
  }

  async initialize(): Promise<void> {
    await this.pool.query(CREATE_USERS_TABLE_SQL);
  }

  async ping(): Promise<boolean> {
    try {
      await this.pool.query('SELECT 1');
      return true;
    } catch {
      return false;
    }
  }

  async findByEmail(email: string): Promise<UserRecord | null> {
    const normalized = email.trim().toLowerCase();
    const result = await this.pool.query<UserRecord>(
      `SELECT id, email, password_hash, full_name, role, is_active, created_at, updated_at
       FROM users
       WHERE LOWER(email) = $1
       LIMIT 1`,
      [normalized],
    );
    return result.rows[0] ?? null;
  }

  async findById(id: string): Promise<UserRecord | null> {
    const result = await this.pool.query<UserRecord>(
      `SELECT id, email, password_hash, full_name, role, is_active, created_at, updated_at
       FROM users
       WHERE id = $1
       LIMIT 1`,
      [id],
    );
    return result.rows[0] ?? null;
  }

  async create(input: CreateUserInput): Promise<UserRecord> {
    const normalizedEmail = input.email.trim().toLowerCase();
    const result = await this.pool.query<UserRecord>(
      `INSERT INTO users (email, password_hash, full_name, role)
       VALUES ($1, $2, $3, $4)
       RETURNING id, email, password_hash, full_name, role, is_active, created_at, updated_at`,
      [normalizedEmail, input.password_hash, input.full_name.trim(), input.role],
    );
    return result.rows[0];
  }

  async seedUserIfMissing(input: CreateUserInput): Promise<void> {
    const normalizedEmail = input.email.trim().toLowerCase();
    await this.pool.query(
      `INSERT INTO users (email, password_hash, full_name, role)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (email) DO NOTHING`,
      [normalizedEmail, input.password_hash, input.full_name.trim(), input.role],
    );
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}
