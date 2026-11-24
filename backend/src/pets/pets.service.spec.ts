import { Pet } from '@prisma/client';
import { createInMemoryPetsPrisma } from '../../test/fakes/in-memory-pets.prisma';
import { AppProblem } from '../common/errors/app-problem';
import { PetsService } from './pets.service';

const ANA = 'user-ana';
const BETO = 'user-beto';

async function expectPetNotFound(promise: Promise<unknown>) {
  const error = await promise.catch((e: unknown) => e);
  expect(error).toBeInstanceOf(AppProblem);
  expect((error as AppProblem).getStatus()).toBe(404);
  expect((error as AppProblem).code).toBe('PET_NOT_FOUND');
}

describe('PetsService', () => {
  let service: PetsService;
  let pets: Pet[];

  beforeEach(() => {
    const fake = createInMemoryPetsPrisma();
    pets = fake.pets;
    service = new PetsService(fake.prisma);
  });

  describe('create', () => {
    it('crea la mascota del usuario y devuelve el modelo Pet', async () => {
      const pet = await service.create(ANA, {
        name: 'Firulais',
        species: 'dog',
        breed: 'Mestizo',
        birthDate: '2021-05-10',
      });

      expect(pet).toEqual({
        id: expect.any(String),
        name: 'Firulais',
        species: 'dog',
        breed: 'Mestizo',
        birthDate: '2021-05-10',
        photoUrl: null,
        deviceId: null,
        createdAt: expect.stringMatching(/Z$/),
        updatedAt: expect.stringMatching(/Z$/),
      });
      expect(pet).not.toHaveProperty('ownerId');
      expect(pets[0].ownerId).toBe(ANA);
    });

    it('acepta especies fuera de dog|cat|other', async () => {
      const pet = await service.create(ANA, {
        name: 'Pepe',
        species: 'parrot',
      });

      expect(pet.species).toBe('parrot');
    });
  });

  describe('list', () => {
    it('pagina con { data, meta } y devuelve las más nuevas primero', async () => {
      for (const name of ['A', 'B', 'C', 'D', 'E']) {
        await service.create(ANA, { name, species: 'cat' });
      }

      const page1 = await service.list(ANA, { page: 1, limit: 2 });
      const page3 = await service.list(ANA, { page: 3, limit: 2 });
      const page4 = await service.list(ANA, { page: 4, limit: 2 });

      expect(page1.meta).toEqual({ page: 1, limit: 2, total: 5 });
      expect(page1.data.map((p) => p.name)).toEqual(['E', 'D']);
      expect(page3.data.map((p) => p.name)).toEqual(['A']);
      expect(page4).toEqual({
        data: [],
        meta: { page: 4, limit: 2, total: 5 },
      });
    });

    it('sin mascotas → data vacío y total 0', async () => {
      expect(await service.list(ANA, { page: 1, limit: 20 })).toEqual({
        data: [],
        meta: { page: 1, limit: 20, total: 0 },
      });
    });
  });

  describe('aislamiento entre usuarios', () => {
    let betoPetId: string;

    beforeEach(async () => {
      await service.create(ANA, { name: 'De Ana', species: 'dog' });
      betoPetId = (
        await service.create(BETO, { name: 'De Beto', species: 'cat' })
      ).id;
    });

    it('list solo devuelve las mascotas del usuario', async () => {
      const res = await service.list(ANA, { page: 1, limit: 20 });

      expect(res.meta.total).toBe(1);
      expect(res.data.map((p) => p.name)).toEqual(['De Ana']);
    });

    it('get, update y remove de una mascota ajena → 404 PET_NOT_FOUND (no 403)', async () => {
      await expectPetNotFound(service.get(ANA, betoPetId));
      await expectPetNotFound(
        service.update(ANA, betoPetId, { name: 'Robada' }),
      );
      await expectPetNotFound(service.remove(ANA, betoPetId));

      const beto = pets.find((p) => p.id === betoPetId);
      expect(beto?.name).toBe('De Beto');
    });

    it('findOwnedPetOrThrow: ajena o inexistente → 404; propia → la fila', async () => {
      await expectPetNotFound(service.findOwnedPetOrThrow(ANA, betoPetId));
      await expectPetNotFound(service.findOwnedPetOrThrow(ANA, 'no-existe'));

      const own = await service.findOwnedPetOrThrow(BETO, betoPetId);
      expect(own.ownerId).toBe(BETO);
    });
  });

  describe('update', () => {
    it('cambia solo los campos enviados y actualiza updatedAt', async () => {
      const created = await service.create(ANA, {
        name: 'Firulais',
        species: 'dog',
        breed: 'Mestizo',
        photoUrl: 'https://example.com/a.jpg',
      });

      const updated = await service.update(ANA, created.id, { name: 'Firu' });

      expect(updated).toMatchObject({
        id: created.id,
        name: 'Firu',
        species: 'dog',
        breed: 'Mestizo',
        photoUrl: 'https://example.com/a.jpg',
        createdAt: created.createdAt,
      });
      expect(updated.updatedAt > created.updatedAt).toBe(true);
    });

    it('null borra los campos opcionales', async () => {
      const created = await service.create(ANA, {
        name: 'Firulais',
        species: 'dog',
        breed: 'Mestizo',
      });

      const updated = await service.update(ANA, created.id, { breed: null });

      expect(updated.breed).toBeNull();
    });

    it('mascota inexistente → 404 PET_NOT_FOUND', async () => {
      await expectPetNotFound(service.update(ANA, 'no-existe', { name: 'X' }));
    });
  });

  describe('remove', () => {
    it('borra la mascota; después get da 404', async () => {
      const created = await service.create(ANA, {
        name: 'Firulais',
        species: 'dog',
      });

      await service.remove(ANA, created.id);

      expect(pets).toHaveLength(0);
      await expectPetNotFound(service.get(ANA, created.id));
    });

    it('con collar vinculado: el vínculo desaparece con la mascota', async () => {
      const created = await service.create(ANA, {
        name: 'Firulais',
        species: 'dog',
      });
      pets[0].deviceId = 'device-123';

      await service.remove(ANA, created.id);

      expect(pets.some((p) => p.deviceId === 'device-123')).toBe(false);
    });

    it('mascota inexistente → 404 PET_NOT_FOUND', async () => {
      await expectPetNotFound(service.remove(ANA, 'no-existe'));
    });
  });
});
