/**
 * Collares de prueba (sin backend). Imitan `POST /pairing-codes`, `GET /devices`,
 * `PUT/DELETE /pets/{petId}/device` (paso B5) y `POST /embed-token` (paso B6):
 *
 * - `GET /devices`: los collares vinculados a mascotas del usuario + los libres que
 *   aparecieron durante los 10 minutos de algún código suyo (regla 3 del acuerdo).
 * - Generar un código simula que el usuario lo ingresa en la app: un collar nuevo
 *   "aparece" `pairingDelayMs` después (3 s por defecto, para ver la espera).
 * - `PUT`: mismas verificaciones y errores que el backend (regla 4), incluido que
 *   solo se vincula un collar visible para el usuario, salvo el virtual.
 * - En memoria: se pierden al recargar la página.
 */
import type { FieldError } from '../problem';
import type { Device } from '../types';
import { unauthorized, userFromToken } from './auth';
import type { MockRequest } from './handlers';
import {
  findOwnedMockPet,
  mockPetWithDevice,
  mockPetsOf,
  petNotFound,
  publicPet,
  setMockPetDevice,
} from './pets';
import { json, noContent, problem } from './responses';

const CODE_VALIDITY_MS = 10 * 60 * 1000;
const DEVICE_ID_PATTERN = /^[A-Za-z0-9_-]+$/;

type StoredDevice = Omit<Device, 'petId'> & {
  createdAt: number;
  virtual: boolean;
};
type StoredCode = { userId: string; expiresAt: number };

let devices: StoredDevice[] = [];
let codes: StoredCode[] = [];
let nextId = 1;
let pairingDelayMs = 3000;

/** ID del dispositivo virtual de prueba (se vincula sin código, como en Ovenbird). */
export const MOCK_VIRTUAL_DEVICE_ID = 'virtual-0001';

/** Vuelve al estado inicial: solo el dispositivo virtual, sin códigos. Lo usan las pruebas. */
export function resetMockDevices(
  options: { pairingDelayMs?: number } = {},
): void {
  pairingDelayMs = options.pairingDelayMs ?? 3000;
  nextId = 1;
  codes = [];
  devices = [
    {
      deviceId: MOCK_VIRTUAL_DEVICE_ID,
      name: 'Dispositivo virtual',
      productId: 'ob.lora.unit',
      online: true,
      lastSeenAt: new Date().toISOString(),
      createdAt: Date.parse('2026-11-20T12:00:00.000Z'),
      virtual: true,
    },
  ];
}
resetMockDevices();

function toDevice(stored: StoredDevice): Device {
  return {
    deviceId: stored.deviceId,
    name: stored.name,
    productId: stored.productId,
    online: stored.online,
    lastSeenAt: stored.lastSeenAt,
    petId: mockPetWithDevice(stored.deviceId)?.id ?? null,
  };
}

/** Apareció en Ovenbird (no es futuro) durante la vigencia de algún código del usuario. */
function pairedByUser(
  device: StoredDevice,
  userId: string,
  now: number,
): boolean {
  if (device.createdAt > now) return false;
  return codes.some(
    (c) =>
      c.userId === userId &&
      device.createdAt >= c.expiresAt - CODE_VALIDITY_MS &&
      device.createdAt <= c.expiresAt,
  );
}

function deviceNotFound(): Response {
  return problem(
    404,
    'DEVICE_NOT_FOUND',
    'Dispositivo no encontrado',
    'No hay un dispositivo con ese ID disponible para este usuario',
  );
}

/** Mismo formato que los códigos reales de Ovenbird (por ejemplo `LCK-DB2`). */
function randomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const pick = () => chars[Math.floor(Math.random() * chars.length)];
  return `${pick()}${pick()}${pick()}-${pick()}${pick()}${pick()}`;
}

export function createCode(req: MockRequest): Response {
  const user = userFromToken(req.token);
  if (!user) return unauthorized();
  const label = (req.body as { label?: unknown } | undefined)?.label;
  if (
    label !== undefined &&
    label !== null &&
    (typeof label !== 'string' || label.trim().length > 100)
  ) {
    return problem(
      400,
      'VALIDATION_ERROR',
      'Datos inválidos',
      'Uno o más campos no son válidos',
      [
        {
          field: 'label',
          message: 'label must be shorter than or equal to 100 characters',
        },
      ],
    );
  }
  const now = Date.now();
  const expiresAt = now + CODE_VALIDITY_MS;
  codes.push({ userId: user.id, expiresAt });
  // El usuario ingresa el código en la app y el collar aparece un rato después.
  const n = nextId++;
  devices.push({
    deviceId: `mock-collar-${n}`,
    name:
      typeof label === 'string' && label.trim()
        ? label.trim()
        : `Collar nuevo ${n}`,
    productId: 'ob.lora.unit',
    online: true,
    lastSeenAt: new Date(now + pairingDelayMs).toISOString(),
    createdAt: now + pairingDelayMs,
    virtual: false,
  });
  return json(201, {
    code: randomCode(),
    expiresAt: new Date(expiresAt).toISOString(),
  });
}

