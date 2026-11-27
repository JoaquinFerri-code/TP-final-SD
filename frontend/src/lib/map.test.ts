import {
  DEFAULT_STALE_MS,
  describeLiveStatus,
  embedTokenSource,
  listPetsWithDevice,
  liveStatusError,
  readBattery,
  readCollarOnline,
  readLocation,
  requestEmbedToken,
  staleAfterMs,
} from './map';
import { clearSession, setAccessToken } from './session';

const API = 'http://backend.test/api/v1';
const NOW = Date.parse('2026-11-26T12:00:00.000Z');

/** ISO de hace `seconds` segundos respecto de `NOW`. */
function ago(seconds: number): string {
  return new Date(NOW - seconds * 1000).toISOString();
}

function dp(value: unknown, secondsAgo = 10) {
  return { value, ts: ago(secondsAgo) };
}

function pet(id: string, deviceId: string | null) {
  return {
    id,
    name: id,
    species: 'dog',
    deviceId,
    createdAt: ago(0),
    updatedAt: ago(0),
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('llamadas al backend', () => {
  let fetchMock: jest.Mock;

  beforeEach(() => {
    process.env.NEXT_PUBLIC_API_URL = API;
    process.env.NEXT_PUBLIC_USE_MOCKS = 'false';
    fetchMock = jest.fn();
    global.fetch = fetchMock as unknown as typeof fetch;
    clearSession();
    setAccessToken('tok');
  });

  it('requestEmbedToken pide el token de todos los collares (sin deviceIds ni petId)', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ token: 't1', expiresAt: ago(-900) }),
    );
    expect(await requestEmbedToken()).toEqual({
      token: 't1',
      expiresAt: ago(-900),
    });
    expect(fetchMock.mock.calls[0][0]).toBe(`${API}/embed-token`);
    expect(fetchMock.mock.calls[0][1]).toMatchObject({
      method: 'POST',
      body: '{}',
    });
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('Bearer tok');
  });

  it('listPetsWithDevice recorre las páginas y deja solo las mascotas con collar', async () => {
    const first = Array.from({ length: 100 }, (_, i) =>
      pet(`p${i}`, i % 2 === 0 ? `d${i}` : null),
    );
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse({
          data: first,
          meta: { page: 1, limit: 100, total: 101 },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: [pet('p100', 'd100')],
          meta: { page: 2, limit: 100, total: 101 },
        }),
      );
    const pets = await listPetsWithDevice();
    expect(fetchMock.mock.calls.map((c) => c[0])).toEqual([
      `${API}/pets?page=1&limit=100`,
      `${API}/pets?page=2&limit=100`,
    ]);
    expect(pets).toHaveLength(51);
    expect(pets.every((p) => p.deviceId)).toBe(true);
  });

  it('listPetsWithDevice se detiene con una página incompleta aunque el total diga otra cosa', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        data: [pet('a', 'd1'), pet('b', '')],
        meta: { total: 999 },
      }),
    );
    expect((await listPetsWithDevice()).map((p) => p.id)).toEqual(['a']);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('embedTokenSource entrega primero el token ya pedido y después pide uno nuevo cada vez', async () => {
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse({ token: 'nuevo-1', expiresAt: ago(-900) }),
      )
      .mockResolvedValueOnce(
        jsonResponse({ token: 'nuevo-2', expiresAt: ago(-900) }),
      );
    const getToken = embedTokenSource({
      token: 'inicial',
      expiresAt: ago(-900),
    });
    expect(await getToken()).toBe('inicial');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await getToken()).toBe('nuevo-1');
    expect(await getToken()).toBe('nuevo-2');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe('lectura de los DPs', () => {
  it('readLocation: posición, sin fix y sin lat/lon', () => {
    expect(readLocation(undefined)).toBeNull();
    expect(readLocation({})).toBeNull();
    expect(
      readLocation({
        location: dp({ fix: '3d', lat: -38, lon: -57.5, hdop: 1.2 }),
      }),
    ).toEqual({
      lat: -38,
      lon: -57.5,
      fix: '3d',
      ts: ago(10),
    });
    expect(
      readLocation({ location: dp({ fix: 'NONE', lat: 0, lon: 0 }) }),
    ).toMatchObject({ lat: null, lon: null, fix: 'none' });
    expect(
      readLocation({ location: dp({ fix: '3d', lat: '1', lon: 2 }) }),
    ).toMatchObject({ lat: null, lon: null });
    expect(readLocation({ location: dp(null) })).toMatchObject({
      lat: null,
      fix: null,
    });
  });

  it('readBattery y readCollarOnline', () => {
    expect(readBattery({ battery_pct: dp(85) })).toBe(85);
    expect(readBattery({ battery_pct: dp('85') })).toBeNull();
    expect(readBattery(undefined)).toBeNull();
    expect(readCollarOnline({ collar_online: dp(true) })).toBe(true);
    expect(readCollarOnline({ collar_online: dp(false) })).toBe(false);
    expect(readCollarOnline({ collar_online: dp(1) })).toBe(true);
    expect(readCollarOnline({ collar_online: dp(0) })).toBe(false);
    expect(readCollarOnline({ collar_online: dp('true') })).toBeNull();
    expect(readCollarOnline({})).toBeNull();
  });

  it('staleAfterMs usa el criterio de collar_online si conoce el intervalo; si no, 5 min', () => {
    expect(staleAfterMs(undefined)).toBe(DEFAULT_STALE_MS);
    expect(staleAfterMs({ report_interval_s: dp(10) })).toBe(60_000); // max(2·10+30, 60)
    expect(staleAfterMs({ report_interval_s: dp(300) })).toBe(630_000); // 2·300+30
    expect(staleAfterMs({ report_interval_s: dp(4000) })).toBe(
      DEFAULT_STALE_MS,
    ); // fuera de 5..3600
  });
});

