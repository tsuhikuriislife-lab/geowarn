import type { RequestHandler } from "express";

export type RoleLookup = (key: string, token?: string) => Promise<string | null>;

/** Cookie que entrega el servicio de inicio de sesión. */
const SESSION_COOKIE = /(?:^|;\s*)geowarn_access_token=([^;\s]+)/;

/** Lo que identifica a quien llama, para pasarlo al servicio de datos. */
export function credentialHeaders(key = "", token = ""): Record<string, string> {
  return {
    ...(key ? { "X-GeoWarn-Key": key } : {}),
    ...(token ? { Cookie: `geowarn_access_token=${token}` } : {}),
  };
}

export const sessionToken = (cookies = ""): string | undefined => SESSION_COOKIE.exec(cookies)?.[1];

/** Las claves viven solo en el servicio de datos: él dice qué rol tiene cada una. */
export function createRoleLookup(dataApiUrl: string): RoleLookup {
  return async (key, token) => {
    const response = await fetch(`${dataApiUrl}/api/v1/session`, {
      headers: credentialHeaders(key, token),
      signal: AbortSignal.timeout(5000),
    });
    if (response.status === 401) return null;
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return ((await response.json()) as { rol: string }).rol;
  };
}

export function requireStaff(lookup: RoleLookup): RequestHandler {
  return async (req, res, next) => {
    const key = req.get("X-GeoWarn-Key") ?? "";
    const token = sessionToken(req.get("Cookie"));
    const deny = (status: number, error: string, message: string) => {
      res.status(status).json({ error, message, details: {} });
    };
    if (!key && !token) {
      deny(401, "unauthorized", "Se necesita la clave del equipo responsable.");
      return;
    }
    let role: string | null;
    try {
      role = await lookup(key, token);
    } catch {
      deny(503, "auth_unavailable", "No se pudo comprobar la clave. Verifica el servicio de datos.");
      return;
    }
    if (role === null) deny(401, "unauthorized", "Se necesita la clave del equipo responsable.");
    else if (role !== "equipo") deny(403, "forbidden", "Solo para el equipo responsable.");
    else next();
  };
}
