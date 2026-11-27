import { api, type Page } from '../api';
import { loginRequest, registerRequest } from '../auth';
import { createPet, deletePet, getPet, listPets, updatePet } from '../pets';
import { clearSession, setAccessToken } from '../session';
import type { Pet } from '../types';
import { DEMO_USER, resetMockUsers } from './auth';
import { matchPath } from './handlers';
import { resetMockPets } from './pets';

async function loginAsNewUser(email: string): Promise<void> {
  const token = await registerRequest({
    email,
    password: '12345678',
    name: 'Prueba',
  });
  setAccessToken(token.accessToken);
}

beforeEach(() => {
  process.env.NEXT_PUBLIC_USE_MOCKS = 'true';
  global.fetch = jest.fn(() => {
    throw new Error('con datos de prueba no se llama al backend');
  }) as unknown as typeof fetch;
  clearSession();
  resetMockUsers();
  resetMockPets();
});

describe('matchPath', () => {
  it('extrae los parámetros decodificados y rechaza lo que no coincide', () => {
    expect(matchPath('/pets/:petId', '/pets/abc')).toEqual({ petId: 'abc' });
    expect(matchPath('/pets/:petId', '/pets/a%2Fb')).toEqual({ petId: 'a/b' });
    expect(matchPath('/pets', '/pets')).toEqual({});
    expect(matchPath('/pets/:petId', '/pets')).toBeNull();
    expect(matchPath('/pets/:petId', '/pets/')).toBeNull();
    expect(matchPath('/pets/:petId', '/pets/a/b')).toBeNull();
    expect(matchPath('/pets/:petId', '/pets/%E0%A4%A')).toBeNull();
  });
});

describe('mascotas de prueba', () => {
  it('el usuario demo arranca con dos mascotas, la más nueva primero', async () => {
    setAccessToken((await loginRequest(DEMO_USER)).accessToken);
    const page = await listPets(1);
    expect(page.data.map((p) => p.name)).toEqual(['Firulais', 'Michi']);
    expect(page.meta).toEqual({ page: 1, limit: 20, total: 2 });
    expect(page.data[0]).not.toHaveProperty('ownerId');
  });

  it('un usuario nuevo arranca sin mascotas', async () => {
    await loginAsNewUser('nuevo@example.com');
    await expect(
      api.get('/pets', { query: { page: 1, limit: 20 } }),
    ).resolves.toEqual({
      data: [],
      meta: { page: 1, limit: 20, total: 0 },
    });
  });

  it('alta, lectura, edición y baja', async () => {
    await loginAsNewUser('ana@example.com');
    const created = await createPet({
      name: '  Luna ',
      species: 'cat',
      breed: 'Persa',
    });
    expect(created).toMatchObject({
      name: 'Luna',
      species: 'cat',
      breed: 'Persa',
      birthDate: null,
      photoUrl: null,
      deviceId: null,
    });
    expect(created.createdAt).toMatch(/Z$/);

    await expect(getPet(created.id)).resolves.toEqual(created);

    const updated = await updatePet(created.id, {
      name: 'Lunita',
      breed: null,
    });
    expect(updated).toMatchObject({
      name: 'Lunita',
      species: 'cat',
      breed: null,
    });

    await expect(deletePet(created.id)).resolves.toBeUndefined();
    await expect(getPet(created.id)).rejects.toMatchObject({
      status: 404,
      code: 'PET_NOT_FOUND',
    });
    await expect(deletePet(created.id)).rejects.toMatchObject({
      status: 404,
      code: 'PET_NOT_FOUND',
    });
  });

  it('las mascotas de otro usuario dan 404 (nunca 403)', async () => {
    setAccessToken((await loginRequest(DEMO_USER)).accessToken);
    const demoPet = (await listPets(1)).data[0];

    await loginAsNewUser('otro@example.com');
    expect((await listPets(1)).meta.total).toBe(0);
    await expect(getPet(demoPet.id)).rejects.toMatchObject({
      status: 404,
      code: 'PET_NOT_FOUND',
    });
    await expect(
      updatePet(demoPet.id, { name: 'Robado' }),
    ).rejects.toMatchObject({ status: 404 });
    await expect(deletePet(demoPet.id)).rejects.toMatchObject({ status: 404 });
  });

  it('validación: 400 VALIDATION_ERROR con errors por campo; deviceId se ignora', async () => {
    await loginAsNewUser('val@example.com');
    const bad = await createPet({ name: ' ', species: '' }).catch((e) => e);
    expect(bad).toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });
    expect(bad.errors.map((e: { field: string }) => e.field)).toEqual([
      'name',
      'species',
    ]);

    const pet = await api.post<Pet>('/pets', {
      name: 'Toby',
      species: 'hurón',
      deviceId: 'x',
    });
    expect(pet).toMatchObject({ species: 'hurón', deviceId: null });

    const badPatch = await updatePet(pet.id, { name: null as never }).catch(
      (e) => e,
    );
    expect(badPatch).toMatchObject({ status: 400 });
    expect(badPatch.errors[0].field).toBe('name');
  });

  it('paginación: 21 mascotas → dos páginas; limit fuera de rango → 400', async () => {
    await loginAsNewUser('muchas@example.com');
    for (let i = 1; i <= 21; i++)
      await createPet({ name: `Mascota ${i}`, species: 'dog' });

    const first = await listPets(1);
    expect(first.data).toHaveLength(20);
    expect(first.data[0].name).toBe('Mascota 21');
    expect(first.meta.total).toBe(21);
    const second = await api.get<Page<Pet>>('/pets', {
      query: { page: 2, limit: 20 },
    });
    expect(second.data.map((p) => p.name)).toEqual(['Mascota 1']);

    await expect(
      api.get('/pets', { query: { limit: 101 } }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      api.get('/pets', { query: { page: 0 } }),
    ).rejects.toMatchObject({ status: 400 });
  }, 20000); // 21 altas con la demora de 300 ms de los datos de prueba

  it('sin token válido → 401', async () => {
    setAccessToken('cualquiera');
    await expect(listPets(1)).rejects.toMatchObject({ status: 401 });
  });
});
