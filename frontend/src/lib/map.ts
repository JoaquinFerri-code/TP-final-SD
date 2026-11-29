/**
 * Mapa en vivo (F5): llamadas al backend que necesita la pantalla y lectura del
 * estado que entrega `useDeviceStatus` de `@ovenbird/react` (funciones puras,
 * probadas en `map.test.ts`).
 *
 * El frontend no habla con Ovenbird: eso lo hace solo el SDK, con el token que
 * da `POST /embed-token` de nuestro backend.
 */
import type { EmbedStatus } from '@ovenbird/react';
import { api, type Page } from './api';
import { formatAgo } from './devices';
import { ApiError } from './problem';
import type { EmbedToken, Pet } from './types';

/** Mascotas por pedido al buscar las que tienen collar (el máximo del acuerdo). */
export const MAP_PETS_PAGE_SIZE = 100;

/** Tope de páginas de mascotas, por si un backend devuelve un `total` que no corresponde. */
const MAP_PETS_MAX_PAGES = 10;

/**
 * Si no se conoce el intervalo de reporte del collar, una posición con más de
 * 5 minutos se considera vieja.
 */
export const DEFAULT_STALE_MS = 5 * 60_000;

/** Cada cuánto se recalculan los "hace N min" de la ficha. */
export const MAP_CLOCK_MS = 15_000;

/** Token para el mapa de todos los collares vinculados del usuario (sin `deviceIds` ni `petId`). */
export function requestEmbedToken(signal?: AbortSignal): Promise<EmbedToken> {
  return api.post<EmbedToken>('/embed-token', {}, { signal });
}

/** Todas las mascotas del usuario que tienen collar, en el orden del backend. */
export async function listPetsWithDevice(signal?: AbortSignal): Promise<Pet[]> {
  const all: Pet[] = [];
  for (let page = 1; page <= MAP_PETS_MAX_PAGES; page++) {
    const result = await api.get<Page<Pet>>('/pets', {
      query: { page, limit: MAP_PETS_PAGE_SIZE },
      signal,
    });
    const data = Array.isArray(result?.data) ? result.data : [];
    all.push(...data);
    const total = Number(result?.meta?.total);
    if (
      data.length < MAP_PETS_PAGE_SIZE ||
      (Number.isFinite(total) && all.length >= total)
    )
      break;
  }
  return all.filter(
    (pet) => typeof pet.deviceId === 'string' && pet.deviceId !== '',
  );
}

/**
 * `getToken` para `OvenbirdProvider`. La pantalla ya pidió un token para saber si
 * el usuario tiene collares; ese se entrega en la primera llamada. Las siguientes
 * (vencimiento o `401` de Ovenbird) siempre piden uno nuevo al backend.
 */
export function embedTokenSource(
  first: EmbedToken | null,
): () => Promise<string> {
  let pending = first?.token ?? null;
  return async () => {
    if (pending) {
      const token = pending;
      pending = null;
      return token;
    }
    return (await requestEmbedToken()).token;
  };
}

// --- Lectura de los DPs de `ob.lora.unit` (forma real verificada) ---------------------

type Dps = EmbedStatus['dps'];

export type LastLocation = {
  /** `null` si la última lectura no trae posición (sin fix o sin lat/lon). */
  lat: number | null;
  lon: number | null;
  fix: string | null;
  /** Hora en que la plataforma registró la lectura. */
  ts: string | null;
};

/** Última lectura del DP `location`, o `null` si nunca llegó una. */
export function readLocation(dps: Dps | undefined): LastLocation | null {
  const dp = dps?.location;
  if (!dp) return null;
  const value = (
    typeof dp.value === 'object' && dp.value !== null ? dp.value : {}
  ) as Record<string, unknown>;
  const fix = typeof value.fix === 'string' ? value.fix.toLowerCase() : null;
  const hasPosition =
    typeof value.lat === 'number' &&
    Number.isFinite(value.lat) &&
    typeof value.lon === 'number' &&
    Number.isFinite(value.lon) &&
    fix !== 'none';
  return {
    lat: hasPosition ? (value.lat as number) : null,
    lon: hasPosition ? (value.lon as number) : null,
    fix,
    ts: typeof dp.ts === 'string' ? dp.ts : null,
  };
}

