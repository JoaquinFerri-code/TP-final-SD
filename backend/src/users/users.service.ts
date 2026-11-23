import { Injectable } from '@nestjs/common';
import { Prisma, User } from '@prisma/client';
import { AppProblem } from '../common/errors/app-problem';
import { PrismaService } from '../prisma/prisma.service';
import { normalizeEmail, UserDto } from './user.dto';

export interface CreateUserData {
  email: string;
  passwordHash: string;
  name: string;
  phone?: string | null;
}

export function emailAlreadyExists(): AppProblem {
  return new AppProblem(
    409,
    'EMAIL_ALREADY_EXISTS',
    'Email ya registrado',
    'Ya existe una cuenta con ese email',
  );
}

/** Acceso a la tabla `User`. Es el único lugar que conoce `passwordHash`. */
@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  findByEmail(email: string): Promise<User | null> {
    return this.prisma.user.findUnique({
      where: { email: normalizeEmail(email) },
    });
  }

  findById(id: string): Promise<User | null> {
    return this.prisma.user.findUnique({ where: { id } });
  }

  /** Crea el usuario. Email repetido → `409 EMAIL_ALREADY_EXISTS`. */
  async create(data: CreateUserData): Promise<User> {
    const email = normalizeEmail(data.email);
    if (await this.findByEmail(email)) {
      throw emailAlreadyExists();
    }
    try {
      return await this.prisma.user.create({
        data: {
          email,
          passwordHash: data.passwordHash,
          name: data.name,
          phone: data.phone ?? null,
        },
      });
    } catch (error) {
      // Dos registros simultáneos con el mismo email: lo frena el índice único.
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw emailAlreadyExists();
      }
      throw error;
    }
  }

  /** Convierte la fila de la base al modelo público `User`. */
  toDto(user: User): UserDto {
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      phone: user.phone,
    };
  }
}
