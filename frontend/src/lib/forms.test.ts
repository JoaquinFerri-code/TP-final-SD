import {
  safeNextPath,
  splitServerErrors,
  validateLogin,
  validateRegister,
} from './forms';
import { ApiError } from './problem';

describe('validateLogin', () => {
  it('pide email válido y contraseña', () => {
    expect(validateLogin({ email: '', password: '' })).toEqual({
      email: 'Ingresá tu email.',
      password: 'Ingresá tu contraseña.',
    });
    expect(validateLogin({ email: 'no-es-email', password: 'x' })).toEqual({
      email: 'El email no es válido.',
    });
    expect(
      validateLogin({ email: ' ana@example.com ', password: 'x' }),
    ).toEqual({});
  });
});

describe('validateRegister', () => {
  const ok = {
    name: 'Ana',
    email: 'ana@example.com',
    password: '12345678',
    passwordConfirm: '12345678',
  };

  it('acepta datos correctos', () => {
    expect(validateRegister(ok)).toEqual({});
  });

  it('contraseña de menos de 8, nombre vacío y contraseñas distintas', () => {
    expect(
      validateRegister({
        ...ok,
        name: '  ',
        password: '1234567',
        passwordConfirm: 'otra',
      }),
    ).toEqual({
      name: 'Ingresá tu nombre.',
      password: 'La contraseña tiene que tener al menos 8 caracteres.',
      passwordConfirm: 'Las contraseñas no coinciden.',
    });
  });
});

describe('splitServerErrors', () => {
  const fields = ['email', 'password'];

  it('ubica los errores en sus campos y no deja error general si todos se ubicaron', () => {
    const error = new ApiError(
      400,
      'VALIDATION_ERROR',
      'Datos inválidos',
      'x',
      [{ field: 'email', message: 'email must be an email' }],
    );
    expect(splitServerErrors(error, fields)).toEqual({
      fieldErrors: { email: 'email must be an email' },
      rest: null,
    });
  });

  it('los errores de campos desconocidos quedan en el error general', () => {
    const error = new ApiError(
      400,
      'VALIDATION_ERROR',
      'Datos inválidos',
      'x',
      [
        { field: 'email', message: 'mal' },
        { field: 'otro', message: 'raro' },
      ],
    );
    const { fieldErrors, rest } = splitServerErrors(error, fields);
    expect(fieldErrors).toEqual({ email: 'mal' });
    expect(rest).toMatchObject({
      title: 'Datos inválidos',
      errors: [{ field: 'otro', message: 'raro' }],
    });
  });

  it('un 400 sin errors[] queda entero como error general', () => {
    const error = new ApiError(400, 'BAD_REQUEST', 'Datos inválidos', 'algo');
    expect(splitServerErrors(error, fields)).toEqual({
      fieldErrors: {},
      rest: error,
    });
  });
});

describe('safeNextPath', () => {
  it('acepta rutas internas', () => {
    expect(safeNextPath('/mascotas/abc?x=1')).toBe('/mascotas/abc?x=1');
  });

  it('rechaza vacíos, otros sitios y volver al login', () => {
    for (const bad of [
      null,
      '',
      'https://malo.com',
      '//malo.com',
      '/\\malo.com',
      '/login',
      '/registro',
    ]) {
      expect(safeNextPath(bad)).toBe('/mascotas');
    }
  });
});
