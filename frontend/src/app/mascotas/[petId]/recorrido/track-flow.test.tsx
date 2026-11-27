/**
 * F6 · Recorrido (`GET /pets/{petId}/gps-track`). El mapa de Leaflet se simula (en
 * jsdom no hay mapa): se verifica qué puntos recibe. El backend es el de los datos de
 * prueba, servido por `fetch`, con respuestas propias donde hace falta.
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
import { linkDevice } from '@/lib/devices';
import { mockFetch } from '@/lib/mocks';
import { DEMO_USER, resetMockUsers } from '@/lib/mocks/auth';
import { MOCK_VIRTUAL_DEVICE_ID, resetMockDevices } from '@/lib/mocks/devices';
import { resetMockGpsSettings } from '@/lib/mocks/gpsQuality';
import { resetMockPets } from '@/lib/mocks/pets';
import { clearSession, setAccessToken } from '@/lib/session';
import type { GpsTrackPoint } from '@/lib/types';
import PetsPage from '../../page';
import TrackPage from './page';

type TrackMapProps = {
  valid: GpsTrackPoint[];
  discarded: GpsTrackPoint[];
  showDiscarded: boolean;
};
const mockTrackMapProps = jest.fn<void, [TrackMapProps]>();

jest.mock('./TrackMap', () => {
  const React = jest.requireActual('react');
  return {
    TrackMap: (props: TrackMapProps) => {
      mockTrackMapProps(props);
      return React.createElement('div', { 'data-testid': 'track-map' });
    },
  };
});

const router = {
  replace: jest.fn(),
  push: jest.fn(),
  prefetch: jest.fn(),
  back: jest.fn(),
  refresh: jest.fn(),
};

jest.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => '/mascotas/pet_demo_2/recorrido',
  useSearchParams: () => new URLSearchParams(),
}));

const API = 'http://backend.test/api/v1';
const WAIT = { timeout: 4000 };

type Override = (
  path: string,
  init?: RequestInit,
) => Response | Promise<Response> | undefined;

function useBackendThroughFetch(override?: Override) {
  process.env.NEXT_PUBLIC_USE_MOCKS = 'false';
  process.env.NEXT_PUBLIC_API_URL = API;
  global.fetch = jest.fn((url: RequestInfo | URL, init?: RequestInit) => {
    const path = String(url).replace(API, '');
    return Promise.resolve(override?.(path, init) ?? mockFetch(path, init));
  }) as unknown as typeof fetch;
}

function calls(pattern: RegExp): URL[] {
  return (global.fetch as jest.Mock).mock.calls
    .map(([url]) => String(url))
    .filter((url) => pattern.test(url))
    .map((url) => new URL(url));
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function problemResponse(
  status: number,
  code: string,
  title: string,
): Response {
  return new Response(
    JSON.stringify({
      type: 'about:blank',
      title,
      status,
      detail: 'Detalle',
      code,
    }),
    {
      status,
      headers: { 'Content-Type': 'application/problem+json' },
    },
  );
}

function pt(minute: number, extra: Partial<GpsTrackPoint> = {}): GpsTrackPoint {
  return {
    lat: -38 + minute / 10_000,
    lon: -57.5,
    ts: `2026-11-27T14:${String(minute).padStart(2, '0')}:00.000Z`,
    hdop: 1.2,
    fix: '3d',
    accuracyM: 3,
    accuracy: 'HIGH',
    filtered: false,
    ...extra,
  };
}

const TRACK = {
  petId: 'pet_demo_2',
  from: '2026-11-27T14:00:00.000Z',
  to: '2026-11-27T15:00:00.000Z',
  summary: {
    totalPoints: 5,
    validPoints: 2,
    filteredByReason: { NO_FIX: 1, LOW_QUALITY: 1, JUMP: 1 },
  },
  points: [
    pt(0),
    pt(1, { lat: -37.9, filtered: true, reason: 'JUMP' }),
    pt(2, {
      hdop: 8,
      accuracyM: 20,
      accuracy: 'LOW',
      filtered: true,
      reason: 'LOW_QUALITY',
    }),
    pt(3),
  ],
};

/** Respuesta que no llega nunca; se corta si el pedido se cancela. */
function pending(init?: RequestInit): Promise<Response> {
  return new Promise((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () =>
      reject(new DOMException('Pedido cancelado', 'AbortError')),
    );
  });
}

async function loginWithCollar() {
  await act(async () => {
    setAccessToken((await loginRequest(DEMO_USER)).accessToken);
    await linkDevice('pet_demo_2', MOCK_VIRTUAL_DEVICE_ID); // Firulais
  });
}

