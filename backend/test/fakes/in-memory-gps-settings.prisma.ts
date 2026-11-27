import { GpsSettings } from '@prisma/client';
import { PrismaService } from '../../src/prisma/prisma.service';

type Values = { maxHdop?: number; maxSpeedKmh?: number };

/**
 * `PrismaService` falso con solo la tabla `GpsSettings` en memoria: `findUnique` y
 * `upsert` por `petId` (lo que usa `GpsSettingsService`). `updatedAt` avanza 1 s en
 * cada escritura, para poder ver que cambió.
 */
export function createInMemoryGpsSettingsPrisma() {
  const rows = new Map<string, GpsSettings>();
  let clock = Date.parse('2026-11-27T12:00:00.000Z');
  const now = () => new Date((clock += 1000));

  const prisma = {
    gpsSettings: {
      findUnique: jest.fn(
        async ({ where }: { where: { petId: string } }) =>
          rows.get(where.petId) ?? null,
      ),
      upsert: jest.fn(
        async ({
          where,
          create,
          update,
        }: {
          where: { petId: string };
          create: Values & { petId: string };
          update: Values;
        }) => {
          const current = rows.get(where.petId);
          const row: GpsSettings = current
            ? { ...current, ...update, updatedAt: now() }
            : {
                petId: create.petId,
                maxHdop: create.maxHdop as number,
                maxSpeedKmh: create.maxSpeedKmh as number,
                updatedAt: now(),
              };
          rows.set(where.petId, row);
          return row;
        },
      ),
    },
  };

  return { rows, prisma: prisma as unknown as PrismaService };
}
