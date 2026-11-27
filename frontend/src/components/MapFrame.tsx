'use client';

/**
 * Marco de un mapa de Leaflet (borde, sombra y esquinas redondeadas).
 *
 * Leaflet mide su contenedor al crearse y solo vuelve a medirlo con el `resize` de
 * la ventana. Si el marco cambia de ancho por otra causa (aparece la barra de
 * desplazamiento, la grilla pasa de una a dos columnas), el mapa quedaría con
 * huecos grises. Para no tocar los mapas por dentro (`DeviceMap` no expone su
 * instancia), el marco avisa con un `resize` de la ventana y cada mapa hace su
 * propio `invalidateSize()`.
 */
import { useEffect, useRef } from 'react';

export function MapFrame({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  const frame = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const node = frame.current;
    if (!node || typeof ResizeObserver === 'undefined') return;
    let width = node.getBoundingClientRect().width;
    let pending = 0;
    const observer = new ResizeObserver(([entry]) => {
      const next = entry.contentRect.width;
      if (Math.abs(next - width) < 1) return;
      width = next;
      cancelAnimationFrame(pending);
      pending = requestAnimationFrame(() =>
        window.dispatchEvent(new Event('resize')),
      );
    });
    observer.observe(node);
    return () => {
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
