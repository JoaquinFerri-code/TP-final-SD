/** Nombre de la app: encabezado, `<title>`, login y registro. */
export const APP_NAME = '¿Dónde está Patroclo?';

export const APP_TAGLINE =
  'Seguí a tu mascota con su collar GPS, sin perderle el rastro.';

/** Tonos pastel decorativos (ver `.tone-*` en globals.css). */
export const TONES = ['sky', 'pink', 'butter', 'mint'] as const;
export type Tone = (typeof TONES)[number];

/** Tono fijo para un id (la misma mascota siempre con el mismo color). */
export function toneFor(key: string): Tone {
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return TONES[hash % TONES.length];
}
