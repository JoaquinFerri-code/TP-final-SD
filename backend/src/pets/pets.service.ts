import { Injectable } from '@nestjs/common';
import { Pet } from '@prisma/client';
import { AppProblem } from '../common/errors/app-problem';
import {
  paginate,
  Paginated,
  PaginationQueryDto,
  toSkipTake,
} from '../common/pagination/pagination';
import { PrismaService } from '../prisma/prisma.service';
import { CreatePetDto, PetDto, UpdatePetDto } from './pets.dto';

/** Mascota inexistente **o** de otro usuario: siempre 404, nunca 403 (regla 1 del acuerdo). */
export function petNotFound(): AppProblem {
  return new AppProblem(
    404,
    'PET_NOT_FOUND',
    'Mascota no encontrada',
    'No existe una mascota con ese ID para este usuario',
  );
}

/** Más nuevas primero; `id` desempata para que la paginación sea estable. */
const LIST_ORDER = [{ createdAt: 'desc' as const }, { id: 'desc' as const }];

@Injectable()
export class PetsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(
    userId: string,
    query: PaginationQueryDto,
  ): Promise<Paginated<PetDto>> {
    const where = { ownerId: userId };
    const [pets, total] = await Promise.all([
      this.prisma.pet.findMany({
        where,
        orderBy: LIST_ORDER,
        ...toSkipTake(query),
      }),
      this.prisma.pet.count({ where }),
    ]);
    return paginate(pets.map(toPetDto), total, query);
  }

  async create(userId: string, dto: CreatePetDto): Promise<PetDto> {
    const pet = await this.prisma.pet.create({
      data: {
        ownerId: userId,
        name: dto.name,
        species: dto.species,
        breed: dto.breed ?? null,
        birthDate: dto.birthDate ?? null,
        photoUrl: dto.photoUrl ?? null,
      },
    });
    return toPetDto(pet);
  }

  async get(userId: string, petId: string): Promise<PetDto> {
    return toPetDto(await this.findOwnedPetOrThrow(userId, petId));
  }

  /** Cambia solo los campos que vinieron. `deviceId` no se toca acá (lo maneja B5). */
  async update(
    userId: string,
    petId: string,
    dto: UpdatePetDto,
  ): Promise<PetDto> {
    const { count } = await this.prisma.pet.updateMany({
      where: { id: petId, ownerId: userId },
      data: {
        name: dto.name,
        species: dto.species,
        breed: dto.breed,
        birthDate: dto.birthDate,
        photoUrl: dto.photoUrl,
      },
    });
    if (count === 0) {
      throw petNotFound();
    }
    return this.get(userId, petId);
  }

  /** Borra la mascota. Si tenía collar, el vínculo desaparece con ella (el `deviceId` vive en `Pet`). */
  async remove(userId: string, petId: string): Promise<void> {
    const { count } = await this.prisma.pet.deleteMany({
      where: { id: petId, ownerId: userId },
    });
    if (count === 0) {
      throw petNotFound();
    }
  }

  /**
   * Única verificación de dueño de una mascota (la usan B5, B6 y B8).
   * No existe **o** es de otro usuario → `404 PET_NOT_FOUND`.
   */
  async findOwnedPetOrThrow(userId: string, petId: string): Promise<Pet> {
    const pet = await this.prisma.pet.findFirst({
      where: { id: petId, ownerId: userId },
    });
    if (!pet) {
      throw petNotFound();
    }
    return pet;
  }
}

/** Convierte la fila de la base al modelo público `Pet` (sin `ownerId`). */
export function toPetDto(pet: Pet): PetDto {
  return {
    id: pet.id,
    name: pet.name,
    species: pet.species,
    breed: pet.breed,
    birthDate: pet.birthDate,
    photoUrl: pet.photoUrl,
    deviceId: pet.deviceId,
    createdAt: pet.createdAt.toISOString(),
    updatedAt: pet.updatedAt.toISOString(),
  };
}