/** `battery_pct` si es un número; si no, `null` ("Sin datos" en `BatteryIndicator`). */
export function readBattery(dps: Dps | undefined): number | null {
  const value = dps?.battery_pct?.value;
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** DP `collar_online` (el collar le habla a la unidad). `null` si no llegó. Acepta `1`/`0`. */
export function readCollarOnline(dps: Dps | undefined): boolean | null {
  const value = dps?.collar_online?.value;
  if (typeof value === 'boolean') return value;
  if (value === 1 || value === 0) return value === 1;
  return null;
}

/**
 * Desde cuándo una posición es vieja. Si la unidad informa `report_interval_s`, se
 * usa el mismo plazo que el criterio común de `collar_online` (acuerdo §4.5):
 * `max(2 × I + 30 s, 60 s)`. Si no, `DEFAULT_STALE_MS`.
 */
export function staleAfterMs(dps: Dps | undefined): number {
  const interval = dps?.report_interval_s?.value;
  if (typeof interval === 'number' && interval >= 5 && interval <= 3600) {
    return Math.max(2 * interval + 30, 60) * 1000;
  }
  return DEFAULT_STALE_MS;
}

export type LiveTone = 'ok' | 'warn' | 'bad';

export type LiveSummary = {
  tone: LiveTone;
  /** Estado general en pocas palabras. Nunca "En línea" si el collar no le habla a la unidad. */
  title: string;
  detail: string;
  /** "Última posición hace 3 min", "Última lectura sin posición GPS…" o "Todavía no llegó ninguna posición". */
  position: string;
  /** La posición del mapa no es reciente (o no hay). */
  positionStale: boolean;
  /** "Visto hace 2 min" (último contacto de la unidad con Ovenbird). */
  lastSeen: string;
};

/**
 * Resume el estado en vivo de un collar para la ficha.
 *
 * - `online` es el de la **unidad** (su conexión con la app y Ovenbird).
 * - `collar_online` dice si el **collar** le habla a la unidad.
 * - La antigüedad de la posición se muestra siempre y se marca cuando es vieja.
 */
export function describeLiveStatus(
  status: Pick<EmbedStatus, 'online' | 'lastSeenAt' | 'dps'>,
  now = Date.now(),
): LiveSummary {
  const location = readLocation(status.dps);
  const collarOnline = readCollarOnline(status.dps);
  const staleMs = staleAfterMs(status.dps);

  const lastSeenAgo = formatAgo(status.lastSeenAt, now);
  const lastSeen = lastSeenAgo ? `Visto ${lastSeenAgo}` : 'Nunca se conectó';

  const locationAt = location?.ts ? Date.parse(location.ts) : Number.NaN;
  const locationAgo = formatAgo(location?.ts, now);
  const hasPosition = location !== null && location.lat !== null;
  const old = Number.isNaN(locationAt) || now - locationAt > staleMs;

  let position: string;
  let positionStale: boolean;
  if (!location) {
    position = 'Todavía no llegó ninguna posición.';
    positionStale = true;
  } else if (!hasPosition) {
    position = `La última lectura${locationAgo ? ` (${locationAgo})` : ''} llegó sin posición GPS: el mapa muestra la anterior.`;
    positionStale = true;
  } else {
    position = locationAgo
      ? `Última posición ${locationAgo}`
      : 'Última posición sin hora';
    positionStale = old;
  }

  if (!status.online) {
    return {
      tone: 'bad',
      title: 'Unidad sin conexión',
      detail: `La unidad no está conectada con la app (${lastSeen.toLowerCase()}). La posición del mapa puede no ser la actual.`,
      position,
      positionStale,
      lastSeen,
    };
  }
  if (collarOnline === false) {
    return {
      tone: 'bad',
      title: 'Collar sin señal',
      detail:
        'La unidad está en línea, pero no recibe datos del collar. La posición del mapa es la última que llegó.',
      position,
      positionStale,
      lastSeen,
    };
  }
  if (collarOnline === null) {
    return {
      tone: 'warn',
      title: 'Unidad en línea',
      detail: 'No hay datos de la conexión entre el collar y la unidad.',
      position,
      positionStale,
      lastSeen,
    };
  }
  if (positionStale) {
    return {
      tone: 'warn',
      title: 'En línea, sin posición reciente',
      detail:
        'El collar y la unidad están conectados, pero no llegan posiciones nuevas.',
      position,
      positionStale,
      lastSeen,
    };
  }
  return {
    tone: 'ok',
    title: 'En línea',
    detail: 'El collar y la unidad están conectados.',
    position,
    positionStale,
    lastSeen,
  };
}

/**
 * Error de `useDeviceStatus` (un `Error` común del SDK, por ejemplo "Ovenbird 403"
 * o "Failed to fetch") convertido en un mensaje para el usuario.
 */
export function liveStatusError(error: unknown): ApiError {
  const reason =
    error instanceof Error && error.message ? ` (${error.message})` : '';
  return new ApiError(
    0,
    'OVENBIRD_STATUS_ERROR',
    'No se pudo leer el estado en vivo',
    `Ovenbird no respondió${reason}. Se vuelve a intentar solo; si sigue, recargá la página.`,
  );
}
