/**
 * Clasificador de calidad de GPS (docs/API_Calidad_GPS.md §8).
 *
 * Funciones puras: no dependen de NestJS ni del SDK de Ovenbird, así se pueden
 * probar solas y reutilizar desde `/gps-quality` y `/gps-track` (paso B8).
 */

export type GpsFix = 'none' | '2d' | '3d';

export const ACCURACY_LEVELS = [
  'HIGH',
  'MEDIUM',
  'LOW',
  'UNKNOWN',
  'NONE',
] as const;
export type AccuracyLevel = (typeof ACCURACY_LEVELS)[number];

export const FILTER_REASONS = ['NO_FIX', 'LOW_QUALITY', 'JUMP'] as const;
export type FilterReason = (typeof FILTER_REASONS)[number];

/** Umbrales del filtro (§8.3). */
export interface GpsSettings {
  maxHdop: number;
  maxSpeedKmh: number;
}

/** Valores por defecto de `GPS_MAX_HDOP` y `GPS_MAX_SPEED_KMH` (ver README, "Variables de entorno", y docs §5.3). */
export const DEFAULT_GPS_SETTINGS: Readonly<GpsSettings> = Object.freeze({
  maxHdop: 5,
  maxSpeedKmh: 60,
});

/** Una lectura del DP `location`, ya normalizada (ver `toGpsReading`). */
export interface GpsReading {
  ts: Date;
  lat: number | null;
  lon: number | null;
  hdop: number | null;
  fix: GpsFix;
}

/** Una lectura con su calidad y el resultado del filtro. `reason` solo si `filtered`. */
export interface ClassifiedPoint extends GpsReading {
  accuracyM: number | null;
  accuracy: AccuracyLevel;
  filtered: boolean;
  reason?: FilterReason;
}

/** Error típico del NEO-6M en metros por unidad de HDOP (§8.1). */
const METERS_PER_HDOP = 2.5;
/** Pasado este tiempo desde el último punto válido, la regla `JUMP` no se aplica (§8.3). */
export const JUMP_MAX_GAP_MS = 10 * 60 * 1000;
const EARTH_RADIUS_KM = 6371;
const MS_PER_HOUR = 3_600_000;

/**
 * Arma los umbrales a partir de `GPS_MAX_HDOP` y `GPS_MAX_SPEED_KMH`.
 * Recibe una función de lectura (por ejemplo `(key) => config.get(key)`) para no
 * depender de `ConfigService`. Convierte a número porque `ConfigService` puede
 * devolver el texto crudo de `process.env`; un valor ausente o inválido usa el default.
 */
export function gpsSettingsFromEnv(
  read: (key: 'GPS_MAX_HDOP' | 'GPS_MAX_SPEED_KMH') => unknown,
): GpsSettings {
  return {
    maxHdop: positiveOr(read('GPS_MAX_HDOP'), DEFAULT_GPS_SETTINGS.maxHdop),
    maxSpeedKmh: positiveOr(
      read('GPS_MAX_SPEED_KMH'),
      DEFAULT_GPS_SETTINGS.maxSpeedKmh,
    ),
  };
}

/**
 * Convierte un punto del historial o del estado de Ovenbird (`{ ts, value }`,
 * con `value` sin validar) en una `GpsReading`:
 * - `lat`/`lon`: solo si son números finitos (si no, `null`).
 * - `hdop`: solo si es un número finito mayor que 0 (si no, `null`: sin dato).
 * - `fix`: `"none" | "2d" | "3d"` (sin importar mayúsculas). Si falta o es otro valor,
 *   se deduce: con `lat` y `lon` numéricos, `"3d"`; sin posición, `"none"`.
 */
export function toGpsReading(point: { ts: Date; value: unknown }): GpsReading {
  const value =
    point.value !== null && typeof point.value === 'object'
      ? (point.value as Record<string, unknown>)
      : {};
  const lat = finiteOrNull(value.lat);
  const lon = finiteOrNull(value.lon);
  const hdopRaw = finiteOrNull(value.hdop);
  const hdop = hdopRaw !== null && hdopRaw > 0 ? hdopRaw : null;
  return { ts: point.ts, lat, lon, hdop, fix: parseFix(value.fix, lat, lon) };
}

/** Precisión estimada en metros: `hdop × 2.5`, redondeada a 1 decimal (§8.1). */
export function accuracyMeters(hdop: number | null | undefined): number | null {
  if (typeof hdop !== 'number' || !Number.isFinite(hdop)) return null;
  // `toPrecision(12)` quita el error de coma flotante antes de redondear
  // (5.1 × 2.5 da 12.749999…, que tiene que redondear a 12.8 como 12.75).
  const meters = Number((hdop * METERS_PER_HDOP).toPrecision(12));
  return Math.round(meters * 10) / 10;
}

