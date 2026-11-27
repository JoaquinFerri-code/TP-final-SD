/**
 * F5 · Mapa en vivo y estado. `@ovenbird/react` se simula (en las pruebas no hay
 * Ovenbird): se verifica qué recibe (`deviceIds`, `followDeviceId`, `getToken`) y
 * cómo se muestra el estado que entrega `useDeviceStatus`. El backend es el de los
 * datos de prueba, servido por `fetch` cuando hace falta el modo "real".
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
import { createPairingCode, linkDevice } from '@/lib/devices';
import { mockFetch } from '@/lib/mocks';
import { DEMO_USER, resetMockUsers } from '@/lib/mocks/auth';
import { MOCK_VIRTUAL_DEVICE_ID, resetMockDevices } from '@/lib/mocks/devices';
import { resetMockPets } from '@/lib/mocks/pets';
import { clearSession, setAccessToken } from '@/lib/session';
import MapPage from './page';

type Zone = {
  id: string;
  center: [number, number];
  radiusM: number;
  label?: string;
};
type MapProps = {
  deviceIds: string[];
  followDeviceId?: string;
  onMarkerClick?: (id: string) => void;
  zones?: Zone[];
};
type ProviderProps = {
  baseUrl: string;
  getToken: () => Promise<string>;
  children: unknown;
};

const mockMapProps = jest.fn<void, [MapProps]>();
const mockProviderProps = jest.fn<void, [ProviderProps]>();
const mockUseDeviceStatus = jest.fn();

jest.mock('@ovenbird/react', () => {
  const React = jest.requireActual('react');
  return {
    OvenbirdProvider: (props: ProviderProps) => {
      mockProviderProps(props);
      return props.children;
    },
    DeviceMap: (props: MapProps) => {
      mockMapProps(props);
      return React.createElement('div', { 'data-testid': 'device-map' });
    },
    useDeviceStatus: (deviceId: string) => mockUseDeviceStatus(deviceId),
    OnlineBadge: ({ online }: { online: boolean }) =>
      React.createElement('span', null, online ? 'En línea' : 'Fuera de línea'),
    BatteryIndicator: ({ pct }: { pct?: number | null }) =>
      React.createElement('span', null, pct == null ? 'Sin datos' : `${pct}%`),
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
  usePathname: () => '/mapa',
  useSearchParams: () => new URLSearchParams(),
}));

const API = 'http://backend.test/api/v1';
const WAIT = { timeout: 4000 };

function minutesAgo(minutes: number): string {
  return new Date(Date.now() - minutes * 60_000).toISOString();
}

function liveStatus(dps: Record<string, unknown>, online = true) {
  const withTs = Object.fromEntries(
    Object.entries(dps).map(([k, v]) => [k, { value: v, ts: minutesAgo(0) }]),
  );
  return {
    status: { deviceId: 'x', online, lastSeenAt: minutesAgo(0), dps: withTs },
    online,
    loading: false,
    error: undefined,
  };
}

function lastMapProps(): MapProps {
  return mockMapProps.mock.calls[mockMapProps.mock.calls.length - 1][0];
}

/** Modo "real": el cliente usa `fetch`, que acá responde con los datos de prueba. */
function useBackendThroughFetch(
  override?: (path: string) => Response | undefined,
) {
  process.env.NEXT_PUBLIC_USE_MOCKS = 'false';
  process.env.NEXT_PUBLIC_API_URL = API;
  global.fetch = jest.fn((url: RequestInfo | URL, init?: RequestInit) => {
    const path = String(url).replace(API, '');
    return Promise.resolve(override?.(path) ?? mockFetch(path, init));
  }) as unknown as typeof fetch;
}

function embedTokenCalls(): number {
  return (global.fetch as jest.Mock).mock.calls.filter(([url]) =>
    String(url).endsWith('/embed-token'),
  ).length;
}

async function loginAsDemo() {
  await act(async () => {
    setAccessToken((await loginRequest(DEMO_USER)).accessToken);
  });
}

function renderMap() {
  return render(
    <SessionProvider>
      <MapPage />
    </SessionProvider>,
  );
}

