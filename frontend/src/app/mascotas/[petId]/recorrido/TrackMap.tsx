'use client';

/**
 * Mapa propio del recorrido (F6), con `leaflet` directo: `DeviceMap` de
 * `@ovenbird/react` solo dibuja el historial crudo de Ovenbird y no acepta puntos
 * propios (ver la decisión de F5). Acá se dibujan **solo datos de nuestro backend**
 * (`/gps-track`): la línea con los puntos válidos y, si se pide, los descartados en
 * gris con su motivo (tooltip).
 *
 * Leaflet se carga con `import()` dentro del efecto, como hace el SDK, porque usa
 * `window` y no puede correr en el servidor. El mapa se crea una sola vez; al cambiar
 * los puntos se redibuja la capa, sin rearmar el mapa.
 */
import 'leaflet/dist/leaflet.css';
import type * as Leaflet from 'leaflet';
import { useEffect, useRef, useState } from 'react';
import { describeDiscarded, formatDateTime } from '@/lib/gpsQuality';
import { installLeafletUnmountGuard, leafletFrom } from '@/lib/leafletGuard';
import type { GpsTrackPoint } from '@/lib/types';

/** Vista inicial (la misma del SDK), hasta que hay puntos para encuadrar. */
const INITIAL_VIEW: [number, number] = [-38.0055, -57.5426];

/** Colores fijos: Leaflet los pone como atributos SVG/canvas, que no leen variables CSS. */
const COLORS = {
  line: '#2563eb',
  start: '#1f7a46',
  end: '#2563eb',
  discarded: '#6b7280',
};

export type TrackMapProps = {
  valid: GpsTrackPoint[];
  discarded: GpsTrackPoint[];
  showDiscarded: boolean;
  height?: number;
};

type Loaded = {
  L: typeof Leaflet;
  map: Leaflet.Map;
  layer: Leaflet.LayerGroup;
};

function latLng(p: GpsTrackPoint): [number, number] {
  return [p.lat, p.lon];
}

export function TrackMap({
  valid,
  discarded,
  showDiscarded,
  height = 380,
}: TrackMapProps) {
  const host = useRef<HTMLDivElement>(null);
  const loaded = useRef<Loaded | null>(null);
  const [ready, setReady] = useState(false);

  // Crear el mapa (una vez).
  useEffect(() => {
    let cancelled = false;
    let map: Leaflet.Map | null = null;
    void import('leaflet').then((mod) => {
      const L = leafletFrom(mod);
      installLeafletUnmountGuard(L);
      if (cancelled || !host.current) return;
      // Canvas: miles de puntos (7 días) se dibujan mucho más rápido que con SVG.
      map = L.map(host.current, { preferCanvas: true }).setView(
        INITIAL_VIEW,
        13,
      );
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution:
          '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      }).addTo(map);
      loaded.current = { L, map, layer: L.layerGroup().addTo(map) };
      setReady(true);
    });
    return () => {
      cancelled = true;
      loaded.current = null;
      if (!map) return;
      // Detener desplazamientos en curso y quitar el mapa. El zoom animado que quede
      // pendiente lo neutraliza `installLeafletUnmountGuard` dentro de `remove()`.
      map.stop();
      map.remove();
      map = null;
    };
  }, []);

  // Dibujar los puntos y encuadrarlos.
  useEffect(() => {
    const current = loaded.current;
    if (!ready || !current) return;
    const { L, map, layer } = current;
    layer.clearLayers();

    if (showDiscarded) {
      for (const p of discarded) {
        L.circleMarker(latLng(p), {
          radius: 5,
          color: COLORS.discarded,
          fillColor: COLORS.discarded,
          fillOpacity: 0.5,
          weight: 1,
        })
          .bindTooltip(describeDiscarded(p))
          .addTo(layer);
      }
    }
    if (valid.length > 0) {
      L.polyline(valid.map(latLng), {
        color: COLORS.line,
        weight: 4,
        opacity: 0.85,
      }).addTo(layer);
      const first = valid[0];
      const last = valid[valid.length - 1];
      L.circleMarker(latLng(first), {
        radius: 7,
        color: COLORS.start,
        fillColor: COLORS.start,
        fillOpacity: 1,
      })
        .bindTooltip(`Inicio · ${formatDateTime(first.ts)}`)
        .addTo(layer);
      if (valid.length > 1) {
        L.circleMarker(latLng(last), {
          radius: 7,
          color: COLORS.end,
          fillColor: '#ffffff',
          fillOpacity: 1,
          weight: 3,
        })
          .bindTooltip(`Fin · ${formatDateTime(last.ts)}`)
          .addTo(layer);
      }
    }

    const shown = [...valid, ...(showDiscarded ? discarded : [])].map(latLng);
    if (shown.length === 1) map.setView(shown[0], 16);
    else if (shown.length > 1)
      map.fitBounds(L.latLngBounds(shown), { padding: [24, 24], maxZoom: 17 });
  }, [ready, valid, discarded, showDiscarded]);

  return (
    <div
      ref={host}
      className="track-map"
      style={{ height }}
      role="region"
      aria-label="Mapa del recorrido"
    />
  );
}
