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

/**
 * `400 VALIDATION_ERROR` con la lista de campos. Lo usan el `ValidationPipe` y las
 * validaciones que hacen los servicios (las que dependen de más de un campo).
 */
export function invalidFields(errors: FieldError[]): AppProblem {
  return new AppProblem(
    400,
    'VALIDATION_ERROR',
    'Datos inválidos',
    'Uno o más campos no son válidos',
    errors,
  );
}

export function validationProblem(errors: ValidationError[]): AppProblem {
  return invalidFields(toFieldErrors(errors));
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
