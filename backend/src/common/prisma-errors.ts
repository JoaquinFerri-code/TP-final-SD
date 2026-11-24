import { Prisma } from '@prisma/client';

/** `true` si Prisma rechazó la operación por un índice único (`P2002`). */
export function isUniqueViolation(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002'
  );
}
