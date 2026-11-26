/**
 * Rutas que responden los datos de prueba. Por ahora solo `GET /capabilities`
 * (F1); los pasos F2 a F6 agregan las suyas.
 */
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
];
