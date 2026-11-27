/**
 * Umbrales del filtro de calidad (paso B9, docs/API_Calidad_GPS.md §5.3): llamadas
 * a `GET`/`PUT /pets/{petId}/gps-settings` y la lógica del formulario (funciones
 * puras, probadas en `gpsSettings.test.ts`). Solo con la variante `gps-quality`.
 *
 * Nuestro backend usa la opción A: no guarda clasificaciones y vuelve a clasificar
 * el historial en cada consulta, así que un cambio **se aplica a todo el recorrido**,
 * también al ya pasado (el documento dice "solo a las lecturas nuevas").
 */
import { api } from './api';
import type { FieldErrors } from './forms';
import { formatDateTime } from './gpsQuality';
import type { GpsSettings } from './types';

/** Rangos de `PUT /gps-settings` (§5.3), los mismos que valida el backend. */
export const MAX_HDOP_RANGE = { min: 1, max: 20 } as const;
export const MAX_SPEED_KMH_RANGE = { min: 5, max: 150 } as const;

export const GPS_SETTINGS_FIELDS = ['maxHdop', 'maxSpeedKmh'] as const;
export type GpsSettingsField = (typeof GPS_SETTINGS_FIELDS)[number];
export type GpsSettingsValues = Record<GpsSettingsField, string>;
export type GpsSettingsBody = Record<GpsSettingsField, number>;

const RANGES: Record<GpsSettingsField, { min: number; max: number }> = {
  maxHdop: MAX_HDOP_RANGE,
  maxSpeedKmh: MAX_SPEED_KMH_RANGE,
};

/** Aviso que se muestra en el formulario (decisión de B9). */
export const SETTINGS_APPLY_NOTE =
  'Se aplica a todo el recorrido, también al ya pasado: el backend vuelve a clasificar todas las lecturas con los umbrales nuevos.';

function settingsPath(petId: string): string {
  return `/pets/${encodeURIComponent(petId)}/gps-settings`;
}

function finiteOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** Respuesta con tipos seguros: un campo raro de otro backend no rompe la pantalla. */
export function normalizeGpsSettings(body: unknown): GpsSettings {
  const b =
    typeof body === 'object' && body !== null
      ? (body as Record<string, unknown>)
      : {};
  return {
    maxHdop: finiteOrNull(b.maxHdop),
    maxSpeedKmh: finiteOrNull(b.maxSpeedKmh),
    updatedAt:
      typeof b.updatedAt === 'string' && !Number.isNaN(Date.parse(b.updatedAt))
        ? b.updatedAt
        : null,
  };
}

export async function getGpsSettings(
  petId: string,
  signal?: AbortSignal,
): Promise<GpsSettings> {
  return normalizeGpsSettings(
    await api.get<unknown>(settingsPath(petId), { signal }),
  );
}

export async function updateGpsSettings(
  petId: string,
  body: GpsSettingsBody,
): Promise<GpsSettings> {
  return normalizeGpsSettings(
    await api.put<unknown>(settingsPath(petId), body),
  );
}

/** "2,5" o "2.5" → 2.5. Texto vacío, letras o notación científica → `null`. */
export function parseDecimal(text: string): number | null {
  const clean = text.trim();
  if (!/^\d+([.,]\d+)?$/.test(clean)) return null;
  return Number(clean.replace(',', '.'));
}

/** 2.5 → "2,5" (como el resto de los números de la app). `null` → "". */
export function formatThreshold(value: number | null): string {
  return value === null ? '' : String(value).replace('.', ',');
}

export function settingsToValues(settings: GpsSettings): GpsSettingsValues {
  return {
    maxHdop: formatThreshold(settings.maxHdop),
    maxSpeedKmh: formatThreshold(settings.maxSpeedKmh),
  };
}

/**
 * Valida en el navegador con los rangos del backend (`maxHdop` 1–20, `maxSpeedKmh`
 * 5–150, extremos incluidos). Devuelve el cuerpo del `PUT` (los dos campos) o los
 * errores de cada campo.
 */
export function validateGpsSettingsForm(values: GpsSettingsValues): {
  body: GpsSettingsBody | null;
  errors: FieldErrors;
} {
  const errors: FieldErrors = {};
  const body: Partial<GpsSettingsBody> = {};
  for (const field of GPS_SETTINGS_FIELDS) {
    const { min, max } = RANGES[field];
    const raw = values[field].trim();
    const value = parseDecimal(raw);
    if (!raw) errors[field] = `Ingresá un número entre ${min} y ${max}.`;
    else if (value === null)
      errors[field] = 'Tiene que ser un número, por ejemplo 2,5.';
    else if (value < min || value > max)
      errors[field] = `Tiene que estar entre ${min} y ${max}.`;
    else body[field] = value;
  }
  return Object.keys(errors).length > 0
    ? { body: null, errors }
    : { body: body as GpsSettingsBody, errors };
}

/** "HDOP máximo 5 · Velocidad máxima 60 km/h" (o "sin dato" si otro backend no lo manda). */
export function describeThresholds(settings: GpsSettings): string {
  const hdop =
    settings.maxHdop === null ? 'sin dato' : formatThreshold(settings.maxHdop);
  const speed =
    settings.maxSpeedKmh === null
      ? 'sin dato'
      : `${formatThreshold(settings.maxSpeedKmh)} km/h`;
  return `HDOP máximo ${hdop} · Velocidad máxima ${speed}`;
}

/** De dónde salen los umbrales: los del servidor (`updatedAt: null`) o los cambiados. */
export function describeSettingsSource(settings: GpsSettings): string {
  if (settings.updatedAt === null)
    return 'Son los valores por defecto del servidor: esta mascota todavía no los cambió.';
  return `Cambiados el ${formatDateTime(settings.updatedAt)}.`;
}
