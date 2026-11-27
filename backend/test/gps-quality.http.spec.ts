import { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import * as request from 'supertest';
import { configureApp } from '../src/app.setup';
import { AuthModule } from '../src/auth/auth.module';
import { DevicesModule } from '../src/devices/devices.module';
import { GpsQualityModule } from '../src/gps-quality/gps-quality.module';
import { OvenbirdGateway } from '../src/ovenbird/ovenbird.gateway';
import { PetsModule } from '../src/pets/pets.module';
import { PrismaModule } from '../src/prisma/prisma.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { createInMemoryGpsSettingsPrisma } from './fakes/in-memory-gps-settings.prisma';
import { createInMemoryPairingCodesPrisma } from './fakes/in-memory-pairing-codes.prisma';
import { createInMemoryPetsPrisma } from './fakes/in-memory-pets.prisma';
import { createInMemoryUsersPrisma } from './fakes/in-memory-users.prisma';
import {
  createOvenbirdGatewayMock,
  fakeLocationPoint,
  fakeStatus,
  OvenbirdGatewayMock,
} from './ovenbird.mock';

/** Prueba HTTP de las rutas de la variante (base en memoria, Ovenbird simulado). */
describe('Variante gps-quality (HTTP)', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  let ovenbird: OvenbirdGatewayMock;
  let ana: string;
  let anaPet: string;
  let anaPetSinCollar: string;
  let betoPet: string;

  async function registerAndGetToken(email: string): Promise<string> {
    const res = await http
      .post('/api/v1/auth/register')
      .send({ email, password: 'claveSegura1', name: email })
      .expect(201);
    return `Bearer ${res.body.accessToken}`;
  }

  async function createPet(token: string, deviceId?: string): Promise<string> {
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

  const get = (path: string, token = ana) =>
    http.get(`/api/v1${path}`).set('Authorization', token);

  beforeAll(async () => {
    const prisma = {
      ...createInMemoryUsersPrisma().prisma,
      ...createInMemoryPetsPrisma().prisma,
      ...createInMemoryPairingCodesPrisma().prisma,
      ...createInMemoryGpsSettingsPrisma().prisma,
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
        GpsQualityModule,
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
    const beto = await registerAndGetToken('beto@example.com');
    anaPet = await createPet(ana, 'dev-a1');
    anaPetSinCollar = await createPet(ana);
    betoPet = await createPet(beto, 'dev-b1');
  });

  afterAll(() => app.close());

  beforeEach(() => {
    ovenbird.getLocationHistory.mockReset();
    ovenbird.getLocationHistory.mockResolvedValue([]);
  });

  it('sin token → 401 UNAUTHORIZED', async () => {
    for (const path of ['gps-quality', 'gps-track']) {
      expectProblem(
        await http.get(`/api/v1/pets/${anaPet}/${path}`),
        401,
        'UNAUTHORIZED',
      );
    }
  });

  it('GET /gps-quality → 200 con la forma del documento', async () => {
    ovenbird.getStatus.mockResolvedValueOnce(
      fakeStatus({
        deviceId: 'dev-a1',
        locationTs: new Date('2024-11-10T05:20:00Z'),
      }),
    );

    const res = await get(`/pets/${anaPet}/gps-quality`).expect(200);

    expect(res.body).toEqual({
      petId: anaPet,
      deviceId: 'dev-a1',
      accuracy: 'HIGH',
      accuracyM: 3,
      hdop: 1.2,
      fix: '3d',
      lastFixAt: '2024-11-10T05:20:00.000Z',
      filteredCount: 0,
      filteredSince: expect.stringMatching(
        /^\d{4}-\d{2}-\d{2}T03:00:00\.000Z$/,
      ),
    });
    expect(ovenbird.getStatus).toHaveBeenLastCalledWith('dev-a1');
  });

  it('GET /gps-track → 200; includeFiltered acepta "true" y "false"', async () => {
    ovenbird.getLocationHistory.mockResolvedValue([
      fakeLocationPoint('2026-11-22T10:00:00Z'),
      fakeLocationPoint('2026-11-22T10:00:15Z', { hdop: 9 }),
    ]);
    const base = `/pets/${anaPet}/gps-track?from=2026-11-22T10:00:00Z&to=2026-11-22T11:00:00Z`;

    const hidden = await get(`${base}&includeFiltered=false`).expect(200);
    expect(hidden.body.points).toHaveLength(1);
    expect(hidden.body.summary).toEqual({
      totalPoints: 2,
      validPoints: 1,
      filteredByReason: { NO_FIX: 0, LOW_QUALITY: 1, JUMP: 0 },
    });

    const shown = await get(`${base}&includeFiltered=true`).expect(200);
    expect(shown.body.points[1]).toMatchObject({
      filtered: true,
      reason: 'LOW_QUALITY',
      accuracy: 'LOW',
    });

    const byDefault = await get(base).expect(200);
    expect(byDefault.body.points).toHaveLength(1);
  });

  it.each([
    'yes',
    'TRUE',
    '1',
    '',
    'true&includeFiltered=false', // repetido
  ])(
    'includeFiltered=%p → 400 VALIDATION_ERROR (no se toma como false)',
    async (value) => {
      const res = await get(
        `/pets/${anaPet}/gps-track?includeFiltered=${value}`,
      );

      expectProblem(res, 400, 'VALIDATION_ERROR');
      expect(res.body.errors).toEqual([
        {
          field: 'includeFiltered',
          message: 'includeFiltered tiene que ser "true" o "false"',
        },
      ]);
      expect(ovenbird.getLocationHistory).not.toHaveBeenCalled();
    },
  );

  it.each(['ayer', '2026-02-30T00:00:00Z', '2026-W47-1', '1795341600000'])(
    'from=%p → 400 VALIDATION_ERROR en "from"',
    async (value) => {
      const res = await get(`/pets/${anaPet}/gps-track?from=${value}`);

      expectProblem(res, 400, 'VALIDATION_ERROR');
      expect(res.body.errors.map((e: { field: string }) => e.field)).toEqual([
        'from',
      ]);
    },
  );

  it('to <= from o más de 7 días → 400 VALIDATION_ERROR con errors[]', async () => {
    for (const range of [
      'from=2026-11-22T11:00:00Z&to=2026-11-22T10:00:00Z',
      'from=2026-11-01T00:00:00Z&to=2026-11-09T00:00:00Z',
    ]) {
      const res = await get(`/pets/${anaPet}/gps-track?${range}`);
      expectProblem(res, 400, 'VALIDATION_ERROR');
      expect(res.body.errors[0].field).toBe('to');
    }
  });

  it('mascota sin collar → 409 PET_HAS_NO_DEVICE; de otro usuario → 404 PET_NOT_FOUND', async () => {
    for (const path of ['gps-quality', 'gps-track']) {
      expectProblem(
        await get(`/pets/${anaPetSinCollar}/${path}`),
        409,
        'PET_HAS_NO_DEVICE',
      );
      expectProblem(
        await get(`/pets/${betoPet}/${path}`),
        404,
        'PET_NOT_FOUND',
      );
    }
  });

  describe('GET/PUT /gps-settings (B9)', () => {
    const settingsPath = (petId: string) =>
      `/api/v1/pets/${petId}/gps-settings`;
    const put = (petId: string, body: object, token = ana) =>
      http.put(settingsPath(petId)).set('Authorization', token).send(body);

    it('sin token → 401 UNAUTHORIZED', async () => {
      expectProblem(await http.get(settingsPath(anaPet)), 401, 'UNAUTHORIZED');
      expectProblem(
        await http.put(settingsPath(anaPet)).send({ maxHdop: 3 }),
        401,
        'UNAUTHORIZED',
      );
    });

    it('sin fila: GET devuelve los defaults con updatedAt null (también sin collar)', async () => {
      const res = await get(`/pets/${anaPetSinCollar}/gps-settings`).expect(
        200,
      );
      expect(res.body).toEqual({
        maxHdop: 5,
        maxSpeedKmh: 60,
        updatedAt: null,
      });
    });

    it('PUT guarda, GET lo devuelve y /gps-track clasifica con los umbrales nuevos', async () => {
      const from = '2026-11-22T10:00:00Z';
      const at = (n: number) => new Date(Date.parse(from) + n * 15_000);
      ovenbird.getLocationHistory.mockResolvedValue([
        fakeLocationPoint(at(0), { hdop: 1.2 }),
        fakeLocationPoint(at(1), { hdop: 7 }),
      ]);
      const track = () =>
        get(
          `/pets/${anaPet}/gps-track?from=${from}&to=2026-11-22T11:00:00Z`,
        ).expect(200);
      expect((await track()).body.summary.filteredByReason.LOW_QUALITY).toBe(1);

      const res = await put(anaPet, { maxHdop: 8 }).expect(200);
      expect(res.body).toEqual({
        maxHdop: 8,
        maxSpeedKmh: 60,
        updatedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T.*Z$/),
      });
      expect((await get(`/pets/${anaPet}/gps-settings`)).body).toEqual(
        res.body,
      );
      expect((await track()).body.summary.filteredByReason.LOW_QUALITY).toBe(0);
    });

    it('fuera de rango, texto o null → 400 VALIDATION_ERROR con el error en cada campo', async () => {
      const res = await put(anaPet, { maxHdop: 0.5, maxSpeedKmh: 200 });
      expectProblem(res, 400, 'VALIDATION_ERROR');
      expect(res.body.errors).toEqual([
        {
          field: 'maxHdop',
          message: 'maxHdop tiene que ser un número entre 1 y 20',
        },
        {
          field: 'maxSpeedKmh',
          message: 'maxSpeedKmh tiene que ser un número entre 5 y 150',
        },
      ]);
      for (const body of [{ maxHdop: '4' }, { maxHdop: null }]) {
        const bad = await put(anaPet, body);
        expectProblem(bad, 400, 'VALIDATION_ERROR');
        expect(bad.body.errors.map((e: { field: string }) => e.field)).toEqual([
          'maxHdop',
        ]);
      }
    });

    it('mascota de otro usuario → 404 PET_NOT_FOUND en GET y PUT', async () => {
      expectProblem(
        await get(`/pets/${betoPet}/gps-settings`),
        404,
        'PET_NOT_FOUND',
      );
      expectProblem(await put(betoPet, { maxHdop: 3 }), 404, 'PET_NOT_FOUND');
    });
  });

  it('Swagger: las dos rutas tienen el tag gps-quality y x-variant: gps-quality', () => {
    const document = SwaggerModule.createDocument(
      app,
      new DocumentBuilder().build(),
    );

    for (const path of [
      '/api/v1/pets/{petId}/gps-quality',
      '/api/v1/pets/{petId}/gps-track',
    ]) {
      const operation = document.paths[path]?.get as unknown as Record<
        string,
        unknown
      >;
      expect(operation).toBeDefined();
      expect(operation.tags).toEqual(['gps-quality']);
      expect(operation['x-variant']).toBe('gps-quality');
      // `petId` declarado como parámetro de ruta (para "Try it out").
      expect(operation.parameters).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ name: 'petId', in: 'path' }),
        ]),
      );
    }
    // Las rutas comunes no llevan la extensión.
    const pets = document.paths['/api/v1/pets']?.get as unknown as Record<
      string,
      unknown
    >;
    expect(pets['x-variant']).toBeUndefined();

    const params = (document.paths['/api/v1/pets/{petId}/gps-track'].get
      ?.parameters ?? []) as { name: string; description?: string }[];
    const includeFiltered = params.find((p) => p.name === 'includeFiltered');
    expect(includeFiltered?.description).toContain('400 VALIDATION_ERROR');
  });

  it('Swagger: GET y PUT /gps-settings con el tag, x-variant y el aviso de que se aplica a todo el recorrido', () => {
    const document = SwaggerModule.createDocument(
      app,
      new DocumentBuilder().build(),
    );
    const path = document.paths['/api/v1/pets/{petId}/gps-settings'];
    for (const operation of [path?.get, path?.put] as unknown as Record<
      string,
      unknown
    >[]) {
      expect(operation).toBeDefined();
      expect(operation.tags).toEqual(['gps-quality']);
      expect(operation['x-variant']).toBe('gps-quality');
      expect(operation.description).toContain('Se aplica a todo el recorrido');
      expect(operation.parameters).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ name: 'petId', in: 'path' }),
        ]),
      );
    }
    const schema = document.components?.schemas?.UpdateGpsSettingsDto as {
      properties: Record<string, { minimum?: number; maximum?: number }>;
    };
    expect(schema.properties.maxHdop).toMatchObject({
      minimum: 1,
      maximum: 20,
    });
    expect(schema.properties.maxSpeedKmh).toMatchObject({
      minimum: 5,
      maximum: 150,
    });
  });
});
