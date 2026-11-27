import { api } from '../api';
import { loginRequest } from '../auth';
import { linkDevice } from '../devices';
import { getGpsQuality, getGpsTrack } from '../gpsQuality';
import { getGpsSettings, updateGpsSettings } from '../gpsSettings';
import { ApiError } from '../problem';
import { clearSession, setAccessToken } from '../session';
import { DEMO_USER, resetMockUsers } from './auth';
import { MOCK_VIRTUAL_DEVICE_ID, resetMockDevices } from './devices';
import { mockReadings, resetMockGpsSettings } from './gpsQuality';

/** Metros desde el centro de la plaza de los datos de prueba. */
function metersFromCenter(p: { lat: number; lon: number }): number {
  const north = (p.lat + 38.0055) * 111_320;
  const east =
    (p.lon + 57.5426) * 111_320 * Math.cos((-38.0055 * Math.PI) / 180);
  return Math.hypot(north, east);
}
import { resetMockPets } from './pets';

function rejection(promise: Promise<unknown>): Promise<ApiError> {
  return promise.then(
    () => {
      throw new Error('se esperaba un error');
    },
    (error: ApiError) => error,
  );
}

beforeEach(async () => {
  process.env.NEXT_PUBLIC_USE_MOCKS = 'true';
  global.fetch = jest.fn(() => {
    throw new Error('con datos de prueba no se llama al backend');
  }) as unknown as typeof fetch;
  clearSession();
  resetMockUsers();
  resetMockPets();
  resetMockDevices({ pairingDelayMs: 0 });
  resetMockGpsSettings();
  setAccessToken((await loginRequest(DEMO_USER)).accessToken);
});

describe('calidad de GPS de prueba', () => {
  it('mascota sin collar → 409 PET_HAS_NO_DEVICE; ajena → 404 PET_NOT_FOUND', async () => {
    expect(await rejection(getGpsQuality('pet_demo_2'))).toMatchObject({
      status: 409,
      code: 'PET_HAS_NO_DEVICE',
    });
    expect(await rejection(getGpsQuality('pet_otro'))).toMatchObject({
      status: 404,
      code: 'PET_NOT_FOUND',
    });
    const range = { from: new Date(Date.now() - 3600_000), to: new Date() };
    expect(await rejection(getGpsTrack('pet_demo_2', range))).toMatchObject({
      status: 409,
    });
  });

  it('gps-quality con la forma del §5.1', async () => {
    await linkDevice('pet_demo_2', MOCK_VIRTUAL_DEVICE_ID);
    const q = await getGpsQuality('pet_demo_2');
    expect(q).toMatchObject({
      petId: 'pet_demo_2',
      deviceId: MOCK_VIRTUAL_DEVICE_ID,
    });
    expect(['HIGH', 'MEDIUM', 'LOW', 'NONE']).toContain(q.accuracy);
    expect(Date.now() - Date.parse(q.lastFixAt as string)).toBeLessThan(61_000);
    expect(q.filteredSince).toMatch(/T03:00:00\.000Z$/); // 00:00 en Argentina
  });

  it('gps-track: puntos válidos y descartados; los sin fix cuentan pero no vienen', async () => {
    await linkDevice('pet_demo_2', MOCK_VIRTUAL_DEVICE_ID);
    // Un día entero: hay de los tres motivos.
    const from = new Date('2026-11-26T00:00:00.000Z');
    const track = await getGpsTrack('pet_demo_2', {
      from,
      to: new Date('2026-11-27T00:00:00.000Z'),
    });
    const { NO_FIX, LOW_QUALITY, JUMP } = track.summary.filteredByReason;
    // Uno por minuto (puntas incluidas) más las lecturas extra de los saltos.
    expect(track.summary.totalPoints).toBe(24 * 60 + 1 + JUMP);
    expect(NO_FIX).toBeGreaterThan(0);
    expect(LOW_QUALITY).toBeGreaterThan(0);
    expect(JUMP).toBeGreaterThan(0);
    expect(track.summary.validPoints).toBe(
      track.summary.totalPoints - NO_FIX - LOW_QUALITY - JUMP,
    );
    expect(track.points).toHaveLength(track.summary.totalPoints - NO_FIX);
    expect(
      track.points.filter((p) => p.filtered && p.reason === 'JUMP'),
    ).toHaveLength(JUMP);
    // Como en la realidad: los válidos sobre el camino (círculo de 250 m), los de HDOP
    // alto desparramados a 20-50 m y los saltos lejos (300-800 m afuera).
    for (const p of track.points) {
      const r = metersFromCenter(p);
      if (!p.filtered) expect(Math.abs(r - 250)).toBeLessThan(1);
      else if (p.reason === 'LOW_QUALITY')
        expect(Math.abs(r - 250)).toBeLessThanOrEqual(50);
      else expect(r - 250).toBeGreaterThanOrEqual(299);
    }
    expect(
      track.points.some(
        (p) =>
          p.reason === 'LOW_QUALITY' &&
          Math.abs(metersFromCenter(p) - 250) > 15,
      ),
    ).toBe(true);
    // Siempre lo mismo para el mismo momento, sin importar desde dónde se pida.
    const at = Date.parse('2026-11-26T12:00:00.000Z');
    expect(mockReadings(at - 3600_000, at).at(-1)).toEqual(
      mockReadings(at, at)[0],
    );
  });

  it('gps-track: mismas validaciones que el backend (400 VALIDATION_ERROR)', async () => {
    await linkDevice('pet_demo_2', MOCK_VIRTUAL_DEVICE_ID);
    const path = '/pets/pet_demo_2/gps-track';
    const bad = [
      { from: 'ayer' },
      { from: '2026-11-27T10:00:00Z', to: '2026-11-27T10:00:00Z' },
      { from: '2026-11-01T00:00:00Z', to: '2026-11-08T00:00:01Z' },
      { includeFiltered: 'TRUE' },
    ];
    for (const query of bad) {
      const error = await rejection(api.get(path, { query }));
      expect(error).toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });
      expect(error.errors.length).toBeGreaterThan(0);
    }
    const onlyValid = await api.get<{ points: { filtered: boolean }[] }>(path, {
      query: { from: '2026-11-26T00:00:00Z', to: '2026-11-26T06:00:00Z' },
    });
    expect(onlyValid.points.every((p) => !p.filtered)).toBe(true);
  });
});

