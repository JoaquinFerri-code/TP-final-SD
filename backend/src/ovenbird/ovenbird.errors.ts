import { AppProblem } from '../common/errors/app-problem';

/**
 * Forma mínima de un error de `@ovenbird/node`.
 *
 * Se reconoce por `name` y no con `instanceof`: `@ovenbird/node/nest` (de donde sale
 * `OvenbirdService`) trae su propia copia de las clases de error, distinta de la que
 * exporta `@ovenbird/node`, así que `instanceof` nunca daría verdadero.
 */
interface SdkErrorLike {
  name: string;
  status?: unknown;
  code?: unknown;
  message?: unknown;
  retryAfterMs?: unknown;
}

function asSdkError(error: unknown): SdkErrorLike | null {
  if (typeof error !== 'object' || error === null) return null;
  const name = (error as { name?: unknown }).name;
  return typeof name === 'string' && name.startsWith('Ovenbird')
    ? (error as SdkErrorLike)
    : null;
}

/**
 * `404 DEVICE_NOT_FOUND`. El mismo error para "no existe en Ovenbird" y para
 * "existe pero este usuario no lo puede usar", así no se revela cuál de los dos es.
 */
export function deviceNotFound(): AppProblem {
  return new AppProblem(
    404,
    'DEVICE_NOT_FOUND',
    'Dispositivo no encontrado',
    'No hay un dispositivo con ese ID disponible para este usuario',
  );
}

/**
 * Traduce cualquier error de una llamada a Ovenbird a un `AppProblem` (RFC 9457).
 * Nunca copia el mensaje de Ovenbird a la respuesta: solo textos propios.
 *
 * - `OvenbirdNotFoundError` → `404 DEVICE_NOT_FOUND`
 * - `OvenbirdValidationError` → `422 OVENBIRD_VALIDATION`
 * - `OvenbirdRateLimitError` → `429 RATE_LIMITED`
 * - `OvenbirdAuthError`, red, timeout, 5xx o cualquier otra cosa → `502 OVENBIRD_UNAVAILABLE`
 */
export function translateOvenbirdError(error: unknown): AppProblem {
  if (error instanceof AppProblem) return error;

  switch (asSdkError(error)?.name) {
    case 'OvenbirdNotFoundError':
      return deviceNotFound();
    case 'OvenbirdValidationError':
      return new AppProblem(
        422,
        'OVENBIRD_VALIDATION',
        'Datos rechazados por Ovenbird',
        'Ovenbird rechazó los datos de la solicitud',
      );
    case 'OvenbirdRateLimitError': {
      const retryAfterMs = Number(
        (error as SdkErrorLike).retryAfterMs ?? Number.NaN,
      );
      const wait =
        retryAfterMs > 0
          ? `Reintentá en ${Math.ceil(retryAfterMs / 1000)} s.`
          : 'Reintentá en unos segundos.';
      return new AppProblem(
        429,
        'RATE_LIMITED',
        'Demasiadas solicitudes',
        `Ovenbird limitó la cantidad de solicitudes. ${wait}`,
      );
    }
    default:
      return new AppProblem(
        502,
        'OVENBIRD_UNAVAILABLE',
        'Ovenbird no disponible',
        'No se pudo comunicar con Ovenbird. Intentá de nuevo más tarde.',
      );
  }
}

/** Resumen de un error para el log: clase, estado y código. Sin `details` ni secretos. */
export function describeOvenbirdError(error: unknown): string {
  const sdk = asSdkError(error);
  if (sdk) {
    return `${sdk.name} status=${String(sdk.status)} code=${String(sdk.code)} message=${String(sdk.message)}`;
  }
  return error instanceof Error
    ? `${error.name}: ${error.message}`
    : 'error desconocido';
}
