import { Body, Controller, Get, Param, Put } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CurrentUser } from '../auth/current-user.decorator';
import { PetIdParamDto } from '../pets/pets.dto';
import { VARIANT } from './gps-quality.controller';
import { GpsSettingsDto, UpdateGpsSettingsDto } from './gps-settings.dto';
import { GpsSettingsService } from './gps-settings.service';

/** Diferencia con docs/API_Calidad_GPS.md §5.3, explicada en las dos rutas. */
const APPLIES_TO_ALL =
  '**Se aplica a todo el recorrido**, también al ya pasado: con la opción A el backend no guarda ninguna clasificación y vuelve a clasificar el historial de Ovenbird en cada consulta, así que `/gps-track` (de cualquier rango) y `filteredCount` de `/gps-quality` usan los umbrales nuevos desde la consulta siguiente. ' +
  'Esto difiere del documento de la variante (§5.3: "se aplica a las lecturas nuevas; las ya clasificadas no se recalculan").';

@ApiTags('gps-quality')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'UNAUTHORIZED' })
@ApiNotFoundResponse({
  description: 'PET_NOT_FOUND: la mascota no existe o es de otro usuario',
})
@Controller('pets/:petId/gps-settings')
export class GpsSettingsController {
  constructor(private readonly settings: GpsSettingsService) {}

  @Get()
  @VARIANT
  @ApiOperation({
    summary: 'Umbrales del filtro de calidad de la mascota',
    description: `Sin umbrales propios devuelve los del servidor (\`GPS_MAX_HDOP\` y \`GPS_MAX_SPEED_KMH\`) con \`updatedAt: null\`. No hace falta que la mascota tenga collar.\n\n${APPLIES_TO_ALL}`,
  })
  @ApiOkResponse({ type: GpsSettingsDto })
  get(
    @CurrentUser() userId: string,
    @Param() { petId }: PetIdParamDto,
  ): Promise<GpsSettingsDto> {
    return this.settings.get(userId, petId);
  }

  @Put()
  @VARIANT
  @ApiOperation({
    summary: 'Cambiar los umbrales del filtro de calidad',
    description: `\`maxHdop\` 1–20 y \`maxSpeedKmh\` 5–150, como número JSON. El campo que no viene queda como estaba (la primera vez, con el valor del servidor). Sin campos no cambia nada.\n\n${APPLIES_TO_ALL}`,
  })
  @ApiOkResponse({ type: GpsSettingsDto })
  @ApiBadRequestResponse({
    description:
      'VALIDATION_ERROR: un umbral fuera de rango, `null` o que no es un número (con `errors[]`)',
  })
  update(
    @CurrentUser() userId: string,
    @Param() { petId }: PetIdParamDto,
    @Body() dto: UpdateGpsSettingsDto,
  ): Promise<GpsSettingsDto> {
    return this.settings.update(userId, petId, dto);
  }
}
