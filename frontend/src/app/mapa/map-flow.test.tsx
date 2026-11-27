/**
 * F5 · Mapa en vivo y estado. `@ovenbird/react` se simula (en las pruebas no hay
 * Ovenbird): se verifica qué recibe (`deviceIds`, `followDeviceId`, `getToken`) y
 * cómo se muestra el estado que entrega `useDeviceStatus`. El backend es el de los
 * datos de prueba, servido por `fetch` cuando hace falta el modo "real".
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { SessionProvider } from '@/components/SessionProvider';
import { loginRequest } from '@/lib/auth';
import { createPairingCode, linkDevice } from '@/lib/devices';
import { mockFetch } from '@/lib/mocks';
import { DEMO_USER, resetMockUsers } from '@/lib/mocks/auth';
import { MOCK_VIRTUAL_DEVICE_ID, resetMockDevices } from '@/lib/mocks/devices';
import { resetMockPets } from '@/lib/mocks/pets';
import { clearSession, setAccessToken } from '@/lib/session';
import MapPage from './page';

type MapProps = { deviceIds: string[]; followDeviceId?: string; onMarkerClick?: (id: string) => void };
type ProviderProps = { baseUrl: string; getToken: () => Promise<string>; children: unknown };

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

const router = { replace: jest.fn(), push: jest.fn(), prefetch: jest.fn(), back: jest.fn(), refresh: jest.fn() };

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
  const withTs = Object.fromEntries(Object.entries(dps).map(([k, v]) => [k, { value: v, ts: minutesAgo(0) }]));
  return { status: { deviceId: 'x', online, lastSeenAt: minutesAgo(0), dps: withTs }, online, loading: false, error: undefined };
}

function lastMapProps(): MapProps {
  return mockMapProps.mock.calls[mockMapProps.mock.calls.length - 1][0];
}

/** Modo "real": el cliente usa `fetch`, que acá responde con los datos de prueba. */
function useBackendThroughFetch(override?: (path: string) => Response | undefined) {
  process.env.NEXT_PUBLIC_USE_MOCKS = 'false';
  process.env.NEXT_PUBLIC_API_URL = API;
  global.fetch = jest.fn((url: RequestInfo | URL, init?: RequestInit) => {
    const path = String(url).replace(API, '');
    return Promise.resolve(override?.(path) ?? mockFetch(path, init));
  }) as unknown as typeof fetch;
}

function embedTokenCalls(): number {
  return (global.fetch as jest.Mock).mock.calls.filter(([url]) => String(url).endsWith('/embed-token')).length;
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
  expect(screen.getByRole('link', { name: 'Vincular un collar' }).getAttribute('href')).toBe('/mascotas');
  expect(screen.queryByRole('alert')).toBeNull(); // no es un error
  expect(mockProviderProps).not.toHaveBeenCalled();
  expect(mockMapProps).not.toHaveBeenCalled();
});

