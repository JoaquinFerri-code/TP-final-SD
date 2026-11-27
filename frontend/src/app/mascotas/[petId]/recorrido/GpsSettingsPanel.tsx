'use client';

/**
 * Umbrales del filtro de calidad de una mascota (paso B9, `GET`/`PUT
 * /pets/{petId}/gps-settings`), dentro de la pantalla "Recorrido". Muestra los valores
 * vigentes y, con "Cambiar umbrales", un formulario validado en el navegador con los
 * rangos del backend; los `errors[]` de un `400` van debajo de cada campo.
 *
 * Al guardar avisa con `onSaved`, y la pantalla vuelve a pedir el recorrido para verlo
 * clasificado con los umbrales nuevos (se aplican a todo el recorrido, ver B9).
 * Solo se monta con la variante `gps-quality` (lo decide `TrackScreen`).
 */
import { useEffect, useId, useState } from 'react';
import { ErrorMessage } from '@/components/ErrorMessage';
import { Loading } from '@/components/Loading';
import { TextField } from '@/components/TextField';
import { splitServerErrors, type FieldErrors } from '@/lib/forms';
import {
  describeSettingsSource,
  describeThresholds,
  getGpsSettings,
  GPS_SETTINGS_FIELDS,
  MAX_HDOP_RANGE,
  MAX_SPEED_KMH_RANGE,
  SETTINGS_APPLY_NOTE,
  settingsToValues,
  updateGpsSettings,
  validateGpsSettingsForm,
  type GpsSettingsValues,
} from '@/lib/gpsSettings';
import { toApiError } from '@/lib/problem';
import type { GpsSettings } from '@/lib/types';

type LoadState =
  | { kind: 'loading' }
  | { kind: 'ok'; settings: GpsSettings }
  /** El backend tiene la variante pero no estas rutas (son opcionales en el §5.3). */
  | { kind: 'unsupported' }
  | { kind: 'error'; error: unknown };

function isAbort(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

/** `404`/`405`/`501` sin ser `PET_NOT_FOUND`: otro backend que no implementa las rutas opcionales. */
function isUnsupported(error: unknown): boolean {
  const problem = toApiError(error);
  return (
    [404, 405, 501].includes(problem.status) && problem.code !== 'PET_NOT_FOUND'
  );
}

export function GpsSettingsPanel({
  petId,
  onSaved,
}: {
  petId: string;
  /** Devuelve el texto que se anuncia después de guardar (por ejemplo, que se vuelve a pedir el recorrido). */
  onSaved: (settings: GpsSettings) => string;
}) {
  const titleId = useId();
  const [load, setLoad] = useState<LoadState>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [editing, setEditing] = useState(false);
  const [values, setValues] = useState<GpsSettingsValues>({
    maxHdop: '',
    maxSpeedKmh: '',
  });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [saveError, setSaveError] = useState<unknown>(null);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    setLoad({ kind: 'loading' });
    getGpsSettings(petId, controller.signal)
      .then((settings) => setLoad({ kind: 'ok', settings }))
      .catch((error) => {
        if (isAbort(error)) return;
        setLoad(
          isUnsupported(error)
            ? { kind: 'unsupported' }
            : { kind: 'error', error },
        );
      });
    return () => controller.abort();
  }, [petId, attempt]);

  function startEditing(settings: GpsSettings) {
    setValues(settingsToValues(settings));
    setErrors({});
    setSaveError(null);
    setStatus('');
    setEditing(true);
  }

  function change(field: keyof GpsSettingsValues, value: string) {
    setValues((v) => ({ ...v, [field]: value }));
    if (errors[field]) {
      setErrors((e) => {
        const next = { ...e };
        delete next[field];
        return next;
      });
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const { body, errors: found } = validateGpsSettingsForm(values);
    setErrors(found);
    setSaveError(null);
    if (!body) return;
    setSaving(true);
    try {
      const saved = await updateGpsSettings(petId, body);
      setLoad({ kind: 'ok', settings: saved });
      setEditing(false);
      setStatus(onSaved(saved));
    } catch (error) {
      const problem = toApiError(error);
      if (problem.status === 400) {
        const { fieldErrors, rest } = splitServerErrors(
          problem,
          GPS_SETTINGS_FIELDS,
        );
        setErrors(fieldErrors);
        setSaveError(rest);
      } else {
        setSaveError(error);
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="screen-section" aria-labelledby={titleId}>
      <h2 id={titleId}>Umbrales del filtro</h2>

      {load.kind === 'loading' && <Loading label="Cargando los umbrales…" />}

      {load.kind === 'unsupported' && (
        <p className="field-hint">
          El backend al que está conectada la app no permite cambiar los
          umbrales del filtro.
        </p>
      )}

      {load.kind === 'error' && (
        <ErrorMessage
          error={load.error}
          onRetry={() => setAttempt((n) => n + 1)}
        />
      )}

      {load.kind === 'ok' && !editing && (
        <>
          <p>{describeThresholds(load.settings)}</p>
          <p className="field-hint">{describeSettingsSource(load.settings)}</p>
          <div className="actions">
            <button
              type="button"
              className="button button-secondary"
              onClick={() => startEditing(load.settings)}
            >
              Cambiar umbrales
            </button>
          </div>
        </>
      )}

      {load.kind === 'ok' && editing && (
        <form onSubmit={submit} noValidate>
          <p className="track-wait">
            <span aria-hidden="true">⚠ </span>
            {SETTINGS_APPLY_NOTE}
          </p>
          <TextField
            label="HDOP máximo"
            inputMode="decimal"
            autoComplete="off"
            value={values.maxHdop}
            onChange={(v) => change('maxHdop', v)}
            error={errors.maxHdop}
            hint={`Entre ${MAX_HDOP_RANGE.min} y ${MAX_HDOP_RANGE.max}. Una lectura con un HDOP más alto se descarta por baja calidad.`}
            disabled={saving}
          />
          <TextField
            label="Velocidad máxima (km/h)"
            inputMode="decimal"
            autoComplete="off"
            value={values.maxSpeedKmh}
            onChange={(v) => change('maxSpeedKmh', v)}
            error={errors.maxSpeedKmh}
            hint={`Entre ${MAX_SPEED_KMH_RANGE.min} y ${MAX_SPEED_KMH_RANGE.max}. Un movimiento más rápido que esto se descarta como salto imposible.`}
            disabled={saving}
          />
          {saveError !== null && <ErrorMessage error={saveError} />}
          <div className="actions">
            <button type="submit" className="button" disabled={saving}>
              {saving ? 'Guardando…' : 'Guardar'}
            </button>
            <button
              type="button"
              className="button button-secondary"
              onClick={() => setEditing(false)}
              disabled={saving}
            >
              Cancelar
            </button>
          </div>
        </form>
      )}

      <p role="status" className="notice">
        {status}
      </p>
    </section>
  );
}
