/**
 * Modelos del contrato común (docs/ESPECIFICACION... §6), tal como los devuelve
 * cualquier backend. Las pantallas usan estos tipos, no forman los suyos.
 */

/** Respuesta de `POST /auth/register` y `POST /auth/login`. */
export type AuthToken = {
  accessToken: string;
  tokenType: 'Bearer';
  /** Segundos hasta que vence. */
  expiresIn: number;
};

/** Respuesta de `GET /auth/me`. */
export type User = {
  id: string;
  email: string;
  name: string;
  phone?: string | null;
};

/** Respuesta de `GET /capabilities`. */
export type Capabilities = {
  apiVersion: string;
  variants: string[];
};

export type Pet = {
  id: string;
  name: string;
  /** `dog | cat | other`, pero puede llegar cualquier texto. */
  species: string;
  breed?: string | null;
  birthDate?: string | null;
  photoUrl?: string | null;
  deviceId: string | null;
  createdAt: string;
  updatedAt: string;
};

/** Elemento de `GET /devices`. */
export type Device = {
  deviceId: string;
  name: string;
  /** Por ejemplo `ob.lora.unit`. */
  productId: string;
  online: boolean;
  lastSeenAt: string | null;
  /** Mascota a la que está vinculado, o `null` si está libre. */
  petId: string | null;
};

/** Respuesta de `POST /embed-token`: token de corta duración para `@ovenbird/react`. */
export type EmbedToken = {
  token: string;
  expiresAt: string;
};

/** Respuesta de `POST /pairing-codes`. Vale 10 minutos y una sola vez. */
export type PairingCode = {
  code: string;
  expiresAt: string;
};

// --- Variante gps-quality (docs/API_Calidad_GPS.md §5) ----------------------

/** Nivel de calidad de una lectura (§8.2). */
export type GpsAccuracy = 'HIGH' | 'MEDIUM' | 'LOW' | 'UNKNOWN' | 'NONE';

/** Motivo por el que el backend descartó una lectura (§8.3). */
export type GpsFilterReason = 'NO_FIX' | 'LOW_QUALITY' | 'JUMP';

/** Respuesta de `GET /pets/{petId}/gps-quality` (§5.1). */
export type GpsQuality = {
  petId: string;
  deviceId: string;
  accuracy: GpsAccuracy;
  /** Precisión estimada en metros (`hdop × 2.5`), o `null`. */
  accuracyM: number | null;
  hdop: number | null;
  fix: 'none' | '2d' | '3d';
  /** Hora del fix de la última lectura, o `null` si no llegó ninguna. Puede ser muy vieja. */
  lastFixAt: string | null;
  /** Lecturas descartadas desde `filteredSince`. */
  filteredCount: number;
  /** Inicio del día en hora argentina, en UTC. */
  filteredSince: string;
};

/** Punto de `GET /pets/{petId}/gps-track` (§5.2). */
export type GpsTrackPoint = {
  lat: number;
  lon: number;
  ts: string;
  hdop: number | null;
  fix: 'none' | '2d' | '3d';
  accuracyM: number | null;
  accuracy: GpsAccuracy;
  filtered: boolean;
  /** Solo si `filtered` es `true`. */
  reason?: GpsFilterReason;
};

/** Respuesta de `GET /pets/{petId}/gps-track` (§5.2). */
export type GpsTrack = {
  petId: string;
  from: string;
  to: string;
  summary: {
    totalPoints: number;
    validPoints: number;
    filteredByReason: Record<GpsFilterReason, number>;
  };
  points: GpsTrackPoint[];
};

/**
 * Respuesta de `GET`/`PUT /pets/{petId}/gps-settings` (§5.3, paso B9).
 * `updatedAt` es `null` si la mascota nunca cambió sus umbrales (valen los del servidor).
 * Los umbrales en `null` solo si otro backend manda algo que no es un número.
 */
export type GpsSettings = {
  maxHdop: number | null;
  maxSpeedKmh: number | null;
  updatedAt: string | null;
};
