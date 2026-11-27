/**
 * Variante gps-quality (F6, docs/API_Calidad_GPS.md §5 y §10): llamadas a nuestro
 * backend y la lógica de las pantallas (funciones puras, probadas en
 * `gpsQuality.test.ts`).
 *
 * Todo esto se usa solo si `useHasVariant(GPS_VARIANT)`: con un backend que no
 * anuncia la variante en `/capabilities`, ninguna pantalla llama a estas rutas.
 */
import type { MapZone } from '@ovenbird/react';
import { api } from './api';
import { DEFAULT_STALE_MS } from './map';
import { formatAgo } from './devices';
import type {
  GpsAccuracy,
  GpsFilterReason,
  GpsQuality,
  GpsTrack,
  GpsTrackPoint,
} from './types';

/** Nombre de la variante en `GET /capabilities`. */
export const GPS_VARIANT = 'gps-quality';

/** Cada cuánto se vuelve a pedir `/gps-quality` (§10). */
export const GPS_QUALITY_REFRESH_MS = 30_000;

/**
 * Si llega una posición nueva por `useDeviceStatus`, `/gps-quality` se pide antes
 * del refresco, pero no más de una vez cada 15 s (el backend tampoco actualiza el
 * historial del día más seguido).
 */
export const GPS_QUALITY_MIN_GAP_MS = 15_000;

export const ACCURACY_LEVELS: GpsAccuracy[] = [
  'HIGH',
  'MEDIUM',
  'LOW',
  'UNKNOWN',
  'NONE',
];
export const FILTER_REASONS: GpsFilterReason[] = [
  'NO_FIX',
  'LOW_QUALITY',
  'JUMP',
];

function petPath(petId: string, rest: string): string {
  return `/pets/${encodeURIComponent(petId)}/${rest}`;
}

// --- Normalización (cualquier backend que anuncie la variante) --------------

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)
    : {};
}

function finiteOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function accuracyOf(value: unknown): GpsAccuracy {
  return ACCURACY_LEVELS.includes(value as GpsAccuracy)
    ? (value as GpsAccuracy)
    : 'UNKNOWN';
}

function fixOf(value: unknown): GpsQuality['fix'] {
  const fix = typeof value === 'string' ? value.toLowerCase() : '';
  return fix === '2d' || fix === '3d' ? fix : 'none';
}

/** Fecha ISO válida, o `null`. */
function isoOrNull(value: unknown): string | null {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value))
    ? value
    : null;
}

/** Respuesta de `/gps-quality` con tipos seguros: un campo raro no rompe la pantalla. */
export function normalizeGpsQuality(body: unknown): GpsQuality {
  const raw = asRecord(body);
  const accuracyM = finiteOrNull(raw.accuracyM);
  const filteredCount = finiteOrNull(raw.filteredCount);
  return {
    petId: typeof raw.petId === 'string' ? raw.petId : '',
    deviceId: typeof raw.deviceId === 'string' ? raw.deviceId : '',
    accuracy: accuracyOf(raw.accuracy),
    accuracyM: accuracyM !== null && accuracyM > 0 ? accuracyM : null,
    hdop: finiteOrNull(raw.hdop),
    fix: fixOf(raw.fix),
    lastFixAt: isoOrNull(raw.lastFixAt),
    filteredCount:
      filteredCount !== null && filteredCount >= 0
        ? Math.floor(filteredCount)
        : 0,
    filteredSince: isoOrNull(raw.filteredSince) ?? '',
  };
}

function normalizePoint(value: unknown): GpsTrackPoint | null {
  const raw = asRecord(value);
  const lat = finiteOrNull(raw.lat);
  const lon = finiteOrNull(raw.lon);
  const ts = isoOrNull(raw.ts);
  if (lat === null || lon === null || ts === null) return null;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
  const filtered = raw.filtered === true;
  const reason = FILTER_REASONS.includes(raw.reason as GpsFilterReason)
    ? (raw.reason as GpsFilterReason)
    : undefined;
  const accuracyM = finiteOrNull(raw.accuracyM);
  return {
    lat,
    lon,
    ts,
    hdop: finiteOrNull(raw.hdop),
    fix: fixOf(raw.fix),
    accuracyM: accuracyM !== null && accuracyM > 0 ? accuracyM : null,
    accuracy: accuracyOf(raw.accuracy),
    filtered,
    ...(filtered && reason ? { reason } : {}),
  };
}

