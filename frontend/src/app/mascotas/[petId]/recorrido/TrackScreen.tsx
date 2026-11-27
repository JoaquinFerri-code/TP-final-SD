'use client';

/**
 * Recorrido de una mascota (F6, `GET /pets/{petId}/gps-track`): elegir el rango,
 * dibujar la línea con los puntos válidos e interruptor "Mostrar descartados" (en
 * gris, con el motivo). Solo con la variante `gps-quality`; si el backend no la
 * anuncia, la pantalla no llama a nada y lo explica.
 *
 * El backend acepta hasta 7 días, pero un rango largo tarda (24 h ≈ 9 s, 7 días ≈ 1 min,
 * ver la decisión de B8): la pantalla abre con la última hora, avisa antes de pedir un
 * rango largo y, mientras espera, muestra cuánto lleva y deja cancelar.
 *
 * Debajo del rango están los umbrales del filtro (B9, `GpsSettingsPanel`): al
 * guardarlos se vuelve a pedir el último rango, que llega clasificado con los
 * umbrales nuevos (se aplican a todo el recorrido).
 */
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ErrorMessage } from '@/components/ErrorMessage';
import { Loading } from '@/components/Loading';
import { MapFrame } from '@/components/MapFrame';
import { PageBand } from '@/components/PageBand';
import { SelectField } from '@/components/SelectField';
import { useHasVariant } from '@/components/SessionProvider';
import { TextField } from '@/components/TextField';
import {
  DEFAULT_TRACK_PRESET,
  describeDiscarded,
  FILTER_REASONS,
  formatDateTime,
  getGpsTrack,
  GPS_VARIANT,
  presetRange,
  REASON_LABEL,
  splitTrack,
  toDateTimeInput,
  TRACK_PRESETS,
  trackWaitHint,
  validateCustomRange,
  type RangeErrors,
  type TrackPresetId,
  type TrackRange,
} from '@/lib/gpsQuality';
import { getPet } from '@/lib/pets';
import { toApiError } from '@/lib/problem';
import type { GpsTrack, Pet } from '@/lib/types';
import { GpsSettingsPanel } from './GpsSettingsPanel';
import { TrackMap } from './TrackMap';

/** Cuántos descartados se listan en texto (el resto se ve en el mapa). */
const DISCARDED_LIST_MAX = 50;

const RANGE_OPTIONS = [
  ...TRACK_PRESETS.map((p) => ({ value: p.id, label: p.label })),
  { value: 'custom', label: 'Elegir fechas' },
] as const;

type PetState =
  | { kind: 'loading' }
  | { kind: 'ok'; pet: Pet }
  | { kind: 'error'; error: unknown };

type TrackState =
  | { kind: 'idle'; cancelled?: boolean }
  | { kind: 'loading'; range: TrackRange; startedAt: number }
  | { kind: 'ok'; track: GpsTrack; range: TrackRange }
  | { kind: 'error'; error: unknown; range: TrackRange };

