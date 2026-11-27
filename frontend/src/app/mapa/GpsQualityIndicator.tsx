'use client';

/**
 * Indicador de precisión del GPS junto al mapa (F6): color por `accuracy`, texto
 * "±X m · hace N min" (con su propio texto para `UNKNOWN` y `NONE`), aviso de
 * posición vieja y lecturas descartadas en el día. Solo se monta si el backend
 * anuncia la variante `gps-quality`.
 */
import { useEffect, useState } from 'react';
import { ErrorMessage } from '@/components/ErrorMessage';
import { Loading } from '@/components/Loading';
import { describeGpsQuality } from '@/lib/gpsQuality';
import { MAP_CLOCK_MS } from '@/lib/map';
import { toApiError } from '@/lib/problem';
import type { GpsQualityState } from './useGpsQuality';

function hasNoDevice(error: unknown): boolean {
  const problem = toApiError(error);
  return problem.status === 409 && problem.code === 'PET_HAS_NO_DEVICE';
}

export function GpsQualityIndicator({
  petName,
  state,
  staleMs,
}: {
  petName: string;
  state: GpsQualityState;
  /** Desde cuándo la posición es vieja (el mismo plazo de la ficha en vivo). */
  staleMs?: number;
}) {
  const [now, setNow] = useState(() => Date.now());

  // "hace N min" avanza aunque no se vuelva a pedir.
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), MAP_CLOCK_MS);
    return () => clearInterval(id);
  }, []);

  if (!state.data) {
    if (state.loading) return <Loading label="Leyendo la precisión del GPS…" />;
    if (hasNoDevice(state.error)) {
      return (
        <p className="empty">
          {petName} ya no tiene collar: no hay precisión para mostrar.
        </p>
      );
    }
    return <ErrorMessage error={state.error} />;
  }

  const view = describeGpsQuality(state.data, now, staleMs);
  return (
    <section
      className={`gps-quality gps-${view.tone}`}
      aria-labelledby="gps-quality-title"
    >
      <h2 id="gps-quality-title">Precisión del GPS</h2>
      <p className="gps-level">
        <span className="gps-dot" aria-hidden="true" />
        {view.level}
      </p>
      <p className="gps-detail">{view.detail}</p>
      {view.warning && (
        <p className="gps-warning">
          <span aria-hidden="true">⚠ </span>
          {view.warning}
        </p>
      )}
      <p className="gps-filtered">{view.filtered}</p>
      {state.error !== null && (
        <p className="gps-refresh-error">
          No se pudo actualizar ({toApiError(state.error).title}). Se vuelve a
          intentar en unos segundos.
        </p>
      )}
    </section>
  );
}
