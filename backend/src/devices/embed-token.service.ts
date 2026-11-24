import { Injectable } from '@nestjs/common';
import { AppProblem } from '../common/errors/app-problem';
import { OvenbirdGateway } from '../ovenbird/ovenbird.gateway';
import { PetsService } from '../pets/pets.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  CreateEmbedTokenDto,
  EMBED_MAX_DEVICES,
  EMBED_TTL_DEFAULT_S,
  EMBED_TTL_MAX_S,
  EMBED_TTL_MIN_S,
  EmbedTokenDto,
} from './embed-token.dto';

export function noLinkedDevices(): AppProblem {
  return new AppProblem(
    409,
    'NO_LINKED_DEVICES',
    'Sin collares vinculados',
    'No hay ningún collar vinculado para mostrar en el mapa',
  );
}

export function deviceNotOwned(): AppProblem {
  return new AppProblem(
    403,
    'DEVICE_NOT_OWNED',
    'Dispositivo no permitido',
    'Uno o más dispositivos no están vinculados a mascotas del usuario',
  );
}

function tooManyDevices(): AppProblem {
  return new AppProblem(
    400,
    'VALIDATION_ERROR',
    'Datos inválidos',
    'Uno o más campos no son válidos',
    [
      {
        field: 'deviceIds',
        message: `deviceIds y el collar de petId suman más de ${EMBED_MAX_DEVICES} dispositivos`,
      },
    ],
  );
}

/** `ttlS` redondeado y limitado a 1..3600; sin valor → 900. */
export function clampTtlS(ttlS?: number | null): number {
  if (ttlS === undefined || ttlS === null) return EMBED_TTL_DEFAULT_S;
  return Math.min(EMBED_TTL_MAX_S, Math.max(EMBED_TTL_MIN_S, Math.round(ttlS)));
}

/** Token de corta duración para el mapa de `@ovenbird/react` (regla 5 del acuerdo). */
@Injectable()
export class EmbedTokenService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pets: PetsService,
    private readonly ovenbird: OvenbirdGateway,
  ) {}

  /**
   * - Sin `deviceIds` (o vacío) ni `petId`: todos los collares vinculados del
   *   usuario (los de sus 50 mascotas más nuevas). Ninguno → `409 NO_LINKED_DEVICES`.
   * - `petId`: el collar de esa mascota. Ajena → `404 PET_NOT_FOUND`; sin collar → `409 NO_LINKED_DEVICES`.
   * - `deviceIds`: todos vinculados a mascotas del usuario; si no → `403 DEVICE_NOT_OWNED`.
   * - `petId` y `deviceIds` juntos: se verifican los dos y el token cubre ambos.
   */
  async create(
    userId: string,
    dto: CreateEmbedTokenDto,
  ): Promise<EmbedTokenDto> {
    const deviceIds = await this.resolveDeviceIds(userId, dto);
    const { token, expiresAt } = await this.ovenbird.createEmbedToken(
      deviceIds,
      clampTtlS(dto.ttlS),
    );
    return { token, expiresAt: expiresAt.toISOString() };
  }

  private async resolveDeviceIds(
    userId: string,
    dto: CreateEmbedTokenDto,
  ): Promise<string[]> {
    const requested = [...new Set(dto.deviceIds ?? [])];
    const petId = dto.petId ?? undefined;

    if (requested.length === 0 && petId === undefined) {
      return this.allLinkedDeviceIds(userId);
    }

    const ids: string[] = [];
    if (petId !== undefined) {
      const pet = await this.pets.findOwnedPetOrThrow(userId, petId);
      if (pet.deviceId === null) throw noLinkedDevices();
      ids.push(pet.deviceId);
    }
    if (requested.length > 0) {
      await this.assertOwnsDevices(userId, requested);
      ids.push(...requested.filter((id) => !ids.includes(id)));
    }
    if (ids.length > EMBED_MAX_DEVICES) throw tooManyDevices();
    return ids;
  }

  private async allLinkedDeviceIds(userId: string): Promise<string[]> {
    const pets = await this.prisma.pet.findMany({
      where: { ownerId: userId, deviceId: { not: null } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: EMBED_MAX_DEVICES,
      select: { deviceId: true },
    });
    const ids = pets.flatMap((p) => (p.deviceId === null ? [] : [p.deviceId]));
    if (ids.length === 0) throw noLinkedDevices();
    return ids;
  }

  /** Todos los `deviceIds` tienen que estar vinculados a mascotas del usuario. */
  private async assertOwnsDevices(
    userId: string,
    deviceIds: string[],
  ): Promise<void> {
    const owned = await this.prisma.pet.count({
      where: { ownerId: userId, deviceId: { in: deviceIds } },
    });
    if (owned !== deviceIds.length) throw deviceNotOwned();
  }
}