beforeEach(() => {
  process.env.NEXT_PUBLIC_USE_MOCKS = 'true';
  resetMockUsers();
  resetMockPets();
  resetMockDevices({ pairingDelayMs: 0 });
  clearSession();
  jest.clearAllMocks();
  mockUseDeviceStatus.mockReturnValue(liveStatus({ collar_online: true }));
});

it('sin collares vinculados (409 NO_LINKED_DEVICES): no monta el mapa y lleva a vincular uno', async () => {
  await loginAsDemo();
  renderMap();
  expect(
    await screen.findByText(
      'Todavía no tenés ningún collar vinculado, así que no hay nada para mostrar en el mapa.',
      {},
      WAIT,
    ),
  ).toBeTruthy();
  expect(
    screen
      .getByRole('link', { name: 'Vincular un collar' })
      .getAttribute('href'),
  ).toBe('/mascotas');
  expect(screen.queryByRole('alert')).toBeNull(); // no es un error
  expect(mockProviderProps).not.toHaveBeenCalled();
  expect(mockMapProps).not.toHaveBeenCalled();
});

it('con datos de prueba: lista las mascotas con collar y muestra un aviso en lugar del mapa', async () => {
  await loginAsDemo();
  await act(() => linkDevice('pet_demo_2', MOCK_VIRTUAL_DEVICE_ID));
  renderMap();
  expect(
    await screen.findByText('Mapa no disponible con datos de prueba', {}, WAIT),
  ).toBeTruthy();
  const pets = screen.getByRole('list', { name: 'Mascotas con collar' });
  expect(within(pets).getByRole('button', { name: 'Firulais' })).toBeTruthy();
  expect(within(pets).queryByRole('button', { name: 'Michi' })).toBeNull(); // sin collar
  // La variante no necesita Ovenbird: el indicador de precisión se ve igual.
  expect(
    await screen.findByRole('heading', { name: 'Precisión del GPS' }, WAIT),
  ).toBeTruthy();
  expect(mockProviderProps).not.toHaveBeenCalled();
  expect(mockUseDeviceStatus).not.toHaveBeenCalled();
});

it('mapa: todos los collares, la elegida se centra (también tocando su punto) y getToken usa el backend', async () => {
  await loginAsDemo();
  await act(async () => {
    await linkDevice('pet_demo_2', MOCK_VIRTUAL_DEVICE_ID); // Firulais
    await createPairingCode(); // aparece mock-collar-1
    await linkDevice('pet_demo_1', 'mock-collar-1'); // Michi
  });
  useBackendThroughFetch();
  renderMap();

  await screen.findByTestId('device-map', {}, WAIT);
  expect(lastMapProps().deviceIds).toEqual([
    MOCK_VIRTUAL_DEVICE_ID,
    'mock-collar-1',
  ]);
  expect(lastMapProps().followDeviceId).toBe(MOCK_VIRTUAL_DEVICE_ID); // la primera (Firulais, la más nueva)
  expect(
    screen
      .getByRole('button', { name: 'Firulais' })
      .getAttribute('aria-pressed'),
  ).toBe('true');
  expect(
    screen.getByRole('heading', { name: 'Estado de Firulais' }),
  ).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: 'Michi' }));
  expect(lastMapProps().followDeviceId).toBe('mock-collar-1');
  expect(
    screen.getByRole('button', { name: 'Michi' }).getAttribute('aria-pressed'),
  ).toBe('true');
  expect(screen.getByRole('heading', { name: 'Estado de Michi' })).toBeTruthy();
  expect(mockUseDeviceStatus).toHaveBeenLastCalledWith('mock-collar-1');

  act(() => lastMapProps().onMarkerClick?.(MOCK_VIRTUAL_DEVICE_ID));
  expect(lastMapProps().followDeviceId).toBe(MOCK_VIRTUAL_DEVICE_ID);

  // getToken: el primer token es el que ya se pidió; después pide otro al backend.
  const provider = mockProviderProps.mock.calls[0][0];
  expect(provider.baseUrl).toBe(
    'https://iotplatform.ovenbirdconsulting.com.ar',
  );
  expect(embedTokenCalls()).toBe(1);
  const first = await act(() => provider.getToken());
  expect(first).toBe(`mock-embed.${MOCK_VIRTUAL_DEVICE_ID},mock-collar-1`);
  expect(embedTokenCalls()).toBe(1);
  await act(() => provider.getToken());
  expect(embedTokenCalls()).toBe(2);
  // Siempre la misma función: si cambiara, el SDK rearmaría el mapa.
  expect(
    new Set(mockProviderProps.mock.calls.map(([p]) => p.getToken)).size,
  ).toBe(1);
});

