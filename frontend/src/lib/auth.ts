/**
 * Llamadas de sesión al backend: registro, login, usuario actual y capacidades.
 * No guardan nada: el estado de la sesión lo maneja `SessionProvider`.
 */
import { api } from './api';
import type { ApiError } from './problem';
import type { AuthToken, Capabilities, User } from './types';

export type LoginData = { email: string; password: string };
export type RegisterData = {
  email: string;
  password: string;
  name: string;
  phone?: string;
};

/** Email repetido en el registro: el acuerdo admite los dos códigos. */
const EMAIL_TAKEN_CODES = ['EMAIL_ALREADY_EXISTS', 'EMAIL_TAKEN'];

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isEmailTaken(error: ApiError): boolean {
  return error.status === 409 && EMAIL_TAKEN_CODES.includes(error.code);
}

export function loginRequest(data: LoginData): Promise<AuthToken> {
  return api.post<AuthToken>(
    '/auth/login',
    { email: normalizeEmail(data.email), password: data.password },
    { auth: false },
  );
}

export function registerRequest(data: RegisterData): Promise<AuthToken> {
  const phone = data.phone?.trim();
  return api.post<AuthToken>(
    '/auth/register',
    {
      email: normalizeEmail(data.email),
      password: data.password,
      name: data.name.trim(),
      ...(phone ? { phone } : {}),
    },
    { auth: false },
  );
}

export function fetchMe(): Promise<User> {
  return api.get<User>('/auth/me');
}

/**
 * Variantes que anuncia el backend. Si `/capabilities` no existe (`404`), falla
 * o devuelve algo raro, se toma `[]`: la app sigue en modo base y no muestra
 * pantallas de ninguna variante (Parte III del acuerdo).
 */
export async function fetchVariants(): Promise<string[]> {
  try {
    const caps = await api.get<Partial<Capabilities>>('/capabilities', {
      auth: false,
    });
    const variants = caps?.variants;
    return Array.isArray(variants)
      ? variants.filter((v): v is string => typeof v === 'string')
      : [];
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') throw error;
    return [];
  }
}
