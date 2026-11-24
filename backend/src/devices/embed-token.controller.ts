import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import {
  ApiBadGatewayResponse,
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CurrentUser } from '../auth/current-user.decorator';
import { CreateEmbedTokenDto, EmbedTokenDto } from './embed-token.dto';
import { EmbedTokenService } from './embed-token.service';

@ApiTags('map')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'UNAUTHORIZED' })
@Controller('embed-token')
export class EmbedTokenController {
  constructor(private readonly embedTokens: EmbedTokenService) {}

  @Post()
  @HttpCode(200)
  @ApiOkResponse({
    type: EmbedTokenDto,
    description:
      'Token de corta duración para `<DeviceMap />` de `@ovenbird/react`',
  })
  @ApiBadRequestResponse({ description: 'VALIDATION_ERROR' })
  @ApiForbiddenResponse({ description: 'DEVICE_NOT_OWNED' })
  @ApiNotFoundResponse({ description: 'PET_NOT_FOUND' })
  @ApiConflictResponse({ description: 'NO_LINKED_DEVICES' })
  @ApiTooManyRequestsResponse({ description: 'RATE_LIMITED' })
  @ApiBadGatewayResponse({ description: 'OVENBIRD_UNAVAILABLE' })
  create(
    @CurrentUser() userId: string,
    @Body() dto: CreateEmbedTokenDto,
  ): Promise<EmbedTokenDto> {
    return this.embedTokens.create(userId, dto);
  }
}
