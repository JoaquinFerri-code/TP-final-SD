/**
 * Collares: llamadas a la API (contrato común §7, Dispositivos) y la lógica de la
 * pantalla "Collar de la mascota" (funciones puras, probadas en `devices.test.ts`).
 */
import { api, type Page } from './api';
import { ApiError, toApiError } from './problem';
import type { Device, PairingCode, Pet } from './types';

/**
 * Collares por pedido. Un usuario tiene pocos (los de sus mascotas y los recién
 * emparejados), así que se pide una sola página con el máximo del acuerdo.
 */
export const DEVICES_PAGE_SIZE = 100;

/** Cada cuánto se vuelve a pedir `GET /devices` mientras hay un código vigente. */
export const DEVICES_POLL_MS = 10_000;

/** Largo máximo de `label` en nuestro backend (el acuerdo no lo define). */
export const PAIRING_LABEL_MAX = 100;

function petDevicePath(petId: string): string {
  return `/pets/${encodeURIComponent(petId)}/device`;
}

export function createPairingCode(label?: string): Promise<PairingCode> {
  return api.post<PairingCode>('/pairing-codes', label ? { label } : {});
}

export function listDevices(signal?: AbortSignal): Promise<Page<Device>> {
  return api.get<Page<Device>>('/devices', {
    query: { page: 1, limit: DEVICES_PAGE_SIZE },
    signal,
  });
}

export function linkDevice(petId: string, deviceId: string): Promise<Pet> {
  return api.put<Pet>(petDevicePath(petId), { deviceId });
}

export function unlinkDevice(petId: string): Promise<void> {
  return api.delete(petDevicePath(petId));
}

/** `label` del código: "Collar de <nombre>", recortado al máximo. */
export function pairingLabel(petName: string): string {
  return `Collar de ${petName.trim()}`.slice(0, PAIRING_LABEL_MAX).trim();
}

/**
 * Segundos que le quedan al código según el reloj del navegador (0 si venció).
 * `null` si `expiresAt` no es una fecha válida (otro backend): no hay cuenta regresiva.
 */
export function secondsLeft(
  expiresAt: string,
  now = Date.now(),
): number | null {
  const end = Date.parse(expiresAt);
  if (Number.isNaN(end)) return null;
  return Math.max(0, Math.ceil((end - now) / 1000));
}

/** `9:05`. */
export function formatCountdown(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * Cuánto hace de una fecha: "hace un momento", "hace 5 min", "hace 3 h" (menos de
 * un día) o "el 23/11/2026" (fecha local). `null` si no es una fecha válida.
 */
export function formatAgo(
  iso: string | null | undefined,
  now = Date.now(),
): string | null {
  const at = iso ? Date.parse(iso) : Number.NaN;
  if (Number.isNaN(at)) return null;
  const minutes = Math.floor((now - at) / 60_000);
  if (minutes < 1) return 'hace un momento';
  if (minutes < 60) return `hace ${minutes} min`;
  if (minutes < 24 * 60) return `hace ${Math.floor(minutes / 60)} h`;
  const date = new Date(at);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `el ${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}`;
}

/** "Última vez visto": "Visto hace 5 min", "Visto el 23/11/2026" o "Nunca se conectó". */
export function formatLastSeen(
  lastSeenAt: string | null,
  now = Date.now(),
): string {
  const ago = formatAgo(lastSeenAt, now);
  return ago ? `Visto ${ago}` : 'Nunca se conectó';
}

/** Nombre para mostrar de un collar: su `name`, o el ID si no tiene. */
export function deviceLabel(
  device: Pick<Device, 'deviceId' | 'name'> | undefined,
  deviceId: string,
): string {
  return device?.name?.trim() || deviceId;
}

/**
 * Error de `PUT /pets/{petId}/device` con un mensaje claro para cada caso del
 * acuerdo (regla 4). Mantiene `status` y `code` para que la pantalla decida qué
 * recargar. Un `409` con otro código (de otro backend) muestra su propio `detail`.
 */
export function describeLinkError(error: unknown, petName: string): ApiError {
  const problem = toApiError(error);
  const make = (title: string, detail: string) =>
    new ApiError(problem.status, problem.code, title, detail);
  switch (problem.code) {
    case 'DEVICE_ALREADY_LINKED':
      return make(
        'Ese collar ya está vinculado',
        'Lo tiene otra mascota. Si es de otra mascota tuya, desvinculalo desde ella y volvé a intentar.',
      );
    case 'PET_ALREADY_HAS_DEVICE':
      return make(
        `${petName} ya tiene collar`,
        'Desvinculá el collar actual antes de vincular otro.',
      );
    case 'DEVICE_NOT_FOUND':
      return make(
        'El collar no está disponible',
        'Ya no aparece para tu cuenta. Actualizá la lista o emparejalo otra vez con un código nuevo.',
      );
    default:
      if (problem.status === 409) {
        return make(
          'No se pudo vincular el collar',
          problem.detail || 'El backend rechazó el vínculo.',
        );
      }
      return problem;
  }
}
