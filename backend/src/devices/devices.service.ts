import { Injectable } from '@nestjs/common';
import { AppProblem } from '../common/errors/app-problem';
import {
  paginate,
  Paginated,
  PaginationQueryDto,
  toSkipTake,
} from '../common/pagination/pagination';
import { isUniqueViolation } from '../common/prisma-errors';
import { deviceNotFound } from '../ovenbird/ovenbird.errors';
import { OvenbirdDevice, OvenbirdGateway } from '../ovenbird/ovenbird.gateway';
import { PetDto } from '../pets/pets.dto';
import { PetsService, toPetDto } from '../pets/pets.service';
import { PrismaService } from '../prisma/prisma.service';
import { DeviceDto, PairingCodeDto } from './devices.dto';

/** Vigencia de un código de emparejamiento en Ovenbird: 10 minutos, de un solo uso. */
export const PAIRING_CODE_VALIDITY_MS = 10 * 60 * 1000;

export function deviceAlreadyLinked(): AppProblem {
  return new AppProblem(
    409,
    'DEVICE_ALREADY_LINKED',
    'Dispositivo ya vinculado',
    'El dispositivo ya está vinculado a otra mascota',
  );
}

export function petAlreadyHasDevice(): AppProblem {
  return new AppProblem(
    409,
    'PET_ALREADY_HAS_DEVICE',
    'La mascota ya tiene collar',
    'La mascota ya tiene otro dispositivo vinculado; desvinculalo primero',
  );
}

export function deviceNotLinked(): AppProblem {
  return new AppProblem(
    404,
    'DEVICE_NOT_LINKED',
    'Sin dispositivo vinculado',
    'La mascota no tiene ningún dispositivo vinculado',
  );
}

