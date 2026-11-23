import { ValidationError, ValidationPipe } from '@nestjs/common';
import { AppProblem, FieldError } from './app-problem';

/** Aplana los errores de class-validator (incluidos los anidados) a `[{ field, message }]`. */
export function toFieldErrors(
  errors: ValidationError[],
  parent = '',
): FieldError[] {
  return errors.flatMap((error) => {
    const field = parent ? `${parent}.${error.property}` : error.property;
    const own = Object.values(error.constraints ?? {}).map((message) => ({
      field,
      message,
    }));
    return [...own, ...toFieldErrors(error.children ?? [], field)];
  });
}

export function validationProblem(errors: ValidationError[]): AppProblem {
  return new AppProblem(
    400,
    'VALIDATION_ERROR',
    'Datos inválidos',
    'Uno o más campos no son válidos',
    toFieldErrors(errors),
  );
}

/** `ValidationPipe` con la configuración del acuerdo común y errores RFC 9457. */
export function createValidationPipe(): ValidationPipe {
  return new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: false,
    transform: true,
    exceptionFactory: validationProblem,
  });
}
