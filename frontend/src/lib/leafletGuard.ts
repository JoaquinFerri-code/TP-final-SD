/**
 * Protección para quitar un mapa de Leaflet en medio de una animación de zoom.
 *
 * Leaflet 1.9 termina cada zoom animado con un `setTimeout` de 250 ms
 * (`_onZoomTransitionEnd`) que ni `map.stop()` ni `map.remove()` cancelan. Si llega
 * con el mapa ya quitado (por ejemplo, al pasar de Mapa o Recorrido a Collar justo
 * después de un zoom), intenta mover un panel que ya no existe y tira
 * "Cannot read properties of undefined (reading '_leaflet_pos')".
 *
 * La protección da por terminada la animación antes de quitar el mapa, así ese
 * aviso tardío no hace nada. Se agrega al prototipo de `L.Map` (con `include`, la
 * forma de Leaflet de extender sus clases), así vale también para el mapa de
 * `DeviceMap`, que usa el mismo paquete `leaflet` y no expone su instancia, aunque
 * ya esté creado. `_animatingZoom` es interno de Leaflet (fijado en 1.9.4 en
 * `package.json`); si cambiara de nombre, la protección no haría nada, pero no
 * rompería nada.
 */
import type * as Leaflet from 'leaflet';

type ZoomState = { _animatingZoom?: boolean };

const guarded = new WeakSet<object>();

export function installLeafletUnmountGuard(L: typeof Leaflet): void {
  const proto = L.Map.prototype;
  if (guarded.has(proto)) return;
  guarded.add(proto);
  const remove = proto.remove;
  L.Map.include({
    remove(this: Leaflet.Map) {
      (this as unknown as ZoomState)._animatingZoom = false;
      return remove.call(this);
    },
  });
}

/** El módulo de `import('leaflet')` puede venir con o sin `default`. */
export function leafletFrom(mod: unknown): typeof Leaflet {
  return ((mod as { default?: typeof Leaflet }).default ??
    mod) as typeof Leaflet;
}
