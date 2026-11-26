'use client';

/**
 * "Mis mascotas" (protegida). Por ahora muestra el estado vacío o los nombres;
 * F3 agrega el listado paginado completo, el alta, la edición y la baja.
 */
import { useCallback, useEffect, useState } from 'react';
import { ErrorMessage } from '@/components/ErrorMessage';
import { Loading } from '@/components/Loading';
import { RequireAuth } from '@/components/RequireAuth';
import { api, type Page } from '@/lib/api';
import type { Pet } from '@/lib/types';

type State =
  | { kind: 'loading' }
  | { kind: 'ok'; page: Page<Pet> }
  | { kind: 'error'; error: unknown };

function PetsContent() {
  const [state, setState] = useState<State>({ kind: 'loading' });

  const load = useCallback((signal?: AbortSignal) => {
    setState({ kind: 'loading' });
    api
      .get<Page<Pet>>('/pets', { query: { page: 1, limit: 20 }, signal })
      .then((page) => setState({ kind: 'ok', page }))
      .catch((error) => {
        if (!(error instanceof Error && error.name === 'AbortError')) setState({ kind: 'error', error });
      });
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);

  return (
    <section className="card">
      <h1>Mis mascotas</h1>
      {state.kind === 'loading' && <Loading />}
      {state.kind === 'error' && <ErrorMessage error={state.error} onRetry={() => load()} />}
      {state.kind === 'ok' && state.page.data.length === 0 && (
        <p className="empty">Todavía no cargaste ninguna mascota.</p>
      )}
      {state.kind === 'ok' && state.page.data.length > 0 && (
        <ul className="plain-list">
          {state.page.data.map((pet) => (
            <li key={pet.id}>{pet.name}</li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default function PetsPage() {
  return (
    <RequireAuth>
      <PetsContent />
    </RequireAuth>
  );
}
