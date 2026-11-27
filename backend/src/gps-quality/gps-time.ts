import { isISO8601 } from 'class-validator';

/** Argentina usa UTC−3 todo el año (no tiene horario de verano desde 2009). */
export const ARGENTINA_UTC_OFFSET_MS = -3 * 60 * 60 * 1000;
export const HOUR_MS = 60 * 60 * 1000;
export const DAY_MS = 24 * HOUR_MS;

/**
 * Inicio del día (00:00 hora argentina) que contiene `now`, como instante UTC.
 * Es el `filteredSince` de `/gps-quality` (docs/API_Calidad_GPS.md §5.1).
 * @example startOfArgentineDay(Date.parse('2026-11-22T14:00:00Z')) → 2026-11-22T03:00:00.000Z
 */
export function startOfArgentineDay(now: number): Date {
  const local = now + ARGENTINA_UTC_OFFSET_MS;
  return new Date(
    Math.floor(local / DAY_MS) * DAY_MS - ARGENTINA_UTC_OFFSET_MS,
  );
}

/** Formato extendido: fecha, o fecha y hora con segundos, fracción y zona opcionales. */
const ISO_INSTANT =
  /^\d{4}-\d{2}-\d{2}(?:T(\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)(Z|[+-]\d{2}:?\d{2})?)?$/;

/**
 * Convierte un texto ISO 8601 en un instante. Devuelve `null` si no es una fecha
 * válida (por ejemplo `2026-02-30`) o usa un formato que `Date` no entiende
 * (semanas `2026-W47`, formato básico `20261122T100000Z`).
 *
 * Una fecha con hora pero **sin zona** se toma en UTC (el acuerdo usa UTC), porque
 * `Date.parse` la tomaría en la hora local del servidor. Una fecha sola
 * (`2026-11-22`) ya es las 00:00 UTC.
 */
export function parseIsoInstant(value: unknown): Date | null {
  if (typeof value !== 'string') return null;
  const match = ISO_INSTANT.exec(value);
  if (!match || !isISO8601(value, { strict: true })) return null;
  const [, time, zone] = match;
  const ms = Date.parse(
    time !== undefined && zone === undefined ? `${value}Z` : value,
  );
  return Number.isNaN(ms) ? null : new Date(ms);
}

/**
 * ISO 8601 de una fecha válida y posterior al 01/01/1970. Si no (fecha inválida
 * o un `ts` en `0`), `null`. Una fecha muy vieja o futura se devuelve tal cual.
 */
export function isoOrNull(date: unknown): string | null {
  if (!(date instanceof Date)) return null;
  const ms = date.getTime();
  return Number.isFinite(ms) && ms > 0 ? date.toISOString() : null;
}
