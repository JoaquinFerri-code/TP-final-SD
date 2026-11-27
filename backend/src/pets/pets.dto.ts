import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { PageMetaDto } from '../common/pagination/pagination';
import { trimOrNull, trimString } from '../common/transforms';

const NAME_MAX = 100;
const SPECIES_MAX = 50;
const BREED_MAX = 100;
const BIRTH_DATE_MAX = 40;
const PHOTO_URL_MAX = 2048;

const SPECIES_DESCRIPTION =
  'Se esperan "dog", "cat" u "other", pero se acepta cualquier texto (el acuerdo pide tolerancia).';

/** Solo valida si el campo vino (aunque sea `null`): en PATCH, `name: null` es un error. */
const IfPresent = () => ValidateIf((_obj, value) => value !== undefined);

/** `POST /pets`. `deviceId` no se recibe acá: se vincula con `PUT /pets/{petId}/device`. */
export class CreatePetDto {
  @ApiProperty({ example: 'Firulais', maxLength: NAME_MAX })
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(NAME_MAX)
  name!: string;

  @ApiProperty({
    example: 'dog',
    description: SPECIES_DESCRIPTION,
    maxLength: SPECIES_MAX,
  })
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(SPECIES_MAX)
  species!: string;

  @ApiPropertyOptional({ example: 'Mestizo', nullable: true, type: String })
  @Transform(trimOrNull)
  @IsOptional()
  @IsString()
  @MaxLength(BREED_MAX)
  breed?: string | null;

  @ApiPropertyOptional({
    example: '2021-05-10',
    description: 'ISO 8601 o YYYY-MM-DD; se guarda tal como llega',
    nullable: true,
    type: String,
  })
  @Transform(trimOrNull)
  @IsOptional()
  @IsString()
  @MaxLength(BIRTH_DATE_MAX)
  birthDate?: string | null;

  @ApiPropertyOptional({
    example: 'https://example.com/firulais.jpg',
    nullable: true,
    type: String,
  })
  @Transform(trimOrNull)
  @IsOptional()
  @IsString()
  @MaxLength(PHOTO_URL_MAX)
  photoUrl?: string | null;
}

/**
 * `PATCH /pets/{petId}`: todos los campos son opcionales.
 * `name` y `species` no se pueden borrar (`null` → 400); los demás sí, con `null` o `""`.
 */
export class UpdatePetDto {
  @ApiPropertyOptional({ example: 'Firulais', maxLength: NAME_MAX })
  @Transform(trimString)
  @IfPresent()
  @IsString()
  @IsNotEmpty()
  @MaxLength(NAME_MAX)
  name?: string;

  @ApiPropertyOptional({
    example: 'dog',
    description: SPECIES_DESCRIPTION,
    maxLength: SPECIES_MAX,
  })
  @Transform(trimString)
  @IfPresent()
  @IsString()
  @IsNotEmpty()
  @MaxLength(SPECIES_MAX)
  species?: string;

  @ApiPropertyOptional({ example: 'Mestizo', nullable: true, type: String })
  @Transform(trimOrNull)
  @IsOptional()
  @IsString()
  @MaxLength(BREED_MAX)
  breed?: string | null;

  @ApiPropertyOptional({ example: '2021-05-10', nullable: true, type: String })
  @Transform(trimOrNull)
  @IsOptional()
  @IsString()
  @MaxLength(BIRTH_DATE_MAX)
  birthDate?: string | null;

  @ApiPropertyOptional({
    example: 'https://example.com/firulais.jpg',
    nullable: true,
    type: String,
  })
  @Transform(trimOrNull)
  @IsOptional()
  @IsString()
  @MaxLength(PHOTO_URL_MAX)
  photoUrl?: string | null;
}

/** Parámetro `{petId}` de la ruta. Cualquier ID que no sea del usuario termina en 404. */
export class PetIdParamDto {
  @ApiProperty({
    description: 'ID de la mascota',
    example: 'clx1a2b3c0000abcd1234efgh',
  })
  @IsString()
  @IsNotEmpty()
  petId!: string;
}

/** Modelo `Pet` del acuerdo común (§6). */
export class PetDto {
  @ApiProperty({ example: 'clx1a2b3c0000abcd1234efgh' })
  id!: string;

  @ApiProperty({ example: 'Firulais' })
  name!: string;

  @ApiProperty({ example: 'dog', description: SPECIES_DESCRIPTION })
  species!: string;

  @ApiProperty({ example: 'Mestizo', nullable: true, type: String })
  breed!: string | null;

  @ApiProperty({ example: '2021-05-10', nullable: true, type: String })
  birthDate!: string | null;

  @ApiProperty({
    example: 'https://example.com/firulais.jpg',
    nullable: true,
    type: String,
  })
  photoUrl!: string | null;

  @ApiProperty({
    example: null,
    nullable: true,
    type: String,
    description: 'ID del dispositivo en Ovenbird, o null si no tiene collar',
  })
  deviceId!: string | null;

  @ApiProperty({ example: '2026-11-23T18:55:39.606Z' })
  createdAt!: string;

  @ApiProperty({ example: '2026-11-23T18:55:39.606Z' })
  updatedAt!: string;
}

/** Respuesta de `GET /pets`. */
export class PetPageDto {
  @ApiProperty({ type: [PetDto] })
  data!: PetDto[];

  @ApiProperty({ type: PageMetaDto })
  meta!: PageMetaDto;
}
