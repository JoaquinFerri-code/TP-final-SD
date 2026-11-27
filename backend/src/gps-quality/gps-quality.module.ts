import { Module } from '@nestjs/common';
import { OvenbirdModule } from '../ovenbird/ovenbird.module';
import { PetsModule } from '../pets/pets.module';
import { DayLocationCache } from './day-location-cache';
import { GpsQualityController } from './gps-quality.controller';
import { GpsQualityService } from './gps-quality.service';

/** Variante `gps-quality`: `/pets/{petId}/gps-quality` y `/pets/{petId}/gps-track`. */
@Module({
  imports: [PetsModule, OvenbirdModule],
  controllers: [GpsQualityController],
  providers: [GpsQualityService, DayLocationCache],
})
export class GpsQualityModule {}
