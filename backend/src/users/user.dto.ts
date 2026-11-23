import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

/** Modelo `User` del acuerdo común (§6). Nunca incluye `passwordHash`. */
export class UserDto {
  @ApiProperty({ example: 'clx1a2b3c0000abcd1234efgh' })
  id!: string;

  @ApiProperty({ example: 'ana@example.com' })
  email!: string;

  @ApiProperty({ example: 'Ana Pérez' })
  name!: string;

  @ApiPropertyOptional({
    example: '+54 223 555-1234',
    nullable: true,
    type: String,
  })
  phone!: string | null;
}

/** Email en minúsculas y sin espacios alrededor. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}
