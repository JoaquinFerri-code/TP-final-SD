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
