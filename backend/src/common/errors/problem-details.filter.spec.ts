import {
  ArgumentsHost,
  HttpException,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { AppProblem } from './app-problem';
import { ProblemDetailsFilter } from './problem-details.filter';

function mockHost() {
  const response = {
    status: jest.fn().mockReturnThis(),
    type: jest.fn().mockReturnThis(),
    json: jest.fn().mockReturnThis(),
  };
  const host = {
    switchToHttp: () => ({ getResponse: () => response }),
  } as unknown as ArgumentsHost;
  return { host, response };
}

describe('ProblemDetailsFilter', () => {
  const filter = new ProblemDetailsFilter();

  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => jest.restoreAllMocks());

  it('responde AppProblem como application/problem+json', () => {
    const { host, response } = mockHost();

    filter.catch(
      new AppProblem(
        404,
        'PET_NOT_FOUND',
        'Mascota no encontrada',
        'No existe una mascota con ese ID para este usuario',
      ),
      host,
    );

    expect(response.status).toHaveBeenCalledWith(404);
    expect(response.type).toHaveBeenCalledWith('application/problem+json');
    expect(response.json).toHaveBeenCalledWith({
      type: 'https://api.grupo2.example/problems/pet-not-found',
      title: 'Mascota no encontrada',
      status: 404,
      detail: 'No existe una mascota con ese ID para este usuario',
      code: 'PET_NOT_FOUND',
    });
  });

  it('incluye errors[] cuando el AppProblem los trae', () => {
    const errors = [{ field: 'email', message: 'email must be an email' }];
    const problem = filter.toProblem(
      new AppProblem(400, 'VALIDATION_ERROR', 'Datos inválidos', 'x', errors),
    );

    expect(problem.errors).toEqual(errors);
  });

  it('no agrega errors cuando no hay', () => {
    const problem = filter.toProblem(
      new AppProblem(409, 'EMAIL_ALREADY_EXISTS', 't', 'd'),
    );

    expect(problem).not.toHaveProperty('errors');
  });

  it('convierte una ruta inexistente de Nest en 404 NOT_FOUND', () => {
    const problem = filter.toProblem(
      new NotFoundException('Cannot GET /api/v1/nada'),
    );

    expect(problem).toEqual({
      type: 'https://api.grupo2.example/problems/not-found',
      title: 'Recurso no encontrado',
      status: 404,
      detail: 'Cannot GET /api/v1/nada',
      code: 'NOT_FOUND',
    });
  });

  it('convierte UnauthorizedException en 401 UNAUTHORIZED', () => {
    const problem = filter.toProblem(new UnauthorizedException());

    expect(problem.status).toBe(401);
    expect(problem.code).toBe('UNAUTHORIZED');
  });

  it('un JSON mal formado da 400 INVALID_JSON', () => {
    const parseError = Object.assign(new SyntaxError('Unexpected token'), {
      type: 'entity.parse.failed',
      status: 400,
    });

    const problem = filter.toProblem(parseError);

    expect(problem.status).toBe(400);
    expect(problem.code).toBe('INVALID_JSON');
  });

  it('un error inesperado da 500 INTERNAL_ERROR sin filtrar detalles internos', () => {
    const { host, response } = mockHost();
    const logSpy = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);

    filter.catch(
      new Error('connect ECONNREFUSED postgres://user:secreto@db'),
      host,
    );

    const body = response.json.mock.calls[0][0];
    expect(response.status).toHaveBeenCalledWith(500);
    expect(body.code).toBe('INTERNAL_ERROR');
    expect(JSON.stringify(body)).not.toContain('secreto');
    expect(logSpy).toHaveBeenCalled();
  });

  it('una HttpException 5xx genérica sale como 500 INTERNAL_ERROR', () => {
    const problem = filter.toProblem(new HttpException('detalle interno', 503));

    expect(problem).toMatchObject({ status: 500, code: 'INTERNAL_ERROR' });
    expect(problem.detail).not.toContain('detalle interno');
  });

  it('un AppProblem 5xx propio se respeta tal cual', () => {
    const problem = filter.toProblem(
      new AppProblem(502, 'OVENBIRD_UNAVAILABLE', 't', 'd'),
    );

    expect(problem).toMatchObject({
      status: 502,
      code: 'OVENBIRD_UNAVAILABLE',
    });
  });
});
