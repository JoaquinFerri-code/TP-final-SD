/**
 * Calidad de GPS de prueba (sin backend). Imitan `GET /pets/{petId}/gps-quality` y
 * `GET /pets/{petId}/gps-track` de nuestro backend (paso B8), con sus mismas reglas
 * y errores: mascota ajena → `404 PET_NOT_FOUND`, sin collar → `409 PET_HAS_NO_DEVICE`,
 * rango inválido → `400 VALIDATION_ERROR`.
 *
 * Los puntos se generan (no hay historial): uno por minuto, dando vueltas cerca de
 * Mar del Plata, y siempre los mismos para el mismo minuto, así dos pedidos que se
 * pisan dan lo mismo. Algunos vienen mal a propósito para ver el filtro:
 * cada 97 min sin fix (no va en `points`, pero cuenta), cada 23 min con HDOP alto y
 * cada 37 min un salto de ~5 km.
 *
 * También imitan `GET`/`PUT /pets/{petId}/gps-settings` (paso B9), en memoria. Como
 * en el backend, los umbrales se aplican a todo el recorrido: `LOW_QUALITY` sale de
 * comparar el HDOP de cada lectura (1 a 2,2, y 7,5 las malas) con el `maxHdop` de la
 * mascota. El salto (~5 km en 1 min, unos 300 km/h) supera cualquier `maxSpeedKmh`
 * permitido (máx. 150), así que siempre es `JUMP`.
 */
import type { FieldError } from '../problem';
import type { GpsAccuracy, GpsFilterReason, GpsTrackPoint } from '../types';
import { unauthorized, userFromToken } from './auth';
import type { MockRequest } from './handlers';
import { findOwnedMockPet, petNotFound } from './pets';
import { json, problem } from './responses';

const MINUTE = 60_000;
const DAY = 24 * 3600_000;
const MAX_RANGE_MS = 7 * DAY;
/** Argentina: UTC−3 fijo. */
const AR_OFFSET_MS = 3 * 3600_000;
const ISO_PATTERN = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})?)?$/;

type MockReading = Omit<GpsTrackPoint, 'lat' | 'lon'> & { lat: number | null; lon: number | null };

type Thresholds = { maxHdop: number; maxSpeedKmh: number };
type StoredSettings = Thresholds & { updatedAt: string };

/** Los defaults de `GPS_MAX_HDOP` y `GPS_MAX_SPEED_KMH` del backend. */
export const MOCK_DEFAULT_GPS_SETTINGS: Readonly<Thresholds> = Object.freeze({ maxHdop: 5, maxSpeedKmh: 60 });
const SETTINGS_RANGES: Record<keyof Thresholds, { min: number; max: number }> = {
  maxHdop: { min: 1, max: 20 },
  maxSpeedKmh: { min: 5, max: 150 },
};

let settingsByPet = new Map<string, StoredSettings>();

/** Borra los umbrales guardados (todas las mascotas vuelven a los defaults). */
export function resetMockGpsSettings(): void {
  settingsByPet = new Map();
}

function thresholdsOf(petId: string): Thresholds {
  return settingsByPet.get(petId) ?? MOCK_DEFAULT_GPS_SETTINGS;
}

function accuracyFor(hdop: number): GpsAccuracy {
  if (hdop <= 2) return 'HIGH';
  if (hdop <= 5) return 'MEDIUM';
  return 'LOW';
}

/** Lectura del minuto `n` (minutos desde 1970), clasificada con los umbrales dados. */
export function mockReading(n: number, settings: Thresholds = MOCK_DEFAULT_GPS_SETTINGS): MockReading {
  const ts = new Date(n * MINUTE).toISOString();
  if (n % 97 === 0) {
    return { lat: null, lon: null, ts, hdop: null, fix: 'none', accuracyM: null, accuracy: 'NONE', filtered: true, reason: 'NO_FIX' };
  }
  const angle = n / 30;
  let lat = -38.0055 + 0.002 * Math.sin(angle);
  const lon = -57.5426 + 0.002 * Math.cos(angle);
  const hdop = n % 23 === 0 ? 7.5 : Math.round((1 + (n % 5) * 0.3) * 10) / 10;
  const jump = n % 37 === 0;
  if (jump) lat += 0.05;
  // Mismo orden que el backend: primero el HDOP, después el salto.
  let reason: GpsFilterReason | undefined;
  if (hdop > settings.maxHdop) reason = 'LOW_QUALITY';
  else if (jump) reason = 'JUMP';
  return {
    lat,
    lon,
    ts,
    hdop,
    fix: '3d',
    accuracyM: Math.round(hdop * 25) / 10,
    accuracy: accuracyFor(hdop),
    filtered: reason !== undefined,
    ...(reason ? { reason } : {}),
  };
}

function readingsBetween(from: number, to: number, settings: Thresholds): MockReading[] {
  const out: MockReading[] = [];
  for (let n = Math.ceil(from / MINUTE); n * MINUTE <= to; n++) out.push(mockReading(n, settings));
  return out;
}

/** Mascota del usuario con collar, o la respuesta de error. */
function ownedPetWithDevice(req: MockRequest): { deviceId: string; petId: string } | Response {
  const user = userFromToken(req.token);
  if (!user) return unauthorized();
  const pet = findOwnedMockPet(req.params.petId, user.id);
  if (!pet) return petNotFound();
  if (!pet.deviceId) {
    return problem(409, 'PET_HAS_NO_DEVICE', 'Mascota sin collar', 'La mascota no tiene un collar vinculado');
  }
  return { deviceId: pet.deviceId, petId: pet.id };
}

