/**
 * Rutas que responden los datos de prueba. Cada paso del frontend (F2 a F6)
 * agrega las suyas, con la forma exacta del backend.
 *
 * `path` acepta parámetros con `:nombre` (`/pets/:petId`); llegan en `req.params`.
 */
import * as auth from './auth';
import * as devices from './devices';
import * as gpsQuality from './gpsQuality';
import * as pets from './pets';
import { json } from './responses';

export type MockRequest = {
  method: string;
  /** Sin el prefijo `/api/v1` ni la query: `/pets`. */
  path: string;
  /** Parámetros de la ruta (`/pets/:petId` → `{ petId }`), ya decodificados. */
  params: Record<string, string>;
  query: URLSearchParams;
  body: unknown;
  /** accessToken recibido en `Authorization`, o `null`. */
  token: string | null;
};

export type MockHandler = {
  method: string;
  path: string;
  handle: (req: MockRequest) => Response | Promise<Response>;
};

export const handlers: MockHandler[] = [
  {
    method: 'GET',
    path: '/capabilities',
    handle: () => json(200, { apiVersion: '1', variants: ['gps-quality'] }),
  },
  { method: 'POST', path: '/auth/register', handle: auth.register },
  { method: 'POST', path: '/auth/login', handle: auth.login },
  { method: 'GET', path: '/auth/me', handle: auth.me },
  { method: 'GET', path: '/pets', handle: pets.list },
  { method: 'POST', path: '/pets', handle: pets.create },
  { method: 'GET', path: '/pets/:petId', handle: pets.get },
  { method: 'PATCH', path: '/pets/:petId', handle: pets.update },
  { method: 'DELETE', path: '/pets/:petId', handle: pets.remove },
  { method: 'POST', path: '/pairing-codes', handle: devices.createCode },
  { method: 'GET', path: '/devices', handle: devices.list },
  { method: 'PUT', path: '/pets/:petId/device', handle: devices.link },
  { method: 'DELETE', path: '/pets/:petId/device', handle: devices.unlink },
  { method: 'POST', path: '/embed-token', handle: devices.embedToken },
  {
    method: 'GET',
    path: '/pets/:petId/gps-quality',
    handle: gpsQuality.quality,
  },
  { method: 'GET', path: '/pets/:petId/gps-track', handle: gpsQuality.track },
  {
    method: 'GET',
    path: '/pets/:petId/gps-settings',
    handle: gpsQuality.getSettings,
  },
  {
    method: 'PUT',
    path: '/pets/:petId/gps-settings',
    handle: gpsQuality.putSettings,
  },
];

/**
 * Compara una ruta con un patrón (`/pets/:petId`). Devuelve los parámetros
 * decodificados, o `null` si no coincide.
 */
export function matchPath(
  pattern: string,
  path: string,
): Record<string, string> | null {
  const expected = pattern.split('/');
  const actual = path.split('/');
  if (expected.length !== actual.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < expected.length; i++) {
    if (expected[i].startsWith(':')) {
      if (!actual[i]) return null;
      try {
        params[expected[i].slice(1)] = decodeURIComponent(actual[i]);
      } catch {
        return null;
      }
    } else if (expected[i] !== actual[i]) {
      return null;
    }
  }
  return params;
}
