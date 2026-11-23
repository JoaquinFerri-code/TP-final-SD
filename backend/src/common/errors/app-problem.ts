import { HttpException } from '@nestjs/common';

/** Error de un campo puntual (RFC 9457, extensión `errors`). */
export interface FieldError {
  field: string;
  message: string;
}

/** Cuerpo de error RFC 9457 que acordamos los 8 grupos. */
export interface ProblemDetails {
  type: string;
  title: string;
  status: number;
  detail: string;
  code: string;
  errors?: FieldError[];
}

/** Base de las URIs `type`. Cada `code` se convierte en `.../problems/<code-en-kebab>`. */
export const PROBLEM_TYPE_BASE = 'https://api.grupo2.example/problems';

export function problemType(code: string): string {
  return `${PROBLEM_TYPE_BASE}/${code.toLowerCase().replace(/_/g, '-')}`;
}

/**
 * Error propio de la API. Se lanza desde cualquier servicio y el filtro global
 * lo convierte en `application/problem+json`.
 *
 * @example throw new AppProblem(404, 'PET_NOT_FOUND', 'Mascota no encontrada', 'No existe una mascota con ese ID para este usuario');
 */
export class AppProblem extends HttpException {
  constructor(
    status: number,
    readonly code: string,
    readonly title: string,
    readonly detail: string,
    readonly errors?: FieldError[],
  ) {
    super(detail, status);
  }

  toProblem(): ProblemDetails {
    return {
      type: problemType(this.code),
      title: this.title,
      status: this.getStatus(),
      detail: this.detail,
      code: this.code,
      ...(this.errors ? { errors: this.errors } : {}),
    };
  }
}