function isAbort(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

function BackLink() {
  return (
    <p className="back-link">
      <Link href="/mascotas">← Mis mascotas</Link>
    </p>
  );
}

export function TrackScreen({ petId }: { petId: string }) {
  const gps = useHasVariant(GPS_VARIANT);
  if (!gps) {
    return (
      <section className="screen">
        <BackLink />
        <PageBand title="Recorrido" icon="route" />
        <div className="card">
          <p className="empty">
            El backend al que está conectada la app no ofrece la calidad de GPS,
            así que no hay recorrido para mostrar.
          </p>
        </div>
      </section>
    );
  }
  return <TrackContent petId={petId} />;
}

function Elapsed({ startedAt }: { startedAt: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  return (
    <p className="field-hint">
      Esperando hace {Math.max(0, Math.floor((now - startedAt) / 1000))} s.
    </p>
  );
}

function TrackContent({ petId }: { petId: string }) {
  const [petState, setPetState] = useState<PetState>({ kind: 'loading' });
  const [petAttempt, setPetAttempt] = useState(0);

  const [preset, setPreset] = useState<TrackPresetId>(DEFAULT_TRACK_PRESET);
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [rangeErrors, setRangeErrors] = useState<RangeErrors>({});

  const [track, setTrack] = useState<TrackState>({ kind: 'idle' });
  const [showDiscarded, setShowDiscarded] = useState(false);
  const abort = useRef<AbortController | null>(null);
  /** Último rango pedido (para volver a pedirlo al cambiar los umbrales). `null` si se canceló. */
  const lastRange = useRef<TrackRange | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setPetState({ kind: 'loading' });
    getPet(petId, controller.signal)
      .then((pet) => setPetState({ kind: 'ok', pet }))
      .catch((error) => {
        if (!isAbort(error)) setPetState({ kind: 'error', error });
      });
    return () => controller.abort();
  }, [petId, petAttempt]);

  // Al salir de la pantalla se cancela el pedido en curso.
  useEffect(() => () => abort.current?.abort(), []);

  function load(range: TrackRange) {
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    lastRange.current = range;
    setTrack({ kind: 'loading', range, startedAt: Date.now() });
    getGpsTrack(petId, range, controller.signal)
      .then((result) => setTrack({ kind: 'ok', track: result, range }))
      .catch((error) => {
        if (!isAbort(error)) setTrack({ kind: 'error', error, range });
      })
      .finally(() => {
        if (abort.current === controller) abort.current = null;
      });
  }

  function cancel() {
    abort.current?.abort();
    abort.current = null;
    lastRange.current = null;
    setTrack({ kind: 'idle', cancelled: true });
  }

  /** Umbrales guardados: se vuelve a pedir el mismo rango para verlo clasificado de nuevo. */
  function settingsSaved(): string {
    const range = lastRange.current;
    if (!range)
      return 'Umbrales guardados. Tocá "Ver recorrido" para verlo con los valores nuevos.';
    load(range);
    return `Umbrales guardados. Se vuelve a clasificar el recorrido del ${formatDateTime(range.from.toISOString())} al ${formatDateTime(range.to.toISOString())} con los valores nuevos.`;
  }

  const hasDevice = petState.kind === 'ok' && Boolean(petState.pet.deviceId);

  // Primera carga: la última hora (rápida).
  useEffect(() => {
    if (hasDevice) load(presetRange(DEFAULT_TRACK_PRESET));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasDevice]);

  function changePreset(value: string) {
    const next = value as TrackPresetId;
    setPreset(next);
    setRangeErrors({});
    if (next === 'custom' && !customFrom && !customTo) {
      const now = new Date();
      setCustomFrom(toDateTimeInput(new Date(now.getTime() - 3600_000)));
      setCustomTo(toDateTimeInput(now));
    }
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (preset !== 'custom') {
      load(presetRange(preset));
      return;
    }
    const { range, errors } = validateCustomRange(customFrom, customTo);
    setRangeErrors(errors);
    if (range) load(range);
  }

  const parts = useMemo(
    () => (track.kind === 'ok' ? splitTrack(track.track.points) : null),
    [track],
  );

  const selectedMs = useMemo(() => {
    if (preset !== 'custom')
      return TRACK_PRESETS.find((p) => p.id === preset)?.ms ?? 0;
    const ms = Date.parse(customTo) - Date.parse(customFrom);
    return Number.isFinite(ms) ? ms : 0;
  }, [preset, customFrom, customTo]);
  const selectedHint = trackWaitHint(selectedMs);

  if (petState.kind === 'loading') {
    return (
      <section className="screen">
        <BackLink />
        <PageBand title="Recorrido" icon="route" />
        <div className="card">
          <Loading label="Cargando la mascota…" />
        </div>
      </section>
    );
  }
  if (petState.kind === 'error') {
    const notFound = toApiError(petState.error).status === 404;
    return (
      <section className="screen">
        <BackLink />
        <PageBand title="Recorrido" icon="route" />
        <div className="card">
          <ErrorMessage
            error={petState.error}
            onRetry={notFound ? undefined : () => setPetAttempt((n) => n + 1)}
          />
        </div>
      </section>
    );
  }

  const { pet } = petState;
  if (!pet.deviceId) {
    return (
      <section className="screen">
        <BackLink />
        <PageBand title={`Recorrido de ${pet.name}`} icon="route" />
        <div className="card">
          <p className="empty">
            {pet.name} no tiene collar, así que no hay recorrido para mostrar.
          </p>
          <Link
            href={`/mascotas/${encodeURIComponent(pet.id)}/collar`}
            className="button"
          >
            Vincular un collar
          </Link>
        </div>
      </section>
    );
  }

  const loading = track.kind === 'loading';

  return (
    <section className="screen">
      <BackLink />
      <PageBand title={`Recorrido de ${pet.name}`} icon="route" />
      <div className="card">
        <p className="pet-meta">
          La línea une las posiciones que pasaron el filtro de calidad. Las
          descartadas (saltos imposibles o lecturas de baja calidad) se pueden
          ver en gris.
        </p>

        <form className="track-form" onSubmit={submit} noValidate>
          <SelectField
            label="Rango"
            value={preset}
            options={RANGE_OPTIONS}
            onChange={changePreset}
            disabled={loading}
          />
          {preset === 'custom' && (
            <div className="track-custom">
              <TextField
                label="Desde"
                type="datetime-local"
                value={customFrom}
                onChange={setCustomFrom}
                error={rangeErrors.from}
                disabled={loading}
              />
              <TextField
                label="Hasta"
                type="datetime-local"
                value={customTo}
                onChange={setCustomTo}
                error={rangeErrors.to}
                hint="Hasta 7 días entre una fecha y la otra."
                disabled={loading}
              />
            </div>
          )}
          {selectedHint && (
            <p className="track-wait">
              <span aria-hidden="true">⏱ </span>
              {selectedHint}
            </p>
          )}
          <div className="actions">
            <button type="submit" className="button" disabled={loading}>
              Ver recorrido
            </button>
          </div>
        </form>
      </div>

      {/* Desde 1024 px: el mapa a la izquierda; el resumen y los umbrales, a la derecha. */}
      <div className="split-layout">
        <div className="split-side">
          {track.kind === 'ok' && (
            <TrackSummary track={track.track} range={track.range} />
          )}
          <div className="card">
            <GpsSettingsPanel petId={pet.id} onSaved={settingsSaved} />
          </div>
        </div>
        <div className="split-main card">
          {track.kind === 'loading' && (
            <div className="track-loading">
              <Loading label="Buscando el recorrido…" />
              <p className="field-hint">
                Del {formatDateTime(track.range.from.toISOString())} al{' '}
                {formatDateTime(track.range.to.toISOString())}.
              </p>
              <Elapsed startedAt={track.startedAt} />
              {trackWaitHint(
                track.range.to.getTime() - track.range.from.getTime(),
              ) && (
                <p className="field-hint">
                  {trackWaitHint(
                    track.range.to.getTime() - track.range.from.getTime(),
                  )}
                </p>
              )}
              <button
                type="button"
                className="button button-secondary"
                onClick={cancel}
              >
                Cancelar
              </button>
            </div>
          )}

          {track.kind === 'idle' && track.cancelled && (
            <p className="empty">
              Se canceló la búsqueda. Elegí un rango y tocá &quot;Ver
              recorrido&quot;.
            </p>
          )}

          {track.kind === 'error' && (
            <TrackError
              error={track.error}
              petName={pet.name}
              onRetry={() => load(track.range)}
            />
          )}

          {track.kind === 'ok' && parts && (
            <TrackResult
              track={track.track}
              parts={parts}
              showDiscarded={showDiscarded}
              onToggle={setShowDiscarded}
            />
          )}
        </div>
      </div>
    </section>
  );
}

