import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Response } from 'express';
import { AppProblem, ProblemDetails, problemType } from './app-problem';

/** Títulos para los errores HTTP genéricos que lanza Nest (rutas inexistentes, etc.). */
const DEFAULT_TITLES: Record<number, string> = {
  400: 'Solicitud inválida',
  401: 'No autorizado',
  403: 'Acceso denegado',
  404: 'Recurso no encontrado',
  405: 'Método no permitido',
  409: 'Conflicto',
  413: 'Solicitud demasiado grande',
  415: 'Tipo de contenido no soportado',
  422: 'Datos no procesables',
  429: 'Demasiadas solicitudes',
};

const INTERNAL_ERROR: ProblemDetails = {
  type: problemType('INTERNAL_ERROR'),
  title: 'Error interno',
  status: 500,
  detail: 'Ocurrió un error inesperado. Intentá de nuevo más tarde.',
  code: 'INTERNAL_ERROR',
};

/** Error de `body-parser` cuando el cuerpo no es JSON válido. */
function isJsonParseError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { type?: unknown }).type === 'entity.parse.failed'
  );
}

/**
 * Convierte cualquier excepción en una respuesta RFC 9457
 * (`Content-Type: application/problem+json`).
 * - `AppProblem` → tal cual.
 * - `HttpException` 4xx de Nest → `code` = nombre del estado HTTP (`NOT_FOUND`, `UNAUTHORIZED`, ...).
 * - Cualquier otra cosa (incluidas las `HttpException` 5xx) → `500 INTERNAL_ERROR`;
 *   el detalle va solo al log.
 */
@Catch()
export class ProblemDetailsFilter implements ExceptionFilter {
  private readonly logger = new Logger(ProblemDetailsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const problem = this.toProblem(exception);
    const response = host.switchToHttp().getResponse<Response>();
    response
      .status(problem.status)
      .type('application/problem+json')
      .json(problem);
  }

  toProblem(exception: unknown): ProblemDetails {
    if (exception instanceof AppProblem) {
      return exception.toProblem();
    }

    if (exception instanceof HttpException && exception.getStatus() < 500) {
      const status = exception.getStatus();
      const code = HttpStatus[status] ?? `HTTP_${status}`;
      return {
        type: problemType(code),
        title: DEFAULT_TITLES[status] ?? code,
        status,
        detail: exception.message,
        code,
      };
    }

    if (isJsonParseError(exception)) {
      return {
        type: problemType('INVALID_JSON'),
        title: 'Solicitud inválida',
        status: 400,
        detail: 'El cuerpo de la solicitud no es JSON válido',
        code: 'INVALID_JSON',
      };
    }

    const error =
      exception instanceof Error ? exception : new Error(String(exception));
    this.logger.error(error.message, error.stack);
    return INTERNAL_ERROR;
  }
}