/**
 * Respuesta de `/gps-track`: descarta los puntos sin posición o sin hora válida
 * (no se pueden dibujar) y los ordena por `ts`.
 */
export function normalizeGpsTrack(body: unknown): GpsTrack {
  const raw = asRecord(body);
  const summary = asRecord(raw.summary);
  const byReason = asRecord(summary.filteredByReason);
  const count = (value: unknown) => {
    const n = finiteOrNull(value);
    return n !== null && n >= 0 ? Math.floor(n) : 0;
  };
  const points = (Array.isArray(raw.points) ? raw.points : [])
    .map(normalizePoint)
    .filter((p): p is GpsTrackPoint => p !== null)
    .sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts));
  return {
    petId: typeof raw.petId === 'string' ? raw.petId : '',
    from: isoOrNull(raw.from) ?? '',
    to: isoOrNull(raw.to) ?? '',
    summary: {
      totalPoints: count(summary.totalPoints),
      validPoints: count(summary.validPoints),
      filteredByReason: {
        NO_FIX: count(byReason.NO_FIX),
        LOW_QUALITY: count(byReason.LOW_QUALITY),
        JUMP: count(byReason.JUMP),
      },
    },
    points,
  };
}

// --- Llamadas ----------------------------------------------------------------

export async function getGpsQuality(
  petId: string,
  signal?: AbortSignal,
): Promise<GpsQuality> {
  return normalizeGpsQuality(
    await api.get<unknown>(petPath(petId, 'gps-quality'), { signal }),
  );
}

export type TrackRange = { from: Date; to: Date };

/**
 * Siempre con `includeFiltered=true`: el interruptor "mostrar descartados" se
 * resuelve en el navegador, sin volver a pedir un rango que puede tardar un minuto.
 */
export async function getGpsTrack(
  petId: string,
  range: TrackRange,
  signal?: AbortSignal,
): Promise<GpsTrack> {
  const body = await api.get<unknown>(petPath(petId, 'gps-track'), {
    query: {
      from: range.from.toISOString(),
      to: range.to.toISOString(),
      includeFiltered: true,
    },
    signal,
  });
  return normalizeGpsTrack(body);
}

// --- Indicador de precisión (mapa en vivo) -----------------------------------

export const ACCURACY_LABEL: Record<GpsAccuracy, string> = {
  HIGH: 'Precisión alta',
  MEDIUM: 'Precisión media',
  LOW: 'Precisión baja',
  UNKNOWN: 'Precisión desconocida',
  NONE: 'Sin posición GPS',
};

/** Clase de color del indicador: verde, amarillo, rojo o gris (§5.1). */
export const ACCURACY_TONE: Record<
  GpsAccuracy,
  'high' | 'medium' | 'low' | 'unknown'
> = {
  HIGH: 'high',
  MEDIUM: 'medium',
  LOW: 'low',
  UNKNOWN: 'unknown',
  NONE: 'unknown',
};

/** "±3 m", "±12,5 m". */
export function formatMeters(meters: number): string {
  const rounded = Math.round(meters * 10) / 10;
  return `±${String(rounded).replace('.', ',')} m`;
}

