/**
 * Validación de formularios en el navegador y ubicación de los errores del
 * backend (`errors[]` de RFC 9457) en cada campo. Funciones puras.
 */
import { ApiError, type FieldError } from './problem';

/** Errores por nombre de campo; un campo sin error no aparece. */
export type FieldErrors = Record<string, string>;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const MIN_PASSWORD = 8;

function checkEmail(email: string): string | undefined {
  const value = email.trim();
  if (!value) return 'Ingresá tu email.';
  if (!EMAIL_RE.test(value)) return 'El email no es válido.';
  return undefined;
}

function compact(errors: Record<string, string | undefined>): FieldErrors {
  return Object.fromEntries(
    Object.entries(errors).filter((entry): entry is [string, string] =>
      Boolean(entry[1]),
    ),
  );
}

export function validateLogin(values: {
  email: string;
  password: string;
}): FieldErrors {
  return compact({
    email: checkEmail(values.email),
    password: values.password ? undefined : 'Ingresá tu contraseña.',
  });
}

export function validateRegister(values: {
  email: string;
  password: string;
  passwordConfirm: string;
  name: string;
}): FieldErrors {
  let password: string | undefined;
  if (!values.password) password = 'Elegí una contraseña.';
  else if (values.password.length < MIN_PASSWORD)
    password = `La contraseña tiene que tener al menos ${MIN_PASSWORD} caracteres.`;

  return compact({
    name: values.name.trim() ? undefined : 'Ingresá tu nombre.',
    email: checkEmail(values.email),
    password,
    passwordConfirm:
      values.password && values.passwordConfirm !== values.password
        ? 'Las contraseñas no coinciden.'
        : undefined,
  });
}

/**
 * Reparte los `errors[]` de un `400` entre los campos del formulario. Devuelve
 * los errores por campo y el error general con los que no son de ningún campo
 * conocido (`null` si todos quedaron ubicados en un campo).
 */
export function splitServerErrors(
  error: ApiError,
  fields: readonly string[],
): { fieldErrors: FieldErrors; rest: ApiError | null } {
  const fieldErrors: FieldErrors = {};
  const others: FieldError[] = [];
  error.errors.forEach((e) => {
    if (fields.includes(e.field) && !fieldErrors[e.field])
      fieldErrors[e.field] = e.message;
    else if (!fields.includes(e.field)) others.push(e);
  });
  const placed = Object.keys(fieldErrors).length > 0;
  if (placed && others.length === 0) return { fieldErrors, rest: null };
  const rest = new ApiError(
    error.status,
    error.code,
    error.title,
    error.detail,
    others,
    error.type,
  );
  return { fieldErrors, rest };
}

/**
 * Ruta a la que volver después de entrar (`?next=`). Solo rutas internas, para
 * que un enlace armado no mande al usuario a otro sitio.
 */
export function safeNextPath(
  next: string | null | undefined,
  fallback = '/mascotas',
): string {
  if (
    !next ||
    !next.startsWith('/') ||
    next.startsWith('//') ||
    next.includes('\\')
  )
    return fallback;
  if (
    next === '/login' ||
    next.startsWith('/login?') ||
    next.startsWith('/registro')
  )
    return fallback;
  return next;
}
