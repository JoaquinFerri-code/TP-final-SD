import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import {
  ApiBadGatewayResponse,
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CurrentUser } from '../auth/current-user.decorator';
import { Paginated, PaginationQueryDto } from '../common/pagination/pagination';
import { PetDto, PetIdParamDto } from '../pets/pets.dto';
import {
  CreatePairingCodeDto,
  DeviceDto,
  DevicePageDto,
  LinkDeviceDto,
  PairingCodeDto,
} from './devices.dto';
import { DevicesService } from './devices.service';

@ApiTags('devices')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'UNAUTHORIZED' })
@Controller()
export class DevicesController {
  constructor(private readonly devices: DevicesService) {}

  @Post('pairing-codes')
  @ApiCreatedResponse({ type: PairingCodeDto })
  @ApiBadRequestResponse({ description: 'VALIDATION_ERROR' })
  @ApiTooManyRequestsResponse({ description: 'RATE_LIMITED' })
  @ApiBadGatewayResponse({ description: 'OVENBIRD_UNAVAILABLE' })
  createPairingCode(
    @CurrentUser() userId: string,
    @Body() dto: CreatePairingCodeDto,
  ): Promise<PairingCodeDto> {
    return this.devices.createPairingCode(userId, dto.label);
  }

  @Get('devices')
  @ApiOkResponse({
    type: DevicePageDto,
    description:
      'Collares vinculados a mascotas del usuario + collares libres que aparecieron durante la vigencia de un código suyo',
  })
  @ApiBadRequestResponse({ description: 'VALIDATION_ERROR' })
  @ApiTooManyRequestsResponse({ description: 'RATE_LIMITED' })
  @ApiBadGatewayResponse({ description: 'OVENBIRD_UNAVAILABLE' })
  list(
    @CurrentUser() userId: string,
    @Query() query: PaginationQueryDto,
  ): Promise<Paginated<DeviceDto>> {
    return this.devices.list(userId, query);
  }

  @Put('pets/:petId/device')
  @ApiOkResponse({ type: PetDto })
  @ApiBadRequestResponse({ description: 'VALIDATION_ERROR' })
  @ApiNotFoundResponse({ description: 'PET_NOT_FOUND · DEVICE_NOT_FOUND' })
  @ApiConflictResponse({
    description: 'DEVICE_ALREADY_LINKED · PET_ALREADY_HAS_DEVICE',
  })
  @ApiBadGatewayResponse({ description: 'OVENBIRD_UNAVAILABLE' })
  link(
    @CurrentUser() userId: string,
    @Param() { petId }: PetIdParamDto,
    @Body() dto: LinkDeviceDto,
  ): Promise<PetDto> {
    return this.devices.link(userId, petId, dto.deviceId);
  }

  @Delete('pets/:petId/device')
  @HttpCode(204)
  @ApiNoContentResponse({ description: 'Collar desvinculado' })
  @ApiNotFoundResponse({ description: 'PET_NOT_FOUND · DEVICE_NOT_LINKED' })
  unlink(
    @CurrentUser() userId: string,
    @Param() { petId }: PetIdParamDto,
  ): Promise<void> {
    return this.devices.unlink(userId, petId);
  }
}
