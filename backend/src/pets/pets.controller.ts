import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CurrentUser } from '../auth/current-user.decorator';
import { Paginated, PaginationQueryDto } from '../common/pagination/pagination';
import {
  CreatePetDto,
  PetDto,
  PetIdParamDto,
  PetPageDto,
  UpdatePetDto,
} from './pets.dto';
import { PetsService } from './pets.service';

@ApiTags('pets')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'UNAUTHORIZED' })
@Controller('pets')
export class PetsController {
  constructor(private readonly pets: PetsService) {}

  @Get()
  @ApiOkResponse({ type: PetPageDto })
  @ApiBadRequestResponse({ description: 'VALIDATION_ERROR' })
  list(
    @CurrentUser() userId: string,
    @Query() query: PaginationQueryDto,
  ): Promise<Paginated<PetDto>> {
    return this.pets.list(userId, query);
  }

  @Post()
  @ApiCreatedResponse({ type: PetDto })
  @ApiBadRequestResponse({ description: 'VALIDATION_ERROR' })
  create(
    @CurrentUser() userId: string,
    @Body() dto: CreatePetDto,
  ): Promise<PetDto> {
    return this.pets.create(userId, dto);
  }

  @Get(':petId')
  @ApiOkResponse({ type: PetDto })
  @ApiNotFoundResponse({ description: 'PET_NOT_FOUND' })
  get(
    @CurrentUser() userId: string,
    @Param() { petId }: PetIdParamDto,
  ): Promise<PetDto> {
    return this.pets.get(userId, petId);
  }

  @Patch(':petId')
  @ApiOkResponse({ type: PetDto })
  @ApiBadRequestResponse({ description: 'VALIDATION_ERROR' })
  @ApiNotFoundResponse({ description: 'PET_NOT_FOUND' })
  update(
    @CurrentUser() userId: string,
    @Param() { petId }: PetIdParamDto,
    @Body() dto: UpdatePetDto,
  ): Promise<PetDto> {
    return this.pets.update(userId, petId, dto);
  }

  @Delete(':petId')
  @HttpCode(204)
  @ApiNoContentResponse({
    description: 'Mascota borrada (y su collar desvinculado)',
  })
  @ApiNotFoundResponse({ description: 'PET_NOT_FOUND' })
  remove(
    @CurrentUser() userId: string,
    @Param() { petId }: PetIdParamDto,
  ): Promise<void> {
    return this.pets.remove(userId, petId);
  }
}