function renderTrack(petId = 'pet_demo_2') {
  return render(
    <SessionProvider>
      <TrackPage params={{ petId }} />
    </SessionProvider>,
  );
}

function lastMapProps(): TrackMapProps {
  return mockTrackMapProps.mock.calls[
    mockTrackMapProps.mock.calls.length - 1
  ][0];
}

beforeEach(() => {
  process.env.NEXT_PUBLIC_USE_MOCKS = 'true';
  resetMockUsers();
  resetMockPets();
  resetMockDevices({ pairingDelayMs: 0 });
  resetMockGpsSettings();
  clearSession();
  jest.clearAllMocks();
});

it('abre con la última hora: línea con los válidos y "Mostrar descartados" en gris con el motivo', async () => {
  await loginWithCollar();
  useBackendThroughFetch((path) =>
    path.startsWith('/pets/pet_demo_2/gps-track')
      ? jsonResponse(200, TRACK)
      : undefined,
  );
  renderTrack();

  expect(
    await screen.findByRole('heading', { name: 'Recorrido de Firulais' }, WAIT),
  ).toBeTruthy();
  await screen.findByTestId('track-map', {}, WAIT);

  const [request] = calls(/\/gps-track/);
  const from = Date.parse(request.searchParams.get('from')!);
  const to = Date.parse(request.searchParams.get('to')!);
  expect(to - from).toBe(3600_000); // rango corto al abrir
  expect(Math.abs(Date.now() - to)).toBeLessThan(10_000);
  expect(request.searchParams.get('includeFiltered')).toBe('true');
  expect((screen.getByLabelText('Rango') as HTMLSelectElement).value).toBe(
    '1h',
  );
  expect(screen.queryByText(/Un rango largo puede tardar/)).toBeNull();

  const summary = screen
    .getByRole('heading', {
      name: /^Del 27\/11\/2026 \d\d:00 al 27\/11\/2026 \d\d:00$/,
    })
    .closest('section')!;
  const facts = within(summary as HTMLElement);
  expect(facts.getByText('Lecturas').nextElementSibling?.textContent).toBe('5');
  expect(facts.getByText('Válidas').nextElementSibling?.textContent).toBe('2');
  expect(
    facts.getByText('Salto imposible').nextElementSibling?.textContent,
  ).toBe('1');
  expect(
    facts.getByText(
      'Las lecturas sin fix no tienen posición, así que no se pueden dibujar.',
    ),
  ).toBeTruthy();

  expect(lastMapProps().valid.map((p) => p.ts)).toEqual([
    TRACK.points[0].ts,
    TRACK.points[3].ts,
  ]);
  expect(lastMapProps().discarded).toHaveLength(2);
  expect(lastMapProps().showDiscarded).toBe(false);
  expect(screen.queryByRole('heading', { name: 'Descartados' })).toBeNull();

  // El interruptor no vuelve a pedir nada (ya vinieron con includeFiltered=true).
  fireEvent.click(screen.getByLabelText(/Mostrar descartados/));
  expect(lastMapProps().showDiscarded).toBe(true);
  const list = screen
    .getByRole('heading', { name: 'Descartados' })
    .closest('section')!;
  expect(
    within(list as HTMLElement).getByText(
      /^Salto imposible · 27\/11\/2026 \d\d:01 · ±3 m$/,
    ),
  ).toBeTruthy();
  expect(
    within(list as HTMLElement).getByText(
      /^Baja calidad \(HDOP alto\) · 27\/11\/2026 \d\d:02 · ±20 m$/,
    ),
  ).toBeTruthy();
  expect(calls(/\/gps-track/)).toHaveLength(1);
});

