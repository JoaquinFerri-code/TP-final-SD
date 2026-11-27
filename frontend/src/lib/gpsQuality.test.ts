import {
  describeDiscarded,
  describeGpsQuality,
  distanceM,
  formatMeters,
  getGpsQuality,
  getGpsTrack,
  nextAccuracyZone,
  normalizeGpsQuality,
  normalizeGpsTrack,
  presetRange,
  splitTrack,
  toDateTimeInput,
  trackWaitHint,
  validateCustomRange,
} from './gpsQuality';
import { clearSession, setAccessToken } from './session';
import type { GpsQuality, GpsTrackPoint } from './types';

const API = 'http://backend.test/api/v1';
const NOW = Date.parse('2026-11-27T15:00:00.000Z');

function quality(overrides: Partial<GpsQuality> = {}): GpsQuality {
  return {
    petId: 'p1',
    deviceId: 'd1',
    accuracy: 'HIGH',
    accuracyM: 3,
    hdop: 1.2,
    fix: '3d',
    lastFixAt: new Date(NOW - 60_000).toISOString(),
    filteredCount: 3,
    filteredSince: '2026-11-27T03:00:00.000Z',
    ...overrides,
  };
}

function point(overrides: Partial<GpsTrackPoint> = {}): GpsTrackPoint {
  return {
    lat: -38,
    lon: -57.5,
    ts: '2026-11-27T14:00:00.000Z',
    hdop: 1.2,
    fix: '3d',
    accuracyM: 3,
    accuracy: 'HIGH',
    filtered: false,
    ...overrides,
  };
}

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

  it('getGpsQuality codifica el ID y normaliza la respuesta', async () => {
    const result = await getGpsQuality('a/b');
    expect(fetchMock.mock.calls[0][0]).toBe(`${API}/pets/a%2Fb/gps-quality`);
    expect(result).toMatchObject({
      accuracy: 'UNKNOWN',
      accuracyM: null,
      fix: 'none',
      lastFixAt: null,
      filteredCount: 0,
    });
  });

  it('getGpsTrack manda from/to en ISO y siempre includeFiltered=true', async () => {
    const range = {
      from: new Date('2026-11-27T14:00:00Z'),
      to: new Date('2026-11-27T15:00:00Z'),
    };
    await getGpsTrack('p1', range);
    const url = new URL(fetchMock.mock.calls[0][0]);
    expect(url.pathname).toBe('/api/v1/pets/p1/gps-track');
    expect(url.searchParams.get('from')).toBe('2026-11-27T14:00:00.000Z');
    expect(url.searchParams.get('to')).toBe('2026-11-27T15:00:00.000Z');
    expect(url.searchParams.get('includeFiltered')).toBe('true');
  });
});

describe('normalización', () => {
  it('gps-quality: deja pasar la respuesta del documento tal cual', () => {
    const body = quality();
    expect(normalizeGpsQuality(body)).toEqual(body);
  });

  it('gps-quality: valores raros de otro backend no rompen nada', () => {
    expect(
      normalizeGpsQuality({
        accuracy: 'GREAT',
        accuracyM: 'x',
        hdop: null,
        fix: '3D',
        lastFixAt: 'ayer',
        filteredCount: -1,
      }),
    ).toMatchObject({
      accuracy: 'UNKNOWN',
      accuracyM: null,
      hdop: null,
      fix: '3d',
      lastFixAt: null,
      filteredCount: 0,
    });
    expect(normalizeGpsQuality(null)).toMatchObject({
      accuracy: 'UNKNOWN',
      filteredSince: '',
    });
    expect(normalizeGpsQuality({ accuracyM: 0 }).accuracyM).toBeNull();
  });

  it('gps-track: descarta puntos sin posición u hora, ordena por ts y completa el resumen', () => {
    const track = normalizeGpsTrack({
      petId: 'p1',
      from: '2026-11-27T14:00:00Z',
      to: '2026-11-27T15:00:00Z',
      summary: {
        totalPoints: 4,
        validPoints: 2,
        filteredByReason: { JUMP: 1 },
      },
      points: [
        point({ ts: '2026-11-27T14:02:00.000Z' }),
        point({
          ts: '2026-11-27T14:01:00.000Z',
          filtered: true,
          reason: 'JUMP',
        }),
        { ...point(), lat: null },
        { ...point(), ts: 'nunca' },
        { ...point(), lat: 120 },
        point({ ts: '2026-11-27T14:00:00.000Z', reason: 'JUMP' }), // reason sin filtered: se ignora
      ],
    });
    expect(track.points.map((p) => p.ts)).toEqual([
      '2026-11-27T14:00:00.000Z',
      '2026-11-27T14:01:00.000Z',
      '2026-11-27T14:02:00.000Z',
    ]);
    expect(track.points[0].reason).toBeUndefined();
    expect(track.points[1]).toMatchObject({ filtered: true, reason: 'JUMP' });
    expect(track.summary).toEqual({
      totalPoints: 4,
      validPoints: 2,
      filteredByReason: { NO_FIX: 0, LOW_QUALITY: 0, JUMP: 1 },
    });
    expect(normalizeGpsTrack({}).points).toEqual([]);
  });
});

