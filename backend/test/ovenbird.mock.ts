import type { Provider } from '@nestjs/common';
import {
  HistoryPoint,
  OvenbirdDevice,
  OvenbirdDeviceStatus,
  OvenbirdGateway,
} from '../src/ovenbird/ovenbird.gateway';

/**
 * Mock de `OvenbirdGateway` para las pruebas (B5, B6, B8). Ninguna prueba llama a Ovenbird.
 *
 * @example
 * const ovenbird = createOvenbirdGatewayMock();
 * ovenbird.listAllDevices.mockResolvedValue([fakeDevice({ deviceId: 'dev-1' })]);
 * Test.createTestingModule({ providers: [MyService, ovenbirdGatewayProvider(ovenbird)] });
 */
export type OvenbirdGatewayMock = {
  [K in keyof OvenbirdGateway]: OvenbirdGateway[K] extends (
    ...args: infer A
  ) => infer R
    ? jest.Mock<R, A>
    : never;
};

/**
 * Valores por defecto: sin dispositivos ni historial; `getDevice` devuelve un
 * dispositivo **virtual** (`metadata.virtual = true`, como el de Ovenbird), que se
 * puede vincular sin código de emparejamiento.
 */
export function createOvenbirdGatewayMock(): OvenbirdGatewayMock {
  return {
    listAllDevices: jest.fn().mockResolvedValue([]),
    getDevice: jest
      .fn()
      .mockImplementation(async (deviceId: string) => fakeDevice({ deviceId })),
    getStatus: jest
      .fn()
      .mockImplementation(async (deviceId: string) => fakeStatus({ deviceId })),
    getLocationHistory: jest.fn().mockResolvedValue([]),
    createPairingCode: jest.fn().mockResolvedValue({
      code: '123456',
      expiresAt: new Date(Date.now() + 10 * 60 * 1000),
    }),
    createEmbedToken: jest.fn().mockResolvedValue({
      token: 'embed-token-de-prueba',
      expiresAt: new Date(Date.now() + 900 * 1000),
    }),
  };
}

/** Provider para reemplazar el gateway real en un módulo de prueba. */
export function ovenbirdGatewayProvider(mock: OvenbirdGatewayMock): Provider {
  return { provide: OvenbirdGateway, useValue: mock };
}

/**
 * Dispositivo con la forma real de `devices.list` (Plan §2.2). Por defecto es
 * virtual (`metadata: { virtual: true }`); para uno real, pasar `metadata: {}`.
 */
export function fakeDevice(
  overrides: Partial<OvenbirdDevice> = {},
): OvenbirdDevice {
  return {
    deviceId: 'device-1',
    productId: 'ob.lora.unit',
    uid: 'virtual-device-1',
    name: 'Collar de prueba',
    online: true,
    lastSeenAt: new Date('2026-11-23T18:55:39.606Z'),
    createdAt: new Date('2026-11-23T18:55:39.606Z'),
    metadata: { virtual: true },
    connection: 'virtual' as OvenbirdDevice['connection'],
    ...overrides,
  };
}

/** Valor del DP `location`. `hdop` y `fix` pueden faltar (Plan §2.2). */
export interface FakeLocation {
  lat: number;
  lon: number;
  hdop?: number;
  fix?: 'none' | '2d' | '3d';
}

export const DEFAULT_LOCATION: FakeLocation = {
  fix: '3d',
  lat: -38.0055,
  lon: -57.5426,
  hdop: 1.2,
};

/** Estado de `devices.status`. Con `location: null` el DP no aparece. */
export function fakeStatus(
  options: {
    deviceId?: string;
    online?: boolean;
    lastSeenAt?: Date | null;
    location?: FakeLocation | null;
    locationTs?: Date;
  } = {},
): OvenbirdDeviceStatus {
  const ts = options.locationTs ?? new Date('2026-11-23T18:55:39.606Z');
  const location =
    options.location === undefined ? DEFAULT_LOCATION : options.location;
  return {
    deviceId: options.deviceId ?? 'device-1',
    online: options.online ?? true,
    lastSeenAt: options.lastSeenAt === undefined ? ts : options.lastSeenAt,
    dps: {
      ...(location ? { location: { value: location, ts } } : {}),
      battery_pct: { value: 87, ts },
    },
  };
}

/** Punto del historial de `location`. */
export function fakeLocationPoint(
  ts: Date | string,
  location: Partial<FakeLocation> = {},
): HistoryPoint {
  return {
    ts: typeof ts === 'string' ? new Date(ts) : ts,
    value: { ...DEFAULT_LOCATION, ...location },
  };
}
