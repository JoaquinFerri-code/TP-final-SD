import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { GpsSettings as GpsSettingsRow } from '@prisma/client';
import { PetsService } from '../pets/pets.service';
import { PrismaService } from '../prisma/prisma.service';
import { GpsSettings, gpsSettingsFromEnv } from './classifier';
import { GpsSettingsDto, UpdateGpsSettingsDto } from './gps-settings.dto';

/**
 * Umbrales del filtro por mascota (paso B9, docs/API_Calidad_GPS.md §5.3).
 * Sin fila en `GpsSettings`, valen los del `.env` (`GPS_MAX_HDOP`, `GPS_MAX_SPEED_KMH`).
 *
 * Con la opción A no se guarda ninguna clasificación: `/gps-quality` y `/gps-track`
 * clasifican en cada consulta con los umbrales vigentes, así que un cambio se aplica
 * a **todo** el recorrido, también al ya pasado (el documento dice que solo a las
 * lecturas nuevas; ver "Decisiones tomadas" de B9).
 */
@Injectable()
export class GpsSettingsService {
  /** Umbrales del `.env`, leídos una vez al arrancar. */
  readonly defaults: Readonly<GpsSettings>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly pets: PetsService,
    config: ConfigService,
  ) {
    this.defaults = Object.freeze(gpsSettingsFromEnv((key) => config.get(key)));
  }

  /** Umbrales con los que se clasifica una mascota (sin verificar el dueño: lo hace quien llama). */
  async forPet(petId: string): Promise<GpsSettings> {
    const row = await this.prisma.gpsSettings.findUnique({ where: { petId } });
    return row
      ? { maxHdop: row.maxHdop, maxSpeedKmh: row.maxSpeedKmh }
      : { ...this.defaults };
  }

  /** `GET /pets/{petId}/gps-settings`. Mascota ajena o inexistente → `404 PET_NOT_FOUND`. */
  async get(userId: string, petId: string): Promise<GpsSettingsDto> {
    await this.pets.findOwnedPetOrThrow(userId, petId);
    return this.toDto(
      await this.prisma.gpsSettings.findUnique({ where: { petId } }),
    );
  }

  /**
   * `PUT /pets/{petId}/gps-settings`. Cambia solo los campos que vinieron. La primera
   * vez crea la fila y el campo que no vino toma el valor actual del `.env`. Sin
   * ningún campo no escribe nada y devuelve lo vigente.
   */
  async update(
    userId: string,
    petId: string,
    dto: UpdateGpsSettingsDto,
  ): Promise<GpsSettingsDto> {
    await this.pets.findOwnedPetOrThrow(userId, petId);
    const changes: Partial<GpsSettings> = {};
    if (dto.maxHdop !== undefined) changes.maxHdop = dto.maxHdop;
    if (dto.maxSpeedKmh !== undefined) changes.maxSpeedKmh = dto.maxSpeedKmh;
    if (Object.keys(changes).length === 0) {
      return this.toDto(
        await this.prisma.gpsSettings.findUnique({ where: { petId } }),
      );
    }
    const row = await this.prisma.gpsSettings.upsert({
      where: { petId },
      create: { petId, ...this.defaults, ...changes },
      update: changes,
    });
    return this.toDto(row);
  }

  private toDto(row: GpsSettingsRow | null): GpsSettingsDto {
    if (!row) return { ...this.defaults, updatedAt: null };
    return {
      maxHdop: row.maxHdop,
      maxSpeedKmh: row.maxSpeedKmh,
      updatedAt: row.updatedAt.toISOString(),
    };
  }
}