describe('describeLiveStatus', () => {
  const fresh = {
    location: dp({ fix: '3d', lat: -38, lon: -57.5 }, 30),
    collar_online: dp(true, 30),
  };

  it('todo conectado y posición reciente → "En línea"', () => {
    const s = describeLiveStatus(
      { online: true, lastSeenAt: ago(30), dps: fresh },
      NOW,
    );
    expect(s).toMatchObject({
      tone: 'ok',
      title: 'En línea',
      positionStale: false,
      lastSeen: 'Visto hace un momento',
    });
    expect(s.position).toBe('Última posición hace un momento');
  });

  it('unidad en línea pero el collar no le habla → nunca "En línea"', () => {
    const s = describeLiveStatus(
      {
        online: true,
        lastSeenAt: ago(30),
        dps: { ...fresh, collar_online: dp(false) },
      },
      NOW,
    );
    expect(s.tone).toBe('bad');
    expect(s.title).toBe('Collar sin señal');
    expect(s.detail).toContain('no recibe datos del collar');
  });

  it('sin el DP collar_online: dice que la que está en línea es la unidad', () => {
    const s = describeLiveStatus(
      { online: true, lastSeenAt: ago(30), dps: { location: fresh.location } },
      NOW,
    );
    expect(s).toMatchObject({ tone: 'warn', title: 'Unidad en línea' });
    expect(s.detail).toContain(
      'No hay datos de la conexión entre el collar y la unidad',
    );
  });

  it('unidad desconectada: lo dice con la última vez visto', () => {
    const s = describeLiveStatus(
      { online: false, lastSeenAt: ago(20 * 60), dps: fresh },
      NOW,
    );
    expect(s).toMatchObject({
      tone: 'bad',
      title: 'Unidad sin conexión',
      lastSeen: 'Visto hace 20 min',
    });
    expect(s.detail).toContain('visto hace 20 min');
  });

  it('posición vieja: se marca aunque todo diga estar conectado', () => {
    const dps = {
      location: dp({ fix: '3d', lat: -38, lon: -57.5 }, 12 * 60),
      collar_online: dp(true),
    };
    const s = describeLiveStatus(
      { online: true, lastSeenAt: ago(5), dps },
      NOW,
    );
    expect(s).toMatchObject({
      tone: 'warn',
      title: 'En línea, sin posición reciente',
      positionStale: true,
    });
    expect(s.position).toBe('Última posición hace 12 min');
  });

  it('el plazo de "vieja" sigue al intervalo de reporte', () => {
    const dps = {
      location: dp({ fix: '3d', lat: -38, lon: -57.5 }, 8 * 60),
      collar_online: dp(true),
      report_interval_s: dp(300),
    };
    expect(
      describeLiveStatus({ online: true, lastSeenAt: ago(5), dps }, NOW)
        .positionStale,
    ).toBe(false);
  });

  it('última lectura sin fix: avisa que el mapa muestra la anterior', () => {
    const dps = { location: dp({ fix: 'none' }, 60), collar_online: dp(true) };
    const s = describeLiveStatus(
      { online: true, lastSeenAt: ago(5), dps },
      NOW,
    );
    expect(s.positionStale).toBe(true);
    expect(s.position).toBe(
      'La última lectura (hace 1 min) llegó sin posición GPS: el mapa muestra la anterior.',
    );
  });

  it('nunca llegó una posición', () => {
    const s = describeLiveStatus(
      { online: true, lastSeenAt: null, dps: { collar_online: dp(true) } },
      NOW,
    );
    expect(s).toMatchObject({
      positionStale: true,
      position: 'Todavía no llegó ninguna posición.',
      lastSeen: 'Nunca se conectó',
    });
  });
});

it('liveStatusError arma un mensaje para el usuario con el motivo', () => {
  const error = liveStatusError(new Error('Ovenbird 403'));
  expect(error.title).toBe('No se pudo leer el estado en vivo');
  expect(error.detail).toContain('(Ovenbird 403)');
  expect(liveStatusError('raro').detail).toMatch(/^Ovenbird no respondió\./);
});