/** Nivel de calidad (§8.2). Con fix `2d` baja un nivel (`HIGH` → `MEDIUM` → `LOW`). */
export function accuracyLevel({
  fix,
  hdop,
}: {
  fix: GpsFix;
  hdop: number | null;
}): AccuracyLevel {
  if (fix === 'none') return 'NONE';
  if (hdop === null || !Number.isFinite(hdop)) return 'UNKNOWN';
  const level: AccuracyLevel =
    hdop <= 2 ? 'HIGH' : hdop <= 5 ? 'MEDIUM' : 'LOW';
  if (fix === '2d') return level === 'HIGH' ? 'MEDIUM' : 'LOW';
  return level;
}

/** Hay fix y la posición está en rango (lat ∈ [−90, 90], lon ∈ [−180, 180]). */
export function hasValidPosition(reading: GpsReading): boolean {
  const { fix, lat, lon } = reading;
  return (
    fix !== 'none' &&
    lat !== null &&
    lon !== null &&
    lat >= -90 &&
    lat <= 90 &&
    lon >= -180 &&
    lon <= 180
  );
}

/**
 * Calidad de una lectura sola (la usa también `/gps-quality`).
 * Sin fix o con la posición fuera de rango: `NONE` y `accuracyM: null` (§5.1).
 */
export function readingQuality(reading: GpsReading): {
  accuracy: AccuracyLevel;
  accuracyM: number | null;
} {
  if (!hasValidPosition(reading)) return { accuracy: 'NONE', accuracyM: null };
  return {
    accuracy: accuracyLevel(reading),
    accuracyM: accuracyMeters(reading.hdop),
  };
}

/**
 * Clasifica un recorrido (§8.3). Se corta en la primera regla que se cumple:
 * 1. `NO_FIX`: sin fix o lat/lon fuera de rango.
 * 2. `LOW_QUALITY`: `hdop > maxHdop` (no se aplica si `hdop` es `null`).
 * 3. `JUMP`: velocidad (Haversine ÷ tiempo) respecto del **último punto válido**
 *    mayor que `maxSpeedKmh`; no se aplica si pasaron más de 10 min desde ese punto.
 *
 * Espera los puntos ordenados por `ts`; igual los ordena (sin modificar el array
 * recibido) para que un desorden no produzca velocidades negativas.
 */
export function classifyTrack(
  points: readonly GpsReading[],
  settings: GpsSettings = DEFAULT_GPS_SETTINGS,
): ClassifiedPoint[] {
  const sorted = [...points].sort((a, b) => a.ts.getTime() - b.ts.getTime());
  let lastValid: GpsReading | null = null;

  return sorted.map((reading) => {
    const quality = readingQuality(reading);
    const reason = filterReason(reading, lastValid, settings);
    if (reason) return { ...reading, ...quality, filtered: true, reason };
    lastValid = reading;
    return { ...reading, ...quality, filtered: false };
  });
}

/** Distancia en km entre dos posiciones (fórmula de Haversine). */
export function haversineKm(
  a: { lat: number; lon: number },
  b: { lat: number; lon: number },
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

function filterReason(
  reading: GpsReading,
  lastValid: GpsReading | null,
  settings: GpsSettings,
): FilterReason | null {
  if (!hasValidPosition(reading)) return 'NO_FIX';
  if (reading.hdop !== null && reading.hdop > settings.maxHdop) {
    return 'LOW_QUALITY';
  }
  if (lastValid && isJump(lastValid, reading, settings.maxSpeedKmh)) {
    return 'JUMP';
  }
  return null;
}

/** Solo se llama con dos lecturas de posición válida (`lat`/`lon` no nulos). */
function isJump(
  from: GpsReading,
  to: GpsReading,
  maxSpeedKmh: number,
): boolean {
  const elapsedMs = to.ts.getTime() - from.ts.getTime();
  if (elapsedMs > JUMP_MAX_GAP_MS) return false;
  const km = haversineKm(
    { lat: from.lat as number, lon: from.lon as number },
    { lat: to.lat as number, lon: to.lon as number },
  );
  // Misma hora y distinta posición: velocidad infinita (salto).
  if (elapsedMs <= 0) return km > 0;
  return km / (elapsedMs / MS_PER_HOUR) > maxSpeedKmh;
}

function parseFix(
  raw: unknown,
  lat: number | null,
  lon: number | null,
): GpsFix {
  if (typeof raw === 'string') {
    const fix = raw.trim().toLowerCase();
    if (fix === 'none' || fix === '2d' || fix === '3d') return fix;
  }
  return lat !== null && lon !== null ? '3d' : 'none';
}

function finiteOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function positiveOr(raw: unknown, fallback: number): number {
  const value =
    typeof raw === 'string' && raw.trim() === '' ? NaN : Number(raw);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}
