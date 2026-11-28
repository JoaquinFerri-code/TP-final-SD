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

/** Marrón del texto (claro), fijo: el avatar va sobre un círculo claro. */
const INK = '#3b2a22';
/** Coral claro del corazón de las mascotas (más suave que el coral de la marca). */
const HEART_COLOR = '#ffa0ae';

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

/**
 * Siluetas blancas sólidas, sin contorno ni cara: se reconocen solo por la forma.
 * La sombra suave que las despega del fondo la pone `.pet-drawing` (CSS).
 */
const SILHOUETTE: Record<PetKind, ReactNode> = {
  /** Cabeza ancha con dos orejas bien puntiagudas. */
  cat: (
    <path d="M8.5 39C6.5 33 7 26.5 9.5 21.5L8 4l11.5 9.5c3-.9 6-.9 9 0L40 4l-1.5 17.5C41 26.5 41.5 33 39.5 39c-2.8 4.6-8.6 7-15.5 7S11.3 43.6 8.5 39z" />
  ),
  /** Cabeza redonda, orejas largas caídas a los costados y el hocico abajo. */
  dog: (
    <>
      <circle cx="24" cy="20" r="13" />
      <path d="M15 9.5C7.5 8.5 2.5 15 3 26c.3 6.5 3.4 9.6 6.6 8.6 2.6-.8 3.2-4.6 3.6-9.6L15.5 16z" />
      <path d="M33 9.5c7.5-1 12.5 5.5 12 16.5-.3 6.5-3.4 9.6-6.6 8.6-2.6-.8-3.2-4.6-3.6-9.6L32.5 16z" />
      <ellipse cx="24" cy="35" rx="9.5" ry="8.5" />
    </>
  ),
  /** La huella del logo. */
  other: (
    <>
      <ellipse cx="24" cy="32.5" rx="9.5" ry="7.8" />
      <circle cx="12.6" cy="22" r="4.3" />
      <circle cx="19.6" cy="13.8" r="4.3" />
      <circle cx="28.4" cy="13.8" r="4.3" />
      <circle cx="35.4" cy="22" r="4.3" />
    </>
  ),
};

/**
 * Silueta de la mascota según la especie (gato, perro o, para cualquier otra, la
 * huella del logo), en blanco. Decorativa: el nombre está como texto al lado.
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
      <g fill="#ffffff">{SILHOUETTE[petKind(species)]}</g>
    </svg>
  );
}

/** Corazón chiquito en coral claro, para una esquina del cuadrado de la mascota. */
export function PetHeart({ size = 18 }: { size?: number }) {
  return (
    <svg
      className="pet-heart"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M12 21c-7.6-5.3-9.6-10.2-7.4-13.3 1.9-2.6 5.6-2.4 7.4.6 1.8-3 5.5-3.2 7.4-.6C21.6 10.8 19.6 15.7 12 21z"
        fill={HEART_COLOR}
      />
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
