import { Controller, Get, Param, Query } from '@nestjs/common';
import {
  ApiBadGatewayResponse,
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiExtension,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CurrentUser } from '../auth/current-user.decorator';
import { PetIdParamDto } from '../pets/pets.dto';
import {
  GpsQualityDto,
  GpsTrackDto,
  GpsTrackQueryDto,
} from './gps-quality.dto';
import { GpsQualityService } from './gps-quality.service';

/** Extensión que marca las rutas de nuestra variante en Swagger (acuerdo común, Parte III). */
export const VARIANT = ApiExtension('x-variant', 'gps-quality');

@ApiTags('gps-quality')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'UNAUTHORIZED' })
@ApiNotFoundResponse({ description: 'PET_NOT_FOUND · DEVICE_NOT_FOUND' })
@ApiConflictResponse({ description: 'PET_HAS_NO_DEVICE' })
@ApiTooManyRequestsResponse({ description: 'RATE_LIMITED' })
@ApiBadGatewayResponse({ description: 'OVENBIRD_UNAVAILABLE' })
@Controller('pets/:petId')
export class GpsQualityController {
  constructor(private readonly gpsQuality: GpsQualityService) {}

  @Get('gps-quality')
  @VARIANT
  @ApiOperation({
    summary: 'Calidad de la última lectura del GPS y descartados del día',
  })
  @ApiOkResponse({ type: GpsQualityDto })
  quality(
    @CurrentUser() userId: string,
    @Param() { petId }: PetIdParamDto,
  ): Promise<GpsQualityDto> {
    return this.gpsQuality.quality(userId, petId);
  }

  @Get('gps-track')
  @VARIANT
  @ApiOperation({
    summary: 'Recorrido filtrado en un rango (máximo 7 días)',
    description:
      'Rangos largos tardan: el historial de Ovenbird no tiene cursor y devuelve hasta 200 puntos por pedido.',
  })
  @ApiOkResponse({ type: GpsTrackDto })
  @ApiBadRequestResponse({
    description:
      'VALIDATION_ERROR: `from`/`to` inválidos, `to <= from`, rango de más de 7 días o `includeFiltered` distinto de `true`/`false`',
  })
  track(
    @CurrentUser() userId: string,
    @Param() { petId }: PetIdParamDto,
    @Query() query: GpsTrackQueryDto,
  ): Promise<GpsTrackDto> {
    return this.gpsQuality.track(userId, petId, query);
  }
}
