import { z } from 'zod';

export type UserRole = 'funcionario' | 'campo';

export interface UserRecord {
  id: string;
  email: string;
  password_hash: string;
  full_name: string;
  role: UserRole;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface PublicUser {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
}

export interface AccessTokenPayload {
  sub: string;
  email: string;
  full_name: string;
  role: UserRole;
  jti: string;
  type: 'access';
  iat?: number;
  exp?: number;
}

export interface RefreshTokenPayload {
  sub: string;
  email: string;
  role: UserRole;
  jti: string;
  type: 'refresh';
  iat?: number;
  exp?: number;
}

export const RegisterRequestSchema = z.object({
  email: z.string().trim().email('Correo electrónico inválido').max(255),
  password: z
    .string()
    .min(8, 'La contraseña debe tener al menos 8 caracteres')
    .max(128, 'La contraseña es demasiado larga'),
  full_name: z
    .string()
    .trim()
    .min(2, 'El nombre debe tener al menos 2 caracteres')
    .max(120),
  role: z.enum(['funcionario', 'campo']).default('campo'),
});

export const LoginRequestSchema = z.object({
  email: z.string().trim().email('Correo electrónico inválido'),
  password: z.string().min(1, 'Ingresa tu contraseña'),
});

export type RegisterRequest = z.infer<typeof RegisterRequestSchema>;
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export function toPublicUser(user: UserRecord): PublicUser {
  return {
    id: user.id,
    email: user.email,
    full_name: user.full_name,
    role: user.role,
  };
}
