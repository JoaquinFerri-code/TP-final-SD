import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import { PageMetaDto } from '../common/pagination/pagination';
import { trimOrNull, trimString } from '../common/transforms';

const LABEL_MAX = 100;
export const DEVICE_ID_MAX = 128;
/**
 * Los IDs de Ovenbird son UUID. Solo se aceptan letras, números, `-` y `_`:
 * el ID termina dentro de una URL de Ovenbird y no puede traer `/`, `.` ni `?`.
 */
export const DEVICE_ID_PATTERN = /^[A-Za-z0-9_-]+$/;

/** `POST /pairing-codes`. */
export class CreatePairingCodeDto {
  @ApiPropertyOptional({
    example: 'Collar de Firulais',
    maxLength: LABEL_MAX,
    description: 'Nombre opcional que Ovenbird guarda con el código',
  })
  @Transform(trimOrNull)
  @IsOptional()
  @IsString()
  @MaxLength(LABEL_MAX)
  label?: string | null;
}

/** Respuesta de `POST /pairing-codes`. */
export class PairingCodeDto {
  @ApiProperty({ example: '482913' })
  code!: string;

  @ApiProperty({
    example: '2026-11-23T19:05:39.606Z',
    description: 'Vence 10 minutos después de generado; sirve una sola vez',
  })
  expiresAt!: string;
}

/** `PUT /pets/{petId}/device`. */
export class LinkDeviceDto {
  @ApiProperty({
    example: '0523e8a8-3f4b-4c55-9d1e-2b7a6c0f9e11',
    maxLength: DEVICE_ID_MAX,
    description:
      'ID del dispositivo en Ovenbird (el `deviceId` de `GET /devices`)',
  })
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(DEVICE_ID_MAX)
  @Matches(DEVICE_ID_PATTERN, {
    message: 'deviceId solo puede tener letras, números, "-" y "_"',
  })
  deviceId!: string;
}

/** Modelo `Device` del acuerdo común (§6). */
export class DeviceDto {
  @ApiProperty({ example: '0523e8a8-3f4b-4c55-9d1e-2b7a6c0f9e11' })
  deviceId!: string;

  @ApiProperty({ example: 'Collar de Firulais' })
  name!: string;

  @ApiProperty({ example: 'ob.lora.unit' })
  productId!: string;

  @ApiProperty({ example: true })
  online!: boolean;

  @ApiProperty({
    example: '2026-11-23T18:55:39.606Z',
    nullable: true,
    type: String,
  })
  lastSeenAt!: string | null;

  @ApiProperty({
    example: null,
    nullable: true,
    type: String,
    description: 'Mascota a la que está vinculado, o null si está libre',
  })
  petId!: string | null;
}

/** Respuesta de `GET /devices`. */
export class DevicePageDto {
  @ApiProperty({ type: [DeviceDto] })
  data!: DeviceDto[];

  @ApiProperty({ type: PageMetaDto })
  meta!: PageMetaDto;
}
