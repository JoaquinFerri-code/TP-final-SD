import { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { configureApp } from '../src/app.setup';
import { AuthModule } from '../src/auth/auth.module';
import { DevicesModule } from '../src/devices/devices.module';
import { translateOvenbirdError } from '../src/ovenbird/ovenbird.errors';
import { OvenbirdGateway } from '../src/ovenbird/ovenbird.gateway';
import { PetsModule } from '../src/pets/pets.module';
import { PrismaModule } from '../src/prisma/prisma.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { createInMemoryPairingCodesPrisma } from './fakes/in-memory-pairing-codes.prisma';
import { createInMemoryPetsPrisma } from './fakes/in-memory-pets.prisma';
import { createInMemoryUsersPrisma } from './fakes/in-memory-users.prisma';
import {
  createOvenbirdGatewayMock,
  fakeDevice,
  OvenbirdGatewayMock,
} from './ovenbird.mock';

/** Prueba HTTP de las rutas de dispositivos (base en memoria, Ovenbird simulado). */
describe('Devices (HTTP)', () => {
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

  async function createPet(token: string, name: string): Promise<string> {
    const res = await http
      .post('/api/v1/pets')
      .set('Authorization', token)
      .send({ name, species: 'dog' })
      .expect(201);
    return res.body.id;
  }

  function expectProblem(res: request.Response, status: number, code: string) {
    expect(res.status).toBe(status);
    expect(res.headers['content-type']).toMatch(/^application\/problem\+json/);
    expect(res.body.code).toBe(code);
  }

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
              OVENBIRD_CLIENT_SECRET: 'secret',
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

  it('sin token → 401 UNAUTHORIZED', async () => {
    for (const res of [
      await http.get('/api/v1/devices'),
      await http.post('/api/v1/pairing-codes').send({}),
      await http.put('/api/v1/pets/x/device').send({ deviceId: 'd' }),
      await http.delete('/api/v1/pets/x/device'),
    ]) {
      expectProblem(res, 401, 'UNAUTHORIZED');
    }
  });

  it('flujo completo: código → aparece libre → vincular → desvincular', async () => {
    const petId = await createPet(ana, 'Firulais');

    const code = await http
      .post('/api/v1/pairing-codes')
      .set('Authorization', ana)
      .send({ label: ' Collar de Firulais ' })
      .expect(201);
    expect(code.body).toEqual({
      code: expect.any(String),
      expiresAt: expect.stringMatching(/Z$/),
    });
    expect(ovenbird.createPairingCode).toHaveBeenCalledWith(
      'Collar de Firulais',
    );

    // Un collar real (no virtual) aparece en Ovenbird durante la vigencia del código.
    const unit = fakeDevice({
      deviceId: 'dev-1',
      name: 'Unidad',
      createdAt: new Date(),
      metadata: {},
    });
    ovenbird.listAllDevices.mockResolvedValue([unit]);
    ovenbird.getDevice.mockImplementation(async (id: string) =>
      id === unit.deviceId ? unit : fakeDevice({ deviceId: id }),
    );

    const free = await http
      .get('/api/v1/devices')
      .set('Authorization', ana)
      .expect(200);
    expect(free.body).toEqual({
      data: [
        {
          deviceId: 'dev-1',
          name: 'Unidad',
          productId: 'ob.lora.unit',
          online: true,
          lastSeenAt: '2026-11-23T18:55:39.606Z',
          petId: null,
        },
      ],
      meta: { page: 1, limit: 20, total: 1 },
    });

    // Beto no generó código: no lo ve.
    const betoList = await http
      .get('/api/v1/devices')
      .set('Authorization', beto)
      .expect(200);
    expect(betoList.body.data).toEqual([]);

    const linked = await http
      .put(`/api/v1/pets/${petId}/device`)
      .set('Authorization', ana)
      .send({ deviceId: 'dev-1' })
      .expect(200);
    expect(linked.body).toMatchObject({ id: petId, deviceId: 'dev-1' });

    await http
      .put(`/api/v1/pets/${petId}/device`)
      .set('Authorization', ana)
      .send({ deviceId: 'dev-1' })
      .expect(200);

    const afterLink = await http
      .get('/api/v1/devices')
      .set('Authorization', ana)
      .expect(200);
    expect(afterLink.body.data[0].petId).toBe(petId);

    // Beto no puede llevárselo a una mascota suya ni tocar la de Ana.
    const betoPet = await createPet(beto, 'Michi');
    expectProblem(
      await http
        .put(`/api/v1/pets/${betoPet}/device`)
        .set('Authorization', beto)
        .send({ deviceId: 'dev-1' }),
      409,
      'DEVICE_ALREADY_LINKED',
    );
    expectProblem(
      await http
        .delete(`/api/v1/pets/${petId}/device`)
        .set('Authorization', beto),
      404,
      'PET_NOT_FOUND',
    );

    const del = await http
      .delete(`/api/v1/pets/${petId}/device`)
      .set('Authorization', ana)
      .expect(204);
    expect(del.text).toBe('');

    expectProblem(
      await http
        .delete(`/api/v1/pets/${petId}/device`)
        .set('Authorization', ana),
      404,
      'DEVICE_NOT_LINKED',
    );
  });

  it('PUT con otro collar en la mascota → 409 PET_ALREADY_HAS_DEVICE', async () => {
    const petId = await createPet(ana, 'Toby');
    await http
      .put(`/api/v1/pets/${petId}/device`)
      .set('Authorization', ana)
      .send({ deviceId: 'dev-toby' })
      .expect(200);

    expectProblem(
      await http
        .put(`/api/v1/pets/${petId}/device`)
        .set('Authorization', ana)
        .send({ deviceId: 'dev-otro' }),
      409,
      'PET_ALREADY_HAS_DEVICE',
    );
  });

  it('PUT con un dispositivo que Ovenbird no conoce → 404 DEVICE_NOT_FOUND', async () => {
    const petId = await createPet(ana, 'Luna');
    ovenbird.getDevice.mockRejectedValueOnce(
      translateOvenbirdError(
        Object.assign(new Error('x'), { name: 'OvenbirdNotFoundError' }),
      ),
    );

    expectProblem(
      await http
        .put(`/api/v1/pets/${petId}/device`)
        .set('Authorization', ana)
        .send({ deviceId: 'no-existe' }),
      404,
      'DEVICE_NOT_FOUND',
    );
  });

  it('PUT con un collar real que el usuario no emparejó → 404 DEVICE_NOT_FOUND', async () => {
    // Ana tiene un código vigente; Beto no generó ninguno.
    await http
      .post('/api/v1/pairing-codes')
      .set('Authorization', ana)
      .send({})
      .expect(201);
    const betoPet = await createPet(beto, 'Rex');
    ovenbird.getDevice.mockResolvedValueOnce(
      fakeDevice({
        deviceId: 'dev-de-ana',
        createdAt: new Date(),
        metadata: {},
      }),
    );

    const res = await http
      .put(`/api/v1/pets/${betoPet}/device`)
      .set('Authorization', beto)
      .send({ deviceId: 'dev-de-ana' });

    expectProblem(res, 404, 'DEVICE_NOT_FOUND');
  });

  it('PUT sin deviceId o con caracteres no permitidos → 400 VALIDATION_ERROR', async () => {
    const petId = await createPet(ana, 'Rocco');

    for (const body of [
      {},
      { deviceId: '' },
      { deviceId: '../../v1/devices' },
    ]) {
      const res = await http
        .put(`/api/v1/pets/${petId}/device`)
        .set('Authorization', ana)
        .send(body);
      expectProblem(res, 400, 'VALIDATION_ERROR');
      expect(res.body.errors[0].field).toBe('deviceId');
    }
  });

  it('Ovenbird caído → 502 OVENBIRD_UNAVAILABLE en /devices y /pairing-codes', async () => {
    const down = translateOvenbirdError(new Error('fetch failed'));
    ovenbird.listAllDevices.mockRejectedValueOnce(down);
    ovenbird.createPairingCode.mockRejectedValueOnce(down);

    expectProblem(
      await http.get('/api/v1/devices').set('Authorization', ana),
      502,
      'OVENBIRD_UNAVAILABLE',
    );
    expectProblem(
      await http
        .post('/api/v1/pairing-codes')
        .set('Authorization', ana)
        .send({}),
      502,
      'OVENBIRD_UNAVAILABLE',
    );
  });

  it('limit fuera de 1..100 en /devices → 400 VALIDATION_ERROR', async () => {
    expectProblem(
      await http.get('/api/v1/devices?limit=0').set('Authorization', ana),
      400,
      'VALIDATION_ERROR',
    );
  });
});
