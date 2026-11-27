/**
 * Mascotas de prueba (sin backend). Imitan `GET/POST /pets` y
 * `GET/PATCH/DELETE /pets/{petId}` de nuestro backend, con sus mismas reglas:
 *
 * - Cada usuario ve solo sus mascotas; una ajena o inexistente → `404 PET_NOT_FOUND`.
 * - Listado de la más nueva a la más vieja, paginado (`page` ≥ 1, `limit` 1..100).
 * - Mismas validaciones y largos máximos; `deviceId` no se recibe (se ignora).
 * - En memoria: se pierden al recargar la página. El usuario demo arranca con dos.
 */
import type { FieldError } from '../problem';
import type { Pet } from '../types';
import { unauthorized, userFromToken } from './auth';
import type { MockRequest } from './handlers';
import { json, noContent, problem } from './responses';

type StoredPet = Pet & { ownerId: string };

const LIMITS = {
  name: 100,
  species: 50,
  breed: 100,
  birthDate: 40,
  photoUrl: 2048,
} as const;
type OptionalField = 'breed' | 'birthDate' | 'photoUrl';
const OPTIONAL_FIELDS: OptionalField[] = ['breed', 'birthDate', 'photoUrl'];

/** Guardadas en orden de alta (la última es la más nueva). */
let pets: StoredPet[] = [];
let nextId = 1;

function seed(
  ownerId: string,
  data: Omit<Pet, 'id' | 'deviceId' | 'createdAt' | 'updatedAt'>,
  createdAt: string,
): StoredPet {
  return {
    id: `pet_demo_${nextId++}`,
    ownerId,
    deviceId: null,
    createdAt,
    updatedAt: createdAt,
    ...data,
  };
}

/** Vuelve al estado inicial (las dos mascotas del usuario demo). Lo usan las pruebas. */
export function resetMockPets(): void {
  nextId = 1;
  pets = [
    seed(
      'usr_demo',
      {
        name: 'Michi',
        species: 'cat',
        breed: 'Siamés',
        birthDate: '2020-03-15',
        photoUrl: null,
      },
      '2026-11-20T12:00:00.000Z',
    ),
    seed(
      'usr_demo',
      {
        name: 'Firulais',
        species: 'dog',
        breed: 'Mestizo',
        birthDate: '2021-05-10',
        photoUrl: null,
      },
      '2026-11-21T12:00:00.000Z',
    ),
  ];
}
resetMockPets();

/** La respuesta nunca incluye `ownerId` (igual que el backend). */
export function publicPet(stored: StoredPet): Pet {
  const pet: Partial<StoredPet> = { ...stored };
  delete pet.ownerId;
  return pet as Pet;
}

function body(req: MockRequest): Record<string, unknown> {
  return typeof req.body === 'object' && req.body !== null
    ? (req.body as Record<string, unknown>)
    : {};
}

function validationError(errors: FieldError[]): Response {
  return problem(
    400,
    'VALIDATION_ERROR',
    'Datos inválidos',
    'Uno o más campos no son válidos',
    errors,
  );
}

export function petNotFound(): Response {
  return problem(
    404,
    'PET_NOT_FOUND',
    'Mascota no encontrada',
    'No existe una mascota con ese ID.',
  );
}

// --- Para los collares de prueba (mocks/devices.ts): el vínculo vive en `Pet.deviceId`.

/** Mascota de ese usuario, o `undefined` si no existe o es de otro. */
export function findOwnedMockPet(
  petId: string,
  ownerId: string,
): StoredPet | undefined {
  return pets.find((p) => p.id === petId && p.ownerId === ownerId);
}

/** Mascotas de ese usuario. */
export function mockPetsOf(ownerId: string): StoredPet[] {
  return pets.filter((p) => p.ownerId === ownerId);
}

/** Mascota (de cualquier usuario) que tiene ese collar. */
export function mockPetWithDevice(deviceId: string): StoredPet | undefined {
  return pets.find((p) => p.deviceId === deviceId);
}

export function setMockPetDevice(
  pet: StoredPet,
  deviceId: string | null,
): void {
  pet.deviceId = deviceId;
  pet.updatedAt = new Date().toISOString();
}

