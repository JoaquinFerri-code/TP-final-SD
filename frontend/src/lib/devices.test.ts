import {
  createPairingCode,
  describeLinkError,
  deviceLabel,
  formatCountdown,
  formatAgo,
  formatLastSeen,
  linkDevice,
  listDevices,
  pairingLabel,
  secondsLeft,
  unlinkDevice,
} from './devices';
import { ApiError } from './problem';
import { clearSession, setAccessToken } from './session';

const API = 'http://backend.test/api/v1';

describe('llamadas a la API', () => {
  let fetchMock: jest.Mock;

  beforeEach(() => {
    process.env.NEXT_PUBLIC_API_URL = API;
    process.env.NEXT_PUBLIC_USE_MOCKS = 'false';
    fetchMock = jest
      .fn()
      .mockImplementation(() =>
        Promise.resolve(new Response('{}', { status: 200 })),
      );
    global.fetch = fetchMock as unknown as typeof fetch;
    clearSession();
    setAccessToken('tok');
  });

  it('createPairingCode manda el label solo si hay', async () => {
    await createPairingCode('Collar de Firulais');
    await createPairingCode();
    expect(fetchMock.mock.calls[0][0]).toBe(`${API}/pairing-codes`);
    expect(fetchMock.mock.calls[0][1]).toMatchObject({
      method: 'POST',
      body: '{"label":"Collar de Firulais"}',
    });
    expect(fetchMock.mock.calls[1][1]).toMatchObject({
      method: 'POST',
      body: '{}',
    });
  });

  it('listDevices pide una sola página con limit 100', async () => {
    await listDevices();
    expect(fetchMock.mock.calls[0][0]).toBe(`${API}/devices?page=1&limit=100`);
  });

  it('linkDevice y unlinkDevice codifican el ID de la mascota', async () => {
    await linkDevice('a/b c', 'dev-1');
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await unlinkDevice('a/b c');
    expect(fetchMock.mock.calls[0][0]).toBe(`${API}/pets/a%2Fb%20c/device`);
    expect(fetchMock.mock.calls[0][1]).toMatchObject({
      method: 'PUT',
      body: '{"deviceId":"dev-1"}',
    });
    expect(fetchMock.mock.calls[1][0]).toBe(`${API}/pets/a%2Fb%20c/device`);
    expect(fetchMock.mock.calls[1][1]).toMatchObject({ method: 'DELETE' });
  });
});

describe('pairingLabel', () => {
  it('arma "Collar de <nombre>" y no pasa de 100 caracteres', () => {
    expect(pairingLabel('  Firulais ')).toBe('Collar de Firulais');
    expect(pairingLabel('x'.repeat(100))).toHaveLength(100);
  });
});

describe('cuenta regresiva', () => {
  const now = Date.parse('2026-11-26T12:00:00.000Z');

  it('secondsLeft redondea hacia arriba, no baja de 0 y tolera fechas inválidas', () => {
    expect(secondsLeft('2026-11-26T12:10:00.000Z', now)).toBe(600);
    expect(secondsLeft('2026-11-26T12:00:00.500Z', now)).toBe(1);
    expect(secondsLeft('2026-11-26T11:59:00.000Z', now)).toBe(0);
    expect(secondsLeft('mañana', now)).toBeNull();
  });

  it('formatCountdown da m:ss', () => {
    expect(formatCountdown(600)).toBe('10:00');
    expect(formatCountdown(65)).toBe('1:05');
    expect(formatCountdown(0)).toBe('0:00');
    expect(formatCountdown(-3)).toBe('0:00');
  });
});

describe('formatAgo', () => {
  const now = Date.parse('2026-11-26T12:00:00.000Z');

  it('relativo hasta un día; después, la fecha; null si no es una fecha', () => {
    expect(formatAgo(null, now)).toBeNull();
    expect(formatAgo(undefined, now)).toBeNull();
    expect(formatAgo('cualquier cosa', now)).toBeNull();
    expect(formatAgo('2026-11-26T11:59:40.000Z', now)).toBe('hace un momento');
    expect(formatAgo('2026-11-26T11:45:00.000Z', now)).toBe('hace 15 min');
    expect(formatAgo('2026-11-26T09:00:00.000Z', now)).toBe('hace 3 h');
    expect(formatAgo('2026-11-20T12:00:00.000Z', now)).toMatch(
      /^el \d{2}\/\d{2}\/2026$/,
    );
  });
});

describe('formatLastSeen', () => {
  const now = Date.parse('2026-11-26T12:00:00.000Z');

  it('relativo hasta un día; después, la fecha', () => {
    expect(formatLastSeen(null, now)).toBe('Nunca se conectó');
    expect(formatLastSeen('cualquier cosa', now)).toBe('Nunca se conectó');
    expect(formatLastSeen('2026-11-26T11:59:40.000Z', now)).toBe(
      'Visto hace un momento',
    );
    expect(formatLastSeen('2026-11-26T11:45:00.000Z', now)).toBe(
      'Visto hace 15 min',
    );
    expect(formatLastSeen('2026-11-26T09:00:00.000Z', now)).toBe(
      'Visto hace 3 h',
    );
    expect(formatLastSeen('2026-11-20T12:00:00.000Z', now)).toMatch(
      /^Visto el \d{2}\/\d{2}\/2026$/,
    );
  });
});

describe('deviceLabel', () => {
  it('usa el nombre o, si no hay, el ID', () => {
    expect(deviceLabel({ deviceId: 'd1', name: 'Collar' }, 'd1')).toBe(
      'Collar',
    );
    expect(deviceLabel({ deviceId: 'd1', name: '  ' }, 'd1')).toBe('d1');
    expect(deviceLabel(undefined, 'd1')).toBe('d1');
  });
});

describe('describeLinkError', () => {
  const err = (status: number, code: string, detail = 'texto del backend') =>
    new ApiError(status, code, 'Título del backend', detail);

  it('mensaje propio para cada caso del acuerdo, conservando status y code', () => {
    const already = describeLinkError(
      err(409, 'DEVICE_ALREADY_LINKED'),
      'Firulais',
    );
    expect(already).toMatchObject({
      status: 409,
      code: 'DEVICE_ALREADY_LINKED',
      title: 'Ese collar ya está vinculado',
    });

    const petHas = describeLinkError(
      err(409, 'PET_ALREADY_HAS_DEVICE'),
      'Firulais',
    );
    expect(petHas).toMatchObject({
      code: 'PET_ALREADY_HAS_DEVICE',
      title: 'Firulais ya tiene collar',
    });

    const notFound = describeLinkError(
      err(404, 'DEVICE_NOT_FOUND'),
      'Firulais',
    );
    expect(notFound).toMatchObject({
      status: 404,
      title: 'El collar no está disponible',
    });
  });

  it('otro 409 (de otro backend) muestra su detail; el resto pasa tal cual', () => {
    expect(
      describeLinkError(err(409, 'CONFLICT', 'Ocupado'), 'F'),
    ).toMatchObject({
      title: 'No se pudo vincular el collar',
      detail: 'Ocupado',
    });
    const other = err(502, 'OVENBIRD_UNAVAILABLE');
    expect(describeLinkError(other, 'F')).toBe(other);
    expect(describeLinkError(new Error('x'), 'F')).toMatchObject({
      code: 'UNEXPECTED_ERROR',
    });
  });
});
