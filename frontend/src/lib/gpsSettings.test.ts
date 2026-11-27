import {
  describeSettingsSource,
  describeThresholds,
  formatThreshold,
  getGpsSettings,
  normalizeGpsSettings,
  parseDecimal,
  settingsToValues,
  updateGpsSettings,
  validateGpsSettingsForm,
} from './gpsSettings';
import { setAccessToken, clearSession } from './session';

const API = 'http://backend.test/api/v1';

function respond(status: number, body: unknown) {
  global.fetch = jest.fn(
    async () =>
      new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      }),
  ) as unknown as typeof fetch;
}

beforeEach(() => {
  process.env.NEXT_PUBLIC_USE_MOCKS = 'false';
  process.env.NEXT_PUBLIC_API_URL = API;
  clearSession();
  setAccessToken('tok');
});

describe('llamadas', () => {
  it('GET /pets/{petId}/gps-settings con el petId codificado', async () => {
    respond(200, { maxHdop: 5, maxSpeedKmh: 60, updatedAt: null });
    expect(await getGpsSettings('pet/1')).toEqual({
      maxHdop: 5,
      maxSpeedKmh: 60,
      updatedAt: null,
    });
    const [url, init] = (global.fetch as jest.Mock).mock.calls[0];
    expect(String(url)).toBe(`${API}/pets/pet%2F1/gps-settings`);
    expect(init.method).toBe('GET');
  });

  it('PUT manda los dos umbrales como número JSON', async () => {
    respond(200, {
      maxHdop: 2.5,
      maxSpeedKmh: 40,
      updatedAt: '2026-11-27T12:00:00.000Z',
    });
    const saved = await updateGpsSettings('pet_1', {
      maxHdop: 2.5,
      maxSpeedKmh: 40,
    });
    expect(saved.updatedAt).toBe('2026-11-27T12:00:00.000Z');
    const [, init] = (global.fetch as jest.Mock).mock.calls[0];
    expect(init.method).toBe('PUT');
    expect(JSON.parse(init.body)).toEqual({ maxHdop: 2.5, maxSpeedKmh: 40 });
  });
});

describe('normalizeGpsSettings', () => {
  it('campos raros de otro backend → null, sin romper', () => {
    expect(
      normalizeGpsSettings({
        maxHdop: '5',
        maxSpeedKmh: Number.NaN,
        updatedAt: 'ayer',
      }),
    ).toEqual({
      maxHdop: null,
      maxSpeedKmh: null,
      updatedAt: null,
    });
    expect(normalizeGpsSettings(null)).toEqual({
      maxHdop: null,
      maxSpeedKmh: null,
      updatedAt: null,
    });
  });
});

describe('formulario', () => {
  it('parseDecimal acepta coma o punto y nada más', () => {
    expect(parseDecimal(' 2,5 ')).toBe(2.5);
    expect(parseDecimal('2.5')).toBe(2.5);
    expect(parseDecimal('60')).toBe(60);
    for (const bad of ['', 'abc', '1e3', '-3', '2,5,1', '2,'])
      expect(parseDecimal(bad)).toBeNull();
  });

  it('formatThreshold y settingsToValues usan coma decimal', () => {
    expect(formatThreshold(2.5)).toBe('2,5');
    expect(formatThreshold(null)).toBe('');
    expect(
      settingsToValues({ maxHdop: 4.5, maxSpeedKmh: 60, updatedAt: null }),
    ).toEqual({ maxHdop: '4,5', maxSpeedKmh: '60' });
  });

  it('acepta los extremos de los rangos (1–20 y 5–150)', () => {
    expect(
      validateGpsSettingsForm({ maxHdop: '1', maxSpeedKmh: '150' }),
    ).toEqual({
      body: { maxHdop: 1, maxSpeedKmh: 150 },
      errors: {},
    });
    expect(
      validateGpsSettingsForm({ maxHdop: '20', maxSpeedKmh: '5' }).body,
    ).toEqual({ maxHdop: 20, maxSpeedKmh: 5 });
  });

  it('fuera de rango, vacío o no numérico → error en cada campo y sin cuerpo', () => {
    expect(
      validateGpsSettingsForm({ maxHdop: '0,5', maxSpeedKmh: '151' }),
    ).toEqual({
      body: null,
      errors: {
        maxHdop: 'Tiene que estar entre 1 y 20.',
        maxSpeedKmh: 'Tiene que estar entre 5 y 150.',
      },
    });
    expect(
      validateGpsSettingsForm({ maxHdop: '20,1', maxSpeedKmh: '4,9' }).errors,
    ).toEqual({
      maxHdop: 'Tiene que estar entre 1 y 20.',
      maxSpeedKmh: 'Tiene que estar entre 5 y 150.',
    });
    expect(
      validateGpsSettingsForm({ maxHdop: '', maxSpeedKmh: 'rápido' }).errors,
    ).toEqual({
      maxHdop: 'Ingresá un número entre 1 y 20.',
      maxSpeedKmh: 'Tiene que ser un número, por ejemplo 2,5.',
    });
  });

  it('textos de los valores vigentes', () => {
    expect(
      describeThresholds({ maxHdop: 2.5, maxSpeedKmh: 60, updatedAt: null }),
    ).toBe('HDOP máximo 2,5 · Velocidad máxima 60 km/h');
    expect(
      describeThresholds({ maxHdop: null, maxSpeedKmh: null, updatedAt: null }),
    ).toBe('HDOP máximo sin dato · Velocidad máxima sin dato');
    expect(
      describeSettingsSource({ maxHdop: 5, maxSpeedKmh: 60, updatedAt: null }),
    ).toMatch(/por defecto del servidor/);
    expect(
      describeSettingsSource({
        maxHdop: 5,
        maxSpeedKmh: 60,
        updatedAt: '2026-11-27T12:00:00.000Z',
      }),
    ).toMatch(/^Cambiados el \d{2}\/\d{2}\/2026 \d{2}:\d{2}\.$/);
  });
});
