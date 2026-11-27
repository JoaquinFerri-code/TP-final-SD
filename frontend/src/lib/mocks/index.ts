/**
 * Datos de prueba para trabajar sin backend (`NEXT_PUBLIC_USE_MOCKS=true`).
 *
 * `mockFetch` recibe lo mismo que `fetch` y devuelve un `Response` de verdad, así
 * el cliente (`lib/api.ts`) recorre exactamente el mismo camino que con el backend,
 * errores RFC 9457 incluidos. Una ruta sin manejador responde `404 NOT_FOUND`, como
 * el backend.
 *
 * Los pasos siguientes agregan sus rutas en `handlers` con la forma exacta de los
 * ejemplos de `docs/ESPECIFICACION...` y `docs/API_Calidad_GPS.md`.
 */
import { handlers, matchPath } from './handlers';
import { problem } from './responses';

/** Demora artificial, para ver los estados de carga. */
const DELAY_MS = 300;

function wait(ms: number, signal?: AbortSignal | null): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted)
      return reject(new DOMException('Pedido cancelado', 'AbortError'));
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(new DOMException('Pedido cancelado', 'AbortError'));
    });
  });
}

/** @param relative ruta sin el prefijo `/api/v1`, con la query: `/pets?page=1`. */
export async function mockFetch(
  relative: string,
  init: RequestInit = {},
): Promise<Response> {
  await wait(DELAY_MS, init.signal);

  const url = new URL(relative, 'http://mock.local');
  const method = (init.method ?? 'GET').toUpperCase();
  const headers = new Headers(init.headers);
  const auth = headers.get('Authorization');

  let body: unknown;
  if (typeof init.body === 'string' && init.body !== '') {
    try {
      body = JSON.parse(init.body);
    } catch {
      return problem(
        400,
        'INVALID_JSON',
        'JSON inválido',
        'El cuerpo del pedido no es JSON válido.',
      );
    }
  }

  for (const handler of handlers) {
    if (handler.method !== method) continue;
    const params = matchPath(handler.path, url.pathname);
    if (!params) continue;
    return handler.handle({
      method,
      path: url.pathname,
      params,
      query: url.searchParams,
      body,
      token: auth?.startsWith('Bearer ') ? auth.slice('Bearer '.length) : null,
    });
  }
  return problem(
    404,
    'NOT_FOUND',
    'No encontrado',
    `No existe la ruta ${method} ${url.pathname}.`,
  );
}