it('ficha: si el collar no le habla a la unidad no dice "En línea" a secas, y marca la posición vieja', async () => {
  await loginAsDemo();
  await act(() => linkDevice('pet_demo_2', MOCK_VIRTUAL_DEVICE_ID));
  mockUseDeviceStatus.mockReturnValue({
    ...liveStatus({ collar_online: false, battery_pct: 64 }),
    status: {
      deviceId: MOCK_VIRTUAL_DEVICE_ID,
      online: true,
      lastSeenAt: minutesAgo(0),
      dps: {
        collar_online: { value: false, ts: minutesAgo(0) },
        battery_pct: { value: 64, ts: minutesAgo(30) },
        location: {
          value: { fix: '3d', lat: -38.0055, lon: -57.5426, hdop: 1.2 },
          ts: minutesAgo(30),
        },
      },
    },
  });
  useBackendThroughFetch();
  renderMap();

  const card = (
    await screen.findByRole('heading', { name: 'Estado de Firulais' }, WAIT)
  ).closest('section')!;
  const status = within(card as HTMLElement);
  expect(status.getByText('Collar sin señal')).toBeTruthy();
  expect(status.getByText(/no recibe datos del collar/)).toBeTruthy();
  expect(status.getByText('Sin señal')).toBeTruthy(); // fila "Collar"
  // "En línea" solo aparece como estado de la unidad, en su fila.
  const online = status.getAllByText('En línea');
  expect(online).toHaveLength(1);
  expect(online[0].closest('dd')?.previousElementSibling?.textContent).toBe(
    'Unidad',
  );
  expect(status.getByText('Última posición hace 30 min').className).toContain(
    'live-position-stale',
  );
  expect(status.getByText('64%')).toBeTruthy();
  expect(status.getByText('-38.00550, -57.54260')).toBeTruthy();
});

it('ficha: todo conectado → "En línea"; si Ovenbird falla sin datos, muestra el error', async () => {
  await loginAsDemo();
  await act(() => linkDevice('pet_demo_2', MOCK_VIRTUAL_DEVICE_ID));
  mockUseDeviceStatus.mockReturnValue(
    liveStatus({
      collar_online: true,
      location: { fix: '3d', lat: -38, lon: -57.5 },
    }),
  );
  useBackendThroughFetch();
  const { unmount } = renderMap();
  const card = (
    await screen.findByRole('heading', { name: 'Estado de Firulais' }, WAIT)
  ).closest('section')!;
  expect(
    within(card as HTMLElement).getByText(
      'El collar y la unidad están conectados.',
    ),
  ).toBeTruthy();
  expect(
    within(card as HTMLElement).getByText('Última posición hace un momento')
      .className,
  ).not.toContain('stale');
  unmount();

  mockUseDeviceStatus.mockReturnValue({
    status: undefined,
    online: false,
    loading: false,
    error: new Error('Ovenbird 403'),
  });
  renderMap();
  expect(
    await screen.findByText('No se pudo leer el estado en vivo', {}, WAIT),
  ).toBeTruthy();
  expect(screen.getByText(/\(Ovenbird 403\)/)).toBeTruthy();
});

it('error del backend al pedir el token: se muestra con "Reintentar" y se recupera', async () => {
  await loginAsDemo();
  await act(() => linkDevice('pet_demo_2', MOCK_VIRTUAL_DEVICE_ID));
  let fail = true;
  useBackendThroughFetch((path) => {
    if (path !== '/embed-token' || !fail) return undefined;
    return new Response(
      JSON.stringify({
        type: 'about:blank',
        title: 'Ovenbird no disponible',
        status: 502,
        detail: 'Probá más tarde',
        code: 'OVENBIRD_UNAVAILABLE',
      }),
      { status: 502, headers: { 'Content-Type': 'application/problem+json' } },
    );
  });
  renderMap();
  expect(
    await screen.findByText('Ovenbird no disponible', {}, WAIT),
  ).toBeTruthy();
  expect(mockMapProps).not.toHaveBeenCalled();

  fail = false;
  fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
  await waitFor(
    () => expect(screen.getByTestId('device-map')).toBeTruthy(),
    WAIT,
  );
});

