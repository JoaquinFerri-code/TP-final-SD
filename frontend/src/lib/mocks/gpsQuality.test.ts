import { api } from '../api';
import { loginRequest } from '../auth';
import { linkDevice } from '../devices';
import { getGpsQuality, getGpsTrack } from '../gpsQuality';
import { ApiError } from '../problem';
import { clearSession, setAccessToken } from '../session';
import { DEMO_USER, resetMockUsers } from './auth';
import { MOCK_VIRTUAL_DEVICE_ID, resetMockDevices } from './devices';
import { mockReading } from './gpsQuality';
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
  setAccessToken((await loginRequest(DEMO_USER)).accessToken);
});

describe('calidad de GPS de prueba', () => {
  it('mascota sin collar → 409 PET_HAS_NO_DEVICE; ajena → 404 PET_NOT_FOUND', async () => {
    expect(await rejection(getGpsQuality('pet_demo_2'))).toMatchObject({ status: 409, code: 'PET_HAS_NO_DEVICE' });
    expect(await rejection(getGpsQuality('pet_otro'))).toMatchObject({ status: 404, code: 'PET_NOT_FOUND' });
    const range = { from: new Date(Date.now() - 3600_000), to: new Date() };
    expect(await rejection(getGpsTrack('pet_demo_2', range))).toMatchObject({ status: 409 });
  });

  it('gps-quality con la forma del §5.1', async () => {
    await linkDevice('pet_demo_2', MOCK_VIRTUAL_DEVICE_ID);
    const q = await getGpsQuality('pet_demo_2');
    expect(q).toMatchObject({ petId: 'pet_demo_2', deviceId: MOCK_VIRTUAL_DEVICE_ID });
    expect(['HIGH', 'MEDIUM', 'LOW', 'NONE']).toContain(q.accuracy);
    expect(Date.now() - Date.parse(q.lastFixAt as string)).toBeLessThan(61_000);
    expect(q.filteredSince).toMatch(/T03:00:00\.000Z$/); // 00:00 en Argentina
  });

  it('gps-track: puntos válidos y descartados; los sin fix cuentan pero no vienen', async () => {
    await linkDevice('pet_demo_2', MOCK_VIRTUAL_DEVICE_ID);
    // Un día entero: hay de los tres motivos.
    const from = new Date('2026-11-26T00:00:00.000Z');
    const track = await getGpsTrack('pet_demo_2', { from, to: new Date('2026-11-27T00:00:00.000Z') });
    expect(track.summary.totalPoints).toBe(24 * 60 + 1); // uno por minuto, puntas incluidas
    const { NO_FIX, LOW_QUALITY, JUMP } = track.summary.filteredByReason;
    expect(NO_FIX).toBeGreaterThan(0);
    expect(LOW_QUALITY).toBeGreaterThan(0);
    expect(JUMP).toBeGreaterThan(0);
    expect(track.summary.validPoints).toBe(track.summary.totalPoints - NO_FIX - LOW_QUALITY - JUMP);
    expect(track.points).toHaveLength(track.summary.totalPoints - NO_FIX);
    expect(track.points.filter((p) => p.filtered && p.reason === 'JUMP')).toHaveLength(JUMP);
    // Siempre lo mismo para el mismo minuto.
    expect(mockReading(1000)).toEqual(mockReading(1000));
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
