/** Transformaciones de `class-transformer` reutilizables en los DTOs (`@Transform(...)`). */

/** Recorta los espacios de un string; cualquier otro valor pasa igual. */
export const trimString = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

/**
 * Para campos opcionales que aceptan `null`: recorta y convierte `""` en `null`.
 * Así un formulario que manda el campo vacío lo borra en vez de dar error.
 */
export const trimOrNull = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
};
