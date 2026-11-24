import {
  OvenbirdAuthError,
  OvenbirdError,
  OvenbirdNotFoundError,
  OvenbirdRateLimitError,
  OvenbirdValidationError,
} from '@ovenbird/node';
import { AppProblem } from '../common/errors/app-problem';
import {
  describeOvenbirdError,
  translateOvenbirdError,
} from './ovenbird.errors';

describe('translateOvenbirdError', () => {
  const SECRET_MESSAGE = 'clientSecret=super-secreto en http://interno';

  function problemOf(error: unknown) {
    const problem = translateOvenbirdError(error);
    expect(problem).toBeInstanceOf(AppProblem);
    return problem.toProblem();
  }

  it('NotFound → 404 DEVICE_NOT_FOUND', () => {
    const problem = problemOf(
      new OvenbirdNotFoundError(404, 'not_found', SECRET_MESSAGE),
    );
    expect(problem).toMatchObject({ status: 404, code: 'DEVICE_NOT_FOUND' });
  });

  it('Validation → 422 OVENBIRD_VALIDATION', () => {
    const problem = problemOf(
      new OvenbirdValidationError(422, 'validation_error', SECRET_MESSAGE),
    );
    expect(problem).toMatchObject({ status: 422, code: 'OVENBIRD_VALIDATION' });
  });

  it('RateLimit → 429 RATE_LIMITED, con la espera sugerida', () => {
    const problem = problemOf(
      new OvenbirdRateLimitError(429, 'rate_limited', SECRET_MESSAGE, 2500),
    );
    expect(problem).toMatchObject({ status: 429, code: 'RATE_LIMITED' });
    expect(problem.detail).toContain('3 s');
  });

  it('RateLimit sin Retry-After → 429 con texto genérico', () => {
    const problem = problemOf(
      new OvenbirdRateLimitError(429, 'rate_limited', SECRET_MESSAGE, 0),
    );
    expect(problem).toMatchObject({ status: 429, code: 'RATE_LIMITED' });
    expect(problem.detail).toContain('unos segundos');
  });

  it.each([
    ['Auth 401', new OvenbirdAuthError(401, 'unauthorized', SECRET_MESSAGE)],
    ['Auth 403', new OvenbirdAuthError(403, 'forbidden', SECRET_MESSAGE)],
    ['5xx', new OvenbirdError(503, 'unavailable', SECRET_MESSAGE)],
    ['red', new OvenbirdError(0, 'network_error', SECRET_MESSAGE)],
    [
      'otro OvenbirdError',
      new OvenbirdError(409, 'command_failed', SECRET_MESSAGE),
    ],
    ['error que no es del SDK', new TypeError(SECRET_MESSAGE)],
    ['valor que no es Error', SECRET_MESSAGE],
  ])('%s → 502 OVENBIRD_UNAVAILABLE', (_label, error) => {
    expect(problemOf(error)).toMatchObject({
      status: 502,
      code: 'OVENBIRD_UNAVAILABLE',
    });
  });

  it('reconoce los errores por nombre (la copia de las clases de @ovenbird/node/nest es otra)', () => {
    const foreignCopy = Object.assign(new Error(SECRET_MESSAGE), {
      name: 'OvenbirdNotFoundError',
      status: 404,
      code: 'not_found',
    });
    expect(problemOf(foreignCopy)).toMatchObject({
      status: 404,
      code: 'DEVICE_NOT_FOUND',
    });
  });

  it('nunca copia el mensaje de Ovenbird a la respuesta', () => {
    const errors = [
      new OvenbirdNotFoundError(404, 'not_found', SECRET_MESSAGE),
      new OvenbirdValidationError(422, 'validation_error', SECRET_MESSAGE),
      new OvenbirdRateLimitError(429, 'rate_limited', SECRET_MESSAGE, 1000),
      new OvenbirdAuthError(401, 'unauthorized', SECRET_MESSAGE),
      new Error(SECRET_MESSAGE),
    ];
    for (const error of errors) {
      expect(JSON.stringify(problemOf(error))).not.toMatch(/secreto|interno/);
    }
  });

  it('deja pasar un AppProblem sin cambiarlo', () => {
    const original = new AppProblem(409, 'X', 't', 'd');
    expect(translateOvenbirdError(original)).toBe(original);
  });
});

describe('describeOvenbirdError', () => {
  it('resume clase, estado y código, sin details', () => {
    const text = describeOvenbirdError(
      new OvenbirdValidationError(422, 'validation_error', 'limit inválido', {
        token: 'no-mostrar',
      }),
    );
    expect(text).toContain('OvenbirdValidationError');
    expect(text).toContain('status=422');
    expect(text).not.toContain('no-mostrar');
  });
});
