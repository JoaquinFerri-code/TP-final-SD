/**
 * Mascotas: llamadas a la API (`/pets`, contrato común §7) y la lógica del
 * formulario de alta y edición (funciones puras, probadas en `pets.test.ts`).
 */
import { api, type Page } from './api';
import type { FieldErrors } from './forms';
import type { Pet } from './types';

/** Mascotas por página en "Mis mascotas". */
export const PETS_PAGE_SIZE = 20;

/** Largos máximos de los campos (los de nuestro backend; el acuerdo no los define). */
export const PET_LIMITS = {
  name: 100,
  species: 50,
  breed: 100,
  photoUrl: 2048,
} as const;

/** Especies del acuerdo. Puede llegar cualquier otro texto (el acuerdo pide tolerancia). */
export const SPECIES_OPTIONS = [
  { value: 'dog', label: 'Perro' },
  { value: 'cat', label: 'Gato' },
  { value: 'other', label: 'Otro' },
] as const;

export function speciesLabel(species: string): string {
  return SPECIES_OPTIONS.find((o) => o.value === species)?.label ?? species;
}

// ---------------------------------------------------------------------------
// API

export type CreatePetBody = {
  name: string;
  species: string;
  breed?: string;
  birthDate?: string;
  photoUrl?: string;
};

/** `PATCH`: solo los campos que cambiaron; `null` borra un opcional. */
export type UpdatePetBody = Partial<{
  name: string;
  species: string;
  breed: string | null;
  birthDate: string | null;
  photoUrl: string | null;
}>;

function petPath(petId: string): string {
  return `/pets/${encodeURIComponent(petId)}`;
}

export function listPets(
  page: number,
  signal?: AbortSignal,
): Promise<Page<Pet>> {
  return api.get<Page<Pet>>('/pets', {
    query: { page, limit: PETS_PAGE_SIZE },
    signal,
  });
}

export function getPet(petId: string, signal?: AbortSignal): Promise<Pet> {
  return api.get<Pet>(petPath(petId), { signal });
}

export function createPet(body: CreatePetBody): Promise<Pet> {
  return api.post<Pet>('/pets', body);
}

export function updatePet(petId: string, body: UpdatePetBody): Promise<Pet> {
  return api.patch<Pet>(petPath(petId), body);
}

export function deletePet(petId: string): Promise<void> {
  return api.delete(petPath(petId));
}

/** Cantidad de páginas (al menos 1). Tolera un `meta` incompleto de otro backend. */
export function totalPages(page: Page<unknown>): number {
  const total = Number(page.meta?.total);
  const limit = Number(page.meta?.limit) || PETS_PAGE_SIZE;
  if (!Number.isFinite(total) || total <= 0) return 1;
  return Math.max(1, Math.ceil(total / limit));
}

// ---------------------------------------------------------------------------
// Formulario

/** Valores del formulario: siempre texto (un campo vacío es `''`). */
export type PetFormValues = {
  name: string;
  species: string;
  breed: string;
  /** `YYYY-MM-DD` (lo que da `<input type="date">`) o vacío. */
  birthDate: string;
  photoUrl: string;
};

export const PET_FORM_FIELDS = [
  'name',
  'species',
  'breed',
  'birthDate',
  'photoUrl',
] as const;

export const EMPTY_PET_FORM: PetFormValues = {
  name: '',
  species: '',
  breed: '',
  birthDate: '',
  photoUrl: '',
};

const DATE_PREFIX = /^(\d{4})-(\d{2})-(\d{2})/;

/**
 * Fecha para `<input type="date">`: la parte `YYYY-MM-DD` del texto (sin pasar
 * por `Date`, para no correrla de día por la zona horaria). Otro formato → `''`.
 */
export function toDateInput(value: string | null | undefined): string {
  const match = value ? DATE_PREFIX.exec(value) : null;
  return match ? match[0] : '';
}

/** Fecha de nacimiento para mostrar: `dd/mm/aaaa`, o el texto tal como llegó. */
export function formatBirthDate(
  value: string | null | undefined,
): string | null {
  if (!value) return null;
  const match = DATE_PREFIX.exec(value);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : value;
}

/** URL de la foto solo si es `http(s)`; cualquier otra cosa no se muestra. */
export function safePhotoUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:'
      ? url.href
      : null;
  } catch {
    return null;
  }
}

export function petToForm(pet: Pet): PetFormValues {
  return {
    name: pet.name ?? '',
    species: pet.species ?? '',
    breed: pet.breed ?? '',
    birthDate: toDateInput(pet.birthDate),
    photoUrl: pet.photoUrl ?? '',
  };
}

/** Fecha local de hoy en `YYYY-MM-DD`. */
export function todayInput(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function validatePetForm(
  values: PetFormValues,
  today = todayInput(),
): FieldErrors {
  const errors: FieldErrors = {};
  const name = values.name.trim();
  if (!name) errors.name = 'Ingresá el nombre.';
  else if (name.length > PET_LIMITS.name)
    errors.name = `Como máximo ${PET_LIMITS.name} caracteres.`;

  if (!values.species.trim()) errors.species = 'Elegí la especie.';

  if (values.breed.trim().length > PET_LIMITS.breed)
    errors.breed = `Como máximo ${PET_LIMITS.breed} caracteres.`;

  const birthDate = values.birthDate.trim();
  if (birthDate) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(birthDate))
      errors.birthDate = 'La fecha no es válida.';
    else if (birthDate > today)
      errors.birthDate = 'La fecha no puede ser futura.';
  }

  const photoUrl = values.photoUrl.trim();
  if (photoUrl) {
    if (photoUrl.length > PET_LIMITS.photoUrl)
      errors.photoUrl = `Como máximo ${PET_LIMITS.photoUrl} caracteres.`;
    else if (!safePhotoUrl(photoUrl))
      errors.photoUrl = 'Tiene que ser una dirección http:// o https://.';
  }
  return errors;
}

/** Cuerpo de `POST /pets`: textos recortados; los opcionales vacíos no se mandan. */
export function createPetBody(values: PetFormValues): CreatePetBody {
  const body: CreatePetBody = {
    name: values.name.trim(),
    species: values.species.trim(),
  };
  const breed = values.breed.trim();
  const birthDate = values.birthDate.trim();
  const photoUrl = values.photoUrl.trim();
  if (breed) body.breed = breed;
  if (birthDate) body.birthDate = birthDate;
  if (photoUrl) body.photoUrl = photoUrl;
  return body;
}

/**
 * Cuerpo de `PATCH /pets/{petId}`: solo lo que cambió respecto de los valores
 * con que se abrió el formulario. Un opcional que se vació va como `null`.
 * Así un dato que el formulario no puede mostrar (por ejemplo, una fecha en otro
 * formato) no se pisa si no se toca. `{}` = no hay cambios.
 */
export function updatePetBody(
  initial: PetFormValues,
  values: PetFormValues,
): UpdatePetBody {
  const body: UpdatePetBody = {};
  const changed = (field: keyof PetFormValues) =>
    values[field].trim() !== initial[field].trim();
  if (changed('name')) body.name = values.name.trim();
  if (changed('species')) body.species = values.species.trim();
  if (changed('breed')) body.breed = values.breed.trim() || null;
  if (changed('birthDate')) body.birthDate = values.birthDate.trim() || null;
  if (changed('photoUrl')) body.photoUrl = values.photoUrl.trim() || null;
  return body;
}
