import { validateEnv } from './env.validation';

const REQUIRED = {
  DATABASE_URL: 'postgresql://u:p@localhost:5432/tp_mascotas',
  JWT_SECRET: 'un-secreto',
  OVENBIRD_CLIENT_ID: 'id',
  OVENBIRD_CLIENT_SECRET: 'secret',
};

describe('validateEnv', () => {
  it('acepta las obligatorias y completa los valores por defecto', () => {
    const env = validateEnv({ ...REQUIRED });

    expect(env).toMatchObject({
      PORT: 3001,
      JWT_EXPIRES_IN_S: 3600,
      GPS_MAX_HDOP: 5,
      GPS_MAX_SPEED_KMH: 60,
    });
  });

  it('convierte los números que llegan como string', () => {
    const env = validateEnv({ ...REQUIRED, PORT: '4000', GPS_MAX_HDOP: '2.5' });

    expect(env.PORT).toBe(4000);
    expect(env.GPS_MAX_HDOP).toBe(2.5);
  });

  it('falla con un mensaje claro si falta una obligatoria (o está vacía)', () => {
    expect(() => validateEnv({ ...REQUIRED, JWT_SECRET: '' })).toThrow(
      /JWT_SECRET: falta/,
    );
  });

  it('falla si un valor es inválido, sin mostrar el valor', () => {
    expect(() => validateEnv({ ...REQUIRED, PORT: 'abc' })).toThrow(
      /PORT: valor inválido/,
    );
  });
});
