import {
  accuracyLevel,
  accuracyMeters,
  classifyTrack,
  DEFAULT_GPS_SETTINGS,
  GpsReading,
  gpsSettingsFromEnv,
  haversineKm,
  readingQuality,
  toGpsReading,
} from './classifier';

// Mar del Plata (como el dispositivo virtual). 0.001° de latitud ≈ 111 m.
const LAT = -38.0055;
const LON = -57.5426;
const T0 = Date.parse('2026-11-22T10:00:00Z');
const MIN = 60_000;

function reading(
  minute: number,
  overrides: Partial<Omit<GpsReading, 'ts'>> = {},
): GpsReading {
  return {
    ts: new Date(T0 + minute * MIN),
    lat: LAT,
    lon: LON,
    hdop: 1.2,
    fix: '3d',
    ...overrides,
  };
}

/** Solo lo que decide el filtro, para comparar recorridos de forma legible. */
function verdicts(points: GpsReading[]) {
  return classifyTrack(points).map((p) => (p.filtered ? p.reason : 'OK'));
}

describe('accuracyMeters', () => {
  it('es hdop × 2.5 redondeado a 1 decimal', () => {
    expect(accuracyMeters(1.2)).toBe(3);
    expect(accuracyMeters(1.4)).toBe(3.5);
    expect(accuracyMeters(1.23)).toBe(3.1);
    expect(accuracyMeters(2)).toBe(5);
    expect(accuracyMeters(5.1)).toBe(12.8); // 12.75: sin el error de coma flotante
    expect(accuracyMeters(2.3)).toBe(5.8);
  });

  it('sin hdop devuelve null', () => {
    expect(accuracyMeters(null)).toBeNull();
    expect(accuracyMeters(undefined)).toBeNull();
    expect(accuracyMeters(NaN)).toBeNull();
  });
});

describe('accuracyLevel', () => {
  it.each([
    [1.2, 'HIGH'],
    [2, 'HIGH'],
    [2.1, 'MEDIUM'],
    [5, 'MEDIUM'],
    [5.1, 'LOW'],
  ] as const)('fix 3d con hdop %p → %s', (hdop, level) => {
    expect(accuracyLevel({ fix: '3d', hdop })).toBe(level);
  });

  it('sin fix → NONE, aunque haya hdop', () => {
    expect(accuracyLevel({ fix: 'none', hdop: 1 })).toBe('NONE');
    expect(accuracyLevel({ fix: 'none', hdop: null })).toBe('NONE');
  });

  it('con fix y sin hdop → UNKNOWN (también con 2d)', () => {
    expect(accuracyLevel({ fix: '3d', hdop: null })).toBe('UNKNOWN');
    expect(accuracyLevel({ fix: '2d', hdop: null })).toBe('UNKNOWN');
  });

  it('fix 2d baja un nivel', () => {
    expect(accuracyLevel({ fix: '2d', hdop: 1.2 })).toBe('MEDIUM');
    expect(accuracyLevel({ fix: '2d', hdop: 4 })).toBe('LOW');
    expect(accuracyLevel({ fix: '2d', hdop: 8 })).toBe('LOW');
  });
});

describe('readingQuality', () => {
  it('sin fix: NONE y accuracyM null aunque haya hdop', () => {
    expect(readingQuality(reading(0, { fix: 'none', hdop: 1.2 }))).toEqual({
      accuracy: 'NONE',
      accuracyM: null,
    });
  });

  it('posición fuera de rango: NONE y accuracyM null', () => {
    expect(readingQuality(reading(0, { lat: 91 }))).toEqual({
      accuracy: 'NONE',
      accuracyM: null,
    });
  });

  it('lectura normal: nivel y metros', () => {
    expect(readingQuality(reading(0))).toEqual({
      accuracy: 'HIGH',
      accuracyM: 3,
    });
  });
});