/** `name` y `species`: texto obligatorio, se recorta. */
function checkRequired(
  field: 'name' | 'species',
  value: unknown,
  errors: FieldError[],
): string {
  if (typeof value !== 'string') {
    errors.push({ field, message: `${field} must be a string` });
    return '';
  }
  const text = value.trim();
  if (!text) errors.push({ field, message: `${field} should not be empty` });
  else if (text.length > LIMITS[field])
    errors.push({
      field,
      message: `${field} must be shorter than or equal to ${LIMITS[field]} characters`,
    });
  return text;
}

/** Opcionales: `null` o `""` → `null`; si no, texto recortado. */
function checkOptional(
  field: OptionalField,
  value: unknown,
  errors: FieldError[],
): string | null {
  if (value === null) return null;
  if (typeof value !== 'string') {
    errors.push({ field, message: `${field} must be a string` });
    return null;
  }
  const text = value.trim();
  if (text.length > LIMITS[field])
    errors.push({
      field,
      message: `${field} must be shorter than or equal to ${LIMITS[field]} characters`,
    });
  return text || null;
}

function intParam(
  req: MockRequest,
  name: string,
  fallback: number,
  min: number,
  max: number,
  errors: FieldError[],
): number {
  const raw = req.query.get(name);
  if (raw === null) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    errors.push({
      field: name,
      message: `${name} must be an integer between ${min} and ${max}`,
    });
  }
  return value;
}

function ownedPet(req: MockRequest, ownerId: string): StoredPet | undefined {
  return findOwnedMockPet(req.params.petId, ownerId);
}

export function list(req: MockRequest): Response {
  const user = userFromToken(req.token);
  if (!user) return unauthorized();
  const errors: FieldError[] = [];
  const page = intParam(req, 'page', 1, 1, Number.MAX_SAFE_INTEGER, errors);
  const limit = intParam(req, 'limit', 20, 1, 100, errors);
  if (errors.length > 0) return validationError(errors);

  const mine = pets.filter((p) => p.ownerId === user.id).reverse();
  const data = mine.slice((page - 1) * limit, page * limit).map(publicPet);
  return json(200, { data, meta: { page, limit, total: mine.length } });
}

export function create(req: MockRequest): Response {
  const user = userFromToken(req.token);
  if (!user) return unauthorized();
  const data = body(req);
  const errors: FieldError[] = [];
  const name = checkRequired('name', data.name, errors);
  const species = checkRequired('species', data.species, errors);
  const optional = Object.fromEntries(
    OPTIONAL_FIELDS.map((f) => [
      f,
      data[f] === undefined ? null : checkOptional(f, data[f], errors),
    ]),
  ) as Record<OptionalField, string | null>;
  if (errors.length > 0) return validationError(errors);

  const now = new Date().toISOString();
  const pet: StoredPet = {
    id: `pet_mock_${nextId++}`,
    ownerId: user.id,
    name,
    species,
    ...optional,
    deviceId: null,
    createdAt: now,
    updatedAt: now,
  };
  pets.push(pet);
  return json(201, publicPet(pet));
}

export function get(req: MockRequest): Response {
  const user = userFromToken(req.token);
  if (!user) return unauthorized();
  const pet = ownedPet(req, user.id);
  return pet ? json(200, publicPet(pet)) : petNotFound();
}

export function update(req: MockRequest): Response {
  const user = userFromToken(req.token);
  if (!user) return unauthorized();
  const data = body(req);
  const errors: FieldError[] = [];
  const changes: Partial<Pet> = {};
  if (data.name !== undefined)
    changes.name = checkRequired('name', data.name, errors);
  if (data.species !== undefined)
    changes.species = checkRequired('species', data.species, errors);
  OPTIONAL_FIELDS.forEach((f) => {
    if (data[f] !== undefined) changes[f] = checkOptional(f, data[f], errors);
  });
  if (errors.length > 0) return validationError(errors);

  const pet = ownedPet(req, user.id);
  if (!pet) return petNotFound();
  Object.assign(pet, changes, { updatedAt: new Date().toISOString() });
  return json(200, publicPet(pet));
}

export function remove(req: MockRequest): Response {
  const user = userFromToken(req.token);
  if (!user) return unauthorized();
  const pet = ownedPet(req, user.id);
  if (!pet) return petNotFound();
  pets = pets.filter((p) => p !== pet);
  return noContent();
}
