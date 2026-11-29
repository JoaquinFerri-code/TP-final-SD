import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import { trimString } from '../common/transforms';
import { DEVICE_ID_MAX, DEVICE_ID_PATTERN } from './devices.dto';

/** Máximo de dispositivos por token que acepta Ovenbird (`ob.embed.createToken`). */
export const EMBED_MAX_DEVICES = 50;
export const EMBED_TTL_MIN_S = 1;
export const EMBED_TTL_MAX_S = 3600;
export const EMBED_TTL_DEFAULT_S = 900;

/** `POST /embed-token`. Todos los campos son opcionales (regla 5 del acuerdo). */
export class CreateEmbedTokenDto {
  @ApiPropertyOptional({
    type: [String],
    maxItems: EMBED_MAX_DEVICES,
    example: ['0523e8a8-3f4b-4c55-9d1e-2b7a6c0f9e11'],
    description:
      'Collares a mostrar. Todos tienen que estar vinculados a mascotas del usuario (si no, 403 DEVICE_NOT_OWNED). Sin este campo (o vacío) y sin petId: todos los collares vinculados del usuario',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(EMBED_MAX_DEVICES)
  @IsString({ each: true })
  @MaxLength(DEVICE_ID_MAX, { each: true })
  @Matches(DEVICE_ID_PATTERN, {
    each: true,
    message: 'cada deviceId solo puede tener letras, números, "-" y "_"',
  })
  deviceIds?: string[] | null;

  @ApiPropertyOptional({
    example: 'clx1a2b3c0000abcd1234efgh',
    description:
      'Mascota del usuario cuyo collar se quiere mostrar (ajena → 404 PET_NOT_FOUND; sin collar → 409 NO_LINKED_DEVICES)',
  })
  @Transform(trimString)
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  petId?: string | null;

  @ApiPropertyOptional({
    example: EMBED_TTL_DEFAULT_S,
    default: EMBED_TTL_DEFAULT_S,
    minimum: EMBED_TTL_MIN_S,
    maximum: EMBED_TTL_MAX_S,
    description: `Duración del token en segundos. Se redondea y se limita a ${EMBED_TTL_MIN_S}..${EMBED_TTL_MAX_S}`,
  })
  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  ttlS?: number | null;
}

/** Respuesta de `POST /embed-token`. Nunca incluye credenciales de Ovenbird. */
export class EmbedTokenDto {
  @ApiProperty({
    example: 'eyJhbGciOi...',
    description: 'Token de corta duración para `@ovenbird/react`',
  })
  token!: string;

  @ApiProperty({ example: '2026-11-23T19:10:39.606Z' })
  expiresAt!: string;
}
