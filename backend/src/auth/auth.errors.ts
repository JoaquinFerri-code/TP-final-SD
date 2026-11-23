import { AppProblem } from '../common/errors/app-problem';

export function unauthorized(): AppProblem {
  return new AppProblem(
    401,
    'UNAUTHORIZED',
    'No autorizado',
    'Falta el token de acceso o no es válido',
  );
}

/** Mismo error si el email no existe o la contraseña no coincide. */
export function invalidCredentials(): AppProblem {
  return new AppProblem(
    401,
    'INVALID_CREDENTIALS',
    'Credenciales inválidas',
    'El email o la contraseña no son correctos',
  );
}