describe('indicador', () => {
  it('HIGH: "±3 m · hace 1 min", verde, con los descartados del día', () => {
    expect(describeGpsQuality(quality(), NOW)).toEqual({
      tone: 'high',
      level: 'Precisión alta',
      detail: '±3 m · hace 1 min',
      warning: null,
      filtered: '3 lecturas descartadas hoy',
    });
    expect(
      describeGpsQuality(quality({ accuracy: 'MEDIUM', accuracyM: 12.5 }), NOW),
    ).toMatchObject({
      tone: 'medium',
      detail: '±12,5 m · hace 1 min',
    });
    expect(
      describeGpsQuality(quality({ accuracy: 'LOW', filteredCount: 1 }), NOW),
    ).toMatchObject({
      tone: 'low',
      filtered: '1 lectura descartada hoy',
    });
    expect(
      describeGpsQuality(quality({ filteredCount: 0 }), NOW).filtered,
    ).toBe('Ninguna lectura descartada hoy');
  });

  it('UNKNOWN y NONE tienen su propio texto', () => {
    expect(
      describeGpsQuality(
        quality({ accuracy: 'UNKNOWN', accuracyM: null, hdop: null }),
        NOW,
      ),
    ).toMatchObject({
      tone: 'unknown',
      level: 'Precisión desconocida',
      detail: 'El collar no informa el HDOP · hace 1 min',
    });
    expect(
      describeGpsQuality(
        quality({
          accuracy: 'NONE',
          accuracyM: null,
          hdop: null,
          fix: 'none',
          lastFixAt: null,
        }),
        NOW,
      ),
    ).toMatchObject({
      tone: 'unknown',
      level: 'Sin posición GPS',
      detail: 'Todavía no llegó ninguna lectura del GPS',
      warning: null,
    });
    expect(
      describeGpsQuality(
        quality({ accuracy: 'NONE', accuracyM: null, fix: 'none' }),
        NOW,
      ).detail,
    ).toBe('La última lectura llegó sin fix · hace 1 min');
  });

  it('lastFixAt muy vieja (el collar simulado manda 2024): posición vieja, sin romperse', () => {
    const view = describeGpsQuality(
      quality({ lastFixAt: '2024-11-10T05:20:00.000Z' }),
      NOW,
    );
    expect(view.detail).toMatch(/^±3 m · el \d\d\/11\/2024$/);
    expect(view.warning).toMatch(
      /^Posición vieja: la última lectura es el \d\d\/11\/2024\./,
    );
    expect(view.tone).toBe('high'); // el color es el del nivel; lo viejo lo dice el aviso
  });

  it('posición vieja según el plazo recibido; hora en el futuro; hora inválida', () => {
    const tenMin = quality({
      lastFixAt: new Date(NOW - 10 * 60_000).toISOString(),
    });
    expect(describeGpsQuality(tenMin, NOW).warning).toMatch(
      /^Posición vieja: la última lectura es hace 10 min/,
    );
    expect(describeGpsQuality(tenMin, NOW, 30 * 60_000).warning).toBeNull();
    const future = describeGpsQuality(
      quality({ lastFixAt: new Date(NOW + 3600_000).toISOString() }),
      NOW,
    );
    expect(future.detail).toMatch(/^±3 m · con hora 27\/11\/2026 \d\d:00$/);
    expect(future.warning).toMatch(/en el futuro/);
    expect(describeGpsQuality(quality({ lastFixAt: 'x' }), NOW)).toMatchObject({
      detail: '±3 m · sin hora',
      warning: null,
    });
  });

  it('formatMeters', () => {
    expect(formatMeters(3)).toBe('±3 m');
    expect(formatMeters(12.5)).toBe('±12,5 m');
    expect(formatMeters(2.25)).toBe('±2,3 m');
  });
});

