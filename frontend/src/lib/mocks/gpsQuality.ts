/**
 * Calidad de GPS de prueba (sin backend). Imitan `GET /pets/{petId}/gps-quality` y
 * `GET /pets/{petId}/gps-track` de nuestro backend (paso B8), con sus mismas reglas
 * y errores: mascota ajena → `404 PET_NOT_FOUND`, sin collar → `409 PET_HAS_NO_DEVICE`,
 * rango inválido → `400 VALIDATION_ERROR`.
 *
 * Las lecturas se generan (no hay historial), siempre las mismas para el mismo
 * minuto: una por minuto, dando vueltas a una plaza de Mar del Plata (círculo de
 * 250 m de radio), caminando (~4,8 km/h) y con 8 min de carrera (~18 km/h) por hora.
 * Algunas vienen mal a propósito, como pasa en la realidad:
 * - cada 97 min, sin fix (no va en `points`, pero cuenta);
 * - cada 23 min, HDOP 7,5 y la posición corrida 20-50 m del camino;
 * - cada 37 min, una lectura **extra** 15 s después de la del minuto, a 300-800 m
 *   del camino (hacia afuera): de 72 a 192 km/h.
 *
 * También imitan `GET`/`PUT /pets/{petId}/gps-settings` (paso B9), en memoria. Como
 * en el backend, los umbrales se aplican a todo el recorrido y se clasifica en orden
 * (§8.3): `NO_FIX` → `LOW_QUALITY` (HDOP > `maxHdop`) → `JUMP` (velocidad contra el
 * último punto válido > `maxSpeedKmh`, salvo que hayan pasado más de 10 min), con
 * 10 min de contexto antes de `from`. Con los defaults se descartan todos los saltos;
 * subir `maxSpeedKmh` deja pasar los más cortos y bajarlo de ~18 km/h marca como
 * salto parte de las carreras.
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
const ISO_PATTERN =
  /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})?)?$/;

type MockReading = Omit<GpsTrackPoint, 'lat' | 'lon'> & {
  lat: number | null;
  lon: number | null;
};

type Thresholds = { maxHdop: number; maxSpeedKmh: number };
type StoredSettings = Thresholds & { updatedAt: string };

/** Los defaults de `GPS_MAX_HDOP` y `GPS_MAX_SPEED_KMH` del backend. */
export const MOCK_DEFAULT_GPS_SETTINGS: Readonly<Thresholds> = Object.freeze({
  maxHdop: 5,
  maxSpeedKmh: 60,
});
const SETTINGS_RANGES: Record<keyof Thresholds, { min: number; max: number }> =
  {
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

// --- Recorrido generado ------------------------------------------------------

const CENTER = { lat: -38.0055, lon: -57.5426 };
const M_PER_DEG_LAT = 111_320;
const M_PER_DEG_LON = M_PER_DEG_LAT * Math.cos((CENTER.lat * Math.PI) / 180);
const RADIUS_M = 250;
const WALK_M_PER_MIN = 80; // ~4,8 km/h
const RUN_M_PER_MIN = 300; // ~18 km/h
const RUN_MIN_PER_HOUR = 8;
/** Pasado este tiempo desde el último punto válido, `JUMP` no se aplica (como el backend). */
const JUMP_MAX_GAP_MS = 10 * MINUTE;
/** Contexto antes de `from` para saber cuál es el último punto válido (como el backend). */
const CONTEXT_MS = 10 * MINUTE;

type RawReading = {
  ts: number;
  lat: number | null;
  lon: number | null;
  hdop: number | null;
};

/** Número entre 0 y 1 que depende solo de `n` y `salt` (siempre el mismo). */
function noise(n: number, salt: number): number {
  const x = Math.sin(n * 12.9898 + salt * 78.233) * 43758.5453;
  return x - Math.floor(x);
}

/** Ángulo (en radianes) del camino en el minuto `n`. */
function pathAngle(n: number): number {
  const runMinutes =
    Math.floor(n / 60) * RUN_MIN_PER_HOUR + Math.min(n % 60, RUN_MIN_PER_HOUR);
  const meters =
    n * WALK_M_PER_MIN + runMinutes * (RUN_M_PER_MIN - WALK_M_PER_MIN);
  return (meters / RADIUS_M) % (2 * Math.PI);
}

/** Posición a `radiusM` del centro en el ángulo dado, corrida `east`/`north` metros. */
function position(
  angle: number,
  radiusM: number,
  east = 0,
  north = 0,
): { lat: number; lon: number } {
  return {
    lat: CENTER.lat + (radiusM * Math.sin(angle) + north) / M_PER_DEG_LAT,
    lon: CENTER.lon + (radiusM * Math.cos(angle) + east) / M_PER_DEG_LON,
  };
}

/** Lecturas crudas (sin clasificar) del minuto `n`: una, o dos si hay salto. */
function rawReadings(n: number): RawReading[] {
  const ts = n * MINUTE;
  if (n % 97 === 0) return [{ ts, lat: null, lon: null, hdop: null }];
  const angle = pathAngle(n);
  if (n % 23 === 0) {
    const dist = 20 + 30 * noise(n, 1);
    const dir = 2 * Math.PI * noise(n, 2);
    return [
      {
        ts,
        ...position(
          angle,
          RADIUS_M,
          dist * Math.cos(dir),
          dist * Math.sin(dir),
        ),
        hdop: 7.5,
      },
    ];
  }
  const hdop = Math.round((1 + (n % 5) * 0.3) * 10) / 10;
  const out: RawReading[] = [{ ts, ...position(angle, RADIUS_M), hdop }];
  if (n % 37 === 0) {
    // Hacia afuera del círculo, así cae lejos del camino.
    const away = 300 + 500 * noise(n, 3);
    out.push({
      ts: ts + 15_000,
      ...position(angle + 0.3 * (noise(n, 4) - 0.5), RADIUS_M + away),
      hdop: 1.6,
    });
  }
  return out;
}

function distanceKm(
  a: { lat: number; lon: number },
  b: { lat: number; lon: number },
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const h =
    Math.sin(toRad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(toRad(a.lat)) *
      Math.cos(toRad(b.lat)) *
      Math.sin(toRad(b.lon - a.lon) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Clasifica en orden, como `classifyTrack` del backend (§8.3). */
function classify(raw: RawReading[], settings: Thresholds): MockReading[] {
  let lastValid: { ts: number; lat: number; lon: number } | null = null;
  return raw.map(({ ts, lat, lon, hdop }): MockReading => {
    const iso = new Date(ts).toISOString();
    if (lat === null || lon === null || hdop === null) {
      return {
        lat: null,
        lon: null,
        ts: iso,
        hdop: null,
        fix: 'none',
        accuracyM: null,
        accuracy: 'NONE',
        filtered: true,
        reason: 'NO_FIX',
      };
    }
    let reason: GpsFilterReason | undefined;
    if (hdop > settings.maxHdop) reason = 'LOW_QUALITY';
    else if (lastValid && ts - lastValid.ts <= JUMP_MAX_GAP_MS) {
      const hours = (ts - lastValid.ts) / 3600_000;
      if (distanceKm(lastValid, { lat, lon }) / hours > settings.maxSpeedKmh)
        reason = 'JUMP';
    }
    if (!reason) lastValid = { ts, lat, lon };
    return {
      lat,
      lon,
      ts: iso,
      hdop,
      fix: '3d',
      accuracyM: Math.round(hdop * 25) / 10,
      accuracy: accuracyFor(hdop),
      filtered: reason !== undefined,
      ...(reason ? { reason } : {}),
    };
  });
}

/** Lecturas con `ts` entre `from` y `to` (incluidos), clasificadas con los umbrales dados. */
export function mockReadings(
  from: number,
  to: number,
  settings: Thresholds = MOCK_DEFAULT_GPS_SETTINGS,
): MockReading[] {
  const start = from - CONTEXT_MS;
  const raw: RawReading[] = [];
  for (let n = Math.floor(start / MINUTE); n * MINUTE <= to; n++) {
    raw.push(...rawReadings(n).filter((r) => r.ts >= start && r.ts <= to));
  }
  return classify(raw, settings).filter((r) => Date.parse(r.ts) >= from);
}

/** La última lectura hasta `at` (incluido). */
function lastReading(at: number, settings: Thresholds): MockReading {
  const readings = mockReadings(at - CONTEXT_MS, at, settings);
  return readings[readings.length - 1];
}

/** Mascota del usuario con collar, o la respuesta de error. */
function ownedPetWithDevice(
  req: MockRequest,
): { deviceId: string; petId: string } | Response {
  const user = userFromToken(req.token);
  if (!user) return unauthorized();
  const pet = findOwnedMockPet(req.params.petId, user.id);
  if (!pet) return petNotFound();
  if (!pet.deviceId) {
    return problem(
      409,
      'PET_HAS_NO_DEVICE',
      'Mascota sin collar',
      'La mascota no tiene un collar vinculado',
    );
  }
  return { deviceId: pet.deviceId, petId: pet.id };
}

export function quality(req: MockRequest): Response {
  const pet = ownedPetWithDevice(req);
  if (pet instanceof Response) return pet;
  const now = Date.now();
  const since = Math.floor((now - AR_OFFSET_MS) / DAY) * DAY + AR_OFFSET_MS;
  const settings = thresholdsOf(pet.petId);
  const last = lastReading(now, settings);
  const filteredCount = mockReadings(since, now, settings).filter(
    (r) => r.filtered,
  ).length;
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

function parseDate(
  field: 'from' | 'to',
  raw: string | null,
  errors: FieldError[],
): number | null {
  if (raw === null) return null;
  const at = ISO_PATTERN.test(raw) ? Date.parse(raw) : Number.NaN;
  if (Number.isNaN(at))
    errors.push({
      field,
      message: `${field} debe ser una fecha ISO 8601 válida`,
    });
  return at;
}

export function track(req: MockRequest): Response {
  const errors: FieldError[] = [];
  const fromAt = parseDate('from', req.query.get('from'), errors);
  const toAt = parseDate('to', req.query.get('to'), errors);
  const include = req.query.getAll('includeFiltered');
  if (
    include.length > 1 ||
    (include.length === 1 && include[0] !== 'true' && include[0] !== 'false')
  ) {
    errors.push({
      field: 'includeFiltered',
      message: 'includeFiltered debe ser true o false',
    });
  }
  if (errors.length === 0) {
    const to = toAt ?? Date.now();
    const from = fromAt ?? to - DAY;
    if (to <= from)
      errors.push({
        field: 'to',
        message: 'to tiene que ser posterior a from',
      });
    else if (to - from > MAX_RANGE_MS)
      errors.push({
        field: 'to',
        message: 'El rango puede ser de 7 días como máximo',
      });
  }
  if (errors.length > 0) {
    return problem(
      400,
      'VALIDATION_ERROR',
      'Datos inválidos',
      'Uno o más campos no son válidos',
      errors,
    );
  }

  const pet = ownedPetWithDevice(req);
  if (pet instanceof Response) return pet;
  const to = toAt ?? Date.now();
  const from = fromAt ?? to - DAY;
  const includeFiltered = include[0] === 'true';
  const readings = mockReadings(from, to, thresholdsOf(pet.petId));
  const filteredByReason: Record<GpsFilterReason, number> = {
    NO_FIX: 0,
    LOW_QUALITY: 0,
    JUMP: 0,
  };
  for (const r of readings) if (r.reason) filteredByReason[r.reason]++;
  const points = readings.filter(
    (r): r is GpsTrackPoint =>
      r.lat !== null && r.lon !== null && (includeFiltered || !r.filtered),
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
  return stored
    ? { ...stored }
    : { ...MOCK_DEFAULT_GPS_SETTINGS, updatedAt: null };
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
  const data =
    typeof req.body === 'object' && req.body !== null
      ? (req.body as Record<string, unknown>)
      : {};
  const errors: FieldError[] = [];
  const changes: Partial<Thresholds> = {};
  for (const field of Object.keys(SETTINGS_RANGES) as (keyof Thresholds)[]) {
    const value = data[field];
    if (value === undefined) continue;
    const { min, max } = SETTINGS_RANGES[field];
    if (
      typeof value !== 'number' ||
      !Number.isFinite(value) ||
      value < min ||
      value > max
    ) {
      errors.push({
        field,
        message: `${field} tiene que ser un número entre ${min} y ${max}`,
      });
    } else {
      changes[field] = value;
    }
  }
  if (errors.length > 0) {
    return problem(
      400,
      'VALIDATION_ERROR',
      'Datos inválidos',
      'Uno o más campos no son válidos',
      errors,
    );
  }
  const petId = ownedPetId(req);
  if (petId instanceof Response) return petId;
  if (Object.keys(changes).length > 0) {
    settingsByPet.set(petId, {
      ...thresholdsOf(petId),
      ...changes,
      updatedAt: new Date().toISOString(),
    });
  }
  return json(200, publicSettings(petId));
}