@Injectable()
export class DevicesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pets: PetsService,
    private readonly ovenbird: OvenbirdGateway,
  ) {}

  /** Pide un código a Ovenbird y lo guarda a nombre del usuario (lo usa `list`). */
  async createPairingCode(
    userId: string,
    label?: string | null,
  ): Promise<PairingCodeDto> {
    const { code, expiresAt } = await this.ovenbird.createPairingCode(
      label ?? undefined,
    );
    await this.prisma.pairingCode.create({
      data: { userId, code, expiresAt },
    });
    return { code, expiresAt: expiresAt.toISOString() };
  }

  /**
   * Regla 3 del acuerdo: de `ob.devices.list()` devuelve solo
   * 1. los dispositivos vinculados a mascotas del usuario, y
   * 2. los **sin vincular** cuyo `createdAt` cae dentro de la vigencia (10 min)
   *    de algún código generado por el usuario.
   * Los vinculados a mascotas de otros usuarios nunca aparecen.
   */
  async list(
    userId: string,
    query: PaginationQueryDto,
  ): Promise<Paginated<DeviceDto>> {
    const devices = await this.ovenbird.listAllDevices();

    const linkedPets =
      devices.length === 0
        ? []
        : await this.prisma.pet.findMany({
            where: { deviceId: { in: devices.map((d) => d.deviceId) } },
            select: { id: true, ownerId: true, deviceId: true },
          });
    const petByDevice = new Map(linkedPets.map((p) => [p.deviceId, p]));

    const unlinked = devices.filter((d) => !petByDevice.has(d.deviceId));
    const pairedByUser = await this.pairedByUser(userId, unlinked);

    const visible = devices
      .flatMap((device): DeviceDto[] => {
        const pet = petByDevice.get(device.deviceId);
        if (pet) {
          return pet.ownerId === userId ? [toDeviceDto(device, pet.id)] : [];
        }
        return pairedByUser(device) ? [toDeviceDto(device, null)] : [];
      })
      .sort(byNewestDevice(devices));

    const { skip, take } = toSkipTake(query);
    return paginate(visible.slice(skip, skip + take), visible.length, query);
  }

  /**
   * Regla 4 del acuerdo. Mismo `deviceId` que ya tiene → `200` sin cambios.
   * Otro collar en la mascota → `409 PET_ALREADY_HAS_DEVICE`.
   * Collar en otra mascota (de cualquier usuario) → `409 DEVICE_ALREADY_LINKED`.
   * Collar libre que no existe en Ovenbird **o** que el usuario no puede ver según
   * la regla 3 (no apareció durante un código suyo) → `404 DEVICE_NOT_FOUND`.
   * Excepción para pruebas: los dispositivos con `metadata.virtual = true`.
   */
  async link(userId: string, petId: string, deviceId: string): Promise<PetDto> {
    const pet = await this.pets.findOwnedPetOrThrow(userId, petId);
    if (pet.deviceId === deviceId) return toPetDto(pet);
    if (pet.deviceId !== null) throw petAlreadyHasDevice();

    const other = await this.prisma.pet.findFirst({ where: { deviceId } });
    if (other) throw deviceAlreadyLinked();

    // No existe en Ovenbird → el gateway lanza 404 DEVICE_NOT_FOUND.
    const device = await this.ovenbird.getDevice(deviceId);
    if (!isVirtual(device)) {
      const pairedByUser = await this.pairedByUser(userId, [device]);
      if (!pairedByUser(device)) throw deviceNotFound();
    }

    const linked = await this.saveLink(userId, petId, deviceId);
    if (!linked) {
      // Otro pedido cambió la mascota entre la lectura y la escritura: se reevalúa.
      const current = await this.pets.findOwnedPetOrThrow(userId, petId);
      if (current.deviceId !== deviceId) throw petAlreadyHasDevice();
    }
    return toPetDto(await this.pets.findOwnedPetOrThrow(userId, petId));
  }

  /** Desvincula el collar de la mascota. Sin collar → `404 DEVICE_NOT_LINKED`. */
  async unlink(userId: string, petId: string): Promise<void> {
    const pet = await this.pets.findOwnedPetOrThrow(userId, petId);
    if (pet.deviceId === null) throw deviceNotLinked();
    await this.prisma.pet.updateMany({
      where: { id: petId, ownerId: userId },
      data: { deviceId: null },
    });
  }

  /**
   * Escribe el vínculo solo si la mascota sigue sin collar. Devuelve `false` si no
   * escribió nada. Si dos pedidos vinculan el mismo collar a la vez, el índice
   * único de `deviceId` frena al segundo → `409 DEVICE_ALREADY_LINKED`.
   */
  private async saveLink(
    userId: string,
    petId: string,
    deviceId: string,
  ): Promise<boolean> {
    try {
      const { count } = await this.prisma.pet.updateMany({
        where: { id: petId, ownerId: userId, deviceId: null },
        data: { deviceId },
      });
      return count > 0;
    } catch (error) {
      if (isUniqueViolation(error)) throw deviceAlreadyLinked();
      throw error;
    }
  }

  /**
   * Devuelve un predicado: ¿el dispositivo apareció durante la vigencia de algún
   * código del usuario? La ventana es `[expiresAt - 10 min, expiresAt]`, las dos
   * puntas con el reloj de Ovenbird (el mismo que el `createdAt` del dispositivo).
   */
  private async pairedByUser(
    userId: string,
    unlinked: OvenbirdDevice[],
  ): Promise<(device: OvenbirdDevice) => boolean> {
    if (unlinked.length === 0) return () => false;

    const times = unlinked.map((d) => d.createdAt.getTime());
    const codes = await this.prisma.pairingCode.findMany({
      where: {
        userId,
        expiresAt: {
          gte: new Date(Math.min(...times)),
          lte: new Date(Math.max(...times) + PAIRING_CODE_VALIDITY_MS),
        },
      },
      select: { expiresAt: true },
    });
    const windowEnds = codes.map((c) => c.expiresAt.getTime());

    return (device) => {
      const createdAt = device.createdAt.getTime();
      return windowEnds.some(
        (end) =>
          createdAt <= end && createdAt >= end - PAIRING_CODE_VALIDITY_MS,
      );
    };
  }
}

/** Convierte un dispositivo de Ovenbird al modelo `Device` del acuerdo. */
export function toDeviceDto(
  device: OvenbirdDevice,
  petId: string | null,
): DeviceDto {
  return {
    deviceId: device.deviceId,
    name: device.name,
    productId: device.productId,
    online: device.online,
    lastSeenAt: device.lastSeenAt ? device.lastSeenAt.toISOString() : null,
    petId,
  };
}

/** Dispositivo virtual de Ovenbird (`metadata.virtual = true`): se puede vincular sin código. */
function isVirtual(device: OvenbirdDevice): boolean {
  return device.metadata?.virtual === true;
}

/** Más nuevos primero (por `createdAt` en Ovenbird); `deviceId` desempata. */
function byNewestDevice(devices: OvenbirdDevice[]) {
  const createdAt = new Map(
    devices.map((d) => [d.deviceId, d.createdAt.getTime()]),
  );
  return (a: DeviceDto, b: DeviceDto) =>
    (createdAt.get(b.deviceId) ?? 0) - (createdAt.get(a.deviceId) ?? 0) ||
    a.deviceId.localeCompare(b.deviceId);
}
