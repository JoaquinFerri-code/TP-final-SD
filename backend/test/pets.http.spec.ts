import { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { configureApp } from '../src/app.setup';
import { AuthModule } from '../src/auth/auth.module';
import { PetsModule } from '../src/pets/pets.module';
import { PrismaModule } from '../src/prisma/prisma.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { createInMemoryPetsPrisma } from './fakes/in-memory-pets.prisma';
import { createInMemoryUsersPrisma } from './fakes/in-memory-users.prisma';

/** Prueba HTTP de las rutas de mascotas (base en memoria). */
describe('Pets (HTTP)', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  let ana: string;
  let beto: string;

  async function registerAndGetToken(email: string): Promise<string> {
    const res = await http
      .post('/api/v1/auth/register')
      .send({ email, password: 'claveSegura1', name: email })
      .expect(201);
    return `Bearer ${res.body.accessToken}`;
  }

  beforeAll(async () => {
    const prisma = {
      ...createInMemoryUsersPrisma().prisma,
      ...createInMemoryPetsPrisma().prisma,
    };
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          load: [() => ({ JWT_SECRET: 'secreto', JWT_EXPIRES_IN_S: 3600 })],
        }),
        PrismaModule,
        AuthModule,
        PetsModule,
      ],
    })
      .overrideProvider(PrismaService)
      .useValue(prisma)
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    http = request(app.getHttpServer());

    ana = await registerAndGetToken('ana@example.com');
    beto = await registerAndGetToken('beto@example.com');
  });

  afterAll(() => app.close());

  it('sin token → 401 UNAUTHORIZED', async () => {
    const res = await http.get('/api/v1/pets').expect(401);
    expect(res.body.code).toBe('UNAUTHORIZED');
  });

  it('CRUD completo: crear → leer → listar → editar → borrar', async () => {
    const created = await http
      .post('/api/v1/pets')
      .set('Authorization', ana)
      .send({ name: ' Firulais ', species: 'dog', breed: '' })
      .expect(201);
    expect(created.body).toEqual({
      id: expect.any(String),
      name: 'Firulais',
      species: 'dog',
      breed: null,
      birthDate: null,
      photoUrl: null,
      deviceId: null,
      createdAt: expect.stringMatching(/Z$/),
      updatedAt: expect.stringMatching(/Z$/),
    });
    const url = `/api/v1/pets/${created.body.id}`;

    await http.get(url).set('Authorization', ana).expect(200);

    const list = await http
      .get('/api/v1/pets?page=1&limit=10')
      .set('Authorization', ana)
      .expect(200);
    expect(list.body.meta).toEqual({ page: 1, limit: 10, total: 1 });

    const patched = await http
      .patch(url)
      .set('Authorization', ana)
      .send({ birthDate: '2021-05-10', deviceId: 'intento-de-colarse' })
      .expect(200);
    expect(patched.body).toMatchObject({
      name: 'Firulais',
      birthDate: '2021-05-10',
      deviceId: null, // el collar solo se vincula con PUT /pets/{petId}/device
    });

    const del = await http.delete(url).set('Authorization', ana).expect(204);
    expect(del.text).toBe('');
    await http.get(url).set('Authorization', ana).expect(404);
  });

  it('mascota ajena → 404 PET_NOT_FOUND (RFC 9457), nunca 403', async () => {
    const betoPet = await http
      .post('/api/v1/pets')
      .set('Authorization', beto)
      .send({ name: 'De Beto', species: 'cat' })
      .expect(201);
    const url = `/api/v1/pets/${betoPet.body.id}`;

    for (const res of [
      await http.get(url).set('Authorization', ana),
      await http.patch(url).set('Authorization', ana).send({ name: 'X' }),
      await http.delete(url).set('Authorization', ana),
    ]) {
      expect(res.status).toBe(404);
      expect(res.headers['content-type']).toMatch(
        /^application\/problem\+json/,
      );
      expect(res.body.code).toBe('PET_NOT_FOUND');
    }

    const list = await http.get('/api/v1/pets').set('Authorization', ana);
    expect(list.body.data).toEqual([]);
  });

  it('POST sin name ni species → 400 VALIDATION_ERROR con los campos', async () => {
    const res = await http
      .post('/api/v1/pets')
      .set('Authorization', ana)
      .send({ breed: 'Mestizo' })
      .expect(400);

    const fields = res.body.errors.map((e: { field: string }) => e.field);
    expect(res.body.code).toBe('VALIDATION_ERROR');
    expect(fields).toEqual(expect.arrayContaining(['name', 'species']));
  });

  it('species desconocida se acepta (tolerancia del acuerdo)', async () => {
    const res = await http
      .post('/api/v1/pets')
      .set('Authorization', ana)
      .send({ name: 'Pepe', species: 'parrot' })
      .expect(201);
    expect(res.body.species).toBe('parrot');
  });

  it('PATCH con name: null o vacío → 400; con breed: null → lo borra', async () => {
    const created = await http
      .post('/api/v1/pets')
      .set('Authorization', ana)
      .send({ name: 'Michi', species: 'cat', breed: 'Siamés' })
      .expect(201);
    const url = `/api/v1/pets/${created.body.id}`;

    for (const name of [null, '  ']) {
      const res = await http
        .patch(url)
        .set('Authorization', ana)
        .send({ name })
        .expect(400);
      expect(res.body.errors[0].field).toBe('name');
    }

    const res = await http
      .patch(url)
      .set('Authorization', ana)
      .send({ breed: null })
      .expect(200);
    expect(res.body).toMatchObject({ name: 'Michi', breed: null });
  });

  it('limit fuera de 1..100 → 400 VALIDATION_ERROR', async () => {
    const res = await http
      .get('/api/v1/pets?limit=101')
      .set('Authorization', ana)
      .expect(400);
    expect(res.body.code).toBe('VALIDATION_ERROR');
  });
});
