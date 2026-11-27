import { ConfigService } from '@nestjs/config';
import { Pet } from '@prisma/client';
import { createInMemoryGpsSettingsPrisma } from '../../test/fakes/in-memory-gps-settings.prisma';
import { createInMemoryPetsPrisma } from '../../test/fakes/in-memory-pets.prisma';
import {
  createOvenbirdGatewayMock,
  FakeLocation,
  fakeLocationPoint,
  fakeStatus,
  OvenbirdGatewayMock,
} from '../../test/ovenbird.mock';
import { AppProblem } from '../common/errors/app-problem';
import { translateOvenbirdError } from '../ovenbird/ovenbird.errors';
import { HistoryPoint, OvenbirdGateway } from '../ovenbird/ovenbird.gateway';
import { PetsService } from '../pets/pets.service';
import { PrismaService } from '../prisma/prisma.service';
import { DayLocationCache, MIN_SYNC_INTERVAL_MS } from './day-location-cache';
import {
  GpsQualityService,
  resolveTrackRange,
  TRACK_CONTEXT_MS,
} from './gps-quality.service';
import { GpsSettingsService } from './gps-settings.service';

const ANA = 'user-ana';
const BETO = 'user-beto';
const NOW = '2026-11-22T14:00:00.000Z';
/** 00:00 hora argentina del 22/11, en UTC. */
const DAY_START = '2026-11-22T03:00:00.000Z';

async function expectProblem(
  promise: Promise<unknown>,
  status: number,
  code: string,
): Promise<AppProblem> {
  const error = await promise.catch((e: unknown) => e);
  expect(error).toBeInstanceOf(AppProblem);
  expect((error as AppProblem).getStatus()).toBe(status);
  expect((error as AppProblem).code).toBe(code);
  return error as AppProblem;
}

/** Punto `n` de una caminata: un reporte cada 15 s desde `start`, ~11 m cada uno. */
function walk(
  start: string,
  n: number,
  location: Partial<FakeLocation> = {},
): HistoryPoint {
  return fakeLocationPoint(new Date(Date.parse(start) + n * 15_000), {
    lat: -38.0055 + n * 0.0001,
    lon: -57.5426,
    ...location,
  });
}

/** Un salto: ~5,5 km al norte de la caminata, imposible en 15 s. */
const FAR = { lat: -37.95 };

