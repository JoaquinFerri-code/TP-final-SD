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

function accuracyFor(hdop: number): GpsAccuracy {
  if (hdop <= 2) return 'HIGH';
  if (hdop <= 5) return 'MEDIUM';
  return 'LOW';
}

/** Lectura del minuto `n` (minutos desde 1970), ya clasificada. */
export function mockReading(n: number): MockReading {
  const ts = new Date(n * MINUTE).toISOString();
  if (n % 97 === 0) {
    return { lat: null, lon: null, ts, hdop: null, fix: 'none', accuracyM: null, accuracy: 'NONE', filtered: true, reason: 'NO_FIX' };
  }
  const angle = n / 30;
  let lat = -38.0055 + 0.002 * Math.sin(angle);
  const lon = -57.5426 + 0.002 * Math.cos(angle);
  let hdop = 1 + (n % 5) * 0.3;
  let reason: GpsFilterReason | undefined;
  if (n % 23 === 0) {
    hdop = 7.5;
    reason = 'LOW_QUALITY';
  } else if (n % 37 === 0) {
    lat += 0.05;
    reason = 'JUMP';
  }
  hdop = Math.round(hdop * 10) / 10;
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

function readingsBetween(from: number, to: number): MockReading[] {
  const out: MockReading[] = [];
  for (let n = Math.ceil(from / MINUTE); n * MINUTE <= to; n++) out.push(mockReading(n));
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
  const last = mockReading(Math.floor(now / MINUTE));
  const filteredCount = readingsBetween(since, now).filter((r) => r.filtered).length;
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
  const readings = readingsBetween(from, to);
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
