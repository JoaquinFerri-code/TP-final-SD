/**
 * F3 · Mascotas: listado paginado, alta, edición y baja con confirmación propia,
 * con los datos de prueba (y con un backend simulado para los errores).
 */
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { SessionProvider } from '@/components/SessionProvider';
import { loginRequest, registerRequest } from '@/lib/auth';
import { resetMockUsers, DEMO_USER } from '@/lib/mocks/auth';
import { resetMockPets } from '@/lib/mocks/pets';
import { createPet, getPet, listPets } from '@/lib/pets';
import { clearSession, setAccessToken } from '@/lib/session';
import EditPetPage from './[petId]/editar/page';
import NewPetPage from './nueva/page';
import PetsPage from './page';

const router = {
  replace: jest.fn(),
  push: jest.fn(),
  prefetch: jest.fn(),
  back: jest.fn(),
  refresh: jest.fn(),
};

jest.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => '/mascotas',
  useSearchParams: () => new URLSearchParams(),
}));

const WAIT = { timeout: 4000 };

function renderPage(page: React.ReactNode) {
  return render(<SessionProvider>{page}</SessionProvider>);
}

function type(label: string | RegExp, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

async function loginAs(email?: string) {
  await act(async () => {
    const token = email
      ? await registerRequest({ email, password: '12345678', name: 'Prueba' })
      : await loginRequest(DEMO_USER);
    setAccessToken(token.accessToken);
  });
}

beforeEach(() => {
  process.env.NEXT_PUBLIC_USE_MOCKS = 'true';
  resetMockUsers();
  resetMockPets();
  clearSession();
  jest.clearAllMocks();
});

it('lista las mascotas con sus datos y el estado del collar', async () => {
  await loginAs();
  renderPage(<PetsPage />);

  const items = await screen.findAllByRole('listitem', {}, WAIT);
  expect(
    items.map((li) => within(li).getByRole('heading').textContent),
  ).toEqual(['Firulais', 'Michi']);
  expect(within(items[0]).getByText('Perro · Mestizo')).toBeTruthy();
  expect(within(items[0]).getByText('Nació el 10/05/2021')).toBeTruthy();
  expect(within(items[0]).getByText('Sin collar')).toBeTruthy();
  expect(
    screen.getByRole('link', { name: 'Editar Firulais' }).getAttribute('href'),
  ).toBe('/mascotas/pet_demo_2/editar');
  expect(
    screen.getByRole('link', { name: 'Agregar mascota' }).getAttribute('href'),
  ).toBe('/mascotas/nueva');
  expect(screen.queryByRole('navigation', { name: 'Páginas' })).toBeNull(); // una sola página
});

it('alta: valida en el navegador y guarda', async () => {
  await loginAs('alta@example.com');
  renderPage(<NewPetPage />);

  fireEvent.click(await screen.findByRole('button', { name: 'Guardar' }, WAIT));
  expect(screen.getByText('Ingresá el nombre.')).toBeTruthy();
  expect(screen.getByText('Elegí la especie.')).toBeTruthy();
  expect(router.push).not.toHaveBeenCalled();

  type('Nombre', '  Luna ');
  type('Especie', 'cat');
  type('Raza (opcional)', 'Persa');
  type('Fecha de nacimiento (opcional)', '2022-02-01');
  type('Foto (opcional)', 'javascript:alert(1)');
  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
  expect(
    screen.getByText('Tiene que ser una dirección http:// o https://.'),
  ).toBeTruthy();

  type('Foto (opcional)', '');
  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
  await waitFor(
    () => expect(router.push).toHaveBeenCalledWith('/mascotas'),
    WAIT,
  );

  const { data } = await act(() => listPets(1));
  expect(data).toEqual([
    expect.objectContaining({
      name: 'Luna',
      species: 'cat',
      breed: 'Persa',
      birthDate: '2022-02-01',
      photoUrl: null,
    }),
  ]);
});

it('alta: los errors[] de un 400 del backend se muestran en cada campo', async () => {
  await loginAs('largo@example.com');
  renderPage(<NewPetPage />);

  await screen.findByLabelText('Nombre', {}, WAIT);
  type('Nombre', 'Toby');
  // Forzar un 400 del backend que el navegador no detecta: una especie de más de 50 caracteres.
  const select = screen.getByLabelText('Especie') as HTMLSelectElement;
  const option = document.createElement('option');
  option.value = 'x'.repeat(51);
  select.appendChild(option);
  fireEvent.change(select, { target: { value: option.value } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

  expect(
    await screen.findByText(
      'species must be shorter than or equal to 50 characters',
      {},
      WAIT,
    ),
  ).toBeTruthy();
  expect(select.getAttribute('aria-invalid')).toBe('true');
  expect(router.push).not.toHaveBeenCalled();
});

it('edición: carga la mascota, manda solo lo que cambió y vuelve al listado', async () => {
  await loginAs();
  renderPage(<EditPetPage params={{ petId: 'pet_demo_2' }} />);

  expect(
    await screen.findByRole('heading', { name: 'Editar a Firulais' }, WAIT),
  ).toBeTruthy();
  expect((screen.getByLabelText('Nombre') as HTMLInputElement).value).toBe(
    'Firulais',
  );
  expect((screen.getByLabelText('Especie') as HTMLSelectElement).value).toBe(
    'dog',
  );
  expect(
    (
      screen.getByLabelText(
        'Fecha de nacimiento (opcional)',
      ) as HTMLInputElement
    ).value,
  ).toBe('2021-05-10');

  type('Nombre', 'Fido');
  type('Raza (opcional)', '');
  fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
  await waitFor(
    () => expect(router.push).toHaveBeenCalledWith('/mascotas'),
    WAIT,
  );

  const pet = await act(() => getPet('pet_demo_2'));
  expect(pet).toMatchObject({
    name: 'Fido',
    breed: null,
    species: 'dog',
    birthDate: '2021-05-10',
  });
});

it('edición: conserva una especie fuera de dog/cat/other', async () => {
  await loginAs('huron@example.com');
  const pet = await act(() => createPet({ name: 'Toby', species: 'hurón' }));
  renderPage(<EditPetPage params={{ petId: pet.id }} />);

  const select = (await screen.findByLabelText(
    'Especie',
    {},
    WAIT,
  )) as HTMLSelectElement;
  expect(select.value).toBe('hurón');
  expect(within(select).getByRole('option', { name: 'hurón' })).toBeTruthy();
});

it('edición: una mascota inexistente o ajena muestra el 404 sin "Reintentar"', async () => {
  await loginAs('ajena@example.com');
  renderPage(<EditPetPage params={{ petId: 'pet_demo_2' }} />); // es del usuario demo

  expect(
    await screen.findByText('Mascota no encontrada', {}, WAIT),
  ).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull();
  expect(
    screen
      .getByRole('link', { name: 'Volver a Mis mascotas' })
      .getAttribute('href'),
  ).toBe('/mascotas');
});

it('baja: pide confirmación con un diálogo propio; cancelar no borra', async () => {
  await loginAs();
  renderPage(<PetsPage />);

  const trigger = await screen.findByRole(
    'button',
    { name: 'Borrar Firulais' },
    WAIT,
  );
  trigger.focus(); // como con el teclado (fireEvent.click no mueve el foco)
  fireEvent.click(trigger);
  const dialog = screen.getByRole('alertdialog', {
    name: '¿Borrar a Firulais?',
  });
  expect(document.activeElement).toBe(
    within(dialog).getByRole('button', { name: 'Cancelar' }),
  );

  // Escape cierra sin borrar y devuelve el foco al botón.
  fireEvent.keyDown(dialog, { key: 'Escape' });
  expect(screen.queryByRole('alertdialog')).toBeNull();
  expect(document.activeElement).toBe(trigger);

  fireEvent.click(trigger);
  fireEvent.click(
    within(screen.getByRole('alertdialog')).getByRole('button', {
      name: 'Borrar',
    }),
  );

  expect(
    await screen.findByText('Se borró a Firulais.', {}, WAIT),
  ).toBeTruthy();
  await waitFor(
    () => expect(screen.getAllByRole('listitem')).toHaveLength(1),
    WAIT,
  );
  expect(screen.queryByText('Firulais')).toBeNull();
  expect(screen.getByText('Michi')).toBeTruthy();
});

it('paginación: 21 mascotas en dos páginas; al borrar la única de la página 2 vuelve a la 1', async () => {
  await loginAs('muchas@example.com');
  await act(async () => {
    await Promise.all(
      Array.from({ length: 21 }, (_, i) =>
        createPet({ name: `Mascota ${i + 1}`, species: 'dog' }),
      ),
    );
  });
  renderPage(<PetsPage />);

  const pager = await screen.findByRole(
    'navigation',
    { name: 'Páginas' },
    WAIT,
  );
  expect(within(pager).getByText('Página 1 de 2 · 21 mascotas')).toBeTruthy();
  expect(screen.getAllByRole('listitem')).toHaveLength(20);
  expect(
    (
      within(pager).getByRole('button', {
        name: 'Anterior',
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(true);

  fireEvent.click(within(pager).getByRole('button', { name: 'Siguiente' }));
  expect(
    await screen.findByText('Página 2 de 2 · 21 mascotas', {}, WAIT),
  ).toBeTruthy();
  const [last] = screen.getAllByRole('listitem');
  const name = within(last).getByRole('heading').textContent!;

  fireEvent.click(within(last).getByRole('button', { name: `Borrar ${name}` }));
  fireEvent.click(
    within(screen.getByRole('alertdialog')).getByRole('button', {
      name: 'Borrar',
    }),
  );

  await waitFor(
    () => expect(screen.getAllByRole('listitem')).toHaveLength(20),
    WAIT,
  );
  expect(screen.queryByRole('navigation', { name: 'Páginas' })).toBeNull(); // quedaron 20: una página
});

describe('errores del backend', () => {
  const API = 'http://backend.test/api/v1';
  let failPets = true;
  let failDelete = true;

  function json(status: number, body: unknown) {
    return Promise.resolve(
      new Response(JSON.stringify(body), {
        status,
        headers: {
          'Content-Type':
            status >= 400 ? 'application/problem+json' : 'application/json',
        },
      }),
    );
  }

  const pet = {
    id: 'p1',
    name: 'Rocco',
    species: 'dog',
    breed: null,
    birthDate: null,
    photoUrl: null,
    deviceId: 'dev-1',
    createdAt: '2026-11-20T12:00:00Z',
    updatedAt: '2026-11-20T12:00:00Z',
  };

  beforeEach(() => {
    process.env.NEXT_PUBLIC_USE_MOCKS = 'false';
    process.env.NEXT_PUBLIC_API_URL = API;
    failPets = true;
    failDelete = true;
    global.fetch = jest.fn((url: string, init: RequestInit) => {
      const path = url.replace(API, '').split('?')[0];
      if (path === '/auth/me')
        return json(200, { id: 'u1', email: 'a@b.c', name: 'A' });
      if (path === '/capabilities')
        return json(200, { apiVersion: '1', variants: [] });
      if (path === '/pets' && failPets)
        return json(503, {
          title: 'Servicio no disponible',
          detail: 'Probá más tarde.',
          status: 503,
          code: 'X',
        });
      if (path === '/pets')
        return json(200, {
          data: [pet],
          meta: { page: 1, limit: 20, total: 1 },
        });
      if (path === '/pets/p1' && init.method === 'DELETE' && failDelete)
        return json(500, {
          title: 'Error interno',
          detail: 'Falló el borrado.',
          status: 500,
          code: 'INTERNAL_ERROR',
        });
      return json(404, {
        title: 'No encontrado',
        detail: '',
        status: 404,
        code: 'NOT_FOUND',
      });
    }) as unknown as typeof fetch;
    setAccessToken('tok');
  });

  it('el listado muestra el error y "Reintentar" vuelve a pedirlo', async () => {
    renderPage(<PetsPage />);
    expect(
      await screen.findByText('Servicio no disponible', {}, WAIT),
    ).toBeTruthy();
    expect(screen.getByText('Probá más tarde.')).toBeTruthy();

    failPets = false;
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText('Rocco', {}, WAIT)).toBeTruthy();
    expect(screen.getByText('Con collar')).toBeTruthy();
  });

  it('si el borrado falla, el error se ve en el diálogo y se puede cancelar', async () => {
    failPets = false;
    renderPage(<PetsPage />);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Borrar Rocco' }, WAIT),
    );

    const dialog = screen.getByRole('alertdialog');
    expect(
      within(dialog).getByText(
        'Su collar queda desvinculado y se puede usar con otra mascota.',
      ),
    ).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Borrar' }));
    expect(
      await within(dialog).findByText('Falló el borrado.', {}, WAIT),
    ).toBeTruthy();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.getByText('Rocco')).toBeTruthy();
  });
});
