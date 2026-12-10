import type { RequestHandler } from "express";

export type RoleLookup = (key: string) => Promise<string | null>;

/** Las claves viven solo en el servicio de datos: él dice qué rol tiene cada una. */
export function createRoleLookup(dataApiUrl: string): RoleLookup {
  return async (key) => {
    const response = await fetch(`${dataApiUrl}/api/v1/session`, {
      headers: { "X-GeoWarn-Key": key },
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
    const deny = (status: number, error: string, message: string) => {
      res.status(status).json({ error, message, details: {} });
    };
    if (!key) {
      deny(401, "unauthorized", "Se necesita la clave del equipo responsable.");
      return;
    }
    let role: string | null;
    try {
      role = await lookup(key);
    } catch {
      deny(503, "auth_unavailable", "No se pudo comprobar la clave. Verifica el servicio de datos.");
      return;
    }
    if (role === null) deny(401, "unauthorized", "Se necesita la clave del equipo responsable.");
    else if (role !== "equipo") deny(403, "forbidden", "Solo para el equipo responsable.");
    else next();
  };
}
