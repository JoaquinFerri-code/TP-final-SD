import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { User } from '@prisma/client';
import { createInMemoryUsersPrisma } from '../../test/fakes/in-memory-users.prisma';
import { AppProblem } from '../common/errors/app-problem';
import { PrismaService } from '../prisma/prisma.service';
import { UsersService } from '../users/users.service';
import { AuthService } from './auth.service';

const SECRET = 'secreto-de-prueba';

async function expectProblem(
  promise: Promise<unknown>,
  status: number,
  code: string,
) {
  const error = await promise.catch((e: unknown) => e);
  expect(error).toBeInstanceOf(AppProblem);
  expect((error as AppProblem).getStatus()).toBe(status);
  expect((error as AppProblem).code).toBe(code);
}

describe('AuthService', () => {
  let auth: AuthService;
  let jwt: JwtService;
  let users: User[];
  let prisma: PrismaService;

  const ana = {
    email: 'ana@example.com',
    password: 'claveSegura1',
    name: 'Ana',
  };

  beforeEach(() => {
    ({ prisma, users } = createInMemoryUsersPrisma());
    jwt = new JwtService({ secret: SECRET, signOptions: { expiresIn: 3600 } });
    const config = new ConfigService({ JWT_EXPIRES_IN_S: 3600 });
    auth = new AuthService(new UsersService(prisma), jwt, config);
  });

  describe('register', () => {
    it('crea el usuario y devuelve un AuthToken válido', async () => {
      const token = await auth.register({ ...ana, phone: '+54 223 555' });

      expect(token).toEqual({
        accessToken: expect.any(String),
        tokenType: 'Bearer',
        expiresIn: 3600,
      });
      expect(users).toHaveLength(1);
      const payload = jwt.verify<{ sub: string }>(token.accessToken);
      expect(payload.sub).toBe(users[0].id);
    });

    it('guarda la contraseña hasheada, nunca en texto plano', async () => {
      await auth.register(ana);

      expect(users[0].passwordHash).not.toBe(ana.password);
      expect(users[0].passwordHash).toMatch(/^\$2[aby]\$/);
    });

    it('normaliza el email (minúsculas, sin espacios)', async () => {
      await auth.register({ ...ana, email: '  Ana@Example.COM ' });

      expect(users[0].email).toBe('ana@example.com');
    });

    it('email repetido → 409 EMAIL_ALREADY_EXISTS', async () => {
      await auth.register(ana);

      await expectProblem(
        auth.register({ ...ana, email: 'ANA@example.com', name: 'Otra' }),
        409,
        'EMAIL_ALREADY_EXISTS',
      );
      expect(users).toHaveLength(1);
    });

    it('dos registros simultáneos con el mismo email: el índice único da 409', async () => {
      const service = new UsersService(prisma);
      jest.spyOn(service, 'findByEmail').mockResolvedValue(null);
      await service.create({ email: ana.email, passwordHash: 'x', name: 'A' });

      await expectProblem(
        service.create({ email: ana.email, passwordHash: 'y', name: 'B' }),
        409,
        'EMAIL_ALREADY_EXISTS',
      );
    });
  });

  describe('login', () => {
    beforeEach(() => auth.register(ana));

    it('credenciales correctas → AuthToken', async () => {
      const token = await auth.login({
        email: ana.email,
        password: ana.password,
      });

      expect(token.tokenType).toBe('Bearer');
      expect(jwt.verify<{ sub: string }>(token.accessToken).sub).toBe(
        users[0].id,
      );
    });

    it('acepta el email con otras mayúsculas o espacios', async () => {
      const token = await auth.login({
        email: ' ANA@example.com',
        password: ana.password,
      });

      expect(token.accessToken).toEqual(expect.any(String));
    });

    it('contraseña incorrecta → 401 INVALID_CREDENTIALS', async () => {
      await expectProblem(
        auth.login({ email: ana.email, password: 'otraClave123' }),
        401,
        'INVALID_CREDENTIALS',
      );
    });

    it('email inexistente → el mismo 401 INVALID_CREDENTIALS', async () => {
      await expectProblem(
        auth.login({ email: 'nadie@example.com', password: ana.password }),
        401,
        'INVALID_CREDENTIALS',
      );
    });
  });

  describe('me', () => {
    it('devuelve el User sin passwordHash', async () => {
      await auth.register({ ...ana, phone: '+54 223 555' });

      const me = await auth.me(users[0].id);

      expect(me).toEqual({
        id: users[0].id,
        email: 'ana@example.com',
        name: 'Ana',
        phone: '+54 223 555',
      });
    });

    it('phone ausente → null', async () => {
      await auth.register(ana);

      expect((await auth.me(users[0].id)).phone).toBeNull();
    });

    it('usuario que ya no existe → 401 UNAUTHORIZED', async () => {
      await expectProblem(auth.me('no-existe'), 401, 'UNAUTHORIZED');
    });
  });
});
