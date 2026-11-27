import { clearSession, setAccessToken } from './session';
import {
  createPet,
  createPetBody,
  deletePet,
  EMPTY_PET_FORM,
  formatBirthDate,
  getPet,
  listPets,
  petToForm,
  safePhotoUrl,
  speciesLabel,
  toDateInput,
  todayInput,
  totalPages,
  updatePet,
  updatePetBody,
  validatePetForm,
  type PetFormValues,
} from './pets';
import type { Pet } from './types';

const API = 'http://backend.test/api/v1';

const PET: Pet = {
  id: 'pet_1',
  name: 'Firulais',
  species: 'dog',
  breed: 'Mestizo',
  birthDate: '2021-05-10',
  photoUrl: 'https://example.com/f.jpg',
  deviceId: null,
  createdAt: '2026-11-20T12:00:00.000Z',
  updatedAt: '2026-11-20T12:00:00.000Z',
};

const form = (values: Partial<PetFormValues>): PetFormValues => ({
  ...EMPTY_PET_FORM,
  ...values,
});

describe('llamadas a la API', () => {
  let fetchMock: jest.Mock;

  beforeEach(() => {
    process.env.NEXT_PUBLIC_API_URL = API;
    process.env.NEXT_PUBLIC_USE_MOCKS = 'false';
    fetchMock = jest
      .fn()
      .mockImplementation(() =>
        Promise.resolve(new Response('{}', { status: 200 })),
      );
    global.fetch = fetchMock as unknown as typeof fetch;
    clearSession();
    setAccessToken('tok');
  });

  it('listPets pide la página con limit 20', async () => {
    await listPets(3);
    expect(fetchMock.mock.calls[0][0]).toBe(`${API}/pets?page=3&limit=20`);
  });

  it('getPet, updatePet y deletePet codifican el ID en la ruta', async () => {
    await getPet('a/b c');
    await updatePet('a/b c', { name: 'X' });
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await deletePet('a/b c');
    const calls = fetchMock.mock.calls.map(([url, init]) => [init.method, url]);
    expect(calls).toEqual([
      ['GET', `${API}/pets/a%2Fb%20c`],
      ['PATCH', `${API}/pets/a%2Fb%20c`],
      ['DELETE', `${API}/pets/a%2Fb%20c`],
    ]);
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ name: 'X' });
  });

  it('createPet manda el cuerpo por POST /pets', async () => {
    await createPet({ name: 'Michi', species: 'cat' });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${API}/pets`);
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({ name: 'Michi', species: 'cat' });
  });
});

describe('textos para mostrar', () => {
  it('speciesLabel traduce dog/cat/other y deja igual cualquier otro texto', () => {
    expect(speciesLabel('dog')).toBe('Perro');
    expect(speciesLabel('cat')).toBe('Gato');
    expect(speciesLabel('other')).toBe('Otro');
    expect(speciesLabel('hurón')).toBe('hurón');
  });

  it('formatBirthDate pasa a dd/mm/aaaa sin correr el día; otro formato queda igual', () => {
    expect(formatBirthDate('2021-05-10')).toBe('10/05/2021');
    expect(formatBirthDate('2021-05-10T00:00:00Z')).toBe('10/05/2021');
    expect(formatBirthDate('mayo 2021')).toBe('mayo 2021');
    expect(formatBirthDate(null)).toBeNull();
    expect(formatBirthDate('')).toBeNull();
  });

  it('safePhotoUrl solo acepta http y https', () => {
    expect(safePhotoUrl('https://example.com/a.jpg')).toBe(
      'https://example.com/a.jpg',
    );
    expect(safePhotoUrl('http://example.com/a.jpg')).toBe(
      'http://example.com/a.jpg',
    );
    expect(safePhotoUrl('javascript:alert(1)')).toBeNull();
    expect(safePhotoUrl('data:image/png;base64,AAA')).toBeNull();
    expect(safePhotoUrl('no es una url')).toBeNull();
    expect(safePhotoUrl(null)).toBeNull();
  });

  it('totalPages: al menos 1 y redondea para arriba; tolera meta incompleto', () => {
    expect(
      totalPages({ data: [], meta: { page: 1, limit: 20, total: 0 } }),
    ).toBe(1);
    expect(
      totalPages({ data: [], meta: { page: 1, limit: 20, total: 20 } }),
    ).toBe(1);
    expect(
      totalPages({ data: [], meta: { page: 1, limit: 20, total: 21 } }),
    ).toBe(2);
    expect(totalPages({ data: [] } as never)).toBe(1);
  });
});

describe('formulario', () => {
  it('toDateInput toma YYYY-MM-DD; otro formato → vacío', () => {
    expect(toDateInput('2021-05-10')).toBe('2021-05-10');
    expect(toDateInput('2021-05-10T23:30:00-03:00')).toBe('2021-05-10');
    expect(toDateInput('10/05/2021')).toBe('');
    expect(toDateInput(null)).toBe('');
  });

  it('petToForm convierte los null en texto vacío', () => {
    expect(
      petToForm({ ...PET, breed: null, birthDate: null, photoUrl: null }),
    ).toEqual({
      name: 'Firulais',
      species: 'dog',
      breed: '',
      birthDate: '',
      photoUrl: '',
    });
  });

  it('todayInput usa la fecha local', () => {
    expect(todayInput(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
  });

  it('validatePetForm: nombre y especie obligatorios', () => {
    expect(validatePetForm(form({ name: '   ' }), '2026-11-26')).toEqual({
      name: 'Ingresá el nombre.',
      species: 'Elegí la especie.',
    });
    expect(
      validatePetForm(form({ name: 'Firulais', species: 'dog' }), '2026-11-26'),
    ).toEqual({});
  });

  it('validatePetForm: largos, fecha y URL de la foto', () => {
    const errors = validatePetForm(
      form({
        name: 'x'.repeat(101),
        species: 'dog',
        breed: 'y'.repeat(101),
        birthDate: '2026-11-27',
        photoUrl: 'ftp://x',
      }),
      '2026-11-26',
    );
    expect(Object.keys(errors).sort()).toEqual([
      'birthDate',
      'breed',
      'name',
      'photoUrl',
    ]);
    expect(errors.birthDate).toBe('La fecha no puede ser futura.');
    expect(
      validatePetForm(
        form({ name: 'A', species: 'dog', birthDate: '2026-11-26' }),
        '2026-11-26',
      ),
    ).toEqual({});
    expect(
      validatePetForm(
        form({ name: 'A', species: 'dog', birthDate: '10/05/2021' }),
        '2026-11-26',
      ),
    ).toEqual({
      birthDate: 'La fecha no es válida.',
    });
  });

  it('createPetBody recorta y no manda los opcionales vacíos', () => {
    expect(
      createPetBody(form({ name: '  Michi ', species: 'cat', breed: '  ' })),
    ).toEqual({
      name: 'Michi',
      species: 'cat',
    });
    expect(
      createPetBody(
        form({
          name: 'A',
          species: 'dog',
          breed: 'B',
          birthDate: '2020-01-01',
          photoUrl: 'https://x.y/z',
        }),
      ),
    ).toEqual({
      name: 'A',
      species: 'dog',
      breed: 'B',
      birthDate: '2020-01-01',
      photoUrl: 'https://x.y/z',
    });
  });

  it('updatePetBody manda solo lo que cambió; un opcional vaciado va como null', () => {
    const initial = petToForm(PET);
    expect(updatePetBody(initial, { ...initial })).toEqual({});
    expect(updatePetBody(initial, { ...initial, name: ' Firulais ' })).toEqual(
      {},
    ); // solo espacios
    expect(
      updatePetBody(initial, {
        ...initial,
        name: 'Fido',
        breed: '',
        photoUrl: '',
      }),
    ).toEqual({
      name: 'Fido',
      breed: null,
      photoUrl: null,
    });
  });

  it('updatePetBody no pisa una fecha que el formulario no podía mostrar', () => {
    const initial = petToForm({ ...PET, birthDate: 'mayo 2021' });
    expect(initial.birthDate).toBe('');
    expect(updatePetBody(initial, { ...initial, name: 'Otro' })).toEqual({
      name: 'Otro',
    });
  });
});
