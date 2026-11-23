import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { CapabilitiesModule } from './capabilities/capabilities.module';
import { validateEnv } from './config/env.validation';
import { PrismaModule } from './prisma/prisma.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    PrismaModule,
    CapabilitiesModule,
  ],
})
export class AppModule {}