describe('toGpsReading', () => {
  const ts = new Date(T0);

  it('toma la forma real del DP location', () => {
    expect(
      toGpsReading({
        ts,
        value: { fix: '3d', lat: LAT, lon: LON, hdop: 1.2 },
      }),
    ).toEqual({ ts, lat: LAT, lon: LON, hdop: 1.2, fix: '3d' });
  });

  it('hdop ausente, 0, negativo o no numérico → null', () => {
    for (const hdop of [undefined, 0, -1, '1.2', null]) {
      expect(
        toGpsReading({ ts, value: { fix: '3d', lat: LAT, lon: LON, hdop } })
          .hdop,
      ).toBeNull();
    }
  });

  it('fix ausente: 3d si hay posición, none si no', () => {
    expect(toGpsReading({ ts, value: { lat: LAT, lon: LON } }).fix).toBe('3d');
    expect(toGpsReading({ ts, value: { lat: LAT } }).fix).toBe('none');
  });

  it('acepta el fix en mayúsculas', () => {
    expect(
      toGpsReading({ ts, value: { fix: '2D', lat: LAT, lon: LON } }).fix,
    ).toBe('2d');
  });

  it('un valor que no es objeto da una lectura sin fix', () => {
    for (const value of [null, undefined, 'x', 42]) {
      expect(toGpsReading({ ts, value })).toEqual({
        ts,
        lat: null,
        lon: null,
        hdop: null,
        fix: 'none',
      });
    }
  });
});

describe('gpsSettingsFromEnv', () => {
  it('convierte los textos de process.env a número', () => {
    const env: Record<string, unknown> = {
      GPS_MAX_HDOP: '4',
      GPS_MAX_SPEED_KMH: '50',
    };
    expect(gpsSettingsFromEnv((key) => env[key])).toEqual({
      maxHdop: 4,
      maxSpeedKmh: 50,
    });
  });

  it('valores ausentes o inválidos usan los defaults', () => {
    const env: Record<string, unknown> = { GPS_MAX_HDOP: 'abc' };
    expect(gpsSettingsFromEnv((key) => env[key])).toEqual(DEFAULT_GPS_SETTINGS);
    expect(gpsSettingsFromEnv(() => '')).toEqual(DEFAULT_GPS_SETTINGS);
    expect(gpsSettingsFromEnv(() => -3)).toEqual(DEFAULT_GPS_SETTINGS);
  });
});

describe('haversineKm', () => {
  it('0.01° de latitud son unos 1.11 km', () => {
    expect(
      haversineKm({ lat: LAT, lon: LON }, { lat: LAT + 0.01, lon: LON }),
    ).toBeCloseTo(1.112, 2);
  });
});

