import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ValidateBy, ValidateIf } from 'class-validator';

/** Rangos de `PUT /pets/{petId}/gps-settings` (docs/API_Calidad_GPS.md §5.3). */
export const MAX_HDOP_RANGE = { min: 1, max: 20 } as const;
export const MAX_SPEED_KMH_RANGE = { min: 5, max: 150 } as const;

/**
 * Número finito dentro de `[min, max]` (extremos incluidos). Una sola regla, así un
 * valor inválido da un solo mensaje por campo en `errors[]`.
 */
function IsNumberBetween(range: {
  min: number;
  max: number;
}): PropertyDecorator {
  return ValidateBy({
    name: 'isNumberBetween',
    validator: {
      validate: (value: unknown) =>
        typeof value === 'number' &&
        Number.isFinite(value) &&
        value >= range.min &&
        value <= range.max,
      defaultMessage: (args) =>
        `${args?.property} tiene que ser un número entre ${range.min} y ${range.max}`,
    },
  });
}

/**
 * Cuerpo de `PUT /pets/{petId}/gps-settings` (§5.3 y §9). Los dos campos son
 * opcionales; el que no viene queda como estaba. `null` no vale (no hay "sin umbral").
 * Tienen que llegar como número JSON: `"4"` (texto) → `400`.
 */
export class UpdateGpsSettingsDto {
  @ApiPropertyOptional({
    example: 4,
    minimum: MAX_HDOP_RANGE.min,
    maximum: MAX_HDOP_RANGE.max,
    description:
      'Arriba de este HDOP la lectura se descarta como `LOW_QUALITY`',
  })
  @ValidateIf((_, value) => value !== undefined)
  @IsNumberBetween(MAX_HDOP_RANGE)
  maxHdop?: number;

  @ApiPropertyOptional({
    example: 50,
    minimum: MAX_SPEED_KMH_RANGE.min,
    maximum: MAX_SPEED_KMH_RANGE.max,
    description:
      'Si la velocidad implícita contra el último punto válido supera este valor, la lectura se descarta como `JUMP`',
  })
  @ValidateIf((_, value) => value !== undefined)
  @IsNumberBetween(MAX_SPEED_KMH_RANGE)
  maxSpeedKmh?: number;
}

/** Respuesta de `GET` y `PUT /pets/{petId}/gps-settings` (§5.3). */
export class GpsSettingsDto {
  @ApiProperty({ example: 5 })
  maxHdop!: number;

  @ApiProperty({ example: 60 })
  maxSpeedKmh!: number;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '2026-11-22T12:00:00.000Z',
    description:
      'Última vez que se cambiaron los umbrales de esta mascota. `null` si nunca se cambiaron: los valores son los del servidor (`GPS_MAX_HDOP` y `GPS_MAX_SPEED_KMH`)',
  })
  updatedAt!: string | null;
}
