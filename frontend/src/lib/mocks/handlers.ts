/**
 * Rutas que responden los datos de prueba. Cada paso del frontend (F2 a F6)
 * agrega las suyas, con la forma exacta del backend.
 */
import * as auth from './auth';
import { json } from './responses';

export type MockRequest = {
  method: string;
  /** Sin el prefijo `/api/v1` ni la query: `/pets`. */
  path: string;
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
  {
    // Provisorio hasta F3 (alta y edición de mascotas): siempre vacío.
    method: 'GET',
    path: '/pets',
    handle: (req) => {
      if (!auth.userFromToken(req.token)) return auth.unauthorized();
      const page = Number(req.query.get('page') ?? 1) || 1;
      const limit = Number(req.query.get('limit') ?? 20) || 20;
      return json(200, { data: [], meta: { page, limit, total: 0 } });
    },
  },
];
