import { Prisma, User } from '@prisma/client';
import { PrismaService } from '../../src/prisma/prisma.service';

/**
 * `PrismaService` falso con solo la tabla `User` en memoria.
 * Imita el índice único de `email` (lanza `P2002` como Prisma).
 */
export function createInMemoryUsersPrisma() {
  const users: User[] = [];
  let nextId = 1;

  const prisma = {
    user: {
      findUnique: jest.fn(
        async ({ where }: { where: { id?: string; email?: string } }) =>
          users.find((u) =>
            where.id !== undefined
              ? u.id === where.id
              : u.email === where.email,
          ) ?? null,
      ),
      create: jest.fn(
        async ({ data }: { data: Omit<User, 'id' | 'createdAt'> }) => {
          if (users.some((u) => u.email === data.email)) {
            throw new Prisma.PrismaClientKnownRequestError(
              'Unique constraint',
              {
                code: 'P2002',
                clientVersion: 'test',
              },
            );
          }
          const user: User = {
            id: `user-${nextId++}`,
            createdAt: new Date(),
            ...data,
          };
          users.push(user);
          return user;
        },
      ),
    },
  };

  return { prisma: prisma as unknown as PrismaService, users };
}