describe('classifyTrack', () => {
  it('lista vacía → lista vacía', () => {
    expect(classifyTrack([])).toEqual([]);
  });

  it('un recorrido normal queda entero, con su calidad', () => {
    const result = classifyTrack([
      reading(0),
      reading(1, { lat: LAT + 0.001 }), // ~111 m en 1 min ≈ 6.7 km/h
      reading(2, { lat: LAT + 0.002, hdop: 3 }),
    ]);
    expect(result).toEqual([
      expect.objectContaining({
        accuracy: 'HIGH',
        accuracyM: 3,
        filtered: false,
      }),
      expect.objectContaining({
        accuracy: 'HIGH',
        accuracyM: 3,
        filtered: false,
      }),
      expect.objectContaining({
        accuracy: 'MEDIUM',
        accuracyM: 7.5,
        filtered: false,
      }),
    ]);
    // `reason` solo aparece en los descartados.
    expect(result.some((p) => 'reason' in p)).toBe(false);
  });

  it('sin fix → NO_FIX, con accuracy NONE', () => {
    const [point] = classifyTrack([reading(0, { fix: 'none' })]);
    expect(point).toMatchObject({
      filtered: true,
      reason: 'NO_FIX',
      accuracy: 'NONE',
      accuracyM: null,
    });
  });

  it.each([
    { lat: 90.5 },
    { lat: -91 },
    { lon: 180.1 },
    { lon: -200 },
    { lat: null },
  ])('lat/lon fuera de rango o ausente %p → NO_FIX', (position) => {
    expect(verdicts([reading(0, position)])).toEqual(['NO_FIX']);
  });

  it('los bordes del rango son válidos', () => {
    expect(verdicts([reading(0, { lat: 90, lon: 180 })])).toEqual(['OK']);
  });

  it('NO_FIX gana sobre LOW_QUALITY', () => {
    expect(verdicts([reading(0, { fix: 'none', hdop: 9 })])).toEqual([
      'NO_FIX',
    ]);
  });

  it('HDOP mayor que maxHdop → LOW_QUALITY (igual al umbral pasa)', () => {
    expect(
      verdicts([reading(0, { hdop: 5.1 }), reading(1, { hdop: 5 })]),
    ).toEqual(['LOW_QUALITY', 'OK']);
    const [low] = classifyTrack([reading(0, { hdop: 5.1 })]);
    expect(low).toMatchObject({ accuracy: 'LOW', accuracyM: 12.8 });
  });

  it('HDOP null no se descarta por falta de dato (UNKNOWN)', () => {
    const [point] = classifyTrack([reading(0, { hdop: null })]);
    expect(point).toMatchObject({
      filtered: false,
      accuracy: 'UNKNOWN',
      accuracyM: null,
    });
  });

  it('fix 2D baja un nivel pero no se descarta', () => {
    const [point] = classifyTrack([reading(0, { fix: '2d', hdop: 1.2 })]);
    expect(point).toMatchObject({
      filtered: false,
      accuracy: 'MEDIUM',
      accuracyM: 3,
    });
  });

  it('usa los umbrales recibidos', () => {
    const points = [reading(0), reading(1, { lat: LAT + 0.001, hdop: 3 })];
    expect(
      classifyTrack(points, { maxHdop: 2, maxSpeedKmh: 60 }).map(
        (p) => p.reason,
      ),
    ).toEqual([undefined, 'LOW_QUALITY']);
    expect(
      classifyTrack(points, { maxHdop: 5, maxSpeedKmh: 5 }).map(
        (p) => p.reason,
      ),
    ).toEqual([undefined, 'JUMP']);
  });

  it('un salto aislado se marca, y el punto correcto siguiente no', () => {
    expect(
      verdicts([
        reading(0),
        reading(1, { lat: LAT + 0.05 }), // ~5.6 km en 1 min ≈ 333 km/h
        reading(2, { lat: LAT + 0.001 }), // cerca del último válido
        reading(3, { lat: LAT + 0.002 }),
      ]),
    ).toEqual(['OK', 'JUMP', 'OK', 'OK']);
  });

  it('los descartados por otra regla tampoco sirven de referencia', () => {
    expect(
      verdicts([
        reading(0),
        reading(1, { lat: LAT + 0.05, hdop: 9 }), // LOW_QUALITY lejos
        reading(2, { lat: LAT + 0.0505 }), // cerca del malo, lejos del válido
      ]),
    ).toEqual(['OK', 'LOW_QUALITY', 'JUMP']);
  });

  it('un salto después de más de 10 min del último válido no se marca', () => {
    expect(
      verdicts([
        reading(0),
        reading(10.5, { lat: LAT + 0.05 }),
        reading(11, { lat: LAT + 0.0505 }), // compara contra el nuevo válido
      ]),
    ).toEqual(['OK', 'OK', 'OK']);
  });

  it('a los 10 min justos todavía se aplica JUMP', () => {
    // 0.5° ≈ 55.6 km en 10 min ≈ 333 km/h
    expect(verdicts([reading(0), reading(10, { lat: LAT + 0.5 })])).toEqual([
      'OK',
      'JUMP',
    ]);
  });

  it('los minutos sin señal cuentan desde el último válido, no desde el anterior', () => {
    expect(
      verdicts([
        reading(0),
        reading(5, { fix: 'none' }),
        reading(11, { lat: LAT + 0.05 }), // 11 min desde el último válido
      ]),
    ).toEqual(['OK', 'NO_FIX', 'OK']);
  });

  it('misma hora y otra posición es un salto; misma posición no', () => {
    expect(
      verdicts([reading(0), reading(0, { lat: LAT + 0.001 }), reading(0)]),
    ).toEqual(['OK', 'JUMP', 'OK']);
  });

  it('ordena por ts sin modificar el array recibido', () => {
    const points = [reading(2, { lat: LAT + 0.002 }), reading(0), reading(1)];
    const result = classifyTrack(points);
    expect(result.map((p) => p.ts.getTime())).toEqual([
      T0,
      T0 + MIN,
      T0 + 2 * MIN,
    ]);
    expect(points[0].ts.getTime()).toBe(T0 + 2 * MIN);
    expect(result.every((p) => !p.filtered)).toBe(true);
  });

  it('conserva los datos de la lectura en cada punto', () => {
    const [point] = classifyTrack([reading(0)]);
    expect(point).toEqual({
      ts: new Date(T0),
      lat: LAT,
      lon: LON,
      hdop: 1.2,
      fix: '3d',
      accuracy: 'HIGH',
      accuracyM: 3,
      filtered: false,
    });
  });
});
