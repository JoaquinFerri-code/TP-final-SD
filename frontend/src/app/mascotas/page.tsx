'use client';

/**
 * "Mis mascotas" (protegida): listado paginado, acceso al alta y a la edición,
 * y baja con un diálogo de confirmación propio. Estados de carga, vacío y error.
 * Con la variante gps-quality (F6), las mascotas con collar tienen "Recorrido".
 */
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { ErrorMessage } from '@/components/ErrorMessage';
import { IconCircle, PetDrawing, PetHeart, petKind } from '@/components/Icons';
import { Loading } from '@/components/Loading';
import { PageBand } from '@/components/PageBand';
import { RequireAuth } from '@/components/RequireAuth';
import { useHasVariant } from '@/components/SessionProvider';
import type { Page } from '@/lib/api';
import { toneFor } from '@/lib/brand';
import { GPS_VARIANT } from '@/lib/gpsQuality';
import {
  deletePet,
  formatBirthDate,
  listPets,
  safePhotoUrl,
  speciesLabel,
  totalPages,
} from '@/lib/pets';
import { toApiError } from '@/lib/problem';
import type { Pet } from '@/lib/types';

type State =
  | { kind: 'loading' }
  | { kind: 'ok'; result: Page<Pet> }
  | { kind: 'error'; error: unknown };

function isAbort(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

function PetAvatar({ pet }: { pet: Pet }) {
  const photo = safePhotoUrl(pet.photoUrl);
  const [broken, setBroken] = useState(false);
  if (photo && !broken) {
    return (
      // URL externa cualquiera: next/image exigiría declarar cada dominio.
      // eslint-disable-next-line @next/next/no-img-element
      <img
        className="pet-avatar"
        src={photo}
        alt=""
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setBroken(true)}
      />
    );
  }
  return (
    <span className="pet-avatar pet-avatar-drawing" aria-hidden="true">
      <PetDrawing species={pet.species} size={72} />
      <PetHeart size={16} />
    </span>
  );
}

function PetItem({
  pet,
  gps,
  onDelete,
}: {
  pet: Pet;
  gps: boolean;
  onDelete: (pet: Pet) => void;
}) {
  const details = [speciesLabel(pet.species), pet.breed]
    .filter(Boolean)
    .join(' · ');
  const birth = formatBirthDate(pet.birthDate);
  return (
    <li
      className={`pet-card tone-${toneFor(pet.id)} species-${petKind(pet.species)}`}
    >
      <div className="pet-figure">
        <PetAvatar pet={pet} />
      </div>
      <div className="pet-info">
        <h2 className="pet-name">{pet.name}</h2>
        <p className="pet-meta">{details}</p>
        {birth && <p className="pet-meta">Nació el {birth}</p>}
        <span className={pet.deviceId ? 'badge badge-ok' : 'badge'}>
          {pet.deviceId ? 'Con collar' : 'Sin collar'}
        </span>
      </div>
      <div className="pet-actions">
        <Link
          href={`/mascotas/${encodeURIComponent(pet.id)}/collar`}
          className="button button-species"
          aria-label={`Collar de ${pet.name}`}
        >
          Collar
        </Link>
        {gps && pet.deviceId && (
          <Link
            href={`/mascotas/${encodeURIComponent(pet.id)}/recorrido`}
            className="button button-secondary"
            aria-label={`Recorrido de ${pet.name}`}
          >
            Recorrido
          </Link>
        )}
        <Link
          href={`/mascotas/${encodeURIComponent(pet.id)}/editar`}
          className="button button-species"
          aria-label={`Editar ${pet.name}`}
        >
          Editar
        </Link>
        <button
          type="button"
          className="button button-danger"
          aria-label={`Borrar ${pet.name}`}
          onClick={() => onDelete(pet)}
        >
          Borrar
        </button>
      </div>
    </li>
  );
}

