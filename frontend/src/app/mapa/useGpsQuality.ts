'use client';

/**
 * `GET /pets/{petId}/gps-quality` cada 30 s (F6, docs/API_Calidad_GPS.md §10), y
 * antes si cambia `changeKey` (la hora de la última `location` de `useDeviceStatus`),
 * pero no más de una vez cada 15 s. Nunca hay dos pedidos en curso a la vez.
 *
 * Si un refresco falla, se conservan los datos anteriores junto con el error, y se
 * vuelve a intentar en el próximo refresco.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  getGpsQuality,
  GPS_QUALITY_MIN_GAP_MS,
  GPS_QUALITY_REFRESH_MS,
} from '@/lib/gpsQuality';
import type { GpsQuality } from '@/lib/types';

export type GpsQualityState = {
  data: GpsQuality | null;
  /** Error del último pedido, o `null` si salió bien. */
  error: unknown;
  /** Todavía no terminó el primer pedido. */
  loading: boolean;
};

function isAbort(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

export function useGpsQuality(
  petId: string,
  changeKey: string | null,
): GpsQualityState {
  const [state, setState] = useState<GpsQualityState>({
    data: null,
    error: null,
    loading: true,
  });
  const inFlight = useRef<AbortController | null>(null);
  const lastStart = useRef(0);

  const load = useCallback(() => {
    if (inFlight.current) return;
    const controller = new AbortController();
    inFlight.current = controller;
    lastStart.current = Date.now();
    getGpsQuality(petId, controller.signal)
      .then((data) => setState({ data, error: null, loading: false }))
      .catch((error) => {
        if (!isAbort(error))
          setState((s) => ({ data: s.data, error, loading: false }));
      })
      .finally(() => {
        if (inFlight.current === controller) inFlight.current = null;
      });
  }, [petId]);

  useEffect(() => {
    load();
    const id = setInterval(load, GPS_QUALITY_REFRESH_MS);
    return () => {
      clearInterval(id);
      inFlight.current?.abort();
      inFlight.current = null;
    };
  }, [load]);

  // Llegó una posición nueva: no esperar al próximo refresco (si el último fue hace rato).
  useEffect(() => {
    if (
      changeKey !== null &&
      Date.now() - lastStart.current >= GPS_QUALITY_MIN_GAP_MS
    )
      load();
  }, [changeKey, load]);

  return state;
}
