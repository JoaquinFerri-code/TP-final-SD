import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { trimString } from '../common/transforms';
import { normalizeEmail } from '../users/user.dto';

const toNormalizedEmail = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? normalizeEmail(value) : value;

export class RegisterDto {
  @ApiProperty({ example: 'ana@example.com' })
  @Transform(toNormalizedEmail)
  @IsEmail()
  @MaxLength(254)
  email!: string;

  /** bcrypt solo usa los primeros 72 bytes, por eso el máximo. */
  @ApiProperty({ example: 'unaClaveSegura', minLength: 8, maxLength: 72 })
  @IsString()
  @MinLength(8)
  @MaxLength(72)
  password!: string;

  @ApiProperty({ example: 'Ana Pérez' })
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name!: string;

  @ApiPropertyOptional({
    example: '+54 223 555-1234',
    nullable: true,
    type: String,
  })
  @Transform(trimString)
  @IsOptional()
  @IsString()
  @MaxLength(30)
  phone?: string | null;
}

export class LoginDto {
  @ApiProperty({ example: 'ana@example.com' })
  @Transform(toNormalizedEmail)
  @IsEmail()
  email!: string;

  @ApiProperty({ example: 'unaClaveSegura' })
  @IsString()
  @IsNotEmpty()
  password!: string;
}

/** Modelo `AuthToken` del acuerdo común (§6). */
export class AuthTokenDto {
  @ApiProperty({ example: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...' })
  accessToken!: string;

  @ApiProperty({ example: 'Bearer', enum: ['Bearer'] })
  tokenType!: 'Bearer';

  @ApiProperty({
    example: 3600,
    description: 'Segundos hasta que vence el token',
  })
  expiresIn!: number;
}