function TrackError({
  error,
  petName,
  onRetry,
}: {
  error: unknown;
  petName: string;
  onRetry: () => void;
}) {
  const problem = toApiError(error);
  if (problem.status === 409 && problem.code === 'PET_HAS_NO_DEVICE') {
    return (
      <p className="empty">
        {petName} ya no tiene collar, así que no hay recorrido para mostrar.
      </p>
    );
  }
  // Un 400 (rango inválido) no se arregla reintentando lo mismo.
  return (
    <ErrorMessage
      error={error}
      onRetry={problem.status === 400 ? undefined : onRetry}
    />
  );
}

/** Resumen del rango (columna derecha): el rango elegido, en coral, y los conteos. */
function TrackSummary({
  track,
  range,
}: {
  track: GpsTrack;
  range: TrackRange;
}) {
  const from =
    formatDateTime(track.from) || formatDateTime(range.from.toISOString());
  const to = formatDateTime(track.to) || formatDateTime(range.to.toISOString());
  const { summary } = track;
  const filteredTotal = FILTER_REASONS.reduce(
    (n, r) => n + summary.filteredByReason[r],
    0,
  );

  return (
    <section className="card" aria-labelledby="track-result-title">
      <h2 id="track-result-title" className="track-range">
        Del {from} al {to}
      </h2>
      <dl className="facts track-summary">
        <dt>Lecturas</dt>
        <dd>{summary.totalPoints}</dd>
        <dt>Válidas</dt>
        <dd>{summary.validPoints}</dd>
        {FILTER_REASONS.map((reason) => (
          <FragmentRow
            key={reason}
            label={REASON_LABEL[reason]}
            value={summary.filteredByReason[reason]}
          />
        ))}
      </dl>
      {summary.totalPoints > 0 && summary.filteredByReason.NO_FIX > 0 && (
        <p className="field-hint">
          Las lecturas sin fix no tienen posición, así que no se pueden dibujar.
        </p>
      )}
      {summary.totalPoints > 0 && filteredTotal === 0 && (
        <p className="field-hint">
          No se descartó ninguna lectura en este rango.
        </p>
      )}
    </section>
  );
}

