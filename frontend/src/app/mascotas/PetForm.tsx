'use client';

/**
 * Formulario de mascota, compartido por el alta y la edición. Valida en el
 * navegador y, si el backend responde `400`, ubica cada `errors[]` en su campo.
 * `onSubmit` hace el pedido; si falla, el error se muestra acá.
 */
import Link from 'next/link';
import { useState } from 'react';
import { ErrorMessage } from '@/components/ErrorMessage';
import { SelectField } from '@/components/SelectField';
import { TextField } from '@/components/TextField';
import { splitServerErrors, type FieldErrors } from '@/lib/forms';
import {
  PET_FORM_FIELDS,
  PET_LIMITS,
  SPECIES_OPTIONS,
  todayInput,
  validatePetForm,
  type PetFormValues,
} from '@/lib/pets';
import { type ApiError, toApiError } from '@/lib/problem';

type Props = {
  initial: PetFormValues;
  submitLabel: string;
  busyLabel: string;
  onSubmit: (values: PetFormValues) => Promise<void>;
};

export function PetForm({ initial, submitLabel, busyLabel, onSubmit }: Props) {
  const [values, setValues] = useState(initial);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<ApiError | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Una especie fuera de dog/cat/other (cargada por otro frontend) se conserva como opción.
  const speciesOptions =
    SPECIES_OPTIONS.some((o) => o.value === initial.species) || !initial.species
      ? SPECIES_OPTIONS
      : [
          ...SPECIES_OPTIONS,
          { value: initial.species, label: initial.species },
        ];

  const set = (field: keyof PetFormValues) => (value: string) =>
    setValues((v) => ({ ...v, [field]: value }));

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setFormError(null);
    const errors = validatePetForm(values);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setSubmitting(true);
    try {
      await onSubmit(values);
    } catch (error) {
      const problem = toApiError(error);
      if (problem.status === 400) {
        const split = splitServerErrors(problem, PET_FORM_FIELDS);
        setFieldErrors(split.fieldErrors);
        setFormError(split.rest);
      } else {
        setFormError(problem);
      }
      setSubmitting(false);
    }
    // Si salió bien, la pantalla navega: no se vuelve a habilitar el botón.
  }

  return (
    <form onSubmit={submit} noValidate>
      <TextField
        label="Nombre"
        name="name"
        autoComplete="off"
        maxLength={PET_LIMITS.name}
        value={values.name}
        onChange={set('name')}
        error={fieldErrors.name}
        required
      />
      <SelectField
        label="Especie"
        name="species"
        placeholder="Elegí una opción"
        options={speciesOptions}
        value={values.species}
        onChange={set('species')}
        error={fieldErrors.species}
        required
      />
      <TextField
        label="Raza (opcional)"
        name="breed"
        autoComplete="off"
        maxLength={PET_LIMITS.breed}
        value={values.breed}
        onChange={set('breed')}
        error={fieldErrors.breed}
      />
      <TextField
        label="Fecha de nacimiento (opcional)"
        type="date"
        name="birthDate"
        max={todayInput()}
        value={values.birthDate}
        onChange={set('birthDate')}
        error={fieldErrors.birthDate}
      />
      <TextField
        label="Foto (opcional)"
        type="url"
        name="photoUrl"
        inputMode="url"
        placeholder="https://…"
        hint="Dirección de una imagen ya publicada en internet."
        maxLength={PET_LIMITS.photoUrl}
        value={values.photoUrl}
        onChange={set('photoUrl')}
        error={fieldErrors.photoUrl}
      />
      {formError && <ErrorMessage error={formError} />}
      <div className="actions">
        <button type="submit" className="button" disabled={submitting}>
          {submitting ? busyLabel : submitLabel}
        </button>
        <Link href="/mascotas" className="button button-secondary">
          Cancelar
        </Link>
      </div>
    </form>
  );
}
