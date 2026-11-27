import {
  fetchVariants,
  isEmailTaken,
  loginRequest,
  registerRequest,
} from './auth';
import { ApiError } from './problem';
import { clearSession, setAccessToken } from './session';

const API = 'http://backend.test/api/v1';
let fetchMock: jest.Mock;

function jsonResponse(
  status: number,
  body: unknown,
  type = 'application/json',
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': type },
  });
}

beforeEach(() => {
  process.env.NEXT_PUBLIC_API_URL = API;
  process.env.NEXT_PUBLIC_USE_MOCKS = 'false';
  fetchMock = jest.fn();
  global.fetch = fetchMock as unknown as typeof fetch;
  clearSession();
});

describe('fetchVariants', () => {
  it('devuelve las variantes que anuncia el backend, sin token', async () => {
    setAccessToken('tok');
    fetchMock.mockResolvedValue(
      jsonResponse(200, { apiVersion: '1', variants: ['gps-quality'] }),
    );

    await expect(fetchVariants()).resolves.toEqual(['gps-quality']);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${API}/capabilities`);
    expect(init.headers.Authorization).toBeUndefined();
  });

  it('404 (backend sin /capabilities) → []', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        404,
        { title: 'No encontrado', status: 404, code: 'NOT_FOUND' },
        'application/problem+json',
      ),
    );
    await expect(fetchVariants()).resolves.toEqual([]);
  });

  it('error del servidor o sin conexión → [] (modo base)', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(500, {}));
    await expect(fetchVariants()).resolves.toEqual([]);
    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'));
    await expect(fetchVariants()).resolves.toEqual([]);
  });

  it('respuesta con otra forma → [] o solo los strings', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { apiVersion: '1' }));
    await expect(fetchVariants()).resolves.toEqual([]);
    fetchMock.mockResolvedValueOnce(
      jsonResponse(200, { variants: ['lost-pet', 3, null] }),
    );
    await expect(fetchVariants()).resolves.toEqual(['lost-pet']);
  });
});

describe('isEmailTaken', () => {
  it('acepta EMAIL_ALREADY_EXISTS y EMAIL_TAKEN con 409', () => {
    expect(
      isEmailTaken(new ApiError(409, 'EMAIL_ALREADY_EXISTS', 't', 'd')),
    ).toBe(true);
    expect(isEmailTaken(new ApiError(409, 'EMAIL_TAKEN', 't', 'd'))).toBe(true);
    expect(isEmailTaken(new ApiError(409, 'CONFLICT', 't', 'd'))).toBe(false);
    expect(isEmailTaken(new ApiError(400, 'EMAIL_TAKEN', 't', 'd'))).toBe(
      false,
    );
  });
});

describe('loginRequest / registerRequest', () => {
  const token = { accessToken: 'a', tokenType: 'Bearer', expiresIn: 3600 };

  it('login normaliza el email y no manda token', async () => {
    setAccessToken('viejo');
    fetchMock.mockResolvedValue(jsonResponse(200, token));

    await expect(
      loginRequest({ email: '  Ana@Example.COM ', password: 'x' }),
    ).resolves.toEqual(token);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${API}/auth/login`);
    expect(init.headers.Authorization).toBeUndefined();
    expect(JSON.parse(init.body)).toEqual({
      email: 'ana@example.com',
      password: 'x',
    });
  });

  it('registro recorta el nombre y omite el teléfono vacío', async () => {
    fetchMock.mockImplementation(async () => jsonResponse(201, token));

    await registerRequest({
      email: 'ana@example.com',
      password: '12345678',
      name: '  Ana ',
      phone: '  ',
    });
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      email: 'ana@example.com',
      password: '12345678',
      name: 'Ana',
    });

    await registerRequest({
      email: 'ana@example.com',
      password: '12345678',
      name: 'Ana',
      phone: ' 223 ',
    });
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).phone).toBe('223');
  });
});
