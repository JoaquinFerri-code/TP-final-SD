import { api } from './api';
import { ApiError, problemFromBody } from './problem';
import {
  clearSession,
  getAccessToken,
  onSessionChange,
  setAccessToken,
} from './session';

const API = 'http://backend.test/api/v1';

function problemResponse(status: number, body: object): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/problem+json' },
  });
}

let fetchMock: jest.Mock;

beforeEach(() => {
  process.env.NEXT_PUBLIC_API_URL = `${API}/`; // con "/" final a propósito
  process.env.NEXT_PUBLIC_USE_MOCKS = 'false';
  fetchMock = jest.fn();
  global.fetch = fetchMock as unknown as typeof fetch;
  clearSession();
});

describe('api (contra el backend)', () => {
  it('arma la URL con la query y manda el Bearer', async () => {
    setAccessToken('tok-1');
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ data: [], meta: {} }), { status: 200 }),
    );

    await api.get('/pets', { query: { page: 2, limit: 20, empty: undefined } });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${API}/pets?page=2&limit=20`);
    expect(init.headers.Authorization).toBe('Bearer tok-1');
    expect(init.method).toBe('GET');
  });

  it('manda el body como JSON y no manda token si auth es false', async () => {
    setAccessToken('tok-1');
    fetchMock.mockResolvedValue(
      new Response('{"accessToken":"x"}', { status: 201 }),
    );

    const res = await api.post<{ accessToken: string }>(
      '/auth/login',
      { email: 'a@b.c', password: 'x' },
      { auth: false },
    );

    const [, init] = fetchMock.mock.calls[0];
    expect(res.accessToken).toBe('x');
    expect(init.headers.Authorization).toBeUndefined();
    expect(init.headers['Content-Type']).toBe('application/json');
    expect(JSON.parse(init.body)).toEqual({ email: 'a@b.c', password: 'x' });
  });

  it('204 devuelve undefined', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    await expect(api.delete('/pets/1')).resolves.toBeUndefined();
  });

  it('un error RFC 9457 sale como ApiError con title, detail, code y errors', async () => {
    fetchMock.mockResolvedValue(
      problemResponse(400, {
        type: 'https://api.grupo2.example/problems/validation-error',
        title: 'Datos inválidos',
        status: 400,
        detail: 'Revisá los campos marcados.',
        code: 'VALIDATION_ERROR',
        errors: [{ field: 'name', message: 'name es obligatorio' }],
      }),
    );

    const error = await api.post('/pets', {}).catch((e) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 400,
      code: 'VALIDATION_ERROR',
      title: 'Datos inválidos',
      detail: 'Revisá los campos marcados.',
      errors: [{ field: 'name', message: 'name es obligatorio' }],
    });
  });

  it('un 401 con token cierra la sesión y avisa', async () => {
    setAccessToken('vencido');
    const listener = jest.fn();
    const off = onSessionChange(listener);
    fetchMock.mockResolvedValue(
      problemResponse(401, {
        title: 'No autorizado',
        status: 401,
        detail: 'x',
        code: 'UNAUTHORIZED',
      }),
    );

    await expect(api.get('/auth/me')).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    });

    expect(getAccessToken()).toBeNull();
    expect(listener).toHaveBeenCalledWith(null);
    off();
  });

  it('un 401 del login (sin token) no toca la sesión', async () => {
    const listener = jest.fn();
    const off = onSessionChange(listener);
    fetchMock.mockResolvedValue(
      problemResponse(401, {
        title: 'Credenciales inválidas',
        status: 401,
        detail: 'x',
        code: 'INVALID_CREDENTIALS',
      }),
    );

    await expect(
      api.post('/auth/login', {}, { auth: false }),
    ).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
    });
    expect(listener).not.toHaveBeenCalled();
    off();
  });

  it('sin conexión → NETWORK_ERROR', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));
    await expect(api.get('/pets')).rejects.toMatchObject({
      status: 0,
      code: 'NETWORK_ERROR',
    });
  });

  it('un error que no es JSON (por ejemplo, HTML de un proxy) igual tiene title y code', async () => {
    fetchMock.mockResolvedValue(
      new Response('<html>Bad Gateway</html>', { status: 502 }),
    );
    await expect(api.get('/devices')).rejects.toMatchObject({
      status: 502,
      code: 'BAD_GATEWAY',
      title: 'Servicio externo no disponible',
    });
  });
});

describe('problemFromBody', () => {
  it('entiende el formato por defecto de NestJS (otro backend)', () => {
    const error = problemFromBody(404, {
      statusCode: 404,
      message: 'Cannot GET /api/v1/capabilities',
      error: 'Not Found',
    });
    expect(error).toMatchObject({
      code: 'NOT_FOUND',
      title: 'Not Found',
      detail: 'Cannot GET /api/v1/capabilities',
    });
  });
});

describe('api con datos de prueba', () => {
  beforeEach(() => {
    process.env.NEXT_PUBLIC_USE_MOCKS = 'true';
  });

  it('no llama al backend y responde capabilities', async () => {
    await expect(api.get('/capabilities')).resolves.toEqual({
      apiVersion: '1',
      variants: ['gps-quality'],
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('una ruta inexistente da 404 RFC 9457', async () => {
    const error = await api.get<never>('/no-existe').catch((e: ApiError) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 404,
      code: 'NOT_FOUND',
      title: 'No encontrado',
    });
    expect(error.detail).toContain('/no-existe');
  });
});
