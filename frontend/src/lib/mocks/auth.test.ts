import { api } from '../api';
import { fetchMe, loginRequest, registerRequest } from '../auth';
import { ApiError } from '../problem';
import { clearSession, setAccessToken } from '../session';
import { DEMO_USER, resetMockUsers } from './auth';

beforeEach(() => {
  process.env.NEXT_PUBLIC_USE_MOCKS = 'true';
  global.fetch = jest.fn(() => {
    throw new Error('con datos de prueba no se llama al backend');
  }) as unknown as typeof fetch;
  clearSession();
  resetMockUsers();
});

describe('datos de prueba de autenticación', () => {
  it('registro → /auth/me devuelve el usuario sin la contraseña', async () => {
    const token = await registerRequest({ email: 'Ana@Example.com', password: '12345678', name: 'Ana Pérez' });
    expect(token).toMatchObject({ tokenType: 'Bearer', expiresIn: 3600 });

    setAccessToken(token.accessToken);
    await expect(fetchMe()).resolves.toEqual({
      id: expect.any(String),
      email: 'ana@example.com',
      name: 'Ana Pérez',
      phone: null,
    });
  });

  it('email repetido → 409 EMAIL_ALREADY_EXISTS; datos inválidos → 400 con errors', async () => {
    const dup = await registerRequest({ ...DEMO_USER }).catch((e) => e);
    expect(dup).toMatchObject({ status: 409, code: 'EMAIL_ALREADY_EXISTS' });

    const bad = await registerRequest({ email: 'x', password: '1', name: '' }).catch((e) => e);
    expect(bad).toBeInstanceOf(ApiError);
    expect(bad.status).toBe(400);
    expect(bad.errors.map((e: { field: string }) => e.field)).toEqual(['email', 'password', 'name']);
  });

  it('login: usuario demo entra; contraseña mala → 401 INVALID_CREDENTIALS', async () => {
    await expect(loginRequest(DEMO_USER)).resolves.toMatchObject({ tokenType: 'Bearer' });
    const bad = await loginRequest({ email: DEMO_USER.email, password: 'otra-clave' }).catch((e) => e);
    expect(bad).toMatchObject({ status: 401, code: 'INVALID_CREDENTIALS' });
  });

  it('/auth/me y /pets sin token válido → 401', async () => {
    await expect(fetchMe()).rejects.toMatchObject({ status: 401, code: 'UNAUTHORIZED' });
    setAccessToken('cualquiera');
    await expect(api.get('/pets')).rejects.toMatchObject({ status: 401 });
  });

  it('/pets con sesión → página vacía', async () => {
    setAccessToken((await loginRequest(DEMO_USER)).accessToken);
    await expect(api.get('/pets', { query: { page: 1, limit: 20 } })).resolves.toEqual({
      data: [],
      meta: { page: 1, limit: 20, total: 0 },
    });
  });
});