it('con datos de prueba: lista las mascotas con collar y muestra un aviso en lugar del mapa', async () => {
  await loginAsDemo();
  await act(() => linkDevice('pet_demo_2', MOCK_VIRTUAL_DEVICE_ID));
  renderMap();
  expect(await screen.findByText('Mapa no disponible con datos de prueba', {}, WAIT)).toBeTruthy();
  const pets = screen.getByRole('list', { name: 'Mascotas con collar' });
  expect(within(pets).getByRole('button', { name: 'Firulais' })).toBeTruthy();
  expect(within(pets).queryByRole('button', { name: 'Michi' })).toBeNull(); // sin collar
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
  expect(lastMapProps().deviceIds).toEqual([MOCK_VIRTUAL_DEVICE_ID, 'mock-collar-1']);
  expect(lastMapProps().followDeviceId).toBe(MOCK_VIRTUAL_DEVICE_ID); // la primera (Firulais, la más nueva)
  expect(screen.getByRole('button', { name: 'Firulais' }).getAttribute('aria-pressed')).toBe('true');
  expect(screen.getByRole('heading', { name: 'Estado de Firulais' })).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: 'Michi' }));
  expect(lastMapProps().followDeviceId).toBe('mock-collar-1');
  expect(screen.getByRole('button', { name: 'Michi' }).getAttribute('aria-pressed')).toBe('true');
  expect(screen.getByRole('heading', { name: 'Estado de Michi' })).toBeTruthy();
  expect(mockUseDeviceStatus).toHaveBeenLastCalledWith('mock-collar-1');

  act(() => lastMapProps().onMarkerClick?.(MOCK_VIRTUAL_DEVICE_ID));
  expect(lastMapProps().followDeviceId).toBe(MOCK_VIRTUAL_DEVICE_ID);

  // getToken: el primer token es el que ya se pidió; después pide otro al backend.
  const provider = mockProviderProps.mock.calls[0][0];
  expect(provider.baseUrl).toBe('https://iotplatform.ovenbirdconsulting.com.ar');
  expect(embedTokenCalls()).toBe(1);
  const first = await act(() => provider.getToken());
  expect(first).toBe(`mock-embed.${MOCK_VIRTUAL_DEVICE_ID},mock-collar-1`);
  expect(embedTokenCalls()).toBe(1);
  await act(() => provider.getToken());
  expect(embedTokenCalls()).toBe(2);
  // Siempre la misma función: si cambiara, el SDK rearmaría el mapa.
  expect(new Set(mockProviderProps.mock.calls.map(([p]) => p.getToken)).size).toBe(1);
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
        location: { value: { fix: '3d', lat: -38.0055, lon: -57.5426, hdop: 1.2 }, ts: minutesAgo(30) },
      },
    },
  });
  useBackendThroughFetch();
  renderMap();

  const card = (await screen.findByRole('heading', { name: 'Estado de Firulais' }, WAIT)).closest('section')!;
  const status = within(card as HTMLElement);
  expect(status.getByText('Collar sin señal')).toBeTruthy();
  expect(status.getByText(/no recibe datos del collar/)).toBeTruthy();
  expect(status.getByText('Sin señal')).toBeTruthy(); // fila "Collar"
  // "En línea" solo aparece como estado de la unidad, en su fila.
  const online = status.getAllByText('En línea');
  expect(online).toHaveLength(1);
  expect(online[0].closest('dd')?.previousElementSibling?.textContent).toBe('Unidad');
  expect(status.getByText('Última posición hace 30 min').className).toContain('live-position-stale');
  expect(status.getByText('64%')).toBeTruthy();
  expect(status.getByText('-38.00550, -57.54260')).toBeTruthy();
});

it('ficha: todo conectado → "En línea"; si Ovenbird falla sin datos, muestra el error', async () => {
  await loginAsDemo();
  await act(() => linkDevice('pet_demo_2', MOCK_VIRTUAL_DEVICE_ID));
  mockUseDeviceStatus.mockReturnValue(
    liveStatus({ collar_online: true, location: { fix: '3d', lat: -38, lon: -57.5 } }),
  );
  useBackendThroughFetch();
  const { unmount } = renderMap();
  const card = (await screen.findByRole('heading', { name: 'Estado de Firulais' }, WAIT)).closest('section')!;
  expect(within(card as HTMLElement).getByText('El collar y la unidad están conectados.')).toBeTruthy();
  expect(within(card as HTMLElement).getByText('Última posición hace un momento').className).not.toContain('stale');
  unmount();

  mockUseDeviceStatus.mockReturnValue({ status: undefined, online: false, loading: false, error: new Error('Ovenbird 403') });
  renderMap();
  expect(await screen.findByText('No se pudo leer el estado en vivo', {}, WAIT)).toBeTruthy();
  expect(screen.getByText(/\(Ovenbird 403\)/)).toBeTruthy();
});

it('error del backend al pedir el token: se muestra con "Reintentar" y se recupera', async () => {
  await loginAsDemo();
  await act(() => linkDevice('pet_demo_2', MOCK_VIRTUAL_DEVICE_ID));
  let fail = true;
  useBackendThroughFetch((path) => {
    if (path !== '/embed-token' || !fail) return undefined;
    return new Response(
      JSON.stringify({ type: 'about:blank', title: 'Ovenbird no disponible', status: 502, detail: 'Probá más tarde', code: 'OVENBIRD_UNAVAILABLE' }),
      { status: 502, headers: { 'Content-Type': 'application/problem+json' } },
    );
  });
  renderMap();
  expect(await screen.findByText('Ovenbird no disponible', {}, WAIT)).toBeTruthy();
  expect(mockMapProps).not.toHaveBeenCalled();

  fail = false;
  fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
  await waitFor(() => expect(screen.getByTestId('device-map')).toBeTruthy(), WAIT);
});
