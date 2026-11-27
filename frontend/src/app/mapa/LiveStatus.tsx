'use client';

/**
 * Ficha de estado en vivo de un collar (F5). Recibe el resultado de `useDeviceStatus`
 * de `@ovenbird/react` (lo llama `PetLive`, una sola vez por collar: cada llamada abre
 * su propia conexión SSE, y lo usa también el indicador de precisión de F6).
 *
 * - "Unidad": `online` del dispositivo (la unidad y su conexión con la app), con `OnlineBadge`.
 * - "Collar": DP `collar_online` (si el collar le habla a la unidad).
 * - Batería con `BatteryIndicator`, última vez visto y antigüedad de la posición, marcada
 *   cuando es vieja. El título nunca dice "En línea" si el collar está desconectado.
 */
import {
  BatteryIndicator,
  OnlineBadge,
  type useDeviceStatus,
} from '@ovenbird/react';
import { useEffect, useState } from 'react';
import { ErrorMessage } from '@/components/ErrorMessage';
import { Loading } from '@/components/Loading';
import {
  describeLiveStatus,
  liveStatusError,
  MAP_CLOCK_MS,
  readBattery,
  readCollarOnline,
  readLocation,
} from '@/lib/map';

function CollarBadge({ online }: { online: boolean | null }) {
  if (online === null) return <span className="badge">Sin datos</span>;
  return (
    <span className={online ? 'badge badge-ok' : 'badge badge-bad'}>
      {online ? 'Conectado' : 'Sin señal'}
    </span>
  );
}

export type LiveResult = ReturnType<typeof useDeviceStatus>;

export function LiveStatus({
  live,
  petName,
}: {
  live: LiveResult;
  petName: string;
}) {
  const { status, loading, error } = live;
  const [now, setNow] = useState(() => Date.now());

  // Los "hace N min" avanzan aunque no lleguen datos nuevos: así se nota la demora.
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), MAP_CLOCK_MS);
    return () => clearInterval(id);
  }, []);

  if (!status) {
    if (loading || !error)
      return <Loading label={`Conectando con el collar de ${petName}…`} />;
    return <ErrorMessage error={liveStatusError(error)} />;
  }

  const summary = describeLiveStatus(status, now);
  const location = readLocation(status.dps);

  return (
    <section
      className={`live-status live-${summary.tone}`}
      aria-labelledby="live-title"
    >
      <h2 id="live-title">Estado de {petName}</h2>
      <p className="live-headline">{summary.title}</p>
      <p className="live-detail">{summary.detail}</p>
      <p
        className={
          summary.positionStale
            ? 'live-position live-position-stale'
            : 'live-position'
        }
      >
        {summary.positionStale && <span aria-hidden="true">⚠ </span>}
        {summary.position}
      </p>
      <dl className="facts live-facts">
        <dt>Unidad</dt>
        <dd>
          <OnlineBadge online={status.online} lastSeenAt={status.lastSeenAt} />
          <span className="live-muted"> {summary.lastSeen}</span>
        </dd>
        <dt>Collar</dt>
        <dd>
          <CollarBadge online={readCollarOnline(status.dps)} />
        </dd>
        <dt>Batería</dt>
        <dd>
          <BatteryIndicator pct={readBattery(status.dps)} />
        </dd>
        <dt>Posición</dt>
        <dd>
          {location?.lat != null && location.lon != null
            ? `${location.lat.toFixed(5)}, ${location.lon.toFixed(5)}`
            : 'Sin datos'}
        </dd>
      </dl>
    </section>
  );
}