// --- F6 · Calidad de GPS --------------------------------------------------------

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function gpsQualityBody(overrides: Record<string, unknown> = {}) {
  return {
    petId: 'pet_demo_2',
    deviceId: MOCK_VIRTUAL_DEVICE_ID,
    accuracy: 'HIGH',
    accuracyM: 3,
    hdop: 1.2,
    fix: '3d',
    lastFixAt: minutesAgo(1),
    filteredCount: 3,
    filteredSince: '2026-11-27T03:00:00.000Z',
    ...overrides,
  };
}

function gpsCalls(): string[] {
  return (global.fetch as jest.Mock).mock.calls
    .map(([url]) => String(url))
    .filter((url) => /\/gps-/.test(url));
}

const liveAtHome = () =>
  liveStatus({
    collar_online: true,
    location: { fix: '3d', lat: -38.0055, lon: -57.5426, hdop: 1.2 },
  });

it('gps-quality: indicador junto al mapa y círculo de radio accuracyM, que no rearma el mapa en cada refresco de 30 s', async () => {
  jest.useFakeTimers({ advanceTimers: true });
  try {
    await loginAsDemo();
    await act(async () => {
      await linkDevice('pet_demo_2', MOCK_VIRTUAL_DEVICE_ID); // Firulais
      await createPairingCode();
      await linkDevice('pet_demo_1', 'mock-collar-1'); // Michi
    });
    mockUseDeviceStatus.mockImplementation(liveAtHome);
    useBackendThroughFetch((path) =>
      path.endsWith('/gps-quality')
        ? jsonResponse(200, gpsQualityBody())
        : undefined,
    );
    renderMap();

    const box = (
      await screen.findByRole('heading', { name: 'Precisión del GPS' }, WAIT)
    ).closest('section')!;
    const indicator = within(box as HTMLElement);
    expect(box.className).toContain('gps-high'); // verde
    expect(indicator.getByText('Precisión alta')).toBeTruthy();
    expect(indicator.getByText('±3 m · hace 1 min')).toBeTruthy();
    expect(indicator.getByText('3 lecturas descartadas hoy')).toBeTruthy();
    expect(gpsCalls()).toEqual([`${API}/pets/pet_demo_2/gps-quality`]);

    await waitFor(() => expect(lastMapProps().zones).toHaveLength(1), WAIT);
    const circle = lastMapProps().zones!;
    expect(circle[0]).toMatchObject({
      center: [-38.0055, -57.5426],
      radiusM: 3,
      label: 'Precisión ±3 m',
    });

    // Refresco de 30 s con la misma lectura: se pide otra vez, pero el círculo es el mismo array.
    await act(async () => {
      jest.advanceTimersByTime(30_000);
    });
    await waitFor(() => expect(gpsCalls()).toHaveLength(2), WAIT);
    expect(lastMapProps().zones).toBe(circle);
    const distinctZones = new Set(
      mockMapProps.mock.calls.map(([props]) => props.zones),
    );
    expect(distinctZones.size).toBe(2); // sin círculo → con círculo, y nada más

    // Otra mascota: el círculo del collar anterior se borra enseguida.
    fireEvent.click(screen.getByRole('button', { name: 'Michi' }));
    expect(
      mockMapProps.mock.calls.some(
        ([props]) =>
          props.followDeviceId === 'mock-collar-1' && props.zones?.length === 0,
      ),
    ).toBe(true);
    await waitFor(
      () => expect(gpsCalls()).toContain(`${API}/pets/pet_demo_1/gps-quality`),
      WAIT,
    );
    await waitFor(
      () =>
        expect(lastMapProps().zones?.[0]?.id).toBe('accuracy-mock-collar-1'),
      WAIT,
    );
    expect(
      screen
        .getByRole('link', { name: 'Ver el recorrido de Michi' })
        .getAttribute('href'),
    ).toBe('/mascotas/pet_demo_1/recorrido');
  } finally {
    jest.useRealTimers();
  }
});

