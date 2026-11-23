import { ConfigService } from '@nestjs/config';

/**
 * Duración del token en segundos, siempre como número.
 * Ojo: `jsonwebtoken` interpreta un `expiresIn` de texto ("3600") como milisegundos,
 * y `ConfigService` puede devolver el texto crudo de `process.env`.
 */
export function jwtExpiresInS(config: ConfigService): number {
  return Number(config.getOrThrow('JWT_EXPIRES_IN_S'));
}