describe('GpsQualityService', () => {
  let service: GpsQualityService;
  let petsService: PetsService;
  let gpsSettings: GpsSettingsService;
  let prisma: PrismaService;
  let ovenbird: OvenbirdGatewayMock;
  let pets: Pet[];
  let clock: number;

  beforeEach(() => {
    const fake = createInMemoryPetsPrisma();
    pets = fake.pets;
    prisma = {
      ...fake.prisma,
      ...createInMemoryGpsSettingsPrisma().prisma,
    } as unknown as PrismaService;
    ovenbird = createOvenbirdGatewayMock();
    petsService = new PetsService(prisma);
    const gateway = ovenbird as unknown as OvenbirdGateway;
    // Sin GPS_MAX_HDOP ni GPS_MAX_SPEED_KMH: umbrales por defecto (5 y 60 km/h).
    const config = { get: () => undefined } as unknown as ConfigService;
    gpsSettings = new GpsSettingsService(prisma, petsService, config);
    clock = Date.parse(NOW);
    service = new GpsQualityService(
      petsService,
      gateway,
      new DayLocationCache(gateway),
      gpsSettings,
      () => clock,
    );
  });

  const newPet = async (userId: string, deviceId: string | null) => {
    const pet = await petsService.create(userId, {
      name: 'Firulais',
      species: 'dog',
    });
    pets.find((p) => p.id === pet.id)!.deviceId = deviceId;
    return pet.id;
  };

  describe('GET /gps-quality', () => {
    it('respuesta normal: calidad de la última lectura y descartados del día', async () => {
      const petId = await newPet(ANA, 'dev-1');
      ovenbird.getStatus.mockResolvedValue(
        fakeStatus({
          deviceId: 'dev-1',
          locationTs: new Date('2026-11-22T13:59:45Z'),
        }),
      );
      ovenbird.getLocationHistory.mockResolvedValue([
        walk('2026-11-22T10:00:00Z', 0),
        walk('2026-11-22T10:00:00Z', 1),
        walk('2026-11-22T10:00:00Z', 2, { hdop: 8 }), // LOW_QUALITY
        walk('2026-11-22T10:00:00Z', 3, { fix: 'none' }), // NO_FIX
        walk('2026-11-22T10:00:00Z', 4, FAR), // JUMP
        walk('2026-11-22T10:00:00Z', 5), // válido: se compara con el 1, no con el salto
      ]);

      const result = await service.quality(ANA, petId);

      expect(result).toEqual({
        petId,
        deviceId: 'dev-1',
        accuracy: 'HIGH',
        accuracyM: 3,
        hdop: 1.2,
        fix: '3d',
        lastFixAt: '2026-11-22T13:59:45.000Z',
        filteredCount: 3,
        filteredSince: DAY_START,
      });
      // Historial desde las 00:00 hora argentina, con 10 min de contexto antes.
      const [deviceId, from, to] = ovenbird.getLocationHistory.mock.calls[0];
      expect(deviceId).toBe('dev-1');
      expect(from.toISOString()).toBe('2026-11-22T02:50:00.000Z');
      expect(to.toISOString()).toBe(NOW);
    });

    it('sin lecturas: NONE, fix "none" y el resto en null', async () => {
      const petId = await newPet(ANA, 'dev-1');
      ovenbird.getStatus.mockResolvedValue(fakeStatus({ location: null }));

      expect(await service.quality(ANA, petId)).toMatchObject({
        accuracy: 'NONE',
        accuracyM: null,
        hdop: null,
        fix: 'none',
        lastFixAt: null,
        filteredCount: 0,
        filteredSince: DAY_START,
      });
    });

    it('última lectura sin fix: NONE y accuracyM null', async () => {
      const petId = await newPet(ANA, 'dev-1');
      ovenbird.getStatus.mockResolvedValue(
        fakeStatus({
          location: { fix: 'none', lat: 0, lon: 0, hdop: 1.2 },
          locationTs: new Date('2026-11-22T13:59:45Z'),
        }),
      );

      expect(await service.quality(ANA, petId)).toMatchObject({
        accuracy: 'NONE',
        accuracyM: null,
        fix: 'none',
        lastFixAt: '2026-11-22T13:59:45.000Z',
      });
    });

    it('fix sin HDOP (collar de otro grupo): UNKNOWN, hdop y accuracyM null', async () => {
      const petId = await newPet(ANA, 'dev-1');
      ovenbird.getStatus.mockResolvedValue(
        fakeStatus({ location: { fix: '3d', lat: -38, lon: -57.5 } }),
      );

      expect(await service.quality(ANA, petId)).toMatchObject({
        accuracy: 'UNKNOWN',
        accuracyM: null,
        hdop: null,
        fix: '3d',
      });
    });

    it('fix 2D con HDOP alto: LOW (baja un nivel)', async () => {
      const petId = await newPet(ANA, 'dev-1');
      ovenbird.getStatus.mockResolvedValue(
        fakeStatus({ location: { fix: '2d', lat: -38, lon: -57.5, hdop: 4 } }),
      );

      expect(await service.quality(ANA, petId)).toMatchObject({
        accuracy: 'LOW',
        accuracyM: 10,
        hdop: 4,
        fix: '2d',
      });
    });

    it('lastFixAt muy anterior a lastSeenAt (años): se devuelve tal como llega', async () => {
      const petId = await newPet(ANA, 'dev-1');
      ovenbird.getStatus.mockResolvedValue(
        fakeStatus({
          locationTs: new Date('2024-11-10T05:20:00Z'),
          lastSeenAt: new Date('2026-11-22T13:59:58Z'),
        }),
      );

      const result = await service.quality(ANA, petId);

      expect(result.lastFixAt).toBe('2024-11-10T05:20:00.000Z');
      expect(result.accuracy).toBe('HIGH');
    });

    it('lastFixAt con hora inválida o en 0 → null (sin inventar otra)', async () => {
      const petId = await newPet(ANA, 'dev-1');
      for (const locationTs of [new Date(Number.NaN), new Date(0)]) {
        ovenbird.getStatus.mockResolvedValue(fakeStatus({ locationTs }));
        expect((await service.quality(ANA, petId)).lastFixAt).toBeNull();
      }
    });

    it('el contexto antes de las 00:00 se usa para detectar un salto, pero no se cuenta', async () => {
      const petId = await newPet(ANA, 'dev-1');
      ovenbird.getLocationHistory.mockResolvedValue([
        walk('2026-11-22T02:55:00Z', 0, { fix: 'none' }), // descartado, pero antes de las 00:00
        walk('2026-11-22T02:55:00Z', 1), // válido: referencia del primer punto del día
        walk('2026-11-22T03:00:00Z', 0, FAR), // salto respecto del de 02:55:15
        walk('2026-11-22T03:00:00Z', 1),
      ]);

      expect((await service.quality(ANA, petId)).filteredCount).toBe(1);
    });

    it('usa el caché del día: la consulta siguiente pide solo lo nuevo', async () => {
      const petId = await newPet(ANA, 'dev-1');
      await service.quality(ANA, petId);
      clock += 10_000;
      await service.quality(ANA, petId); // menos de 15 s: no pide historial
      expect(ovenbird.getLocationHistory).toHaveBeenCalledTimes(1);
      expect(ovenbird.getStatus).toHaveBeenCalledTimes(2);

      clock += MIN_SYNC_INTERVAL_MS;
      await service.quality(ANA, petId);

      const [, from] = ovenbird.getLocationHistory.mock.calls[1];
      expect(from.toISOString()).toBe('2026-11-22T13:55:00.000Z');
    });

    it('al día siguiente cuenta desde las nuevas 00:00', async () => {
      const petId = await newPet(ANA, 'dev-1');
      await service.quality(ANA, petId);
      clock = Date.parse('2026-11-23T03:05:00Z');

      const result = await service.quality(ANA, petId);

      expect(result.filteredSince).toBe('2026-11-23T03:00:00.000Z');
      const [, from] = ovenbird.getLocationHistory.mock.calls[1];
      expect(from.toISOString()).toBe('2026-11-23T02:50:00.000Z');
    });

    it('mascota sin collar → 409 PET_HAS_NO_DEVICE; ajena o inexistente → 404 PET_NOT_FOUND', async () => {
      const sinCollar = await newPet(ANA, null);
      const deBeto = await newPet(BETO, 'dev-b');

      await expectProblem(
        service.quality(ANA, sinCollar),
        409,
        'PET_HAS_NO_DEVICE',
      );
      await expectProblem(service.quality(ANA, deBeto), 404, 'PET_NOT_FOUND');
      await expectProblem(
        service.quality(ANA, 'no-existe'),
        404,
        'PET_NOT_FOUND',
      );
      expect(ovenbird.getStatus).not.toHaveBeenCalled();
      expect(ovenbird.getLocationHistory).not.toHaveBeenCalled();
    });

    it('error de Ovenbird → sale traducido (502 OVENBIRD_UNAVAILABLE)', async () => {
      const petId = await newPet(ANA, 'dev-1');
      ovenbird.getStatus.mockRejectedValue(
        translateOvenbirdError(new Error('ECONNREFUSED')),
      );

      await expectProblem(
        service.quality(ANA, petId),
        502,
        'OVENBIRD_UNAVAILABLE',
      );
    });
  });

  describe('GET /gps-track', () => {
    const FROM = '2026-11-22T10:00:00.000Z';
    const TO = '2026-11-22T11:00:00.000Z';

    /** Válidos, uno de cada descarte y uno sin lat/lon. */
    const mixedTrack = () => [
      walk(FROM, 0),
      walk(FROM, 1, { hdop: undefined }), // UNKNOWN, válido
      walk(FROM, 2, { hdop: 7 }), // LOW_QUALITY
      walk(FROM, 3, FAR), // JUMP
      walk(FROM, 4, { fix: 'none' }), // NO_FIX con lat/lon
      { ts: new Date(Date.parse(FROM) + 5 * 15_000), value: { fix: 'none' } }, // NO_FIX sin lat/lon
      walk(FROM, 6, { fix: '2d', hdop: 3 }), // MEDIUM → LOW, válido
    ];

    it('respuesta normal: solo los válidos, y el resumen cuenta todos', async () => {
      const petId = await newPet(ANA, 'dev-1');
      ovenbird.getLocationHistory.mockResolvedValue(mixedTrack());

      const result = await service.track(ANA, petId, { from: FROM, to: TO });

      expect(result.petId).toBe(petId);
      expect(result.from).toBe(FROM);
      expect(result.to).toBe(TO);
      expect(result.summary).toEqual({
        totalPoints: 7,
        validPoints: 3,
        filteredByReason: { NO_FIX: 2, LOW_QUALITY: 1, JUMP: 1 },
      });
      expect(result.points).toEqual([
        {
          lat: -38.0055,
          lon: -57.5426,
          ts: '2026-11-22T10:00:00.000Z',
          hdop: 1.2,
          fix: '3d',
          accuracyM: 3,
          accuracy: 'HIGH',
          filtered: false,
        },
        expect.objectContaining({
          ts: '2026-11-22T10:00:15.000Z',
          hdop: null,
          accuracyM: null,
          accuracy: 'UNKNOWN',
          filtered: false,
        }),
        expect.objectContaining({
          ts: '2026-11-22T10:01:30.000Z',
          fix: '2d',
          accuracyM: 7.5,
          accuracy: 'LOW',
          filtered: false,
        }),
      ]);
      expect(result.points.some((p) => 'reason' in p)).toBe(false);
    });

    it('includeFiltered: también los descartados con su motivo, pero nunca los que no tienen lat/lon', async () => {
      const petId = await newPet(ANA, 'dev-1');
      ovenbird.getLocationHistory.mockResolvedValue(mixedTrack());

      const result = await service.track(ANA, petId, {
        from: FROM,
        to: TO,
        includeFiltered: true,
      });

      expect(result.points.map((p) => [p.ts.slice(11, 19), p.reason])).toEqual([
        ['10:00:00', undefined],
        ['10:00:15', undefined],
        ['10:00:30', 'LOW_QUALITY'],
        ['10:00:45', 'JUMP'],
        ['10:01:00', 'NO_FIX'],
        ['10:01:30', undefined],
      ]);
      expect(result.points[4]).toMatchObject({
        filtered: true,
        accuracy: 'NONE',
        accuracyM: null,
      });
      expect(result.summary.totalPoints).toBe(7);
    });

    it('sin lecturas: points vacío y el resumen en 0', async () => {
      const petId = await newPet(ANA, 'dev-1');

      expect(await service.track(ANA, petId, { from: FROM, to: TO })).toEqual({
        petId,
        from: FROM,
        to: TO,
        summary: {
          totalPoints: 0,
          validPoints: 0,
          filteredByReason: { NO_FIX: 0, LOW_QUALITY: 0, JUMP: 0 },
        },
        points: [],
      });
    });

    it('pide 10 min antes de from como contexto: sirve para el primer salto, y no se devuelve ni se cuenta', async () => {
      const petId = await newPet(ANA, 'dev-1');
      ovenbird.getLocationHistory.mockResolvedValue([
        walk('2026-11-22T09:55:00Z', 0), // contexto
        walk('2026-11-22T09:55:00Z', 1, { hdop: 9 }), // contexto descartado
        walk(FROM, 0, FAR), // salto respecto del de 09:55:00
        walk(FROM, 1),
      ]);

      const result = await service.track(ANA, petId, {
        from: FROM,
        to: TO,
        includeFiltered: true,
      });

      const [, from, to] = ovenbird.getLocationHistory.mock.calls[0];
      expect(from.getTime()).toBe(Date.parse(FROM) - TRACK_CONTEXT_MS);
      expect(to.toISOString()).toBe(TO);
      expect(result.summary).toEqual({
        totalPoints: 2,
        validPoints: 1,
        filteredByReason: { NO_FIX: 0, LOW_QUALITY: 0, JUMP: 1 },
      });
      expect(result.points.map((p) => p.ts)).toEqual([
        '2026-11-22T10:00:00.000Z',
        '2026-11-22T10:00:15.000Z',
      ]);
    });

    it('los extremos del rango se incluyen; lo que queda afuera o sin ts válido, no', async () => {
      const petId = await newPet(ANA, 'dev-1');
      ovenbird.getLocationHistory.mockResolvedValue([
        fakeLocationPoint(FROM),
        fakeLocationPoint(new Date(Number.NaN)),
        fakeLocationPoint(TO),
        fakeLocationPoint('2026-11-22T11:00:00.001Z'),
      ]);

      const result = await service.track(ANA, petId, { from: FROM, to: TO });

      expect(result.points.map((p) => p.ts)).toEqual([FROM, TO]);
      expect(result.summary.totalPoints).toBe(2);
    });

    it('defaults: sin from ni to → las últimas 24 h', async () => {
      const petId = await newPet(ANA, 'dev-1');

      const result = await service.track(ANA, petId, {});

      expect(result.from).toBe('2026-11-21T14:00:00.000Z');
      expect(result.to).toBe(NOW);
    });

    it('solo to → from = to − 24 h; solo from → to = ahora', () => {
      const now = Date.parse(NOW);
      expect(resolveTrackRange({ to: '2026-11-20T12:00:00Z' }, now)).toEqual({
        from: new Date('2026-11-19T12:00:00Z'),
        to: new Date('2026-11-20T12:00:00Z'),
      });
      expect(resolveTrackRange({ from: '2026-11-22T13:00:00Z' }, now)).toEqual({
        from: new Date('2026-11-22T13:00:00Z'),
        to: new Date(NOW),
      });
    });

    it.each([
      ['to igual a from', FROM, FROM],
      ['to antes que from', TO, FROM],
      ['más de 7 días', '2026-11-15T10:00:00Z', '2026-11-22T10:00:00.001Z'],
      [
        'solo from, más de 7 días antes de ahora',
        '2026-11-15T13:59:59Z',
        undefined,
      ],
    ])(
      'rango inválido (%s) → 400 VALIDATION_ERROR en "to", sin consultar nada',
      async (_case, from, to) => {
        const petId = await newPet(ANA, 'dev-1');

        const error = await expectProblem(
          service.track(ANA, petId, { from, to }),
          400,
          'VALIDATION_ERROR',
        );

        expect(error.errors).toEqual([
          { field: 'to', message: expect.any(String) },
        ]);
        expect(ovenbird.getLocationHistory).not.toHaveBeenCalled();
      },
    );

    it('exactamente 7 días es válido', async () => {
      const petId = await newPet(ANA, 'dev-1');

      await service.track(ANA, petId, {
        from: '2026-11-15T10:00:00Z',
        to: '2026-11-22T10:00:00Z',
      });

      expect(ovenbird.getLocationHistory).toHaveBeenCalledTimes(1);
    });

    it('fecha inválida (llamando al servicio sin el DTO) → 400 en ese campo', async () => {
      const petId = await newPet(ANA, 'dev-1');

      const error = await expectProblem(
        service.track(ANA, petId, { from: 'ayer', to: TO }),
        400,
        'VALIDATION_ERROR',
      );

      expect(error.errors).toEqual([
        { field: 'from', message: expect.any(String) },
      ]);
    });

    it('mascota sin collar → 409 PET_HAS_NO_DEVICE; ajena → 404 PET_NOT_FOUND', async () => {
      const sinCollar = await newPet(ANA, null);
      const deBeto = await newPet(BETO, 'dev-b');

      await expectProblem(
        service.track(ANA, sinCollar, {}),
        409,
        'PET_HAS_NO_DEVICE',
      );
      await expectProblem(service.track(ANA, deBeto, {}), 404, 'PET_NOT_FOUND');
      expect(ovenbird.getLocationHistory).not.toHaveBeenCalled();
    });

    it('usa los umbrales del .env (GPS_MAX_HDOP, GPS_MAX_SPEED_KMH)', async () => {
      const gateway = ovenbird as unknown as OvenbirdGateway;
      const env: Record<string, string> = {
        GPS_MAX_HDOP: '10',
        GPS_MAX_SPEED_KMH: '100000',
      };
      const strict = new GpsQualityService(
        petsService,
        gateway,
        new DayLocationCache(gateway),
        new GpsSettingsService(prisma, petsService, {
          get: (key: string) => env[key],
        } as unknown as ConfigService),
        () => clock,
      );
      const petId = await newPet(ANA, 'dev-1');
      ovenbird.getLocationHistory.mockResolvedValue(mixedTrack());

      const result = await strict.track(ANA, petId, { from: FROM, to: TO });

      // hdop 7 ya no es LOW_QUALITY y el salto ya no es JUMP; los NO_FIX siguen.
      expect(result.summary.filteredByReason).toEqual({
        NO_FIX: 2,
        LOW_QUALITY: 0,
        JUMP: 0,
      });
    });

    it('usa los umbrales de la mascota (B9) y los vuelve a aplicar a todo el rango', async () => {
      const petId = await newPet(ANA, 'dev-1');
      ovenbird.getLocationHistory.mockResolvedValue(mixedTrack());
      const before = await service.track(ANA, petId, { from: FROM, to: TO });
      expect(before.summary.filteredByReason.LOW_QUALITY).toBe(1);

      await gpsSettings.update(ANA, petId, { maxHdop: 10 });
      const relaxed = await service.track(ANA, petId, { from: FROM, to: TO });
      expect(relaxed.summary.filteredByReason).toEqual({
        NO_FIX: 2,
        LOW_QUALITY: 0,
        JUMP: 1, // ~5,5 km en 15 s supera cualquier maxSpeedKmh permitido
      });
      expect(relaxed.summary.validPoints).toBe(before.summary.validPoints + 1);

      // Más estricto: el HDOP 1,2 de la caminata pasa a ser LOW_QUALITY.
      await gpsSettings.update(ANA, petId, { maxHdop: 1 });
      const strict = await service.track(ANA, petId, { from: FROM, to: TO });
      expect(strict.summary.filteredByReason.LOW_QUALITY).toBeGreaterThan(1);
    });

    it('los umbrales de otra mascota no cambian la clasificación', async () => {
      const petId = await newPet(ANA, 'dev-1');
      const otra = await newPet(ANA, 'dev-2');
      await gpsSettings.update(ANA, otra, { maxHdop: 10 });
      ovenbird.getLocationHistory.mockResolvedValue(mixedTrack());

      const result = await service.track(ANA, petId, { from: FROM, to: TO });

      expect(result.summary.filteredByReason.LOW_QUALITY).toBe(1);
    });
  });

  describe('umbrales de la mascota en /gps-quality (B9)', () => {
    it('filteredCount refleja los umbrales nuevos enseguida, sin volver a pedir el historial', async () => {
      const petId = await newPet(ANA, 'dev-1');
      ovenbird.getStatus.mockResolvedValue(fakeStatus({ deviceId: 'dev-1' }));
      ovenbird.getLocationHistory.mockResolvedValue([
        walk('2026-11-22T10:00:00Z', 0),
        walk('2026-11-22T10:00:00Z', 1, { hdop: 8 }), // LOW_QUALITY con 5
        walk('2026-11-22T10:00:00Z', 2, FAR), // JUMP
        walk('2026-11-22T10:00:00Z', 3),
      ]);
      expect((await service.quality(ANA, petId)).filteredCount).toBe(2);

      await gpsSettings.update(ANA, petId, { maxHdop: 10 });
      clock += 1000; // dentro de los 15 s del caché: no se pide el historial otra vez
      expect((await service.quality(ANA, petId)).filteredCount).toBe(1);

      await gpsSettings.update(ANA, petId, { maxHdop: 1 });
      clock += 1000;
      // Con HDOP máx. 1 se descartan las cuatro (todas tienen HDOP 1,2 u 8).
      expect((await service.quality(ANA, petId)).filteredCount).toBe(4);

      expect(ovenbird.getLocationHistory).toHaveBeenCalledTimes(1);
    });
  });
});
