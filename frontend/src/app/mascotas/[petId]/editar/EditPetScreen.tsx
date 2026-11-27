'use client';

/**
 * Edición de una mascota: la trae con `GET /pets/{petId}` y guarda con `PATCH`
 * solo los campos que cambiaron. Una mascota inexistente o ajena → `404`.
 */
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { ErrorMessage } from '@/components/ErrorMessage';
import { Loading } from '@/components/Loading';
import { PageBand } from '@/components/PageBand';
import {
  getPet,
  petToForm,
  updatePet,
  updatePetBody,
  type PetFormValues,
} from '@/lib/pets';
import { toApiError } from '@/lib/problem';
import type { Pet } from '@/lib/types';
import { PetForm } from '../../PetForm';

type State =
  | { kind: 'loading' }
  | { kind: 'ok'; pet: Pet }
  | { kind: 'error'; error: unknown };

export function EditPetScreen({ petId }: { petId: string }) {
  const router = useRouter();
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  useEffect(() => {
    const controller = new AbortController();
    setState({ kind: 'loading' });
    getPet(petId, controller.signal)
      .then((pet) => setState({ kind: 'ok', pet }))
      .catch((error) => {
        if (!(error instanceof Error && error.name === 'AbortError'))
          setState({ kind: 'error', error });
      });
    return () => controller.abort();
  }, [petId, attempt]);

  if (state.kind === 'loading') {
    return (
      <section className="screen screen-narrow">
        <PageBand title="Editar mascota" icon="paw" />
        <div className="card">
          <Loading label="Cargando la mascota…" />
        </div>
      </section>
    );
  }

  if (state.kind === 'error') {
    const notFound = toApiError(state.error).status === 404;
    return (
      <section className="screen screen-narrow">
        <PageBand title="Editar mascota" icon="paw" />
        <div className="card">
          {/* 404: no se reintenta, no va a aparecer. */}
          <ErrorMessage
            error={state.error}
            onRetry={notFound ? undefined : retry}
          />
          <Link href="/mascotas">Volver a Mis mascotas</Link>
        </div>
      </section>
    );
  }

  const initial = petToForm(state.pet);

  async function save(values: PetFormValues) {
    const body = updatePetBody(initial, values);
    if (Object.keys(body).length > 0) await updatePet(petId, body);
    router.push('/mascotas');
  }

  return (
    <section className="screen screen-narrow">
      <PageBand title={`Editar a ${state.pet.name}`} icon="paw" />
      <div className="card">
        <PetForm
          key={state.pet.id}
          initial={initial}
          submitLabel="Guardar cambios"
          busyLabel="Guardando…"
          onSubmit={save}
        />
      </div>
    </section>
  );
}
