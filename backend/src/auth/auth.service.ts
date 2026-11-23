import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { UserDto } from '../users/user.dto';
import { UsersService } from '../users/users.service';
import { jwtExpiresInS } from './auth.config';
import { AuthTokenDto, LoginDto, RegisterDto } from './auth.dto';
import { invalidCredentials, unauthorized } from './auth.errors';
import { JwtPayload } from './jwt.strategy';

export const BCRYPT_ROUNDS = 10;

@Injectable()
export class AuthService {
  private readonly expiresInS: number;
  private dummyHash?: Promise<string>;

  constructor(
    private readonly users: UsersService,
    private readonly jwt: JwtService,
    config: ConfigService,
  ) {
    this.expiresInS = jwtExpiresInS(config);
  }

  /** Crea la cuenta y devuelve un token. Email repetido → `409 EMAIL_ALREADY_EXISTS`. */
  async register(dto: RegisterDto): Promise<AuthTokenDto> {
    const passwordHash = await bcrypt.hash(dto.password, BCRYPT_ROUNDS);
    const user = await this.users.create({
      email: dto.email,
      passwordHash,
      name: dto.name,
      phone: dto.phone,
    });
    return this.issueToken(user.id);
  }

  /** Email inexistente o contraseña incorrecta → el mismo `401 INVALID_CREDENTIALS`. */
  async login(dto: LoginDto): Promise<AuthTokenDto> {
    const user = await this.users.findByEmail(dto.email);
    // Si el email no existe se compara igual contra un hash cualquiera,
    // así la respuesta tarda lo mismo y no revela qué emails están registrados.
    const hash = user?.passwordHash ?? (await this.getDummyHash());
    const matches = await bcrypt.compare(dto.password, hash);
    if (!user || !matches) {
      throw invalidCredentials();
    }
    return this.issueToken(user.id);
  }

  /** Usuario del token. Si ya no existe en la base → `401 UNAUTHORIZED`. */
  async me(userId: string): Promise<UserDto> {
    const user = await this.users.findById(userId);
    if (!user) {
      throw unauthorized();
    }
    return this.users.toDto(user);
  }

  private async issueToken(userId: string): Promise<AuthTokenDto> {
    const payload: JwtPayload = { sub: userId };
    return {
      accessToken: await this.jwt.signAsync(payload),
      tokenType: 'Bearer',
      expiresIn: this.expiresInS,
    };
  }

  private getDummyHash(): Promise<string> {
    this.dummyHash ??= bcrypt.hash('dummy-password', BCRYPT_ROUNDS);
    return this.dummyHash;
  }
}