describe('umbrales de prueba (B9)', () => {
  const DAY = {
    from: new Date('2026-11-26T00:00:00.000Z'),
    to: new Date('2026-11-27T00:00:00.000Z'),
  };

  it('sin cambios: los defaults con updatedAt null, también sin collar', async () => {
    expect(await getGpsSettings('pet_demo_2')).toEqual({
      maxHdop: 5,
      maxSpeedKmh: 60,
      updatedAt: null,
    });
  });

  it('PUT guarda solo lo que vino y el recorrido se vuelve a clasificar con el maxHdop nuevo', async () => {
    await linkDevice('pet_demo_2', MOCK_VIRTUAL_DEVICE_ID);
    const before = await getGpsTrack('pet_demo_2', DAY);

    const relaxed = await updateGpsSettings('pet_demo_2', {
      maxHdop: 10,
      maxSpeedKmh: 60,
    });
    expect(relaxed).toMatchObject({ maxHdop: 10, maxSpeedKmh: 60 });
    expect(relaxed.updatedAt).not.toBeNull();
    const afterRelaxed = await getGpsTrack('pet_demo_2', DAY);
    expect(afterRelaxed.summary.filteredByReason.LOW_QUALITY).toBe(0);
    expect(afterRelaxed.summary.validPoints).toBeGreaterThan(
      before.summary.validPoints,
    );
    expect(afterRelaxed.summary.filteredByReason.JUMP).toBeGreaterThan(0); // el salto sigue siendo salto

    await updateGpsSettings('pet_demo_2', { maxHdop: 2, maxSpeedKmh: 60 });
    const strict = await getGpsTrack('pet_demo_2', DAY);
    expect(strict.summary.filteredByReason.LOW_QUALITY).toBeGreaterThan(
      before.summary.filteredByReason.LOW_QUALITY,
    );
    expect(await getGpsSettings('pet_demo_2')).toMatchObject({
      maxHdop: 2,
      maxSpeedKmh: 60,
    });

    // También filteredCount de /gps-quality.
    const minute23 = 23 * 60_000;
    expect(
      mockReadings(minute23, minute23, { maxHdop: 10, maxSpeedKmh: 60 })[0]
        .filtered,
    ).toBe(false);
    expect(mockReadings(minute23, minute23)[0].reason).toBe('LOW_QUALITY');
  });

  it('el umbral de velocidad también cambia el resultado: más bajo, más saltos; más alto, pasa alguno', async () => {
    await linkDevice('pet_demo_2', MOCK_VIRTUAL_DEVICE_ID);
    const jumps = async (maxSpeedKmh: number) => {
      await updateGpsSettings('pet_demo_2', { maxHdop: 5, maxSpeedKmh });
      return (await getGpsTrack('pet_demo_2', DAY)).summary.filteredByReason
        .JUMP;
    };
    const byDefault = await jumps(60);
    const low = await jumps(10); // las carreras (~18 km/h) pasan a ser saltos
    const high = await jumps(150); // los saltos más cortos (de 72 km/h en adelante) pasan
    expect(low).toBeGreaterThan(byDefault);
    expect(high).toBeLessThan(byDefault);
    expect(high).toBeGreaterThan(0);
  });

  it('mismas validaciones que el backend: 400 con un error por campo (antes que el 404); ajena → 404', async () => {
    const path = '/pets/pet_demo_2/gps-settings';
    const error = await rejection(
      api.put(path, { maxHdop: 0.5, maxSpeedKmh: 151 }),
    );
    expect(error).toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });
    expect(error.errors.map((e) => e.field)).toEqual([
      'maxHdop',
      'maxSpeedKmh',
    ]);
    for (const body of [{ maxHdop: '4' }, { maxHdop: null }]) {
      expect(
        (await rejection(api.put(path, body))).errors.map((e) => e.field),
      ).toEqual(['maxHdop']);
    }
    expect(
      await rejection(api.put('/pets/pet_otro/gps-settings', { maxHdop: 0 })),
    ).toMatchObject({ status: 400 });
    expect(await rejection(getGpsSettings('pet_otro'))).toMatchObject({
      status: 404,
      code: 'PET_NOT_FOUND',
    });
    expect(
      await rejection(api.put('/pets/pet_otro/gps-settings', { maxHdop: 3 })),
    ).toMatchObject({ status: 404 });
  });
});
