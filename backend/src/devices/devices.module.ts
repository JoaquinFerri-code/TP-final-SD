import { Module } from '@nestjs/common';
import { OvenbirdModule } from '../ovenbird/ovenbird.module';
import { PetsModule } from '../pets/pets.module';
import { DevicesController } from './devices.controller';
import { DevicesService } from './devices.service';

/** Códigos de emparejamiento, lista de collares y vínculo collar ↔ mascota. */
@Module({
  imports: [PetsModule, OvenbirdModule],
  controllers: [DevicesController],
  providers: [DevicesService],
  exports: [DevicesService],
})
export class DevicesModule {}
