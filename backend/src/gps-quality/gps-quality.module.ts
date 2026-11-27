import { Module } from '@nestjs/common';
import { OvenbirdModule } from '../ovenbird/ovenbird.module';
import { PetsModule } from '../pets/pets.module';
import { DayLocationCache } from './day-location-cache';
import { GpsQualityController } from './gps-quality.controller';
import { GpsQualityService } from './gps-quality.service';
import { GpsSettingsController } from './gps-settings.controller';
import { GpsSettingsService } from './gps-settings.service';

/**
 * Variante `gps-quality`: `/pets/{petId}/gps-quality`, `/pets/{petId}/gps-track` y
 * `/pets/{petId}/gps-settings` (B9).
 */
@Module({
  imports: [PetsModule, OvenbirdModule],
  controllers: [GpsQualityController, GpsSettingsController],
  providers: [GpsQualityService, DayLocationCache, GpsSettingsService],
})
export class GpsQualityModule {}
