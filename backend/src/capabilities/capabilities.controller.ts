import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiProperty, ApiTags } from '@nestjs/swagger';

export class CapabilitiesDto {
  @ApiProperty({ example: '1' })
  apiVersion!: string;

  @ApiProperty({ example: ['gps-quality'], type: [String] })
  variants!: string[];
}

export const CAPABILITIES: CapabilitiesDto = {
  apiVersion: '1',
  variants: ['gps-quality'],
};

/** Ruta pública (cuando exista el guard JWT global de B2, lleva `@Public()`). */
@ApiTags('capabilities')
@Controller('capabilities')
export class CapabilitiesController {
  @Get()
  @ApiOkResponse({ type: CapabilitiesDto })
  getCapabilities(): CapabilitiesDto {
    return CAPABILITIES;
  }
}
