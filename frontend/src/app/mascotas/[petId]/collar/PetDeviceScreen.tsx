'use client';

/**
 * Collar de una mascota (F4):
 * - Collar actual, con "Desvincular" (`DELETE /pets/{petId}/device`, confirmación propia).
 * - "Emparejar collar": `POST /pairing-codes`, el código, la cuenta regresiva hasta
 *   `expiresAt` y los pasos para ingresarlo en la app Ovenbird Smart.
 * - Lista de `GET /devices` con "Vincular" (`PUT /pets/{petId}/device`) y un mensaje
 *   claro para cada `409`. Mientras hay un código vigente, la lista se actualiza sola.
 */
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { ErrorMessage } from '@/components/ErrorMessage';
import { Loading } from '@/components/Loading';
import { PageBand } from '@/components/PageBand';
import {
  createPairingCode,
  describeLinkError,
  deviceLabel,
  DEVICES_POLL_MS,
  formatCountdown,
  formatLastSeen,
  linkDevice,
  listDevices,
  pairingLabel,
  secondsLeft,
  unlinkDevice,
} from '@/lib/devices';
import { getPet } from '@/lib/pets';
import { toApiError, type ApiError } from '@/lib/problem';
import type { Device, PairingCode, Pet } from '@/lib/types';

type PetState =
  | { kind: 'loading' }
  | { kind: 'ok'; pet: Pet }
  | { kind: 'error'; error: unknown };

type DevicesState =
  | { kind: 'loading' }
  | { kind: 'ok'; list: Device[]; total: number; refreshError?: unknown }
  | { kind: 'error'; error: unknown };

