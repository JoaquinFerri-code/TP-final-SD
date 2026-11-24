import { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { configureApp } from '../src/app.setup';
import { AuthModule } from '../src/auth/auth.module';
import { DevicesModule } from '../src/devices/devices.module';
import { OvenbirdGateway } from '../src/ovenbird/ovenbird.gateway';
import { PetsModule } from '../src/pets/pets.module';
import { PrismaModule } from '../src/prisma/prisma.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { createInMemoryPairingCodesPrisma } from './fakes/in-memory-pairing-codes.prisma';
import { createInMemoryPetsPrisma } from './fakes/in-memory-pets.prisma';
import { createInMemoryUsersPrisma } from './fakes/in-memory-users.prisma';
import {
  createOvenbirdGatewayMock,
  OvenbirdGatewayMock,
} from './ovenbird.mock';

/** Prueba HTTP de `POST /embed-token` (base en memoria, Ovenbird simulado). */
describe('Embed token (HTTP)', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  let ovenbird: OvenbirdGatewayMock;
  let ana: string;
  let beto: string;

  async function registerAndGetToken(email: string): Promise<string> {
    const res = await http
      .post('/api/v1/auth/register')
      .send({ email, password: 'claveSegura1', name: email })
      .expect(201);
    return `Bearer ${res.body.accessToken}`;
  }

  async function createPetWithDevice(
    token: string,
    deviceId: string | null,
  ): Promise<string> {
    const res = await http
      .post('/api/v1/pets')
      .set('Authorization', token)
      .send({ name: 'Firulais', species: 'dog' })
      .expect(201);
    if (deviceId) {
      // El mock de `getDevice` devuelve un dispositivo virtual: se vincula sin código.
      await http
        .put(`/api/v1/pets/${res.body.id}/device`)
        .set('Authorization', token)
        .send({ deviceId })
        .expect(200);
    }
    return res.body.id;
  }

  function expectProblem(res: request.Response, status: number, code: string) {
    expect(res.status).toBe(status);
    expect(res.headers['content-type']).toMatch(/^application\/problem\+json/);
    expect(res.body.code).toBe(code);
  }

  const embed = (token: string, body: object = {}) =>
    http.post('/api/v1/embed-token').set('Authorization', token).send(body);

  beforeAll(async () => {
    const prisma = {
      ...createInMemoryUsersPrisma().prisma,
      ...createInMemoryPetsPrisma().prisma,
      ...createInMemoryPairingCodesPrisma().prisma,
    };
    ovenbird = createOvenbirdGatewayMock();
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          load: [
            () => ({
              JWT_SECRET: 'secreto',
              JWT_EXPIRES_IN_S: 3600,
              OVENBIRD_URL: 'http://ovenbird.invalid',
              OVENBIRD_CLIENT_ID: 'id',
              OVENBIRD_CLIENT_SECRET: 'secret-que-no-debe-salir',
            }),
          ],
        }),
        PrismaModule,
        AuthModule,
        PetsModule,
        DevicesModule,
      ],
    })
      .overrideProvider(PrismaService)
      .useValue(prisma)
      .overrideProvider(OvenbirdGateway)
      .useValue(ovenbird)
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    http = request(app.getHttpServer());

    ana = await registerAndGetToken('ana@example.com');
    beto = await registerAndGetToken('beto@example.com');
  });

  afterAll(() => app.close());

  beforeEach(() => {
    ovenbird.createEmbedToken.mockReset();
    ovenbird.createEmbedToken.mockResolvedValue({
      token: 'tok-123',
      expiresAt: new Date('2026-11-24T20:15:00.000Z'),
    });
  });

  it('sin token → 401 UNAUTHORIZED', async () => {
    expectProblem(
      await http.post('/api/v1/embed-token').send({}),
      401,
      'UNAUTHORIZED',
    );
  });

  it('sin collares vinculados → 409 NO_LINKED_DEVICES', async () => {
    expectProblem(await embed(ana), 409, 'NO_LINKED_DEVICES');
  });

  it('casos normales: todos, por petId y por deviceIds → 200 { token, expiresAt }', async () => {
    const petA1 = await createPetWithDevice(ana, 'dev-a1');
    await createPetWithDevice(ana, 'dev-a2');

    const all = await embed(ana).expect(200);
    expect(all.body).toEqual({
      token: 'tok-123',
      expiresAt: '2026-11-24T20:15:00.000Z',
    });
    expect(JSON.stringify(all.body)).not.toContain('secret');
    expect([...ovenbird.createEmbedToken.mock.calls[0][0]].sort()).toEqual([
      'dev-a1',
      'dev-a2',
    ]);

    await embed(ana, { petId: petA1, ttlS: 60 }).expect(200);
    expect(ovenbird.createEmbedToken).toHaveBeenLastCalledWith(['dev-a1'], 60);

    await embed(ana, { deviceIds: ['dev-a2'], ttlS: 99999 }).expect(200);
    expect(ovenbird.createEmbedToken).toHaveBeenLastCalledWith(
      ['dev-a2'],
      3600,
    );
  });

  it('deviceIds de otro usuario → 403 DEVICE_NOT_OWNED', async () => {
    await createPetWithDevice(beto, 'dev-b1');

    expectProblem(
      await embed(ana, { deviceIds: ['dev-b1'] }),
      403,
      'DEVICE_NOT_OWNED',
    );
  });

  it('petId ajeno → 404 PET_NOT_FOUND; mascota sin collar → 409 NO_LINKED_DEVICES', async () => {
    const betoPet = await createPetWithDevice(beto, 'dev-b2');
    const anaSinCollar = await createPetWithDevice(ana, null);

    expectProblem(await embed(ana, { petId: betoPet }), 404, 'PET_NOT_FOUND');
    expectProblem(
      await embed(ana, { petId: anaSinCollar }),
      409,
      'NO_LINKED_DEVICES',
    );
  });

  it('datos inválidos → 400 VALIDATION_ERROR', async () => {
    const tooMany = Array.from({ length: 51 }, (_, i) => `dev-${i}`);
    for (const body of [
      { deviceIds: 'dev-a1' },
      { deviceIds: ['../otra-ruta'] },
      { deviceIds: tooMany },
      { ttlS: 'mucho' },
      { petId: '' },
    ]) {
      expectProblem(await embed(ana, body), 400, 'VALIDATION_ERROR');
    }
    expect(ovenbird.createEmbedToken).not.toHaveBeenCalled();
  });
});
