/**
 * F4 · Emparejar y vincular collar: código con cuenta regresiva, lista de
 * `GET /devices`, vincular, los mensajes de cada `409` y desvincular con
 * confirmación propia. Con los datos de prueba (y un backend simulado para el
 * código vencido).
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
import { loginRequest } from '@/lib/auth';
import {
  createPairingCode,
  linkDevice,
  listDevices,
  unlinkDevice,
} from '@/lib/devices';
import { DEMO_USER, resetMockUsers } from '@/lib/mocks/auth';
import { MOCK_VIRTUAL_DEVICE_ID, resetMockDevices } from '@/lib/mocks/devices';
import { resetMockPets } from '@/lib/mocks/pets';
import { getPet } from '@/lib/pets';
import { clearSession, setAccessToken } from '@/lib/session';
import PetsPage from '../../page';
import PetDevicePage from './page';

const router = {
  replace: jest.fn(),
  push: jest.fn(),
  prefetch: jest.fn(),
  back: jest.fn(),
  refresh: jest.fn(),
};

jest.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => '/mascotas/pet_demo_2/collar',
  useSearchParams: () => new URLSearchParams(),
}));

const WAIT = { timeout: 4000 };

function renderDevicePage(petId = 'pet_demo_2') {
  return render(
    <SessionProvider>
      <PetDevicePage params={{ petId }} />
    </SessionProvider>,
  );
}

async function loginAsDemo() {
  await act(async () => {
    setAccessToken((await loginRequest(DEMO_USER)).accessToken);
  });
}

function devicesList() {
  return screen.getByRole('list', { name: 'Collares' });
}

beforeEach(() => {
  process.env.NEXT_PUBLIC_USE_MOCKS = 'true';
  resetMockUsers();
  resetMockPets();
  resetMockDevices({ pairingDelayMs: 0 });
  clearSession();
  jest.clearAllMocks();
});

it('el listado de mascotas lleva a la pantalla del collar', async () => {
  await loginAsDemo();
  render(
    <SessionProvider>
      <PetsPage />
    </SessionProvider>,
  );
  const link = await screen.findByRole(
    'link',
    { name: 'Collar de Firulais' },
    WAIT,
  );
  expect(link.getAttribute('href')).toBe('/mascotas/pet_demo_2/collar');
});

it('emparejar: muestra el código, la cuenta regresiva y los pasos; el collar aparece y se vincula', async () => {
  await loginAsDemo();
  renderDevicePage();

  expect(
    await screen.findByRole('heading', { name: 'Collar de Firulais' }, WAIT),
  ).toBeTruthy();
  expect(screen.getByText('Firulais todavía no tiene collar.')).toBeTruthy();
  expect(
    await screen.findByText(
      'Todavía no aparece ningún collar. Generá un código y emparejá el collar con la app.',
      {},
      WAIT,
    ),
  ).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: 'Emparejar collar' }));
  expect(
    await screen.findByText('Código de emparejamiento', {}, WAIT),
  ).toBeTruthy();
  expect(screen.getByText(/^[A-Z0-9]{3}-[A-Z0-9]{3}$/)).toBeTruthy();
  expect(
    screen.getByText(/^Vence en (10:00|9:5\d) · sirve una sola vez$/),
  ).toBeTruthy();
  expect(screen.getByText('Ovenbird Smart')).toBeTruthy();

  // El usuario ingresó el código en la app: el collar aparece al actualizar la lista.
  fireEvent.click(screen.getByRole('button', { name: 'Actualizar lista' }));
  const linkButton = await screen.findByRole(
    'button',
    { name: 'Vincular Collar de Firulais a Firulais' },
    WAIT,
  );
  expect(within(devicesList()).getByText('En línea')).toBeTruthy();

  fireEvent.click(linkButton);
  expect(
    await screen.findByText(
      'Listo: Collar de Firulais quedó vinculado a Firulais.',
      {},
      WAIT,
    ),
  ).toBeTruthy();
  expect(screen.queryByText('Código de emparejamiento')).toBeNull(); // ya no hace falta
  expect(screen.getByRole('button', { name: 'Desvincular' })).toBeTruthy();
  await waitFor(
    () =>
      expect(
        within(devicesList()).getByText('Vinculado a Firulais'),
      ).toBeTruthy(),
    WAIT,
  );

  const pet = await act(() => getPet('pet_demo_2'));
  expect(pet.deviceId).toBe('mock-collar-1');
});

it('desvincular: pide confirmación y deja la mascota sin collar', async () => {
  await loginAsDemo();
  await act(() => linkDevice('pet_demo_2', MOCK_VIRTUAL_DEVICE_ID));
  renderDevicePage();

  // Collar actual con su nombre (de GET /devices) y estado.
  await waitFor(
    () =>
      expect(screen.getAllByText('Dispositivo virtual').length).toBeGreaterThan(
        0,
      ),
    WAIT,
  );
  expect(screen.queryByRole('button', { name: 'Emparejar collar' })).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: 'Desvincular' }));
  const dialog = screen.getByRole('alertdialog');
  expect(
    within(dialog).getByText('¿Desvincular el collar de Firulais?'),
  ).toBeTruthy();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
  expect(screen.queryByRole('alertdialog')).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: 'Desvincular' }));
  fireEvent.click(
    within(screen.getByRole('alertdialog')).getByRole('button', {
      name: 'Desvincular',
    }),
  );

  expect(
    await screen.findByText('Se desvinculó el collar de Firulais.', {}, WAIT),
  ).toBeTruthy();
  expect(screen.queryByRole('alertdialog')).toBeNull();
  expect(screen.getByText('Firulais todavía no tiene collar.')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Emparejar collar' })).toBeTruthy();
  // El virtual no pasó por un código: deja de verse (regla 3).
  await waitFor(
    () => expect(screen.queryByRole('list', { name: 'Collares' })).toBeNull(),
    WAIT,
  );
});

it('desvincular un collar que otra pestaña ya desvinculó (404): se toma como hecho', async () => {
  await loginAsDemo();
  await act(() => linkDevice('pet_demo_2', MOCK_VIRTUAL_DEVICE_ID));
  renderDevicePage();
  fireEvent.click(
    await screen.findByRole('button', { name: 'Desvincular' }, WAIT),
  );

  await act(() => unlinkDevice('pet_demo_2'));
  fireEvent.click(
    within(screen.getByRole('alertdialog')).getByRole('button', {
      name: 'Desvincular',
    }),
  );

  expect(
    await screen.findByText('Firulais ya no tenía collar.', {}, WAIT),
  ).toBeTruthy();
  expect(screen.queryByRole('alertdialog')).toBeNull();
  expect(screen.getByText('Firulais todavía no tiene collar.')).toBeTruthy();
});

it('409 DEVICE_ALREADY_LINKED: mensaje claro y la lista muestra que lo tiene otra mascota', async () => {
  await loginAsDemo();
  await act(() => createPairingCode());
  renderDevicePage('pet_demo_2');
  const button = await screen.findByRole(
    'button',
    { name: /^Vincular Collar nuevo 1/ },
    WAIT,
  );

  // Mientras tanto, desde otra pestaña, el collar se vinculó a Michi.
  await act(async () => {
    const [device] = (await listDevices()).data;
    await linkDevice('pet_demo_1', device.deviceId);
  });

  fireEvent.click(button);
  expect(
    await screen.findByText('Ese collar ya está vinculado', {}, WAIT),
  ).toBeTruthy();
  expect(
    screen.getByText(/Si es de otra mascota tuya, desvinculalo desde ella/),
  ).toBeTruthy();
  await waitFor(
    () =>
      expect(
        within(devicesList()).getByText('Vinculado a otra mascota'),
      ).toBeTruthy(),
    WAIT,
  );
});

it('409 PET_ALREADY_HAS_DEVICE: mensaje claro y muestra el collar que tiene', async () => {
  await loginAsDemo();
  await act(() => createPairingCode());
  renderDevicePage('pet_demo_2');
  const button = await screen.findByRole(
    'button',
    { name: /^Vincular Collar nuevo 1/ },
    WAIT,
  );

  await act(() => linkDevice('pet_demo_2', MOCK_VIRTUAL_DEVICE_ID));

  fireEvent.click(button);
  expect(
    await screen.findByText('Firulais ya tiene collar', {}, WAIT),
  ).toBeTruthy();
  expect(
    screen.getByText('Desvinculá el collar actual antes de vincular otro.'),
  ).toBeTruthy();
  await waitFor(
    () =>
      expect(screen.getByRole('button', { name: 'Desvincular' })).toBeTruthy(),
    WAIT,
  );
  await waitFor(
    () =>
      expect(
        screen.getByText(
          'Para usar otro collar, primero desvinculá el actual.',
        ),
      ).toBeTruthy(),
    WAIT,
  );
  expect(
    (
      screen.getByRole('button', {
        name: /^Vincular Collar nuevo 1/,
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(true);
});

it('mascota ajena o inexistente: 404 sin "Reintentar"', async () => {
  await loginAsDemo();
  renderDevicePage('pet_ajena');
  expect(
    await screen.findByText('Mascota no encontrada', {}, WAIT),
  ).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull();
  expect(
    screen.getByRole('link', { name: 'Volver a Mis mascotas' }),
  ).toBeTruthy();
});

describe('con un backend simulado', () => {
  const API = 'http://backend.test/api/v1';
  const PET = {
    id: 'p1',
    name: 'Toby',
    species: 'dog',
    deviceId: null,
    createdAt: '2026-11-20T12:00:00.000Z',
    updatedAt: '2026-11-20T12:00:00.000Z',
  };
  const ok = (body: unknown, status = 200) =>
    Promise.resolve(
      new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

  beforeEach(() => {
    process.env.NEXT_PUBLIC_USE_MOCKS = 'false';
    process.env.NEXT_PUBLIC_API_URL = API;
  });

  function backend(routes: Record<string, () => Promise<Response>>) {
    global.fetch = jest.fn((url: string, init?: RequestInit) => {
      const key = `${init?.method ?? 'GET'} ${url.replace(API, '').split('?')[0]}`;
      const route = routes[key];
      if (route) return route();
      if (key === 'GET /auth/me')
        return ok({ id: 'u1', email: 'a@b.c', name: 'A' });
      if (key === 'GET /capabilities')
        return ok({ apiVersion: '1', variants: [] });
      return ok(
        { title: 'No encontrado', status: 404, detail: key, code: 'NOT_FOUND' },
        404,
      );
    }) as unknown as typeof fetch;
  }

  it('código vencido: lo avisa y ofrece generar otro', async () => {
    backend({
      'GET /pets/p1': () => ok(PET),
      'GET /devices': () =>
        ok({ data: [], meta: { page: 1, limit: 100, total: 0 } }),
      'POST /pairing-codes': () =>
        ok({ code: 'ABC123', expiresAt: '2020-01-01T00:00:00.000Z' }, 201),
    });
    setAccessToken('tok');
    renderDevicePage('p1');

    fireEvent.click(
      await screen.findByRole('button', { name: 'Emparejar collar' }, WAIT),
    );
    expect(
      await screen.findByText(
        'El código venció. Si todavía no lo ingresaste en la app, generá otro.',
        {},
        WAIT,
      ),
    ).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Generar otro código' }),
    ).toBeTruthy();
  });

  it('error de Ovenbird al pedir la lista: se muestra con "Reintentar"', async () => {
    backend({
      'GET /pets/p1': () => ok(PET),
      'GET /devices': () =>
        ok(
          {
            title: 'Ovenbird no disponible',
            status: 502,
            detail: 'No se pudo comunicar con Ovenbird.',
            code: 'OVENBIRD_UNAVAILABLE',
          },
          502,
        ),
    });
    setAccessToken('tok');
    renderDevicePage('p1');

    expect(
      await screen.findByText('Ovenbird no disponible', {}, WAIT),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeTruthy();
  });
});
