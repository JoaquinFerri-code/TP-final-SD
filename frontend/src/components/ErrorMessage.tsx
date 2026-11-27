/**
 * Muestra un error de la API (RFC 9457): `title`, `detail` y, si vienen, los
 * errores por campo. Acepta cualquier error; lo que no es `ApiError` se muestra
 * como "Error inesperado".
 */
import { toApiError } from '@/lib/problem';

export function ErrorMessage({
  error,
  onRetry,
}: {
  error: unknown;
  onRetry?: () => void;
}) {
  const problem = toApiError(error);
  return (
    <div className="error-box" role="alert">
      <p className="error-title">{problem.title}</p>
      {problem.detail && <p className="error-detail">{problem.detail}</p>}
      {problem.errors.length > 0 && (
        <ul className="error-fields">
          {problem.errors.map((e, i) => (
            <li key={`${e.field}-${i}`}>
              {e.field && <strong>{e.field}: </strong>}
              {e.message}
            </li>
          ))}
        </ul>
      )}
      {onRetry && (
        <button
          type="button"
          className="button button-secondary"
          onClick={onRetry}
        >
          Reintentar
        </button>
      )}
    </div>
  );
}
