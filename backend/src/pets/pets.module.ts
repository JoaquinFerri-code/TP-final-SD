import { Module } from '@nestjs/common';
import { PetsController } from './pets.controller';
import { PetsService } from './pets.service';

/** Exporta `PetsService` para que B5, B6 y B8 usen `findOwnedPetOrThrow`. */
@Module({
  controllers: [PetsController],
  providers: [PetsService],
  exports: [PetsService],
})
export class PetsModule {}