/** Mapa del recorrido (columna izquierda), con el interruptor y los descartados. */
function TrackResult({
  track,
  parts,
  showDiscarded,
  onToggle,
}: {
  track: GpsTrack;
  parts: ReturnType<typeof splitTrack>;
  showDiscarded: boolean;
  onToggle: (value: boolean) => void;
}) {
  const { summary } = track;

  return (
    <>
      {summary.totalPoints === 0 ? (
        <p className="empty">
          No hay posiciones en este rango. Probá con un rango más largo.
        </p>
      ) : (
        <>
          {parts.valid.length === 0 && (
            <p className="empty">
              Ninguna posición del rango pasó el filtro: no hay línea para
              dibujar.
            </p>
          )}
          <label className="track-toggle">
            <input
              type="checkbox"
              checked={showDiscarded}
              onChange={(e) => onToggle(e.target.checked)}
            />
            Mostrar descartados ({parts.discarded.length} en el mapa)
          </label>
          <MapFrame className="track-frame">
            <TrackMap
              valid={parts.valid}
              discarded={parts.discarded}
              showDiscarded={showDiscarded}
            />
          </MapFrame>
          <p className="track-legend">
            <span className="track-key track-key-line" aria-hidden="true" />{' '}
            Recorrido válido
            {showDiscarded && (
              <>
                <span
                  className="track-key track-key-discarded"
                  aria-hidden="true"
                />{' '}
                Descartado (tocalo para ver el motivo)
              </>
            )}
          </p>
          {showDiscarded && parts.discarded.length > 0 && (
            <section
              className="screen-section"
              aria-labelledby="discarded-title"
            >
              <h2 id="discarded-title">Descartados</h2>
              <ul className="plain-list track-discarded">
                {parts.discarded.slice(0, DISCARDED_LIST_MAX).map((p) => (
                  <li key={p.ts}>{describeDiscarded(p)}</li>
                ))}
              </ul>
              {parts.discarded.length > DISCARDED_LIST_MAX && (
                <p className="field-hint">
                  Y {parts.discarded.length - DISCARDED_LIST_MAX} más (se ven en
                  el mapa).
                </p>
              )}
            </section>
          )}
        </>
      )}
    </>
  );
}

function FragmentRow({ label, value }: { label: string; value: number }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </>
  );
}
