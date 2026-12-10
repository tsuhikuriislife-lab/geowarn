import { readFile } from "node:fs/promises";
import path from "node:path";

export interface SampleHouseholdTarget {
  id_hogar: string;
  id_inmueble: string;
  id_zona: string;
  tipo_amenaza: string;
  barrio: string;
  canal_contacto_preferido: string;
  acepta_notificaciones: boolean;
  mock_email: string;
}

function parseCsvLine(line: string): string[] {
  const fields: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      fields.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  fields.push(current.trim());
  return fields;
}

async function readCsvRecords(filePath: string): Promise<Array<Record<string, string>>> {
  const content = await readFile(filePath, "utf8");
  const lines = content
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (lines.length < 2) {
    return [];
  }

  const headers = parseCsvLine(lines[0]);
  const records: Array<Record<string, string>> = [];

  for (let i = 1; i < lines.length; i += 1) {
    const values = parseCsvLine(lines[i]);
    const row: Record<string, string> = {};
    for (let j = 0; j < headers.length; j += 1) {
      row[headers[j]] = values[j] ?? "";
    }
    records.push(row);
  }
  return records;
}

function parseBoolCsv(value: string | undefined): boolean {
  if (!value) return false;
  return ["true", "1", "si", "sí", "yes"].includes(value.trim().toLowerCase());
}

/**
 * Loads mock households from the read-only sample dataset filtered by one or more
 * hazard zone IDs (joining `inmuebles.csv` -> `hogares.csv`).
 * No sensitive PII (addresses, SISBEN, disabilities, phones) is exposed.
 */
export async function loadSampleHouseholdsForZones(
  samplesDir: string,
  zoneIds: string[],
): Promise<SampleHouseholdTarget[]> {
  const targetZones = new Set(zoneIds.map((z) => z.trim().toUpperCase()).filter(Boolean));
  const [inmuebles, hogares] = await Promise.all([
    readCsvRecords(path.join(samplesDir, "inmuebles.csv")),
    readCsvRecords(path.join(samplesDir, "hogares.csv")),
  ]);

  const inmuebleZoneMap = new Map<
    string,
    { id_zona: string; tipo_amenaza: string; barrio: string }
  >();
  for (const inm of inmuebles) {
    const id = (inm.id_inmueble ?? "").trim();
    const idZona = (inm.id_zona ?? "").trim().toUpperCase();
    if (!id || !idZona) continue;
    if (targetZones.size > 0 && !targetZones.has(idZona)) continue;
    if (!inmuebleZoneMap.has(id)) {
      inmuebleZoneMap.set(id, {
        id_zona: idZona,
        tipo_amenaza: (inm.tipo_amenaza ?? "").trim().toLowerCase(),
        barrio: (inm.barrio ?? "").trim(),
      });
    }
  }

  const targets: SampleHouseholdTarget[] = [];
  for (const hogar of hogares) {
    const idHogar = (hogar.id_hogar ?? "").trim();
    const idInmueble = (hogar.id_inmueble ?? "").trim();
    const inmInfo = inmuebleZoneMap.get(idInmueble);
    if (!idHogar || !inmInfo) continue;

    targets.push({
      id_hogar: idHogar,
      id_inmueble: idInmueble,
      id_zona: inmInfo.id_zona,
      tipo_amenaza: inmInfo.tipo_amenaza,
      barrio: inmInfo.barrio,
      canal_contacto_preferido: (hogar.canal_contacto_preferido ?? "").trim() || "Email",
      acepta_notificaciones: parseBoolCsv(hogar.acepta_notificaciones),
      mock_email: `${idHogar.toLowerCase()}@hogares.geowarn.local`,
    });
  }

  return targets;
}
