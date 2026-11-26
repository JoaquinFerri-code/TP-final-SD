/** Arman respuestas de prueba con el mismo formato que el backend. */
import type { FieldError } from '../problem';

export function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

export function noContent(): Response {
  return new Response(null, { status: 204 });
}

/** Error RFC 9457, igual que el filtro de errores del backend. */
export function problem(
  status: number,
  code: string,
  title: string,
  detail: string,
  errors?: FieldError[],
): Response {
  const kebab = code.toLowerCase().replace(/_/g, '-');
  return new Response(
    JSON.stringify({
      type: `https://api.grupo2.example/problems/${kebab}`,
      title,
      status,
      detail,
      code,
      ...(errors ? { errors } : {}),
    }),
    { status, headers: { 'Content-Type': 'application/problem+json' } },
  );
}
