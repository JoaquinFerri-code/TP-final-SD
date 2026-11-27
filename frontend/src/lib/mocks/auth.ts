/**
 * Usuarios de prueba (sin backend). Imitan `POST /auth/register`, `POST /auth/login`
 * y `GET /auth/me` del backend, con sus mismos errores RFC 9457.
 *
 * - Siempre existe `demo@example.com` / `demo1234`.
 * - Los usuarios registrados viven en memoria: se pierden al recargar la página
 *   (a propósito no se guardan contraseñas en el navegador).
 * - El token lleva los datos del usuario, así la sesión sobrevive a una recarga
 *   aunque el usuario registrado ya no esté en memoria.
 */
import type { FieldError } from '../problem';
import type { AuthToken, User } from '../types';
import type { MockRequest } from './handlers';
import { json, problem } from './responses';

type MockUser = User & { password: string };

export const DEMO_USER = {
  email: 'demo@example.com',
  password: 'demo1234',
  name: 'Usuario de prueba',
};

const TOKEN_PREFIX = 'mock.';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

let users: MockUser[] = [];
let nextId = 1;

/** Vuelve al estado inicial (solo el usuario demo). Lo usan las pruebas. */
export function resetMockUsers(): void {
  users = [
    {
      id: 'usr_demo',
      email: DEMO_USER.email,
      password: DEMO_USER.password,
      name: DEMO_USER.name,
      phone: null,
    },
  ];
  nextId = 1;
}
resetMockUsers();

function publicUser({ id, email, name, phone }: MockUser | User): User {
  return { id, email, name, phone: phone ?? null };
}

function tokenFor(user: MockUser): AuthToken {
  return {
    accessToken:
      TOKEN_PREFIX + encodeURIComponent(JSON.stringify(publicUser(user))),
    tokenType: 'Bearer',
    expiresIn: 3600,
  };
}

/** Usuario del token, o `null` si falta o no es un token de prueba. */
export function userFromToken(token: string | null): User | null {
  if (!token?.startsWith(TOKEN_PREFIX)) return null;
  try {
    const data = JSON.parse(
      decodeURIComponent(token.slice(TOKEN_PREFIX.length)),
    ) as User;
    return typeof data.id === 'string' && typeof data.email === 'string'
      ? publicUser(data)
      : null;
  } catch {
    return null;
  }
}

export function unauthorized(): Response {
  return problem(
    401,
    'UNAUTHORIZED',
    'No autorizado',
    'Falta el token o no es válido.',
  );
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function body(req: MockRequest): Record<string, unknown> {
  return typeof req.body === 'object' && req.body !== null
    ? (req.body as Record<string, unknown>)
    : {};
}

function validationError(errors: FieldError[]): Response {
  return problem(
    400,
    'VALIDATION_ERROR',
    'Datos inválidos',
    'Uno o más campos no son válidos',
    errors,
  );
}

export function register(req: MockRequest): Response {
  const data = body(req);
  const email = text(data.email).toLowerCase();
  const name = text(data.name);
  const password = typeof data.password === 'string' ? data.password : '';
  const phone = text(data.phone) || null;

  const errors: FieldError[] = [];
  if (!EMAIL_RE.test(email))
    errors.push({ field: 'email', message: 'email must be an email' });
  if (password.length < 8)
    errors.push({
      field: 'password',
      message: 'password must be longer than or equal to 8 characters',
    });
  if (!name)
    errors.push({ field: 'name', message: 'name should not be empty' });
  if (errors.length > 0) return validationError(errors);

  if (users.some((u) => u.email === email)) {
    return problem(
      409,
      'EMAIL_ALREADY_EXISTS',
      'Email ya registrado',
      'Ya existe una cuenta con ese email.',
    );
  }
  const user: MockUser = {
    id: `usr_mock_${nextId++}`,
    email,
    name,
    phone,
    password,
  };
  users.push(user);
  return json(201, tokenFor(user));
}

export function login(req: MockRequest): Response {
  const data = body(req);
  const email = text(data.email).toLowerCase();
  const password = typeof data.password === 'string' ? data.password : '';
  if (!EMAIL_RE.test(email) || !password) {
    const errors: FieldError[] = [];
    if (!EMAIL_RE.test(email))
      errors.push({ field: 'email', message: 'email must be an email' });
    if (!password)
      errors.push({
        field: 'password',
        message: 'password should not be empty',
      });
    return validationError(errors);
  }
  const user = users.find((u) => u.email === email && u.password === password);
  if (!user) {
    return problem(
      401,
      'INVALID_CREDENTIALS',
      'Credenciales inválidas',
      'El email o la contraseña no son correctos.',
    );
  }
  return json(200, tokenFor(user));
}

export function me(req: MockRequest): Response {
  const user = userFromToken(req.token);
  return user ? json(200, user) : unauthorized();
}
