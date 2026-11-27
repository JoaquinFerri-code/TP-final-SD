'use client';

/**
 * Mapa en vivo (F5):
 * - Pide `POST /embed-token` (todos los collares del usuario) y las mascotas con collar.
 *   Sin collares (`409 NO_LINKED_DEVICES`) no monta el mapa: lleva a vincular uno.
 * - `OvenbirdProvider` + `DeviceMap` con los collares; al elegir una mascota (en la
 *   lista o tocando su punto) el mapa la centra y se ve su ficha de estado en vivo.
 * - Con `NEXT_PUBLIC_USE_MOCKS=true` el mapa no puede funcionar (habla directo con
 *   Ovenbird): se muestra un aviso en su lugar.
 * - Si el backend anuncia la variante `gps-quality` (F6): indicador de precisión, círculo
 *   de radio `accuracyM` sobre el punto y enlace al recorrido. Si no, la pantalla queda
 *   como en F5 y no se llama a ninguna ruta de la variante.
 */
import { DeviceMap, type MapZone, OvenbirdProvider } from '@ovenbird/react';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ErrorMessage } from '@/components/ErrorMessage';
import { IconCircle } from '@/components/Icons';
import { Loading } from '@/components/Loading';
import { MapFrame } from '@/components/MapFrame';
import { PageBand } from '@/components/PageBand';
import { useHasVariant } from '@/components/SessionProvider';
import { getConfig } from '@/lib/config';
import { GPS_VARIANT } from '@/lib/gpsQuality';
import {
  embedTokenSource,
  listPetsWithDevice,
  requestEmbedToken,
} from '@/lib/map';
import { toApiError } from '@/lib/problem';
import type { EmbedToken, Pet } from '@/lib/types';
import { GpsQualityOnly, PetLive, type ZoneUpdate } from './PetLive';

/** Alto del mapa en píxeles (entra en un celular sin tapar la ficha). */
const MAP_HEIGHT = 380;

/** Sin círculo. Siempre el mismo array: uno nuevo haría que el SDK rearme el mapa. */
const NO_ZONES: MapZone[] = [];

type State =
  | { kind: 'loading' }
  | { kind: 'empty' }
  | { kind: 'ok'; pets: Pet[]; token: EmbedToken }
  | { kind: 'error'; error: unknown };

