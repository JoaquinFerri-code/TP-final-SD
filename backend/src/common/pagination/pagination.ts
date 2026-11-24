import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, Max, Min } from 'class-validator';

export const DEFAULT_PAGE = 1;
export const DEFAULT_LIMIT = 20;
export const MAX_LIMIT = 100;

/** Query `?page=1&limit=20` del acuerdo común. Usar con `@Query() query: PaginationQueryDto`. */
export class PaginationQueryDto {
  @ApiPropertyOptional({ minimum: 1, default: DEFAULT_PAGE })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = DEFAULT_PAGE;

  @ApiPropertyOptional({
    minimum: 1,
    maximum: MAX_LIMIT,
    default: DEFAULT_LIMIT,
  })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_LIMIT)
  limit: number = DEFAULT_LIMIT;
}

export interface PageMeta {
  page: number;
  limit: number;
  total: number;
}

/** `meta` de las respuestas paginadas, para Swagger. */
export class PageMetaDto implements PageMeta {
  @ApiProperty({ example: 1 })
  page!: number;

  @ApiProperty({ example: 20 })
  limit!: number;

  @ApiProperty({
    example: 1,
    description: 'Total de elementos (no de páginas)',
  })
  total!: number;
}

export interface Paginated<T> {
  data: T[];
  meta: PageMeta;
}

/** `{ skip, take }` para pasarle a Prisma (`findMany`). */
export function toSkipTake({ page, limit }: PaginationQueryDto): {
  skip: number;
  take: number;
} {
  return { skip: (page - 1) * limit, take: limit };
}

/** Arma la respuesta `{ data, meta: { page, limit, total } }`. */
export function paginate<T>(
  data: T[],
  total: number,
  { page, limit }: PaginationQueryDto,
): Paginated<T> {
  return { data, meta: { page, limit, total } };
}
