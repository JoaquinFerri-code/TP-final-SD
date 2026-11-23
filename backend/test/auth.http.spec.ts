import { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { configureApp } from '../src/app.setup';
import { AuthModule } from '../src/auth/auth.module';
import { CapabilitiesModule } from '../src/capabilities/capabilities.module';
import { PrismaModule } from '../src/prisma/prisma.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { createInMemoryUsersPrisma } from './fakes/in-memory-users.prisma';

const SECRET = 'secreto-de-prueba';

/** Prueba HTTP de las rutas de auth y del guard JWT global (base en memoria). */
describe('Auth (HTTP)', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;

  beforeAll(async () => {
    const { prisma } = createInMemoryUsersPrisma();
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          load: [() => ({ JWT_SECRET: SECRET, JWT_EXPIRES_IN_S: 3600 })],
        }),
        PrismaModule,
        AuthModule,
        CapabilitiesModule,
      ],
    })
      .overrideProvider(PrismaService)
      .useValue(prisma)
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    http = request(app.getHttpServer());
  });

  afterAll(() => app.close());

  const ana = {
    email: 'Ana@Example.com',
    password: 'claveSegura1',
    name: 'Ana',
  };

  it('register → 201 AuthToken; login → 200; me → 200 User', async () => {
    const reg = await http.post('/api/v1/auth/register').send(ana).expect(201);
    expect(reg.body).toEqual({
      accessToken: expect.any(String),
      tokenType: 'Bearer',
      expiresIn: 3600,
    });

    const login = await http
      .post('/api/v1/auth/login')
      .send({ email: 'ana@example.com', password: ana.password })
      .expect(200);

    const me = await http
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${login.body.accessToken}`)
      .expect(200);
    expect(me.body).toEqual({
      id: expect.any(String),
      email: 'ana@example.com',
      name: 'Ana',
      phone: null,
    });
  });

  it('register repetido → 409 EMAIL_ALREADY_EXISTS (RFC 9457)', async () => {
    const res = await http
      .post('/api/v1/auth/register')
      .send({ ...ana, email: 'otra@example.com' });
    expect(res.status).toBe(201);

    const dup = await http
      .post('/api/v1/auth/register')
      .send({ ...ana, email: 'OTRA@example.com ' })
      .expect(409);
    expect(dup.headers['content-type']).toMatch(/^application\/problem\+json/);
    expect(dup.body.code).toBe('EMAIL_ALREADY_EXISTS');
  });

  it('register con datos inválidos → 400 VALIDATION_ERROR', async () => {
    const res = await http
      .post('/api/v1/auth/register')
      .send({ email: 'no-es-email', password: 'corta', name: '' })
      .expect(400);

    expect(res.body.code).toBe('VALIDATION_ERROR');
    const fields = res.body.errors.map((e: { field: string }) => e.field);
    expect(fields).toEqual(
      expect.arrayContaining(['email', 'password', 'name']),
    );
  });

  it('login con contraseña incorrecta → 401 INVALID_CREDENTIALS', async () => {
    const res = await http
      .post('/api/v1/auth/login')
      .send({ email: 'ana@example.com', password: 'equivocada' })
      .expect(401);
    expect(res.body.code).toBe('INVALID_CREDENTIALS');
  });

  it('me sin token → 401 UNAUTHORIZED (RFC 9457)', async () => {
    const res = await http.get('/api/v1/auth/me').expect(401);

    expect(res.headers['content-type']).toMatch(/^application\/problem\+json/);
    expect(res.body).toMatchObject({ status: 401, code: 'UNAUTHORIZED' });
  });

  it('me con token inválido, vencido o firmado con otra clave → 401 UNAUTHORIZED', async () => {
    // El vencido se firma con el JwtService de la app: misma clave, solo falla por la fecha.
    const expired = app
      .get(JwtService)
      .sign({ sub: 'user-1' }, { expiresIn: -10 });
    const otherKey = new JwtService({ secret: 'otra-clave' }).sign({
      sub: 'user-1',
    });

    for (const token of ['basura', expired, otherKey]) {
      const res = await http
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${token}`)
        .expect(401);
      expect(res.body.code).toBe('UNAUTHORIZED');
    }
  });

  it('capabilities sigue siendo pública', async () => {
    await http.get('/api/v1/capabilities').expect(200);
  });
});