function PetsContent() {
  const gps = useHasVariant(GPS_VARIANT);
  const [page, setPage] = useState(1);
  const [reloadKey, setReloadKey] = useState(0);
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [notice, setNotice] = useState<string | null>(null);

  const [toDelete, setToDelete] = useState<Pet | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<unknown>(null);

  const reload = useCallback(() => setReloadKey((k) => k + 1), []);

  useEffect(() => {
    const controller = new AbortController();
    setState({ kind: 'loading' });
    listPets(page, controller.signal)
      .then((result) => {
        // La página quedó vacía (por ejemplo, se borró la única mascota): ir a la anterior.
        if (result.data.length === 0 && page > 1) {
          setPage(Math.max(1, Math.min(page - 1, totalPages(result))));
          return;
        }
        setState({ kind: 'ok', result });
      })
      .catch((error) => {
        if (!isAbort(error)) setState({ kind: 'error', error });
      });
    return () => controller.abort();
  }, [page, reloadKey]);

  function askDelete(pet: Pet) {
    setNotice(null);
    setDeleteError(null);
    setToDelete(pet);
  }

  function closeDelete() {
    setToDelete(null);
    setDeleteError(null);
  }

  async function confirmDelete() {
    if (!toDelete) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await deletePet(toDelete.id);
      setNotice(`Se borró a ${toDelete.name}.`);
    } catch (error) {
      // 404: ya no existía (otra pestaña la borró). Para el usuario el resultado es el mismo.
      if (toApiError(error).status !== 404) {
        setDeleteError(error);
        setDeleting(false);
        return;
      }
      setNotice(`${toDelete.name} ya no estaba en tu lista.`);
    }
    setDeleting(false);
    setToDelete(null);
    reload();
  }

  const pages = state.kind === 'ok' ? totalPages(state.result) : 1;
  const total =
    state.kind === 'ok'
      ? (state.result.meta?.total ?? state.result.data.length)
      : 0;

  return (
    <section className="screen">
      <PageBand
        title="Mis mascotas"
        icon="paw"
        action={
          <Link href="/mascotas/nueva" className="button button-on-band">
            Agregar mascota
          </Link>
        }
      />

      <div className="card">
        <p className="notice" role="status" aria-live="polite">
          {notice}
        </p>

        {state.kind === 'loading' && <Loading label="Cargando mascotas…" />}
        {state.kind === 'error' && (
          <ErrorMessage error={state.error} onRetry={reload} />
        )}
        {state.kind === 'ok' && state.result.data.length === 0 && (
          <div className="empty-state">
            <IconCircle icon="paw" tone="butter" size={64} />
            <p className="empty">Todavía no cargaste ninguna mascota.</p>
            <p className="empty">
              Agregá la primera para después vincularle un collar.
            </p>
          </div>
        )}
        {state.kind === 'ok' && state.result.data.length > 0 && (
          <>
            <ul className="pet-list pet-grid">
              {state.result.data.map((pet) => (
                <PetItem
                  key={pet.id}
                  pet={pet}
                  gps={gps}
                  onDelete={askDelete}
                />
              ))}
            </ul>
            {pages > 1 && (
              <nav className="pager" aria-label="Páginas">
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => setPage((p) => p - 1)}
                  disabled={page <= 1}
                >
                  Anterior
                </button>
                <span className="pager-info">
                  Página {page} de {pages} · {total} mascotas
                </span>
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => setPage((p) => p + 1)}
                  disabled={page >= pages}
                >
                  Siguiente
                </button>
              </nav>
            )}
          </>
        )}
      </div>

      <ConfirmDialog
        open={toDelete !== null}
        title={toDelete ? `¿Borrar a ${toDelete.name}?` : ''}
        confirmLabel="Borrar"
        busyLabel="Borrando…"
        danger
        busy={deleting}
        error={deleteError}
        onConfirm={confirmDelete}
        onCancel={closeDelete}
      >
        <p>Se borran sus datos y no se puede deshacer.</p>
        {toDelete?.deviceId && (
          <p>Su collar queda desvinculado y se puede usar con otra mascota.</p>
        )}
      </ConfirmDialog>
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
