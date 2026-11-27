import { isoOrNull, parseIsoInstant, startOfArgentineDay } from './gps-time';

describe('startOfArgentineDay', () => {
  it.each([
    // [ahora (UTC), 00:00 hora argentina de ese día, en UTC]
    ['2026-11-22T14:00:00.000Z', '2026-11-22T03:00:00.000Z'],
    ['2026-11-22T03:00:00.000Z', '2026-11-22T03:00:00.000Z'],
    ['2026-11-22T02:59:59.999Z', '2026-11-21T03:00:00.000Z'],
    ['2026-11-23T01:30:00.000Z', '2026-11-22T03:00:00.000Z'],
    ['2026-01-01T02:00:00.000Z', '2025-12-31T03:00:00.000Z'],
  ])('%s → %s', (now, expected) => {
    expect(startOfArgentineDay(Date.parse(now)).toISOString()).toBe(expected);
  });
});

describe('parseIsoInstant', () => {
  it.each([
    ['2026-11-22T10:00:00Z', '2026-11-22T10:00:00.000Z'],
    ['2026-11-22T10:00:00.123Z', '2026-11-22T10:00:00.123Z'],
    ['2026-11-22T10:00Z', '2026-11-22T10:00:00.000Z'],
    ['2026-11-22T07:00:00-03:00', '2026-11-22T10:00:00.000Z'],
    ['2026-11-22T13:00:00+0300', '2026-11-22T10:00:00.000Z'],
    // Sin zona horaria: UTC, no la hora local del servidor.
    ['2026-11-22T10:00:00', '2026-11-22T10:00:00.000Z'],
    ['2026-11-22', '2026-11-22T00:00:00.000Z'],
  ])('%s → %s', (text, expected) => {
    expect(parseIsoInstant(text)?.toISOString()).toBe(expected);
  });

  it.each([
    'ayer',
    '',
    '2026-02-30T00:00:00Z', // no existe
    '2026-13-01T00:00:00Z',
    '2026-W47-1', // ISO válido, pero Date no lo entiende
    '20261122T100000Z',
    '1795341600000',
    ' 2026-11-22T10:00:00Z',
  ])('%p → null', (text) => {
    expect(parseIsoInstant(text)).toBeNull();
  });

  it('un valor que no es texto → null', () => {
    expect(parseIsoInstant(undefined)).toBeNull();
    expect(parseIsoInstant(['2026-11-22T10:00:00Z'])).toBeNull();
    expect(parseIsoInstant(1795341600000)).toBeNull();
  });
});

describe('isoOrNull', () => {
  it('devuelve la fecha tal cual, aunque sea muy vieja o futura', () => {
    expect(isoOrNull(new Date('2024-11-10T05:20:00Z'))).toBe(
      '2024-11-10T05:20:00.000Z',
    );
    expect(isoOrNull(new Date('2030-01-01T00:00:00Z'))).toBe(
      '2030-01-01T00:00:00.000Z',
    );
  });

  it('fecha inválida, en 0 (1970) o que no es Date → null', () => {
    expect(isoOrNull(new Date(Number.NaN))).toBeNull();
    expect(isoOrNull(new Date(0))).toBeNull();
    expect(isoOrNull('2026-11-22T10:00:00Z')).toBeNull();
    expect(isoOrNull(undefined)).toBeNull();
  });
});
