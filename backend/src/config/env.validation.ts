import { plainToInstance, Type } from 'class-transformer';
import {
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsPositive,
  IsString,
  IsUrl,
  Max,
  Min,
  validateSync,
} from 'class-validator';
import { DEFAULT_GPS_SETTINGS } from '../gps-quality/classifier';

/**
 * Variables de entorno del backend. Si falta una obligatoria o tiene un valor
 * inválido, la aplicación no arranca (ver `validateEnv`).
 * Las que tienen valor por defecto son las que figuran con valor en `.env.example`.
 */
export class EnvironmentVariables {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(65535)
  PORT: number = 3001;

  @IsString()
  @IsNotEmpty()
  DATABASE_URL!: string;

  @IsString()
  @IsNotEmpty()
  JWT_SECRET!: string;

  @Type(() => Number)
  @IsInt()
  @IsPositive()
  JWT_EXPIRES_IN_S: number = 3600;

  @IsUrl({ require_tld: false })
  OVENBIRD_URL: string = 'https://iotplatform.ovenbirdconsulting.com.ar';

  @IsString()
  @IsNotEmpty()
  OVENBIRD_CLIENT_ID!: string;

  @IsString()
  @IsNotEmpty()
  OVENBIRD_CLIENT_SECRET!: string;

  @Type(() => Number)
  @IsNumber()
  @IsPositive()
  GPS_MAX_HDOP: number = DEFAULT_GPS_SETTINGS.maxHdop;

  @Type(() => Number)
  @IsNumber()
  @IsPositive()
  GPS_MAX_SPEED_KMH: number = DEFAULT_GPS_SETTINGS.maxSpeedKmh;
}

/** Función `validate` de `ConfigModule.forRoot`. Lanza un error legible si algo falta. */
export function validateEnv(
  config: Record<string, unknown>,
): EnvironmentVariables {
  // Una variable vacía (`JWT_SECRET=`) cuenta como faltante, no como string vacío.
  const present = Object.fromEntries(
    Object.entries(config).filter(([, value]) => value !== ''),
  );
  const env = plainToInstance(EnvironmentVariables, present);
  const errors = validateSync(env, { skipMissingProperties: false });

  if (errors.length > 0) {
    const lines = errors.map((error) => {
      const missing =
        config[error.property] === undefined || config[error.property] === '';
      return missing
        ? `  - ${error.property}: falta (ver backend/.env.example)`
        : `  - ${error.property}: valor inválido`;
    });
    throw new Error(
      `Configuración inválida en backend/.env:\n${lines.join('\n')}`,
    );
  }
  return env;
}
