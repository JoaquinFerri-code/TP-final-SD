import { Pet, Prisma } from '@prisma/client';
import { PrismaService } from '../../src/prisma/prisma.service';

type PetWhere = {
  id?: string;
  ownerId?: string;
  deviceId?: string | null | { in: string[] } | { not: null };
};

/**
 * `PrismaService` falso con solo la tabla `Pet` en memoria.
 * Implementa lo que usan `PetsService`, `DevicesService` y `EmbedTokenService`: `findMany` (orden
 * `createdAt desc, id desc`, `skip`/`take`), `count`, `create`, `findFirst`,
 * `updateMany` y `deleteMany`. `where` acepta `id`, `ownerId` y `deviceId`
 * (valor, `null`, `{ in: [...] }` o `{ not: null }`). Imita el índice único de `deviceId` (`P2002`).
 * Cada fila nueva o editada avanza 1 ms el reloj, para que el orden sea predecible.
 */
export function createInMemoryPetsPrisma() {
  const pets: Pet[] = [];
  let nextId = 1;
  let clock = Date.parse('2026-11-23T12:00:00.000Z');
  const now = () => new Date(clock++);

  const matchesDevice = (pet: Pet, filter: PetWhere['deviceId']) => {
    if (filter === undefined) return true;
    if (filter === null || typeof filter === 'string') {
      return pet.deviceId === filter;
    }
    if ('not' in filter) return pet.deviceId !== null;
    return pet.deviceId !== null && filter.in.includes(pet.deviceId);
  };

  const matches = (pet: Pet, where: PetWhere = {}) =>
    (where.id === undefined || pet.id === where.id) &&
    (where.ownerId === undefined || pet.ownerId === where.ownerId) &&
    matchesDevice(pet, where.deviceId);

  /** Como el `@unique` de `deviceId` en Postgres. */
  const assertDeviceFree = (deviceId: unknown, except: Pet[]) => {
    if (typeof deviceId !== 'string') return;
    if (pets.some((p) => p.deviceId === deviceId && !except.includes(p))) {
      throw new Prisma.PrismaClientKnownRequestError('Unique constraint', {
        code: 'P2002',
        clientVersion: 'test',
      });
    }
  };

  const prisma = {
    pet: {
      findMany: jest.fn(
        async ({
          where,
          skip = 0,
          take,
        }: {
          where?: PetWhere;
          skip?: number;
          take?: number;
        }) =>
          pets
            .filter((p) => matches(p, where))
            .sort(
              (a, b) =>
                b.createdAt.getTime() - a.createdAt.getTime() ||
                b.id.localeCompare(a.id),
            )
            .slice(skip, take === undefined ? undefined : skip + take),
      ),
      count: jest.fn(
        async ({ where }: { where?: PetWhere }) =>
          pets.filter((p) => matches(p, where)).length,
      ),
      create: jest.fn(
        async ({
          data,
        }: {
          data: Omit<Pet, 'id' | 'createdAt' | 'updatedAt' | 'deviceId'> &
            Partial<Pick<Pet, 'deviceId'>>;
        }) => {
          const createdAt = now();
          const pet: Pet = {
            id: `pet-${String(nextId++).padStart(4, '0')}`,
            deviceId: null,
            createdAt,
            updatedAt: createdAt,
            ...data,
          };
          pets.push(pet);
          return pet;
        },
      ),
      findFirst: jest.fn(
        async ({ where }: { where: PetWhere }) =>
          pets.find((p) => matches(p, where)) ?? null,
      ),
      updateMany: jest.fn(
        async ({ where, data }: { where: PetWhere; data: Partial<Pet> }) => {
          const found = pets.filter((p) => matches(p, where));
          // Como Prisma: un campo `undefined` no se toca.
          const changes = Object.fromEntries(
            Object.entries(data).filter(([, v]) => v !== undefined),
          );
          assertDeviceFree(changes.deviceId, found);
          for (const pet of found) {
            Object.assign(pet, changes, { updatedAt: now() });
          }
          return { count: found.length };
        },
      ),
      deleteMany: jest.fn(async ({ where }: { where: PetWhere }) => {
        const before = pets.length;
        for (let i = pets.length - 1; i >= 0; i--) {
          if (matches(pets[i], where)) pets.splice(i, 1);
        }
        return { count: before - pets.length };
      }),
    },
  };

  return { prisma: prisma as unknown as PrismaService, pets };
}
