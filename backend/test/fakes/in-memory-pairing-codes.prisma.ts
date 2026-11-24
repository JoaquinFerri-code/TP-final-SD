import { PairingCode } from '@prisma/client';
import { PrismaService } from '../../src/prisma/prisma.service';

type DateRange = { gte?: Date; lte?: Date };
type PairingCodeWhere = { userId?: string; expiresAt?: DateRange };

const inRange = (date: Date, range: DateRange = {}) =>
  (range.gte === undefined || date >= range.gte) &&
  (range.lte === undefined || date <= range.lte);

/**
 * `PrismaService` falso con solo la tabla `PairingCode` en memoria.
 * Implementa `create` y `findMany` (`where: { userId, expiresAt: { gte, lte } }`).
 */
export function createInMemoryPairingCodesPrisma() {
  const pairingCodes: PairingCode[] = [];
  let nextId = 1;

  const prisma = {
    pairingCode: {
      create: jest.fn(
        async ({
          data,
        }: {
          data: Omit<PairingCode, 'id' | 'createdAt'> &
            Partial<Pick<PairingCode, 'createdAt'>>;
        }) => {
          const row: PairingCode = {
            id: `code-${nextId++}`,
            createdAt: new Date(),
            ...data,
          };
          pairingCodes.push(row);
          return row;
        },
      ),
      findMany: jest.fn(async ({ where = {} }: { where?: PairingCodeWhere }) =>
        pairingCodes.filter(
          (c) =>
            (where.userId === undefined || c.userId === where.userId) &&
            inRange(c.expiresAt, where.expiresAt),
        ),
      ),
    },
  };

  return { prisma: prisma as unknown as PrismaService, pairingCodes };
}
