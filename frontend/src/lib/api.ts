/**
 * Cliente único de la API del backend. Todas las pantallas llaman al backend por acá.
 *
 * - Usa `NEXT_PUBLIC_API_URL` (con `/api/v1`); las rutas se pasan sin el prefijo: `api.get('/pets')`.
 * - Agrega `Authorization: Bearer <accessToken>` si hay sesión.
 * - Cualquier error (HTTP o de red) sale como `ApiError` con `title`, `detail`, `code` y `errors`.
 * - Un `401` en un pedido que llevaba token cierra la sesión (`clearSession`).
 * - Con `NEXT_PUBLIC_USE_MOCKS=true` responde `lib/mocks` en lugar del backend.
 */
import { getConfig } from './config';
import { ApiError, networkError, problemFromResponse } from './problem';
import { clearSession, getAccessToken } from './session';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export type QueryValue = string | number | boolean | null | undefined;

export type RequestOptions = {
  method?: HttpMethod;
  /** Se manda como JSON. */
  body?: unknown;
  /** Parámetros de la URL; los `null`/`undefined` se omiten. */
  query?: Record<string, QueryValue>;
  /** `false` = no manda el token (registro, login, capabilities). Por defecto `true`. */
  auth?: boolean;
  signal?: AbortSignal;
};

/** Respuesta paginada del contrato común. */
export type Page<T> = {
  data: T[];
  meta: { page: number; limit: number; total: number };
};

function buildPath(path: string, query?: Record<string, QueryValue>): string {
  const clean = path.startsWith('/') ? path : `/${path}`;
  const params = new URLSearchParams();
  Object.entries(query ?? {}).forEach(([key, value]) => {
    if (value !== null && value !== undefined)
      params.append(key, String(value));
  });
  const qs = params.toString();
  return qs ? `${clean}?${qs}` : clean;
}

function isAbort(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

export async function apiRequest<T>(
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  const { method = 'GET', body, query, auth = true, signal } = options;
  const { apiUrl, useMocks } = getConfig();

  const headers: Record<string, string> = {
    Accept: 'application/json, application/problem+json',
  };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const token = auth ? getAccessToken() : null;
  if (token) headers.Authorization = `Bearer ${token}`;

  const init: RequestInit = {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal,
  };
  const relative = buildPath(path, query);

  let res: Response;
  try {
    if (useMocks) {
      // Import dinámico: los datos de prueba no entran al bundle si no se usan.
      const { mockFetch } = await import('./mocks');
      res = await mockFetch(relative, init);
    } else {
      res = await fetch(`${apiUrl}${relative}`, init);
    }
  } catch (error) {
    if (isAbort(error)) throw error; // pedido cancelado por la pantalla: no es un error para mostrar
    throw networkError();
  }

  if (!res.ok) {
    const problem = await problemFromResponse(res);
    // Solo si el token rechazado sigue siendo el actual (no pisar un login hecho mientras tanto).
    if (res.status === 401 && token && getAccessToken() === token)
      clearSession();
    throw problem;
  }

  if (res.status === 204) return undefined as T;
  const text = await res.text();
  if (!text) return undefined as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new ApiError(
      res.status,
      'INVALID_RESPONSE',
      'Respuesta inválida',
      'El servidor respondió algo que no es JSON.',
    );
  }
}

type Options = Omit<RequestOptions, 'method' | 'body'>;

export const api = {
  get: <T>(path: string, options?: Options) =>
    apiRequest<T>(path, { ...options, method: 'GET' }),
  post: <T>(path: string, body?: unknown, options?: Options) =>
    apiRequest<T>(path, { ...options, method: 'POST', body }),
  put: <T>(path: string, body?: unknown, options?: Options) =>
    apiRequest<T>(path, { ...options, method: 'PUT', body }),
  patch: <T>(path: string, body?: unknown, options?: Options) =>
    apiRequest<T>(path, { ...options, method: 'PATCH', body }),
  delete: <T = void>(path: string, options?: Options) =>
    apiRequest<T>(path, { ...options, method: 'DELETE' }),
};