function isAbort(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

function NoDevices() {
  return (
    <div className="empty-state">
      <IconCircle icon="pin" tone="sky" size={64} />
      <p className="empty">
        Todavía no tenés ningún collar vinculado, así que no hay nada para
        mostrar en el mapa.
      </p>
      <p className="empty">
        En &quot;Mis mascotas&quot;, tocá &quot;Collar&quot; en una mascota y
        seguí los pasos.
      </p>
      <Link href="/mascotas" className="button">
        Vincular un collar
      </Link>
    </div>
  );
}

function MockNotice() {
  return (
    <div className="map-placeholder" role="note">
      <p className="live-headline">Mapa no disponible con datos de prueba</p>
      <p>
        El mapa y el estado en vivo hablan directo con Ovenbird (con{' '}
        <code>@ovenbird/react</code>) y necesitan un token real del backend.
        Para verlos, poné <code>NEXT_PUBLIC_USE_MOCKS=false</code> y levantá el
        backend.
      </p>
    </div>
  );
}

function LiveMap({
  pets,
  token,
  mocks,
}: {
  pets: Pet[];
  token: EmbedToken;
  mocks: boolean;
}) {
  const gps = useHasVariant(GPS_VARIANT);
  const [selectedId, setSelectedId] = useState(pets[0].id);
  const selected = pets.find((p) => p.id === selectedId) ?? pets[0];
  const [zone, setZone] = useState<MapZone | null>(null);
  const zones = useMemo(() => (zone ? [zone] : NO_ZONES), [zone]);
  const onZone = useCallback<ZoneUpdate>((update) => setZone(update), []);
  const petRef = {
    petId: selected.id,
    deviceId: selected.deviceId as string,
    petName: selected.name,
  };
  const deviceIds = useMemo(
    () => pets.map((p) => p.deviceId as string),
    [pets],
  );
  // Estable: si cambiara, el SDK crearía otro cliente y volvería a armar el mapa.
  const getToken = useMemo(() => embedTokenSource(token), [token]);
  const { ovenbirdUrl } = getConfig();

  function select(petId: string) {
    if (petId === selected.id) return;
    setSelectedId(petId);
    setZone(null); // el círculo era del collar anterior
  }

  function selectByDevice(deviceId: string) {
    const pet = pets.find((p) => p.deviceId === deviceId);
    if (pet) select(pet.id);
  }

  return (
    <div className="split-layout">
      <div className="split-side card map-side">
        <p className="field-hint">
          Elegí una mascota para centrarla en el mapa.
        </p>
        <ul className="map-pets" aria-label="Mascotas con collar">
          {pets.map((pet) => (
            <li key={pet.id}>
              <button
                type="button"
                className={
                  pet.id === selected.id
                    ? 'map-pet map-pet-selected'
                    : 'map-pet'
                }
                aria-pressed={pet.id === selected.id}
                onClick={() => select(pet.id)}
              >
                {pet.name}
              </button>
            </li>
          ))}
        </ul>
        {gps && (
          <p className="map-track-link">
            <Link
              href={`/mascotas/${encodeURIComponent(selected.id)}/recorrido`}
            >
              Ver el recorrido de {selected.name}
            </Link>
          </p>
        )}
      </div>
      <div className="split-main map-main">
        {mocks ? (
          <>
            <MockNotice />
            {gps && <GpsQualityOnly key={selected.id} pet={petRef} />}
          </>
        ) : (
          <OvenbirdProvider baseUrl={ovenbirdUrl} getToken={getToken}>
            <MapFrame>
              <DeviceMap
                deviceIds={deviceIds}
                followDeviceId={selected.deviceId as string}
                height={MAP_HEIGHT}
                onMarkerClick={selectByDevice}
                zones={gps ? zones : undefined}
              />
            </MapFrame>
            <PetLive key={selected.id} pet={petRef} gps={gps} onZone={onZone} />
          </OvenbirdProvider>
        )}
      </div>
    </div>
  );
}

export function MapScreen() {
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const mocks = getConfig().useMocks;

  useEffect(() => {
    const controller = new AbortController();
    setState({ kind: 'loading' });
    Promise.allSettled([
      requestEmbedToken(controller.signal),
      listPetsWithDevice(controller.signal),
    ]).then(([token, pets]) => {
      if (controller.signal.aborted) return;
      // 409 del token = sin collares vinculados (NO_LINKED_DEVICES): no es un error.
      if (
        token.status === 'rejected' &&
        toApiError(token.reason).status === 409
      ) {
        setState({ kind: 'empty' });
        return;
      }
      const failed =
        token.status === 'rejected'
          ? token.reason
          : pets.status === 'rejected'
            ? pets.reason
            : null;
      if (failed !== null) {
        if (!isAbort(failed)) setState({ kind: 'error', error: failed });
        return;
      }
      if (token.status !== 'fulfilled' || pets.status !== 'fulfilled') return;
      setState(
        pets.value.length === 0
          ? { kind: 'empty' }
          : { kind: 'ok', pets: pets.value, token: token.value },
      );
    });
    return () => controller.abort();
  }, [attempt]);

  return (
    <section className="screen">
      <PageBand title="Mapa" icon="map" />
      {state.kind !== 'ok' && (
        <div className="card">
          {state.kind === 'loading' && <Loading label="Cargando el mapa…" />}
          {state.kind === 'error' && (
            <ErrorMessage
              error={state.error}
              onRetry={() => setAttempt((n) => n + 1)}
            />
          )}
          {state.kind === 'empty' && <NoDevices />}
        </div>
      )}
      {state.kind === 'ok' && (
        <LiveMap pets={state.pets} token={state.token} mocks={mocks} />
      )}
    </section>
  );
}
