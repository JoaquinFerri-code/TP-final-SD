/**
 * Errores de la API en formato RFC 9457 (`application/problem+json`):
 * `{ type, title, status, detail, code, errors? }` (contrato común, §5 y §6).
 *
 * Toda falla de una llamada a la API termina como `ApiError`, así las pantallas
 * muestran siempre `title` y `detail` y deciden por `code`. Si el backend (de
 * cualquier grupo) no respeta el formato, se completa con valores razonables.
 */
export type FieldError = { field: string; message: string };

export class ApiError extends Error {
  constructor(
    /** Estado HTTP; `0` si no hubo respuesta (sin conexión). */
    readonly status: number,
    /** Código en UPPER_SNAKE_CASE, por ejemplo `PET_NOT_FOUND`. */
    readonly code: string,
    readonly title: string,
    readonly detail: string,
    readonly errors: FieldError[] = [],
    readonly type: string = 'about:blank',
  ) {
    super(detail ? `${title}: ${detail}` : title);
    this.name = 'ApiError';
  }
}

const TITLES: Record<number, string> = {
  400: 'Datos inválidos',
  401: 'Sesión no válida',
  403: 'Acceso denegado',
  404: 'No encontrado',
  409: 'Conflicto',
  422: 'Datos no aceptados',
  429: 'Demasiados pedidos',
  500: 'Error del servidor',
  502: 'Servicio externo no disponible',
  503: 'Servicio no disponible',
};

const CODES: Record<number, string> = {
  400: 'BAD_REQUEST',
  401: 'UNAUTHORIZED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  422: 'UNPROCESSABLE_ENTITY',
  429: 'RATE_LIMITED',
  500: 'INTERNAL_ERROR',
  502: 'BAD_GATEWAY',
  503: 'SERVICE_UNAVAILABLE',
};

function str(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value : undefined;
}

function fieldErrors(value: unknown): FieldError[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (typeof item !== 'object' || item === null) return [];
    const field = str((item as Record<string, unknown>).field);
    const message = str((item as Record<string, unknown>).message);
    return message ? [{ field: field ?? '', message }] : [];
  });
}

/** Arma un `ApiError` a partir de un cuerpo ya leído (objeto JSON o lo que haya llegado). */
export function problemFromBody(status: number, body: unknown): ApiError {
  const data =
    typeof body === 'object' && body !== null
      ? (body as Record<string, unknown>)
      : {};

  // Formato por defecto de NestJS ({ statusCode, message, error }), por si otro backend lo usa.
  const nestMessages = Array.isArray(data.message)
    ? data.message.filter((m): m is string => typeof m === 'string')
    : [];
  const nestMessage = str(data.message);

  const title =
    str(data.title) ?? str(data.error) ?? TITLES[status] ?? `Error ${status}`;
  const detail = str(data.detail) ?? nestMessage ?? nestMessages.join('. ');
  const code = str(data.code) ?? CODES[status] ?? `HTTP_${status}`;
  const errors = fieldErrors(data.errors);
  const type = str(data.type) ?? 'about:blank';

  return new ApiError(status, code, title, detail, errors, type);
}

/** Lee el cuerpo de una respuesta con error y lo convierte en `ApiError`. */
export async function problemFromResponse(res: Response): Promise<ApiError> {
  let body: unknown;
  try {
    const text = await res.text();
    body = text ? JSON.parse(text) : undefined;
  } catch {
    body = undefined; // cuerpo vacío o que no es JSON (por ejemplo, HTML de un proxy)
  }
  return problemFromBody(res.status, body);
}

export function networkError(): ApiError {
  return new ApiError(
    0,
    'NETWORK_ERROR',
    'Sin conexión con el servidor',
    'No se pudo contactar al backend. Revisá tu conexión o que el servidor esté levantado.',
  );
}

/** Convierte cualquier error en `ApiError`, para mostrarlo siempre igual. */
export function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  return new ApiError(
    0,
    'UNEXPECTED_ERROR',
    'Error inesperado',
    error instanceof Error ? error.message : 'Ocurrió un error inesperado.',
  );
}
