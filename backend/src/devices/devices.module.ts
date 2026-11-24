import { Module } from '@nestjs/common';
import { OvenbirdModule } from '../ovenbird/ovenbird.module';
import { PetsModule } from '../pets/pets.module';
import { DevicesController } from './devices.controller';
import { DevicesService } from './devices.service';
import { EmbedTokenController } from './embed-token.controller';
import { EmbedTokenService } from './embed-token.service';

/** Códigos de emparejamiento, lista de collares, vínculo collar ↔ mascota y token del mapa. */
@Module({
  imports: [PetsModule, OvenbirdModule],
  controllers: [DevicesController, EmbedTokenController],
  providers: [DevicesService, EmbedTokenService],
  exports: [DevicesService],
})
export class DevicesModule {}
