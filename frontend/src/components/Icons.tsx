/**
 * Logo e íconos propios (SVG en línea), siempre decorativos (`aria-hidden`):
 * el texto de al lado es el que dice qué es.
 */
import type { ReactNode } from 'react';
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

/** Marrón del texto (claro) y coral de la marca: fijos, el dibujo va sobre fondo claro. */
const INK = '#3b2a22';
const CORAL = '#d63d2e';

/**
 * Avatar del saludo de la barra lateral: busto de una persona, plano, el mismo
 * para todos. El círculo pastel y el recorte los pone `.user-avatar` (CSS).
 */
export function UserAvatar({ size = 56 }: { size?: number }) {
  return (
    <span
      className="user-avatar"
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 48 48"
        aria-hidden="true"
        focusable="false"
      >
        <path d="M7 50c0-10 7.6-16 17-16s17 6 17 16z" fill="#94b2ed" />
        <path d="M20 34h8l-4 5z" fill="#ffffff" />
        <rect x="20.5" y="27" width="7" height="8" rx="3" fill="#f2c4a2" />
        <circle cx="24" cy="20" r="9" fill="#f6d2b6" />
        <path
          d="M15 20c0-6.2 4-10 9-10s9 3.8 9 10c-2-3.4-5.6-5-9-5s-7 1.6-9 5z"
          fill={INK}
        />
        <circle cx="20.6" cy="21" r="1.2" fill={INK} />
        <circle cx="27.4" cy="21" r="1.2" fill={INK} />
        <path
          d="M21.6 24.6q2.4 1.8 4.8 0"
          fill="none"
          stroke={INK}
          strokeWidth="1.4"
          strokeLinecap="round"
        />
      </svg>
    </span>
  );
}

/** Especie del dibujo, sin distinguir mayúsculas: "dog", "cat" o cualquier otra. */
export type PetKind = 'cat' | 'dog' | 'other';

export function petKind(species: string | null | undefined): PetKind {
  const value = (species ?? '').trim().toLowerCase();
  return value === 'cat' || value === 'dog' ? value : 'other';
}

const HEART =
  'M24 12.2c-4-2.8-4.6-5.6-2.7-6.6 1.3-.6 2.3.1 2.7 1 .4-.9 1.4-1.6 2.7-1 1.9 1 1.3 3.8-2.7 6.6z';

const FACE: Record<PetKind, ReactNode> = {
  cat: (
    <>
      <path d="M11 30c0-8 2-12 3-21l7 7c2-.6 4-.6 6 0l7-7c1 9 3 13 3 21 0 7-6 11-13 11s-13-4-13-11z" />
      <circle fill={INK} stroke="none" cx="19" cy="27.5" r="1.6" />
      <circle fill={INK} stroke="none" cx="29" cy="27.5" r="1.6" />
      <path fill="none" d="M22.2 33q1.8 1.6 3.6 0" />
    </>
  ),
  dog: (
    <>
      <path d="M15.5 19c-6-1-9.2 6-8.4 13 .4 3.2 4.2 3.6 5.6.6L16 25z" />
      <path d="M32.5 19c6-1 9.2 6 8.4 13-.4 3.2-4.2 3.6-5.6.6L32 25z" />
      <circle cx="24" cy="28" r="12.5" />
      <ellipse
        fill="none"
        strokeWidth="1.1"
        cx="24"
        cy="33"
        rx="5.2"
        ry="3.8"
      />
      <circle fill={INK} stroke="none" cx="19.4" cy="25.5" r="1.6" />
      <circle fill={INK} stroke="none" cx="28.6" cy="25.5" r="1.6" />
      <ellipse fill={INK} stroke="none" cx="24" cy="31.4" rx="1.5" ry="1.1" />
      <path fill="none" d="M22.6 34.4q1.4 1.1 2.8 0" />
    </>
  ),
  other: (
    <>
      <ellipse cx="24" cy="33" rx="7.5" ry="6" />
      <circle cx="15.2" cy="25" r="3.2" />
      <circle cx="20.4" cy="19.4" r="3.2" />
      <circle cx="27.6" cy="19.4" r="3.2" />
      <circle cx="32.8" cy="25" r="3.2" />
    </>
  ),
};

/**
 * Dibujo de la mascota según la especie (gato, perro o, para cualquier otra, la
 * huella del logo): cabeza blanca con contorno marrón y un corazón coral arriba.
 * Decorativo: el nombre está como texto al lado.
 */
export function PetDrawing({
  species,
  size = 48,
}: {
  species: string | null | undefined;
  size?: number;
}) {
  return (
    <svg
      className="pet-drawing"
      width={size}
      height={size}
      viewBox="0 0 48 48"
      aria-hidden="true"
      focusable="false"
    >
      <g
        fill="#ffffff"
        stroke={INK}
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {FACE[petKind(species)]}
      </g>
      <path d={HEART} fill={CORAL} />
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
