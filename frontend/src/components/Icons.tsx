/**
 * Logo e íconos propios (SVG en línea), siempre decorativos (`aria-hidden`):
 * el texto de al lado es el que dice qué es.
 */
import type { Tone } from '@/lib/brand';

/** Pin de mapa con una huella adentro (logo de la app). */
export function BrandMark({ size = 32 }: { size?: number }) {
  return (
    <svg
      className="brand-mark"
      width={size}
      height={size}
      viewBox="0 0 48 48"
      aria-hidden="true"
      focusable="false"
    >
      <path
        className="brand-mark-pin"
        d="M24 3C14.6 3 7 10.4 7 19.6c0 11.8 14.4 24 16 25.3a1.6 1.6 0 0 0 2 0C26.6 43.6 41 31.4 41 19.6 41 10.4 33.4 3 24 3z"
      />
      <g className="brand-mark-paw">
        <ellipse cx="24" cy="24.5" rx="6" ry="4.8" />
        <circle cx="16.8" cy="18" r="2.6" />
        <circle cx="21.2" cy="13.4" r="2.6" />
        <circle cx="26.8" cy="13.4" r="2.6" />
        <circle cx="31.2" cy="18" r="2.6" />
      </g>
    </svg>
  );
}

const PATHS = {
  paw: (
    <g fill="currentColor" stroke="none">
      <ellipse cx="12" cy="15.5" rx="4.2" ry="3.4" />
      <circle cx="6.6" cy="10.4" r="1.9" />
      <circle cx="9.9" cy="6.9" r="1.9" />
      <circle cx="14.1" cy="6.9" r="1.9" />
      <circle cx="17.4" cy="10.4" r="1.9" />
    </g>
  ),
  pin: (
    <>
      <path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z" />
      <circle cx="12" cy="10" r="2.4" />
    </>
  ),
  route: (
    <>
      <circle cx="6" cy="18" r="2.2" />
      <circle cx="18" cy="6" r="2.2" />
      <path d="M8.2 18H15a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h6.8" />
    </>
  ),
  collar: (
    <>
      <ellipse cx="12" cy="9" rx="7.5" ry="4.5" />
      <path d="M12 13.5v2" />
      <circle cx="12" cy="18.2" r="2.4" />
    </>
  ),
  /** Mapa plegado (barra lateral: "Mapa"). */
  map: (
    <>
      <path d="M9 4 3.5 6.2v13.6L9 17.6l6 2.4 5.5-2.2V4.2L15 6.4z" />
      <path d="M9 4v13.6M15 6.4V20" />
    </>
  ),
  /** Pulso (barra lateral: "Diagnóstico"). */
  pulse: <path d="M3 12h4l2.5-6 4 12 2.5-6H21" />,
  logout: (
    <>
      <path d="M9.5 20H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h3.5" />
      <path d="M15 8l4 4-4 4" />
      <path d="M19 12H9.5" />
    </>
  ),
  login: (
    <>
      <path d="M14.5 4H18a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3.5" />
      <path d="M10 8l4 4-4 4" />
      <path d="M14 12H4" />
    </>
  ),
  userPlus: (
    <>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M3 20a6 6 0 0 1 12 0" />
      <path d="M19 8v6M16 11h6" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4.5 20.5a7.5 7.5 0 0 1 15 0" />
    </>
  ),
};

export type IconName = keyof typeof PATHS;

/** Ícono suelto, del color del texto (`currentColor`). */
export function Icon({ name, size = 24 }: { name: IconName; size?: number }) {
  return (
    <svg
      className="icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {PATHS[name]}
    </svg>
  );
}

/** Ícono dentro de un círculo pastel. */
export function IconCircle({
  icon,
  tone,
  size = 40,
}: {
  icon: IconName;
  tone: Tone;
  size?: number;
}) {
  return (
    <span
      className={`icon-circle tone-${tone}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <Icon name={icon} size={Math.round(size * 0.6)} />
    </span>
  );
}