it('gps-quality: lastFixAt de 2024 (collar simulado) se muestra como posición vieja; UNKNOWN sin círculo', async () => {
  await loginAsDemo();
  await act(() => linkDevice('pet_demo_2', MOCK_VIRTUAL_DEVICE_ID));
  mockUseDeviceStatus.mockImplementation(liveAtHome);
  let body = gpsQualityBody({
    lastFixAt: '2024-11-10T05:20:00.000Z',
    hdop: 0.9,
    accuracyM: 2.3,
  });
  useBackendThroughFetch((path) =>
    path.endsWith('/gps-quality') ? jsonResponse(200, body) : undefined,
  );
  const { unmount } = renderMap();

  expect(
    await screen.findByText(/^±2,3 m · el \d\d\/11\/2024$/, {}, WAIT),
  ).toBeTruthy();
  expect(
    screen.getByText(
      /^Posición vieja: la última lectura es el \d\d\/11\/2024\./,
    ),
  ).toBeTruthy();
  unmount();

  body = gpsQualityBody({ accuracy: 'UNKNOWN', accuracyM: null, hdop: null });
  mockMapProps.mockClear();
  renderMap();
  expect(
    await screen.findByText(
      'El collar no informa el HDOP · hace 1 min',
      {},
      WAIT,
    ),
  ).toBeTruthy();
  expect(screen.getByText('Precisión desconocida')).toBeTruthy();
  expect(
    mockMapProps.mock.calls.every(([props]) => props.zones?.length === 0),
  ).toBe(true);
});

it('gps-quality: un error se muestra sin romper la ficha en vivo', async () => {
  await loginAsDemo();
  await act(() => linkDevice('pet_demo_2', MOCK_VIRTUAL_DEVICE_ID));
  mockUseDeviceStatus.mockImplementation(liveAtHome);
  useBackendThroughFetch((path) =>
    path.endsWith('/gps-quality')
      ? new Response(
          JSON.stringify({
            type: 'about:blank',
            title: 'Ovenbird no disponible',
            status: 502,
            detail: 'Probá más tarde',
            code: 'OVENBIRD_UNAVAILABLE',
          }),
          {
            status: 502,
            headers: { 'Content-Type': 'application/problem+json' },
          },
        )
      : undefined,
  );
  renderMap();
  expect(
    await screen.findByText('Ovenbird no disponible', {}, WAIT),
  ).toBeTruthy();
  expect(
    screen.getByRole('heading', { name: 'Estado de Firulais' }),
  ).toBeTruthy();
  expect(lastMapProps().zones).toEqual([]);
});

it.each([
  [
    'sin gps-quality en variants',
    () => jsonResponse(200, { apiVersion: '1', variants: [] }),
  ],
  [
    '/capabilities con 404',
    () => jsonResponse(404, { title: 'No encontrado', status: 404 }),
  ],
])(
  'backend de otro grupo (%s): ni indicador, ni círculo, ni recorrido, y no se llama a la variante',
  async (_name, capabilities) => {
    await loginAsDemo();
    await act(() => linkDevice('pet_demo_2', MOCK_VIRTUAL_DEVICE_ID));
    mockUseDeviceStatus.mockImplementation(liveAtHome);
    useBackendThroughFetch((path) =>
      path === '/capabilities' ? capabilities() : undefined,
    );
    renderMap();

    expect(
      await screen.findByRole('heading', { name: 'Estado de Firulais' }, WAIT),
    ).toBeTruthy();
    expect(
      screen.getByText('El collar y la unidad están conectados.'),
    ).toBeTruthy();
    expect(
      screen.queryByRole('heading', { name: 'Precisión del GPS' }),
    ).toBeNull();
    expect(screen.queryByRole('link', { name: /recorrido/i })).toBeNull();
    expect(
      mockMapProps.mock.calls.every(([props]) => props.zones === undefined),
    ).toBe(true);
    expect(gpsCalls()).toEqual([]);
  },
);