/** "27/11/2026 14:05" en la hora local. Texto vacío si la fecha no es válida. */
export function formatDateTime(iso: string): string {
  const at = Date.parse(iso);
  if (Number.isNaN(at)) return '';
  const d = new Date(at);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Una hora de fix más adelantada que esto se avisa como reloj del collar mal puesto. */
const FUTURE_TOLERANCE_MS = 2 * 60_000;

export type GpsQualityView = {
  tone: (typeof ACCURACY_TONE)[GpsAccuracy];
  /** "Precisión alta". */
  level: string;
  /** "±3 m · hace 1 min", con su propio texto para `UNKNOWN` y `NONE`. */
  detail: string;
  /** Aviso de posición vieja o con hora en el futuro, o `null`. */
  warning: string | null;
  /** "3 lecturas descartadas hoy". */
  filtered: string;
};

/**
 * Textos del indicador. `staleMs` es el mismo plazo que usa la ficha en vivo
 * (`staleAfterMs`): una `lastFixAt` más vieja (por ejemplo, la de 2024 del collar
 * simulado de la app) se muestra como posición vieja.
 */
export function describeGpsQuality(
  quality: GpsQuality,
  now = Date.now(),
  staleMs = DEFAULT_STALE_MS,
): GpsQualityView {
  const at = quality.lastFixAt ? Date.parse(quality.lastFixAt) : Number.NaN;
  const hasTime = !Number.isNaN(at);
  const future = hasTime && at - now > FUTURE_TOLERANCE_MS;
  const ago = hasTime && !future ? formatAgo(quality.lastFixAt, now) : null;
  const when = future
    ? `con hora ${formatDateTime(quality.lastFixAt as string)}`
    : (ago ?? 'sin hora');

  let detail: string;
  if (quality.accuracy === 'NONE') {
    detail = hasTime
      ? `La última lectura llegó sin fix · ${when}`
      : 'Todavía no llegó ninguna lectura del GPS';
  } else if (quality.accuracy === 'UNKNOWN' || quality.accuracyM === null) {
    detail = `El collar no informa el HDOP · ${when}`;
  } else {
    detail = `${formatMeters(quality.accuracyM)} · ${when}`;
  }

  let warning: string | null = null;
  if (future) {
    warning =
      'La hora de la última lectura está en el futuro: el reloj del collar puede estar mal.';
  } else if (hasTime && now - at > staleMs) {
    warning = `Posición vieja: la última lectura es ${ago}. La precisión es la de esa lectura.`;
  }

  const n = quality.filteredCount;
  const filtered =
    n === 0
      ? 'Ninguna lectura descartada hoy'
      : n === 1
        ? '1 lectura descartada hoy'
        : `${n} lecturas descartadas hoy`;

  return {
    tone: ACCURACY_TONE[quality.accuracy],
    level: ACCURACY_LABEL[quality.accuracy],
    detail,
    warning,
    filtered,
  };
}

// --- Círculo de precisión sobre `DeviceMap` ----------------------------------

/** Radio mínimo que tiene que cambiar el círculo para redibujarlo. */
export const ZONE_MIN_RADIUS_CHANGE_M = 2;
/** O un 25 % del radio actual, si es más. */
export const ZONE_RADIUS_CHANGE_RATIO = 0.25;
/** Cuánto se tiene que mover la posición para mover el círculo (o el radio, si es más). */
export const ZONE_MIN_MOVE_M = 20;

/** Distancia en metros (Haversine, radio de la Tierra 6371 km). */
export function distanceM(a: [number, number], b: [number, number]): number {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = rad(b[0] - a[0]);
  const dLon = rad(b[1] - a[1]);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Círculo de precisión para `DeviceMap` (`zones`). **Cada cambio de `zones` hace que
 * el SDK destruya y vuelva a crear el mapa** (ver la decisión de F5), así que esta
 * función devuelve el **mismo objeto** `prev` salvo que el círculo cambie de verdad:
 * - el radio (`accuracyM` redondeado a metros) cambió al menos 2 m o un 25 %;
 * - la posición se movió más de 20 m (o más que el radio) desde el centro actual;
 * - es otro collar, o aparece o desaparece la precisión.
 * Así el refresco de 30 s con la misma lectura (o con el HDOP que oscila un poco)
 * no rearma el mapa. Devuelve `null` si no hay posición o precisión.
 */
export function nextAccuracyZone(
  prev: MapZone | null,
  id: string,
  center: [number, number] | null,
  accuracyM: number | null,
): MapZone | null {
  if (!center || accuracyM === null || !(accuracyM > 0)) return null;
  const radiusM = Math.max(1, Math.round(accuracyM));
  if (prev && prev.id === id) {
    const radiusChange = Math.abs(radiusM - prev.radiusM);
    const radiusChanged =
      radiusChange >=
      Math.max(
        ZONE_MIN_RADIUS_CHANGE_M,
        prev.radiusM * ZONE_RADIUS_CHANGE_RATIO,
      );
    const moved =
      distanceM(prev.center, center) > Math.max(ZONE_MIN_MOVE_M, prev.radiusM);
    if (!radiusChanged && !moved) return prev;
  }
  return { id, center, radiusM, label: `Precisión ${formatMeters(radiusM)}` };
}

// --- Recorrido ---------------------------------------------------------------

/** Rango máximo que acepta el backend (§5.2). */
export const TRACK_MAX_RANGE_MS = 7 * 24 * 3600_000;

/** Desde este largo se avisa que el pedido puede tardar. */
export const TRACK_SLOW_RANGE_MS = 6 * 3600_000;

export type TrackPresetId = '1h' | '6h' | '24h' | '7d' | 'custom';

export const TRACK_PRESETS: { id: TrackPresetId; label: string; ms: number }[] =
  [
    { id: '1h', label: 'Última hora', ms: 3600_000 },
    { id: '6h', label: 'Últimas 6 horas', ms: 6 * 3600_000 },
    { id: '24h', label: 'Últimas 24 horas', ms: 24 * 3600_000 },
    { id: '7d', label: 'Últimos 7 días', ms: TRACK_MAX_RANGE_MS },
  ];

/** La pantalla abre con un rango corto: el pedido es rápido (24 h tarda unos 9 s). */
export const DEFAULT_TRACK_PRESET: Exclude<TrackPresetId, 'custom'> = '1h';

export function presetRange(
  id: Exclude<TrackPresetId, 'custom'>,
  now = Date.now(),
): TrackRange {
  const preset = TRACK_PRESETS.find((p) => p.id === id) ?? TRACK_PRESETS[0];
  return { from: new Date(now - preset.ms), to: new Date(now) };
}

/** Valor para `<input type="datetime-local">` en la hora local: `2026-11-27T14:05`. */
export function toDateTimeInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export type RangeErrors = { from?: string; to?: string };

/**
 * Rango elegido a mano (valores de `datetime-local`, en la hora local). Mismas
 * reglas que el backend: `to > from` y como mucho 7 días.
 */
export function validateCustomRange(
  fromInput: string,
  toInput: string,
): { range: TrackRange | null; errors: RangeErrors } {
  const errors: RangeErrors = {};
  const from = fromInput ? new Date(fromInput) : null;
  const to = toInput ? new Date(toInput) : null;
  if (!from || Number.isNaN(from.getTime()))
    errors.from = 'Elegí desde cuándo.';
  if (!to || Number.isNaN(to.getTime())) errors.to = 'Elegí hasta cuándo.';
  if (errors.from || errors.to) return { range: null, errors };
  const ms = (to as Date).getTime() - (from as Date).getTime();
  if (ms <= 0) errors.to = 'Tiene que ser posterior a "Desde".';
  else if (ms > TRACK_MAX_RANGE_MS)
    errors.to = 'El rango puede ser de 7 días como máximo.';
  return errors.to
    ? { range: null, errors }
    : { range: { from: from as Date, to: to as Date }, errors };
}

/** Aviso de espera para un rango largo, o `null` si es corto. */
export function trackWaitHint(rangeMs: number): string | null {
  if (rangeMs < TRACK_SLOW_RANGE_MS) return null;
  return 'Un rango largo puede tardar: 24 horas tardan unos 9 segundos y 7 días, alrededor de un minuto.';
}

export const REASON_LABEL: Record<GpsFilterReason, string> = {
  NO_FIX: 'Sin fix',
  LOW_QUALITY: 'Baja calidad (HDOP alto)',
  JUMP: 'Salto imposible',
};

export type TrackParts = {
  /** Puntos válidos en orden: la línea del recorrido. */
  valid: GpsTrackPoint[];
  /** Puntos descartados (con posición), en orden. */
  discarded: GpsTrackPoint[];
};

export function splitTrack(points: GpsTrackPoint[]): TrackParts {
  return {
    valid: points.filter((p) => !p.filtered),
    discarded: points.filter((p) => p.filtered),
  };
}

/** "Salto imposible · 27/11/2026 14:05 · ±3 m". */
export function describeDiscarded(point: GpsTrackPoint): string {
  const reason = point.reason ? REASON_LABEL[point.reason] : 'Descartado';
  const parts = [reason, formatDateTime(point.ts)];
  if (point.accuracyM !== null) parts.push(formatMeters(point.accuracyM));
  return parts.filter(Boolean).join(' · ');
}