describe('círculo de precisión', () => {
  const center: [number, number] = [-38.0055, -57.5426];

  it('sin posición o sin precisión: sin círculo', () => {
    expect(nextAccuracyZone(null, 'z', null, 3)).toBeNull();
    expect(nextAccuracyZone(null, 'z', center, null)).toBeNull();
    expect(nextAccuracyZone(null, 'z', center, 0)).toBeNull();
  });

  it('arma el círculo con el radio redondeado a metros', () => {
    expect(nextAccuracyZone(null, 'z', center, 3.4)).toEqual({
      id: 'z',
      center,
      radiusM: 3,
      label: 'Precisión ±3 m',
    });
    expect(nextAccuracyZone(null, 'z', center, 0.4)?.radiusM).toBe(1);
  });

  it('devuelve el MISMO objeto si el radio cambia poco o la posición casi no se mueve (no rearma el mapa)', () => {
    const zone = nextAccuracyZone(null, 'z', center, 3)!;
    expect(nextAccuracyZone(zone, 'z', center, 3)).toBe(zone); // el refresco de 30 s con la misma lectura
    expect(nextAccuracyZone(zone, 'z', center, 4.4)).toBe(zone); // 3 → 4: menos de 2 m
    expect(
      nextAccuracyZone(zone, 'z', [center[0] + 0.0001, center[1]], 3),
    ).toBe(zone); // ~11 m
    const big = nextAccuracyZone(null, 'z', center, 20)!;
    expect(nextAccuracyZone(big, 'z', center, 24)).toBe(big); // 20 % de 20 m
  });

  it('cambia si el radio cambia de verdad, si se movió o si es otro collar', () => {
    const zone = nextAccuracyZone(null, 'z', center, 3)!;
    expect(nextAccuracyZone(zone, 'z', center, 5)?.radiusM).toBe(5);
    const moved: [number, number] = [center[0] + 0.0003, center[1]]; // ~33 m
    expect(nextAccuracyZone(zone, 'z', moved, 3)?.center).toEqual(moved);
    expect(nextAccuracyZone(zone, 'otro', center, 3)).not.toBe(zone);
    expect(nextAccuracyZone(zone, 'z', center, null)).toBeNull();
  });

  it('distanceM (Haversine)', () => {
    expect(distanceM(center, center)).toBe(0);
    expect(distanceM([0, 0], [0.001, 0])).toBeCloseTo(111.2, 0);
  });
});

describe('rango del recorrido', () => {
  it('presetRange termina ahora', () => {
    expect(presetRange('1h', NOW)).toEqual({
      from: new Date(NOW - 3600_000),
      to: new Date(NOW),
    });
    expect(presetRange('7d', NOW).from).toEqual(
      new Date(NOW - 7 * 24 * 3600_000),
    );
  });

  it('validateCustomRange: obligatorios, to > from y como mucho 7 días', () => {
    expect(validateCustomRange('', '').errors).toEqual({
      from: 'Elegí desde cuándo.',
      to: 'Elegí hasta cuándo.',
    });
    expect(
      validateCustomRange('2026-11-27T10:00', '2026-11-27T10:00').errors.to,
    ).toBe('Tiene que ser posterior a "Desde".');
    expect(
      validateCustomRange('2026-11-01T10:00', '2026-11-08T10:01').errors.to,
    ).toBe('El rango puede ser de 7 días como máximo.');
    const ok = validateCustomRange('2026-11-01T10:00', '2026-11-08T10:00');
    expect(ok.errors).toEqual({});
    expect(ok.range!.to.getTime() - ok.range!.from.getTime()).toBe(
      7 * 24 * 3600_000,
    );
    // Hora local del navegador, ida y vuelta.
    expect(toDateTimeInput(ok.range!.from)).toBe('2026-11-01T10:00');
  });

  it('trackWaitHint avisa solo en rangos largos', () => {
    expect(trackWaitHint(3600_000)).toBeNull();
    expect(trackWaitHint(24 * 3600_000)).toMatch(
      /24 horas tardan unos 9 segundos y 7 días, alrededor de un minuto/,
    );
  });

  it('splitTrack y describeDiscarded', () => {
    const jump = point({
      filtered: true,
      reason: 'JUMP',
      ts: '2026-11-27T14:01:00.000Z',
    });
    expect(splitTrack([point(), jump])).toEqual({
      valid: [point()],
      discarded: [jump],
    });
    expect(describeDiscarded(jump)).toMatch(
      /^Salto imposible · 27\/11\/2026 \d\d:01 · ±3 m$/,
    );
    expect(
      describeDiscarded(
        point({ filtered: true, reason: 'LOW_QUALITY', accuracyM: null }),
      ),
    ).toMatch(/^Baja calidad \(HDOP alto\) · 27\/11\/2026 \d\d:00$/);
  });
});
