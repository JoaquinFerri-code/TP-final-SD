import { ConfigService } from '@nestjs/config';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { createInMemoryGpsSettingsPrisma } from '../../test/fakes/in-memory-gps-settings.prisma';
import { createInMemoryPetsPrisma } from '../../test/fakes/in-memory-pets.prisma';
import { AppProblem } from '../common/errors/app-problem';
import { toFieldErrors } from '../common/errors/validation';
import { PrismaService } from '../prisma/prisma.service';
import { PetsService } from '../pets/pets.service';
import { UpdateGpsSettingsDto } from './gps-settings.dto';
import { GpsSettingsService } from './gps-settings.service';

const ANA = 'user-ana';
const BETO = 'user-beto';

function configWith(values: Record<string, unknown>): ConfigService {
  return { get: (key: string) => values[key] } as unknown as ConfigService;
}

/** Valida el cuerpo como lo haría el `ValidationPipe` y devuelve `[{ field, message }]`. */
function validate(body: unknown) {
  const dto = plainToInstance(UpdateGpsSettingsDto, body);
  return toFieldErrors(validateSync(dto, { whitelist: true }));
}

describe('GpsSettingsService', () => {
  let service: GpsSettingsService;
  let petsService: PetsService;
  let settings: ReturnType<typeof createInMemoryGpsSettingsPrisma>;

  const build = (env: Record<string, unknown> = {}) => {
    const pets = createInMemoryPetsPrisma();
    settings = createInMemoryGpsSettingsPrisma();
    const prisma = {
      ...pets.prisma,
      ...settings.prisma,
    } as unknown as PrismaService;
    petsService = new PetsService(prisma);
    service = new GpsSettingsService(prisma, petsService, configWith(env));
  };

  const newPet = async (userId: string) =>
    (await petsService.create(userId, { name: 'Firulais', species: 'dog' })).id;

  beforeEach(() => build({ GPS_MAX_HDOP: '4', GPS_MAX_SPEED_KMH: '80' }));

  describe('lectura', () => {
    it('sin fila: devuelve los valores del .env con updatedAt null', async () => {
      const petId = await newPet(ANA);
      await expect(service.get(ANA, petId)).resolves.toEqual({
        maxHdop: 4,
        maxSpeedKmh: 80,
        updatedAt: null,
      });
      await expect(service.forPet(petId)).resolves.toEqual({
        maxHdop: 4,
        maxSpeedKmh: 80,
      });
    });

    it('sin variables en el .env: 5 y 60 (los defaults del documento)', async () => {
      build({});
      const petId = await newPet(ANA);
      await expect(service.get(ANA, petId)).resolves.toMatchObject({
        maxHdop: 5,
        maxSpeedKmh: 60,
      });
    });

    it('con fila: devuelve los de la mascota y su updatedAt', async () => {
      const petId = await newPet(ANA);
      const saved = await service.update(ANA, petId, { maxHdop: 2.5 });
      await expect(service.get(ANA, petId)).resolves.toEqual(saved);
      await expect(service.forPet(petId)).resolves.toEqual({
        maxHdop: 2.5,
        maxSpeedKmh: 80,
      });
    });

    it('mascota de otro usuario o inexistente → 404 PET_NOT_FOUND', async () => {
      const petId = await newPet(BETO);
      for (const id of [petId, 'no-existe']) {
        const error = await service.get(ANA, id).catch((e: unknown) => e);
        expect(error).toBeInstanceOf(AppProblem);
        expect((error as AppProblem).getStatus()).toBe(404);
        expect((error as AppProblem).code).toBe('PET_NOT_FOUND');
      }
    });
  });

  describe('actualización', () => {
    it('la primera vez crea la fila; el campo que no vino toma el valor del .env', async () => {
      const petId = await newPet(ANA);
      const result = await service.update(ANA, petId, { maxSpeedKmh: 30 });
      expect(result).toEqual({
        maxHdop: 4,
        maxSpeedKmh: 30,
        updatedAt: expect.stringMatching(/Z$/),
      });
      expect(settings.rows.get(petId)).toMatchObject({
        maxHdop: 4,
        maxSpeedKmh: 30,
      });
    });

    it('después cambia solo los campos que vinieron y actualiza updatedAt', async () => {
      const petId = await newPet(ANA);
      const first = await service.update(ANA, petId, {
        maxHdop: 3,
        maxSpeedKmh: 40,
      });
      const second = await service.update(ANA, petId, { maxHdop: 10 });
      expect(second).toMatchObject({ maxHdop: 10, maxSpeedKmh: 40 });
      expect(Date.parse(second.updatedAt!)).toBeGreaterThan(
        Date.parse(first.updatedAt!),
      );
    });

    it('sin campos no escribe nada y devuelve lo vigente', async () => {
      const petId = await newPet(ANA);
      await expect(service.update(ANA, petId, {})).resolves.toEqual({
        maxHdop: 4,
        maxSpeedKmh: 80,
        updatedAt: null,
      });
      expect(settings.prisma.gpsSettings.upsert).not.toHaveBeenCalled();
    });

    it('cada mascota tiene sus umbrales', async () => {
      const a = await newPet(ANA);
      const b = await newPet(ANA);
      await service.update(ANA, a, { maxHdop: 2 });
      await expect(service.forPet(b)).resolves.toEqual({
        maxHdop: 4,
        maxSpeedKmh: 80,
      });
    });

    it('mascota de otro usuario → 404 PET_NOT_FOUND y no escribe', async () => {
      const petId = await newPet(BETO);
      const error = await service
        .update(ANA, petId, { maxHdop: 3 })
        .catch((e: unknown) => e);
      expect((error as AppProblem).code).toBe('PET_NOT_FOUND');
      expect(settings.rows.size).toBe(0);
    });
  });

  describe('validación de rangos (UpdateGpsSettingsDto)', () => {
    it('acepta los extremos, decimales y el cuerpo vacío', () => {
      expect(validate({ maxHdop: 1, maxSpeedKmh: 5 })).toEqual([]);
      expect(validate({ maxHdop: 20, maxSpeedKmh: 150 })).toEqual([]);
      expect(validate({ maxHdop: 2.5 })).toEqual([]);
      expect(validate({ maxSpeedKmh: 42.5 })).toEqual([]);
      expect(validate({})).toEqual([]);
    });

    it.each([
      [{ maxHdop: 0.9 }, 'maxHdop'],
      [{ maxHdop: 20.1 }, 'maxHdop'],
      [{ maxHdop: '4' }, 'maxHdop'],
      [{ maxHdop: null }, 'maxHdop'],
      [{ maxSpeedKmh: 4.9 }, 'maxSpeedKmh'],
      [{ maxSpeedKmh: 151 }, 'maxSpeedKmh'],
      [{ maxSpeedKmh: true }, 'maxSpeedKmh'],
    ])('%j → error en %s', (body, field) => {
      // Un solo mensaje por campo, aunque el valor falle por más de un motivo.
      expect(validate(body).map((e) => e.field)).toEqual([field]);
    });

    it('los dos fuera de rango → un error en cada campo, con el rango en el mensaje', () => {
      const errors = validate({ maxHdop: 50, maxSpeedKmh: 1 });
      const byField = Object.fromEntries(
        errors.map((e) => [e.field, e.message]),
      );
      expect(byField.maxHdop).toBe(
        'maxHdop tiene que ser un número entre 1 y 20',
      );
      expect(byField.maxSpeedKmh).toBe(
        'maxSpeedKmh tiene que ser un número entre 5 y 150',
      );
    });
  });
});
