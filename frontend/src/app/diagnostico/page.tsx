'use client';

/**
 * Diagnóstico: muestra contra qué backend trabaja el frontend y prueba el cliente
 * de la API. Sirve también en las pruebas cruzadas con otros grupos.
 */
import { useState } from 'react';
import { ErrorMessage } from '@/components/ErrorMessage';
import { Loading } from '@/components/Loading';
import { PageBand } from '@/components/PageBand';
import { api } from '@/lib/api';
import { getConfig } from '@/lib/config';

type Capabilities = { apiVersion: string; variants: string[] };

type State =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'ok'; result: unknown }
  | { kind: 'error'; error: unknown; retry: () => void };

export default function DiagnosticoPage() {
  const config = getConfig();
  const [state, setState] = useState<State>({ kind: 'idle' });

  async function run(call: () => Promise<unknown>) {
    setState({ kind: 'loading' });
    try {
      setState({ kind: 'ok', result: await call() });
    } catch (error) {
      setState({ kind: 'error', error, retry: () => run(call) });
    }
  }

  const capabilities = () =>
    run(() => api.get<Capabilities>('/capabilities', { auth: false }));
  // Ruta que no existe en ningún backend: tiene que volver un 404 en formato RFC 9457.
  const testError = () =>
    run(() => api.get('/ruta-de-prueba-inexistente', { auth: false }));

  return (
    <section className="screen">
      <PageBand title="Diagnóstico" icon="pulse" />
      <div className="card">
        <dl className="facts">
          <dt>Backend</dt>
          <dd>
            <code>{config.apiUrl}</code>
          </dd>
          <dt>Datos de prueba</dt>
          <dd>{config.useMocks ? 'Sí (sin backend)' : 'No'}</dd>
        </dl>

        <div className="actions">
          <button type="button" className="button" onClick={capabilities}>
            Consultar capacidades
          </button>
          <button
            type="button"
            className="button button-secondary"
            onClick={testError}
          >
            Probar un error
          </button>
        </div>

        {state.kind === 'loading' && <Loading />}
        {state.kind === 'error' && (
          <ErrorMessage error={state.error} onRetry={state.retry} />
        )}
        {state.kind === 'ok' && (
          <pre className="result">{JSON.stringify(state.result, null, 2)}</pre>
        )}
      </div>
    </section>
  );
}
