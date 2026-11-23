import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiProperty, ApiTags } from '@nestjs/swagger';
import { Public } from '../auth/public.decorator';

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

/** Ruta pública: el frontend la consulta para saber qué variantes hay. */
@Public()
@ApiTags('capabilities')
@Controller('capabilities')
export class CapabilitiesController {
  @Get()
  @ApiOkResponse({ type: CapabilitiesDto })
  getCapabilities(): CapabilitiesDto {
    return CAPABILITIES;
  }
}