it('rango largo: avisa que puede tardar, muestra la espera y se puede cancelar', async () => {
  await loginWithCollar();
  useBackendThroughFetch((path, init) => {
    if (!path.startsWith('/pets/pet_demo_2/gps-track')) return undefined;
    const url = new URL(path, 'http://x');
    const long =
      Date.parse(url.searchParams.get('to')!) -
        Date.parse(url.searchParams.get('from')!) >
      3600_000;
    return long ? pending(init) : jsonResponse(200, TRACK);
  });
  renderTrack();
  await screen.findByTestId('track-map', {}, WAIT);

  fireEvent.change(screen.getByLabelText('Rango'), { target: { value: '7d' } });
  expect(
    screen.getByText(
      /Un rango largo puede tardar: 24 horas tardan unos 9 segundos y 7 días, alrededor de un minuto\./,
    ),
  ).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Ver recorrido' }));

  expect(await screen.findByText('Buscando el recorrido…')).toBeTruthy();
  expect(screen.getByText(/^Esperando hace \d+ s\.$/)).toBeTruthy();
  expect(
    screen.getAllByText(/alrededor de un minuto/).length,
  ).toBeGreaterThanOrEqual(2); // el aviso, también durante la espera
  expect(
    (screen.getByRole('button', { name: 'Ver recorrido' }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
  const [, longRequest] = calls(/\/gps-track/);
  expect(
    Date.parse(longRequest.searchParams.get('to')!) -
      Date.parse(longRequest.searchParams.get('from')!),
  ).toBe(7 * 24 * 3600_000);

  fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
  expect(await screen.findByText(/Se canceló la búsqueda/)).toBeTruthy();
  const signal = (global.fetch as jest.Mock).mock.calls.filter(([url]) =>
    /gps-track/.test(String(url)),
  )[1][1].signal;
  expect(signal.aborted).toBe(true);
  expect(screen.queryByText('Buscando el recorrido…')).toBeNull();
});

it('fechas elegidas a mano: se validan antes de pedir (to > from, máximo 7 días)', async () => {
  await loginWithCollar();
  useBackendThroughFetch((path) =>
    path.startsWith('/pets/pet_demo_2/gps-track')
      ? jsonResponse(200, TRACK)
      : undefined,
  );
  renderTrack();
  await screen.findByTestId('track-map', {}, WAIT);

  fireEvent.change(screen.getByLabelText('Rango'), {
    target: { value: 'custom' },
  });
  const from = screen.getByLabelText('Desde') as HTMLInputElement;
  const to = screen.getByLabelText('Hasta') as HTMLInputElement;
  expect(from.value).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/); // arranca con la última hora

  fireEvent.change(to, { target: { value: from.value } });
  fireEvent.click(screen.getByRole('button', { name: 'Ver recorrido' }));
  expect(screen.getByText('Tiene que ser posterior a "Desde".')).toBeTruthy();

  fireEvent.change(from, { target: { value: '2026-11-01T10:00' } });
  fireEvent.change(to, { target: { value: '2026-11-09T10:00' } });
  expect(screen.getByText(/Un rango largo puede tardar/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Ver recorrido' }));
  expect(
    screen.getByText('El rango puede ser de 7 días como máximo.'),
  ).toBeTruthy();
  expect(calls(/\/gps-track/)).toHaveLength(1); // solo el de la primera carga

  fireEvent.change(to, { target: { value: '2026-11-01T12:00' } });
  fireEvent.click(screen.getByRole('button', { name: 'Ver recorrido' }));
  await waitFor(() => expect(calls(/\/gps-track/)).toHaveLength(2), WAIT);
  const request = calls(/\/gps-track/)[1];
  expect(request.searchParams.get('from')).toBe(
    new Date('2026-11-01T10:00').toISOString(),
  );
  expect(request.searchParams.get('to')).toBe(
    new Date('2026-11-01T12:00').toISOString(),
  );
});

it('sin posiciones en el rango; error del backend con "Reintentar"; 409 PET_HAS_NO_DEVICE', async () => {
  await loginWithCollar();
  let reply: () => Response = () =>
    jsonResponse(200, {
      ...TRACK,
      summary: { totalPoints: 0, validPoints: 0, filteredByReason: {} },
      points: [],
    });
  useBackendThroughFetch((path) =>
    path.startsWith('/pets/pet_demo_2/gps-track') ? reply() : undefined,
  );
  const { unmount } = renderTrack();
  expect(
    await screen.findByText(
      'No hay posiciones en este rango. Probá con un rango más largo.',
      {},
      WAIT,
    ),
  ).toBeTruthy();
  expect(screen.queryByTestId('track-map')).toBeNull();
  unmount();

  reply = () =>
    problemResponse(502, 'OVENBIRD_UNAVAILABLE', 'Ovenbird no disponible');
  const second = renderTrack();
  expect(
    await screen.findByText('Ovenbird no disponible', {}, WAIT),
  ).toBeTruthy();
  reply = () => jsonResponse(200, TRACK);
  fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
  await screen.findByTestId('track-map', {}, WAIT);
  second.unmount();

  reply = () => problemResponse(409, 'PET_HAS_NO_DEVICE', 'Mascota sin collar');
  renderTrack();
  expect(
    await screen.findByText(
      'Firulais ya no tiene collar, así que no hay recorrido para mostrar.',
      {},
      WAIT,
    ),
  ).toBeTruthy();
});

it('mascota sin collar o ajena: no se pide el recorrido', async () => {
  await loginWithCollar();
  useBackendThroughFetch();
  const { unmount } = renderTrack('pet_demo_1'); // Michi, sin collar
  expect(
    await screen.findByText(
      'Michi no tiene collar, así que no hay recorrido para mostrar.',
      {},
      WAIT,
    ),
  ).toBeTruthy();
  expect(
    screen
      .getByRole('link', { name: 'Vincular un collar' })
      .getAttribute('href'),
  ).toBe('/mascotas/pet_demo_1/collar');
  unmount();

  renderTrack('pet_ajena');
  expect(
    await screen.findByText('Mascota no encontrada', {}, WAIT),
  ).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull();
  expect(calls(/\/gps-track/)).toHaveLength(0);
});

it('"Recorrido" en Mis mascotas: solo para las mascotas con collar', async () => {
  await loginWithCollar();
  useBackendThroughFetch();
  render(
    <SessionProvider>
      <PetsPage />
    </SessionProvider>,
  );
  const link = await screen.findByRole(
    'link',
    { name: 'Recorrido de Firulais' },
    WAIT,
  );
  expect(link.getAttribute('href')).toBe('/mascotas/pet_demo_2/recorrido');
  expect(screen.queryByRole('link', { name: 'Recorrido de Michi' })).toBeNull();
});

it('backend de otro grupo sin gps-quality: ni el enlace ni la pantalla, y no se llama a la variante', async () => {
  await loginWithCollar();
  useBackendThroughFetch((path) =>
    path === '/capabilities'
      ? jsonResponse(200, { apiVersion: '1', variants: ['otra-variante'] })
      : undefined,
  );
  const list = render(
    <SessionProvider>
      <PetsPage />
    </SessionProvider>,
  );
  expect(
    await screen.findByRole('link', { name: 'Collar de Firulais' }, WAIT),
  ).toBeTruthy();
  expect(screen.queryByRole('link', { name: /^Recorrido/ })).toBeNull();
  list.unmount();

  renderTrack();
  expect(
    await screen.findByText(/no ofrece la calidad de GPS/, {}, WAIT),
  ).toBeTruthy();
  expect(screen.queryByTestId('track-map')).toBeNull();
  expect(calls(/\/gps-/)).toHaveLength(0);
  expect(calls(/\/pets\/pet_demo_2$/)).toHaveLength(0); // ni siquiera pide la mascota
});

// --- Umbrales del filtro (B9) ------------------------------------------------

function putCalls(): { url: string; body: unknown }[] {
  return (global.fetch as jest.Mock).mock.calls
    .filter(
      ([url, init]) =>
        /\/gps-settings$/.test(String(url)) && init?.method === 'PUT',
    )
    .map(([url, init]) => ({ url: String(url), body: JSON.parse(init.body) }));
}

/** Número de la fila del resumen (`<dt>` con el texto, `<dd>` al lado). */
function summaryValue(label: string): number {
  return Number(
    screen.getByText(label, { selector: 'dt' }).nextElementSibling?.textContent,
  );
}

it('umbrales: muestra los vigentes, valida los rangos en el navegador y al guardar reclasifica el mismo rango', async () => {
  await loginWithCollar();
  useBackendThroughFetch(); // todo con los datos de prueba, que clasifican con los umbrales guardados
  renderTrack();

  expect(
    await screen.findByText(
      'HDOP máximo 5 · Velocidad máxima 60 km/h',
      {},
      WAIT,
    ),
  ).toBeTruthy();
  expect(screen.getByText(/valores por defecto del servidor/)).toBeTruthy();
  await screen.findByTestId('track-map', {}, WAIT);
  const lowBefore = summaryValue('Baja calidad (HDOP alto)');

  fireEvent.click(screen.getByRole('button', { name: 'Cambiar umbrales' }));
  expect(
    screen.getByText(/Se aplica a todo el recorrido, también al ya pasado/),
  ).toBeTruthy();
  const hdop = screen.getByLabelText('HDOP máximo') as HTMLInputElement;
  const speed = screen.getByLabelText(
    'Velocidad máxima (km/h)',
  ) as HTMLInputElement;
  expect(hdop.value).toBe('5');
  expect(speed.value).toBe('60');

  // Fuera de rango: error en cada campo y no se manda nada.
  fireEvent.change(hdop, { target: { value: '0,5' } });
  fireEvent.change(speed, { target: { value: '200' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
  expect(screen.getByText('Tiene que estar entre 1 y 20.')).toBeTruthy();
  expect(screen.getByText('Tiene que estar entre 5 y 150.')).toBeTruthy();
  expect(hdop.getAttribute('aria-invalid')).toBe('true');
  expect(speed.getAttribute('aria-invalid')).toBe('true');
  expect(putCalls()).toHaveLength(0);

  // Válidos: PUT con los dos números y se vuelve a pedir el mismo rango.
  fireEvent.change(hdop, { target: { value: '2' } });
  fireEvent.change(speed, { target: { value: '60' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
  expect(
    await screen.findByText(
      /Umbrales guardados\. Se vuelve a clasificar el recorrido/,
      {},
      WAIT,
    ),
  ).toBeTruthy();
  expect(putCalls()).toEqual([
    {
      url: `${API}/pets/pet_demo_2/gps-settings`,
      body: { maxHdop: 2, maxSpeedKmh: 60 },
    },
  ]);
  await waitFor(() => expect(calls(/\/gps-track/)).toHaveLength(2), WAIT);
  const [first, second] = calls(/\/gps-track/);
  expect(second.searchParams.get('from')).toBe(first.searchParams.get('from'));
  expect(second.searchParams.get('to')).toBe(first.searchParams.get('to'));

  // El recorrido llega clasificado con HDOP máx. 2: más lecturas de baja calidad.
  await waitFor(
    () =>
      expect(summaryValue('Baja calidad (HDOP alto)')).toBeGreaterThan(
        lowBefore,
      ),
    WAIT,
  );
  expect(
    screen.getByText('HDOP máximo 2 · Velocidad máxima 60 km/h'),
  ).toBeTruthy();
  expect(screen.getByText(/^Cambiados el /)).toBeTruthy();
});

it('umbrales: los errores del backend (400) van debajo de cada campo y no se vuelve a pedir el recorrido', async () => {
  await loginWithCollar();
  useBackendThroughFetch((path, init) => {
    if (path.startsWith('/pets/pet_demo_2/gps-track'))
      return jsonResponse(200, TRACK);
    if (path === '/pets/pet_demo_2/gps-settings' && init?.method === 'PUT') {
      return new Response(
        JSON.stringify({
          type: 'about:blank',
          title: 'Datos inválidos',
          status: 400,
          detail: 'Uno o más campos no son válidos',
          code: 'VALIDATION_ERROR',
          errors: [
            {
              field: 'maxHdop',
              message: 'maxHdop tiene que ser un número entre 1 y 20',
            },
            {
              field: 'maxSpeedKmh',
              message: 'maxSpeedKmh tiene que ser un número entre 5 y 150',
            },
          ],
        }),
        {
          status: 400,
          headers: { 'Content-Type': 'application/problem+json' },
        },
      );
    }
    return undefined;
  });
  renderTrack();

  fireEvent.click(
    await screen.findByRole('button', { name: 'Cambiar umbrales' }, WAIT),
  );
  await screen.findByTestId('track-map', {}, WAIT);
  fireEvent.change(screen.getByLabelText('HDOP máximo'), {
    target: { value: '3' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

  const hdopError = await screen.findByText(
    'maxHdop tiene que ser un número entre 1 y 20',
    {},
    WAIT,
  );
  expect(hdopError.id).toBe(
    screen
      .getByLabelText('HDOP máximo')
      .getAttribute('aria-describedby')
      ?.split(' ')[1],
  );
  expect(
    screen.getByText('maxSpeedKmh tiene que ser un número entre 5 y 150'),
  ).toBeTruthy();
  expect(screen.queryByText(/Umbrales guardados/)).toBeNull();
  expect(calls(/\/gps-track/)).toHaveLength(1);
});

it('umbrales: un backend con la variante pero sin /gps-settings (404) no rompe el recorrido', async () => {
  await loginWithCollar();
  useBackendThroughFetch((path) => {
    if (path.startsWith('/pets/pet_demo_2/gps-track'))
      return jsonResponse(200, TRACK);
    if (path === '/pets/pet_demo_2/gps-settings')
      return problemResponse(404, 'NOT_FOUND', 'Recurso no encontrado');
    return undefined;
  });
  renderTrack();

  expect(
    await screen.findByText(
      /no permite cambiar los umbrales del filtro/,
      {},
      WAIT,
    ),
  ).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Cambiar umbrales' })).toBeNull();
  expect(await screen.findByTestId('track-map', {}, WAIT)).toBeTruthy();
});
