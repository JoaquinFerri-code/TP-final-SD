import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OvenbirdModule as OvenbirdSdkModule } from '@ovenbird/node/nest';
import { OvenbirdGateway } from './ovenbird.gateway';

/**
 * Integración con Ovenbird. Configura el SDK con las variables de entorno y
 * exporta solo `OvenbirdGateway`: el resto del backend no usa el SDK directamente.
 */
@Module({
  imports: [
    OvenbirdSdkModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        baseUrl: config.getOrThrow<string>('OVENBIRD_URL'),
        clientId: config.getOrThrow<string>('OVENBIRD_CLIENT_ID'),
        clientSecret: config.getOrThrow<string>('OVENBIRD_CLIENT_SECRET'),
      }),
    }),
  ],
  providers: [OvenbirdGateway],
  exports: [OvenbirdGateway],
})
export class OvenbirdModule {}