function isAbort(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

export function PetDeviceScreen({ petId }: { petId: string }) {
  const [petState, setPetState] = useState<PetState>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [devices, setDevices] = useState<DevicesState>({ kind: 'loading' });
  const [refreshing, setRefreshing] = useState(false);
  const devicesAbort = useRef<AbortController | null>(null);

  const [notice, setNotice] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const [pairing, setPairing] = useState<PairingCode | null>(null);
  const [pairingBusy, setPairingBusy] = useState(false);
  const [pairingError, setPairingError] = useState<unknown>(null);

  const [linkingId, setLinkingId] = useState<string | null>(null);
  const [linkError, setLinkError] = useState<ApiError | null>(null);

  const [unlinkOpen, setUnlinkOpen] = useState(false);
  const [unlinking, setUnlinking] = useState(false);
  const [unlinkError, setUnlinkError] = useState<unknown>(null);

  // Mascota (con pantalla de carga solo la primera vez o al reintentar).
  useEffect(() => {
    const controller = new AbortController();
    setPetState({ kind: 'loading' });
    getPet(petId, controller.signal)
      .then((pet) => setPetState({ kind: 'ok', pet }))
      .catch((error) => {
        if (!isAbort(error)) setPetState({ kind: 'error', error });
      });
    return () => controller.abort();
  }, [petId, attempt]);

  /** Vuelve a pedir la mascota sin pantalla de carga (después de vincular o desvincular). */
  const refreshPet = useCallback(async () => {
    try {
      setPetState({ kind: 'ok', pet: await getPet(petId) });
    } catch (error) {
      setPetState({ kind: 'error', error });
    }
  }, [petId]);

  /** Pide `GET /devices`. Si ya había una lista, la deja visible mientras tanto y ante un error. */
  const refreshDevices = useCallback(async () => {
    devicesAbort.current?.abort();
    const controller = new AbortController();
    devicesAbort.current = controller;
    setRefreshing(true);
    try {
      const page = await listDevices(controller.signal);
      const list = Array.isArray(page?.data) ? page.data : [];
      const total = Number(page?.meta?.total);
      setDevices({
        kind: 'ok',
        list,
        total: Number.isFinite(total) ? total : list.length,
      });
    } catch (error) {
      if (isAbort(error)) return;
      setDevices((prev) =>
        prev.kind === 'ok'
          ? { ...prev, refreshError: error }
          : { kind: 'error', error },
      );
    } finally {
      if (devicesAbort.current === controller) setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    refreshDevices();
    return () => devicesAbort.current?.abort();
  }, [refreshDevices]);

  const pet = petState.kind === 'ok' ? petState.pet : null;
  const left = pairing ? secondsLeft(pairing.expiresAt, now) : null;
  // Sin fecha válida (otro backend) no hay cuenta regresiva: el código se toma como vigente.
  const codeActive = pairing !== null && (left === null || left > 0);
  const polling = codeActive && pet !== null && !pet.deviceId;

  // Reloj de la cuenta regresiva.
  useEffect(() => {
    if (!pairing) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [pairing]);

  // Mientras el código está vigente, el collar puede aparecer en cualquier momento.
  useEffect(() => {
    if (!polling) return;
    const id = setInterval(refreshDevices, DEVICES_POLL_MS);
    return () => clearInterval(id);
  }, [polling, refreshDevices]);

  if (petState.kind === 'loading') {
    return (
      <section className="screen">
        <PageBand title="Collar" icon="collar" />
        <div className="card">
          <Loading label="Cargando la mascota…" />
        </div>
      </section>
    );
  }

  if (petState.kind === 'error' || !pet) {
    const error = petState.kind === 'error' ? petState.error : null;
    const notFound = toApiError(error).status === 404;
    return (
      <section className="screen">
        <PageBand title="Collar" icon="collar" />
        <div className="card">
          <ErrorMessage
            error={error}
            onRetry={notFound ? undefined : () => setAttempt((n) => n + 1)}
          />
          <Link href="/mascotas">Volver a Mis mascotas</Link>
        </div>
      </section>
    );
  }

  const current: Pet = pet;
  const list = devices.kind === 'ok' ? devices.list : [];
  const currentDevice = current.deviceId
    ? list.find((d) => d.deviceId === current.deviceId)
    : undefined;
  const hasFreeDevices = list.some((d) => d.petId === null);

  async function generateCode() {
    setPairingBusy(true);
    setPairingError(null);
    setNotice(null);
    try {
      setPairing(await createPairingCode(pairingLabel(current.name)));
      setNow(Date.now());
    } catch (error) {
      setPairingError(error);
    } finally {
      setPairingBusy(false);
    }
  }

  async function link(device: Device) {
    setLinkingId(device.deviceId);
    setLinkError(null);
    setNotice(null);
    try {
      const updated = await linkDevice(current.id, device.deviceId);
      setPetState({ kind: 'ok', pet: updated });
      setPairing(null);
      setNotice(
        `Listo: ${deviceLabel(device, device.deviceId)} quedó vinculado a ${updated.name}.`,
      );
    } catch (error) {
      const problem = describeLinkError(error, current.name);
      setLinkError(problem);
      // La mascota recibió otro collar (por ejemplo, desde otra pestaña): mostrar el actual.
      if (problem.code === 'PET_ALREADY_HAS_DEVICE') await refreshPet();
    } finally {
      setLinkingId(null);
    }
    refreshDevices();
  }

  function askUnlink() {
    setNotice(null);
    setLinkError(null);
    setUnlinkError(null);
    setUnlinkOpen(true);
  }

  async function confirmUnlink() {
    setUnlinking(true);
    setUnlinkError(null);
    try {
      await unlinkDevice(current.id);
      setPetState({ kind: 'ok', pet: { ...current, deviceId: null } });
      setNotice(`Se desvinculó el collar de ${current.name}.`);
    } catch (error) {
      // 404: ya no tenía collar (otra pestaña lo desvinculó) o la mascota ya no existe:
      // se vuelve a pedir la mascota para mostrar cómo quedó.
      if (toApiError(error).status !== 404) {
        setUnlinkError(error);
        setUnlinking(false);
        return;
      }
      await refreshPet();
      setNotice(`${current.name} ya no tenía collar.`);
    }
    setUnlinking(false);
    setUnlinkOpen(false);
    refreshDevices();
  }

  return (
    <section className="screen">
      <p className="back-link">
        <Link href="/mascotas">← Mis mascotas</Link>
      </p>
      <PageBand title={`Collar de ${current.name}`} icon="collar" />

      <p className="notice" role="status" aria-live="polite">
        {notice}
      </p>

      <section className="card screen-section" aria-labelledby="current-title">
        <h2 id="current-title">Collar actual</h2>
        {current.deviceId ? (
          <div className="device-current">
            <div className="pet-info">
              <p className="pet-name">
                {deviceLabel(currentDevice, current.deviceId)}
              </p>
              {currentDevice && (
                <>
                  <p className="pet-meta">
                    {formatLastSeen(currentDevice.lastSeenAt, now)}
                  </p>
                  <span
                    className={
                      currentDevice.online ? 'badge badge-ok' : 'badge'
                    }
                  >
                    {currentDevice.online ? 'En línea' : 'Desconectado'}
                  </span>
                </>
              )}
            </div>
            <button
              type="button"
              className="button button-secondary button-danger-outline"
              onClick={askUnlink}
            >
              Desvincular
            </button>
          </div>
        ) : (
          <p className="empty">{current.name} todavía no tiene collar.</p>
        )}
      </section>

      {!current.deviceId && (
        <section
          className="card screen-section"
          aria-labelledby="pairing-title"
        >
          <h2 id="pairing-title">Emparejar un collar nuevo</h2>
          {!pairing && (
            <>
              <p className="pet-meta">
                Generá un código y escribilo en la app Ovenbird Smart del
                celular. El collar aparece en la lista de abajo cuando termina
                el emparejamiento.
              </p>
              <button
                type="button"
                className="button"
                onClick={generateCode}
                disabled={pairingBusy}
              >
                {pairingBusy ? 'Generando…' : 'Emparejar collar'}
              </button>
            </>
          )}
          {pairing && codeActive && (
            <div className="pairing-box">
              <p className="pairing-caption">Código de emparejamiento</p>
              <p className="pairing-code">{pairing.code}</p>
              <p className="pairing-caption">
                {left !== null
                  ? `Vence en ${formatCountdown(left)}`
                  : 'Vale 10 minutos'}{' '}
                · sirve una sola vez
              </p>
              <ol className="steps">
                <li>
                  Encendé la unidad del collar y dejala cerca del celular, con
                  el Bluetooth activado.
                </li>
                <li>
                  Abrí la app <strong>Ovenbird Smart</strong> y elegí agregar un
                  dispositivo.
                </li>
                <li>Cuando la app lo pida, ingresá este código.</li>
                <li>
                  Al terminar, el collar aparece en &quot;Collares
                  disponibles&quot; (la lista se actualiza sola cada{' '}
                  {DEVICES_POLL_MS / 1000} segundos). Tocá &quot;Vincular a{' '}
                  {current.name}&quot;.
                </li>
              </ol>
            </div>
          )}
          {pairing && !codeActive && (
            <>
              <p className="pet-meta">
                El código venció. Si todavía no lo ingresaste en la app, generá
                otro.
              </p>
              <button
                type="button"
                className="button"
                onClick={generateCode}
                disabled={pairingBusy}
              >
                {pairingBusy ? 'Generando…' : 'Generar otro código'}
              </button>
            </>
          )}
          {pairingError !== null && <ErrorMessage error={pairingError} />}
        </section>
      )}

      <section className="card screen-section" aria-labelledby="devices-title">
        <div className="page-head">
          <h2 id="devices-title">Collares disponibles</h2>
          <button
            type="button"
            className="button button-secondary"
            onClick={refreshDevices}
            disabled={refreshing}
          >
            {refreshing ? 'Actualizando…' : 'Actualizar lista'}
          </button>
        </div>

        {linkError && <ErrorMessage error={linkError} />}

        {devices.kind === 'loading' && <Loading label="Buscando collares…" />}
        {devices.kind === 'error' && (
          <ErrorMessage error={devices.error} onRetry={refreshDevices} />
        )}
        {devices.kind === 'ok' && devices.refreshError !== undefined && (
          <ErrorMessage error={devices.refreshError} />
        )}
        {devices.kind === 'ok' && list.length === 0 && (
          <p className="empty">
            Todavía no aparece ningún collar. Generá un código y emparejá el
            collar con la app.
          </p>
        )}
        {list.length > 0 && (
          <ul className="pet-list" aria-label="Collares">
            {list.map((device) => (
              <li key={device.deviceId} className="pet-card device-card">
                <div className="pet-info">
                  <h3 className="pet-name">
                    {deviceLabel(device, device.deviceId)}
                  </h3>
                  <p className="pet-meta">
                    {formatLastSeen(device.lastSeenAt, now)}
                  </p>
                  <span className={device.online ? 'badge badge-ok' : 'badge'}>
                    {device.online ? 'En línea' : 'Desconectado'}
                  </span>
                </div>
                <div className="pet-actions">
                  {device.petId === current.id && (
                    <span className="badge badge-ok">
                      Vinculado a {current.name}
                    </span>
                  )}
                  {device.petId !== null && device.petId !== current.id && (
                    <span className="badge">Vinculado a otra mascota</span>
                  )}
                  {device.petId === null && (
                    <button
                      type="button"
                      className="button"
                      onClick={() => link(device)}
                      disabled={current.deviceId !== null || linkingId !== null}
                      aria-label={`Vincular ${deviceLabel(device, device.deviceId)} a ${current.name}`}
                    >
                      {linkingId === device.deviceId
                        ? 'Vinculando…'
                        : `Vincular a ${current.name}`}
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
        {current.deviceId && hasFreeDevices && (
          <p className="field-hint">
            Para usar otro collar, primero desvinculá el actual.
          </p>
        )}
        {devices.kind === 'ok' && devices.total > list.length && (
          <p className="field-hint">
            Se muestran {list.length} de {devices.total} collares.
          </p>
        )}
      </section>

      <ConfirmDialog
        open={unlinkOpen}
        title={`¿Desvincular el collar de ${current.name}?`}
        confirmLabel="Desvincular"
        busyLabel="Desvinculando…"
        danger
        busy={unlinking}
        error={unlinkError}
        onConfirm={confirmUnlink}
        onCancel={() => setUnlinkOpen(false)}
      >
        <p>
          El collar queda libre y {current.name} deja de aparecer en el mapa.
        </p>
        <p>Lo podés volver a vincular desde esta pantalla.</p>
      </ConfirmDialog>
    </section>
  );
}
