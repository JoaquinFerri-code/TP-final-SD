import { APP_NAME, TONES, toneFor } from './brand';

it('el nombre de la app', () => {
  expect(APP_NAME).toBe('¿Dónde está Patroclo?');
});

it('toneFor da siempre el mismo tono para el mismo id', () => {
  expect(toneFor('pet-1')).toBe(toneFor('pet-1'));
  expect(TONES).toContain(toneFor(''));
});

it('toneFor reparte los tonos entre ids distintos', () => {
  const used = new Set(
    Array.from({ length: 40 }, (_, i) => toneFor(`pet-${i}`)),
  );
  expect(used.size).toBe(TONES.length);
});
