import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional, ValidateBy } from 'class-validator';
import {
  ACCURACY_LEVELS,
  AccuracyLevel,
  FILTER_REASONS,
  FilterReason,
  GpsFix,
} from './classifier';
import { parseIsoInstant } from './gps-time';

const GPS_FIXES: GpsFix[] = ['none', '2d', '3d'];

/** Fecha ISO 8601 que se puede convertir en un instante (ver `parseIsoInstant`). */
function IsIsoInstant(): PropertyDecorator {
  return ValidateBy({
    name: 'isIsoInstant',
    validator: {
      validate: (value: unknown) => parseIsoInstant(value) !== null,
      defaultMessage: (args) =>
        `${args?.property} tiene que ser una fecha ISO 8601, por ejemplo 2026-11-22T10:00:00Z`,
    },
  });
}

/** Solo los textos `"true"` y `"false"` pasan a booleano; el resto queda igual y lo rechaza `@IsBoolean`. */
function toStrictBoolean({ value }: { value: unknown }): unknown {
  if (value === 'true') return true;
  if (value === 'false') return false;
  return value;
}

/** Query de `GET /pets/{petId}/gps-track` (docs/API_Calidad_GPS.md §5.2 y §9). */
export class GpsTrackQueryDto {
  @ApiPropertyOptional({
    example: '2026-11-22T10:00:00Z',
    description:
      'Inicio del rango (ISO 8601). Con hora y sin zona horaria se toma en UTC. Por defecto: `to` − 24 h (sin `to`: ahora − 24 h)',
  })
  @IsOptional()
  @IsIsoInstant()
  from?: string;

  @ApiPropertyOptional({
    example: '2026-11-22T14:00:00Z',
    description:
      'Fin del rango (ISO 8601), posterior a `from` y como máximo 7 días después. Por defecto: ahora',
  })
  @IsOptional()
  @IsIsoInstant()
  to?: string;

  @ApiPropertyOptional({
    type: Boolean,
    default: false,
    description:
      'Si es `true`, también devuelve los puntos descartados (con `filtered: true` y su `reason`). Acepta **solo** `true` o `false`, en minúsculas: cualquier otro valor (vacío, `1`, `TRUE`, `yes` o el parámetro repetido) → `400 VALIDATION_ERROR`',
  })
  @Transform(toStrictBoolean)
  @IsOptional()
  @IsBoolean({ message: 'includeFiltered tiene que ser "true" o "false"' })
  includeFiltered?: boolean;
}

/** Respuesta de `GET /pets/{petId}/gps-quality` (§5.1). */
export class GpsQualityDto {
  @ApiProperty({ example: 'clx1a2b3c0000abcd1234efgh' })
  petId!: string;

  @ApiProperty({ example: '0523e8a8-3f4b-4c55-9d1e-2b7a6c0f9e11' })
  deviceId!: string;

  @ApiProperty({
    enum: ACCURACY_LEVELS,
    example: 'HIGH',
    description:
      'Nivel de calidad de la última lectura. `NONE`: sin lecturas o sin fix; `UNKNOWN`: con fix pero sin HDOP',
  })
  accuracy!: AccuracyLevel;

  @ApiProperty({
    type: Number,
    nullable: true,
    example: 3,
    description: 'Precisión estimada en metros (`hdop × 2,5`)',
  })
  accuracyM!: number | null;

  @ApiProperty({ type: Number, nullable: true, example: 1.2 })
  hdop!: number | null;

  @ApiProperty({ enum: GPS_FIXES, example: '3d' })
  fix!: GpsFix;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '2026-11-22T14:00:00.000Z',
    description:
      'Hora del fix de la última lectura (`ts` del DP `location`), **tal como llega**, aunque sea muy anterior a la última conexión del collar: así el frontend puede mostrar que la posición es vieja. `null` si no hay lecturas o si la hora llegó inválida o en 0',
  })
  lastFixAt!: string | null;

  @ApiProperty({
    example: 3,
    description:
      'Lecturas descartadas desde `filteredSince`. Se actualiza como mucho cada 15 s',
  })
  filteredCount!: number;

  @ApiProperty({
    example: '2026-11-22T03:00:00.000Z',
    description: 'Inicio del día en hora argentina (00:00 UTC−3), en UTC',
  })
  filteredSince!: string;
}

export class FilteredByReasonDto {
  @ApiProperty({ example: 1 })
  NO_FIX!: number;

  @ApiProperty({ example: 2 })
  LOW_QUALITY!: number;

  @ApiProperty({ example: 1 })
  JUMP!: number;
}

export class GpsTrackSummaryDto {
  @ApiProperty({
    example: 240,
    description:
      'Lecturas en el rango, incluidas las descartadas y las que llegaron sin posición',
  })
  totalPoints!: number;

  @ApiProperty({ example: 236 })
  validPoints!: number;

  @ApiProperty({ type: FilteredByReasonDto })
  filteredByReason!: FilteredByReasonDto;
}

export class GpsTrackPointDto {
  @ApiProperty({ example: -34.603722 })
  lat!: number;

  @ApiProperty({ example: -58.381592 })
  lon!: number;

  @ApiProperty({ example: '2026-11-22T10:00:00.000Z' })
  ts!: string;

  @ApiProperty({ type: Number, nullable: true, example: 1.2 })
  hdop!: number | null;

  @ApiProperty({ enum: GPS_FIXES, example: '3d' })
  fix!: GpsFix;

  @ApiProperty({ type: Number, nullable: true, example: 3 })
  accuracyM!: number | null;

  @ApiProperty({ enum: ACCURACY_LEVELS, example: 'HIGH' })
  accuracy!: AccuracyLevel;

  @ApiProperty({
    example: false,
    description: 'Con `includeFiltered=false` siempre es `false`',
  })
  filtered!: boolean;

  @ApiPropertyOptional({
    enum: FILTER_REASONS,
    description: 'Motivo del descarte; solo si `filtered` es `true`',
  })
  reason?: FilterReason;
}

/** Respuesta de `GET /pets/{petId}/gps-track` (§5.2). */
export class GpsTrackDto {
  @ApiProperty({ example: 'clx1a2b3c0000abcd1234efgh' })
  petId!: string;

  @ApiProperty({
    example: '2026-11-22T10:00:00.000Z',
    description: 'Inicio del rango consultado (con el default aplicado)',
  })
  from!: string;

  @ApiProperty({ example: '2026-11-22T14:00:00.000Z' })
  to!: string;

  @ApiProperty({
    type: GpsTrackSummaryDto,
    description: 'Cuenta todos los puntos del rango, aunque no se devuelvan',
  })
  summary!: GpsTrackSummaryDto;

  @ApiProperty({
    type: [GpsTrackPointDto],
    description:
      'Puntos del rango ordenados por `ts`. Nunca incluye lecturas sin `lat`/`lon` (sí se cuentan en `summary` como `NO_FIX`)',
  })
  points!: GpsTrackPointDto[];
}