export function quality(req: MockRequest): Response {
  const pet = ownedPetWithDevice(req);
  if (pet instanceof Response) return pet;
  const now = Date.now();
  const since = Math.floor((now - AR_OFFSET_MS) / DAY) * DAY + AR_OFFSET_MS;
  const settings = thresholdsOf(pet.petId);
  const last = mockReading(Math.floor(now / MINUTE), settings);
  const filteredCount = readingsBetween(since, now, settings).filter((r) => r.filtered).length;
  return json(200, {
    petId: pet.petId,
    deviceId: pet.deviceId,
    accuracy: last.accuracy,
    accuracyM: last.accuracyM,
    hdop: last.hdop,
    fix: last.fix,
    lastFixAt: last.ts,
    filteredCount,
    filteredSince: new Date(since).toISOString(),
  });
}

function parseDate(field: 'from' | 'to', raw: string | null, errors: FieldError[]): number | null {
  if (raw === null) return null;
  const at = ISO_PATTERN.test(raw) ? Date.parse(raw) : Number.NaN;
  if (Number.isNaN(at)) errors.push({ field, message: `${field} debe ser una fecha ISO 8601 válida` });
  return at;
}

export function track(req: MockRequest): Response {
  const errors: FieldError[] = [];
  const fromAt = parseDate('from', req.query.get('from'), errors);
  const toAt = parseDate('to', req.query.get('to'), errors);
  const include = req.query.getAll('includeFiltered');
  if (include.length > 1 || (include.length === 1 && include[0] !== 'true' && include[0] !== 'false')) {
    errors.push({ field: 'includeFiltered', message: 'includeFiltered debe ser true o false' });
  }
  if (errors.length === 0) {
    const to = toAt ?? Date.now();
    const from = fromAt ?? to - DAY;
    if (to <= from) errors.push({ field: 'to', message: 'to tiene que ser posterior a from' });
    else if (to - from > MAX_RANGE_MS) errors.push({ field: 'to', message: 'El rango puede ser de 7 días como máximo' });
  }
  if (errors.length > 0) {
    return problem(400, 'VALIDATION_ERROR', 'Datos inválidos', 'Uno o más campos no son válidos', errors);
  }

  const pet = ownedPetWithDevice(req);
  if (pet instanceof Response) return pet;
  const to = toAt ?? Date.now();
  const from = fromAt ?? to - DAY;
  const includeFiltered = include[0] === 'true';
  const readings = readingsBetween(from, to, thresholdsOf(pet.petId));
  const filteredByReason: Record<GpsFilterReason, number> = { NO_FIX: 0, LOW_QUALITY: 0, JUMP: 0 };
  for (const r of readings) if (r.reason) filteredByReason[r.reason]++;
  const points = readings.filter(
    (r): r is GpsTrackPoint => r.lat !== null && r.lon !== null && (includeFiltered || !r.filtered),
  );
  return json(200, {
    petId: pet.petId,
    from: new Date(from).toISOString(),
    to: new Date(to).toISOString(),
    summary: {
      totalPoints: readings.length,
      validPoints: readings.filter((r) => !r.filtered).length,
      filteredByReason,
    },
    points,
  });
}

// --- Umbrales (B9) -----------------------------------------------------------

function publicSettings(petId: string) {
  const stored = settingsByPet.get(petId);
  return stored ? { ...stored } : { ...MOCK_DEFAULT_GPS_SETTINGS, updatedAt: null };
}

/** Mascota del usuario (con o sin collar: los umbrales no lo necesitan), o el error. */
function ownedPetId(req: MockRequest): string | Response {
  const user = userFromToken(req.token);
  if (!user) return unauthorized();
  const pet = findOwnedMockPet(req.params.petId, user.id);
  return pet ? pet.id : petNotFound();
}

export function getSettings(req: MockRequest): Response {
  const petId = ownedPetId(req);
  if (petId instanceof Response) return petId;
  return json(200, publicSettings(petId));
}

/** Como el backend: `400` antes que `404`, un mensaje por campo, `null` o texto no valen. */
export function putSettings(req: MockRequest): Response {
  const user = userFromToken(req.token);
  if (!user) return unauthorized();
  const data = typeof req.body === 'object' && req.body !== null ? (req.body as Record<string, unknown>) : {};
  const errors: FieldError[] = [];
  const changes: Partial<Thresholds> = {};
  for (const field of Object.keys(SETTINGS_RANGES) as (keyof Thresholds)[]) {
    const value = data[field];
    if (value === undefined) continue;
    const { min, max } = SETTINGS_RANGES[field];
    if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
      errors.push({ field, message: `${field} tiene que ser un número entre ${min} y ${max}` });
    } else {
      changes[field] = value;
    }
  }
  if (errors.length > 0) {
    return problem(400, 'VALIDATION_ERROR', 'Datos inválidos', 'Uno o más campos no son válidos', errors);
  }
  const petId = ownedPetId(req);
  if (petId instanceof Response) return petId;
  if (Object.keys(changes).length > 0) {
    settingsByPet.set(petId, { ...thresholdsOf(petId), ...changes, updatedAt: new Date().toISOString() });
  }
  return json(200, publicSettings(petId));
}