export function list(req: MockRequest): Response {
  const user = userFromToken(req.token);
  if (!user) return unauthorized();
  const errors: FieldError[] = [];
  const page = Number(req.query.get('page') ?? 1);
  const limit = Number(req.query.get('limit') ?? 20);
  if (!Number.isInteger(page) || page < 1)
    errors.push({ field: 'page', message: 'page must not be less than 1' });
  if (!Number.isInteger(limit) || limit < 1 || limit > 100)
    errors.push({
      field: 'limit',
      message: 'limit must be an integer between 1 and 100',
    });
  if (errors.length > 0) {
    return problem(
      400,
      'VALIDATION_ERROR',
      'Datos inválidos',
      'Uno o más campos no son válidos',
      errors,
    );
  }

  const now = Date.now();
  const linked = new Set(
    mockPetsOf(user.id)
      .map((p) => p.deviceId)
      .filter(Boolean),
  );
  const visible = devices
    .filter(
      (d) =>
        linked.has(d.deviceId) ||
        (!mockPetWithDevice(d.deviceId) && pairedByUser(d, user.id, now)),
    )
    .sort(
      (a, b) =>
        b.createdAt - a.createdAt || a.deviceId.localeCompare(b.deviceId),
    );
  const data = visible.slice((page - 1) * limit, page * limit).map(toDevice);
  return json(200, { data, meta: { page, limit, total: visible.length } });
}

export function link(req: MockRequest): Response {
  const user = userFromToken(req.token);
  if (!user) return unauthorized();
  const raw = (req.body as { deviceId?: unknown } | undefined)?.deviceId;
  const deviceId = typeof raw === 'string' ? raw.trim() : '';
  if (!deviceId || deviceId.length > 128 || !DEVICE_ID_PATTERN.test(deviceId)) {
    return problem(
      400,
      'VALIDATION_ERROR',
      'Datos inválidos',
      'Uno o más campos no son válidos',
      [
        {
          field: 'deviceId',
          message: 'deviceId solo puede tener letras, números, "-" y "_"',
        },
      ],
    );
  }

  const pet = findOwnedMockPet(req.params.petId, user.id);
  if (!pet) return petNotFound();
  if (pet.deviceId === deviceId) return json(200, publicPet(pet));
  if (pet.deviceId) {
    return problem(
      409,
      'PET_ALREADY_HAS_DEVICE',
      'La mascota ya tiene collar',
      'La mascota ya tiene otro dispositivo vinculado; desvinculalo primero',
    );
  }
  if (mockPetWithDevice(deviceId)) {
    return problem(
      409,
      'DEVICE_ALREADY_LINKED',
      'Dispositivo ya vinculado',
      'El dispositivo ya está vinculado a otra mascota',
    );
  }
  const device = devices.find((d) => d.deviceId === deviceId);
  if (!device || !(device.virtual || pairedByUser(device, user.id, Date.now())))
    return deviceNotFound();

  setMockPetDevice(pet, deviceId);
  return json(200, publicPet(pet));
}

export function unlink(req: MockRequest): Response {
  const user = userFromToken(req.token);
  if (!user) return unauthorized();
  const pet = findOwnedMockPet(req.params.petId, user.id);
  if (!pet) return petNotFound();
  if (!pet.deviceId) {
    return problem(
      404,
      'DEVICE_NOT_LINKED',
      'Sin dispositivo vinculado',
      'La mascota no tiene ningún dispositivo vinculado',
    );
  }
  setMockPetDevice(pet, null);
  return noContent();
}

/**
 * `POST /embed-token` (paso B6). El token es de mentira: con datos de prueba el
 * mapa no se monta, porque `@ovenbird/react` habla directo con Ovenbird.
 * - Sin `deviceIds` ni `petId`: los collares de las mascotas del usuario (hasta 50, las más nuevas).
 * - `petId`: el de esa mascota (`404 PET_NOT_FOUND` si es ajena).
 * - `deviceIds`: todos vinculados a mascotas del usuario (si no, `403 DEVICE_NOT_OWNED`).
 * - Ninguno → `409 NO_LINKED_DEVICES`. `ttlS` se limita a 1..3600 (900 por defecto).
 */
export function embedToken(req: MockRequest): Response {
  const user = userFromToken(req.token);
  if (!user) return unauthorized();
  const body = (
    typeof req.body === 'object' && req.body !== null ? req.body : {}
  ) as {
    deviceIds?: unknown;
    petId?: unknown;
    ttlS?: unknown;
  };
  const owned = mockPetsOf(user.id);
  const hasDeviceIds =
    Array.isArray(body.deviceIds) && body.deviceIds.length > 0;
  const hasPetId = typeof body.petId === 'string' && body.petId !== '';
  const ids = new Set<string>();

  if (hasDeviceIds) {
    for (const id of body.deviceIds as unknown[]) {
      if (typeof id !== 'string' || !owned.some((p) => p.deviceId === id)) {
        return problem(
          403,
          'DEVICE_NOT_OWNED',
          'Dispositivo no permitido',
          'Uno o más dispositivos no están vinculados a mascotas del usuario',
        );
      }
      ids.add(id);
    }
  }
  if (hasPetId) {
    const pet = findOwnedMockPet(body.petId as string, user.id);
    if (!pet) return petNotFound();
    if (!pet.deviceId) return noLinkedDevices();
    ids.add(pet.deviceId);
  }
  if (!hasDeviceIds && !hasPetId) {
    owned
      .filter((p) => p.deviceId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 50)
      .forEach((p) => ids.add(p.deviceId as string));
  }
  if (ids.size === 0) return noLinkedDevices();

  const ttl =
    typeof body.ttlS === 'number' && Number.isFinite(body.ttlS)
      ? Math.round(body.ttlS)
      : 900;
  const ttlS = Math.min(3600, Math.max(1, ttl));
  return json(200, {
    token: `mock-embed.${Array.from(ids).join(',')}`,
    expiresAt: new Date(Date.now() + ttlS * 1000).toISOString(),
  });
}

function noLinkedDevices(): Response {
  return problem(
    409,
    'NO_LINKED_DEVICES',
    'Sin collares vinculados',
    'No hay ningún collar vinculado para mostrar en el mapa',
  );
}
