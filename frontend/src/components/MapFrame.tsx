'use client';

/**
 * Marco de un mapa de Leaflet (borde, sombra y esquinas redondeadas).
 *
 * Leaflet mide su contenedor al crearse y solo vuelve a medirlo con el `resize` de
 * la ventana. Si el marco cambia de ancho por otra causa (aparece la barra de
 * desplazamiento, la grilla pasa de una a dos columnas), el mapa quedaría con
 * huecos grises. Para no tocar los mapas por dentro (`DeviceMap` no expone su
 * instancia), el marco avisa con un `resize` de la ventana y cada mapa hace su
 * propio `invalidateSize()`. El aviso no se manda si el marco ya se está
 * desmontando o si adentro ya no hay un mapa.
 *
 * El marco también instala `installLeafletUnmountGuard`, que cubre al mapa de
 * `DeviceMap` si se desmonta en medio de un zoom animado.
 */
import { useEffect, useRef } from 'react';
import { installLeafletUnmountGuard, leafletFrom } from '@/lib/leafletGuard';

/** Hay un mapa vivo adentro: Leaflet quita su `.leaflet-map-pane` en `remove()`. */
function hasLiveMap(node: HTMLElement): boolean {
  return node.isConnected && node.querySelector('.leaflet-map-pane') !== null;
}

export function MapFrame({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  const frame = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void import('leaflet').then((mod) =>
      installLeafletUnmountGuard(leafletFrom(mod)),
    );
  }, []);

  useEffect(() => {
    const node = frame.current;
    if (!node || typeof ResizeObserver === 'undefined') return;
    let active = true;
    let width = node.getBoundingClientRect().width;
    let pending = 0;
    const observer = new ResizeObserver(([entry]) => {
      if (!active) return;
      const next = entry.contentRect.width;
      if (Math.abs(next - width) < 1) return;
      width = next;
      if (!hasLiveMap(node)) return;
      cancelAnimationFrame(pending);
      pending = requestAnimationFrame(() => {
        pending = 0;
        if (active && hasLiveMap(node)) {
          window.dispatchEvent(new Event('resize'));
        }
      });
    });
    observer.observe(node);
    return () => {
      active = false;
      observer.disconnect();
      cancelAnimationFrame(pending);
    };
  }, []);

  return (
    <div
      ref={frame}
      className={className ? `map-frame ${className}` : 'map-frame'}
    >
      {children}
    </div>
  );
}
