import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AuthModule } from './auth/auth.module';
import { CapabilitiesModule } from './capabilities/capabilities.module';
import { validateEnv } from './config/env.validation';
import { DevicesModule } from './devices/devices.module';
import { GpsQualityModule } from './gps-quality/gps-quality.module';
import { OvenbirdModule } from './ovenbird/ovenbird.module';
import { PetsModule } from './pets/pets.module';
import { PrismaModule } from './prisma/prisma.module';
import { UsersModule } from './users/users.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    PrismaModule,
    UsersModule,
    AuthModule,
    PetsModule,
    OvenbirdModule,
    DevicesModule,
    GpsQualityModule,
    CapabilitiesModule,
  ],
})
export class AppModule {}
