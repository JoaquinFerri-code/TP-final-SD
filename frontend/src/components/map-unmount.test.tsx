/**
 * Quitar un mapa de Leaflet en medio de un zoom animado no debe dejar un error
 * pendiente ("Cannot read properties of undefined (reading '_leaflet_pos')").
 *
 * jsdom no tiene transformaciones 3D, así que Leaflet nunca anima el zoom. Para
 * reproducir el caso real se simula un navegador con 3D (`WebKitCSSMatrix`) y se
 * le da tamaño a los elementos. Los temporizadores falsos tienen que estar antes de
 * cargar Leaflet, porque guarda su `requestAnimationFrame` al cargarse.
 */
import type * as Leaflet from 'leaflet';
import { act, render, waitFor } from '@testing-library/react';
import { TrackMap } from '@/app/mascotas/[petId]/recorrido/TrackMap';
import { installLeafletUnmountGuard } from '@/lib/leafletGuard';
import { MapFrame } from './MapFrame';

jest.useFakeTimers();

Object.assign(window, {
  WebKitCSSMatrix: class {
    m11 = 1;
  },
});
const size = { clientWidth: 400, clientHeight: 300 };
for (const [prop, value] of Object.entries(size)) {
  Object.defineProperty(HTMLElement.prototype, prop, {
    configurable: true,
    get: () => value,
  });
}

/** Una copia nueva de Leaflet, sin la protección de otras pruebas. */
function freshLeaflet(): typeof Leaflet {
  let L: typeof Leaflet | undefined;
  jest.isolateModules(() => {
    L = jest.requireActual<typeof Leaflet>('leaflet');
  });
  return L as typeof Leaflet;
}

/** Arranca un zoom animado y quita el mapa antes de que termine. */
function removeDuringZoom(L: typeof Leaflet): () => void {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const map = L.map(host).setView([-38.0055, -57.5426], 13);
  map.setZoom(14);
  jest.advanceTimersByTime(20); // el cuadro en el que empieza la animación
  expect(host.querySelector('.leaflet-zoom-anim')).not.toBeNull();
  map.stop();
  map.remove();
  host.remove();
  return () => jest.advanceTimersByTime(300);
}

afterEach(() => {
  jest.clearAllTimers();
});

describe('installLeafletUnmountGuard', () => {
  it('sin la protección, Leaflet tira el error al terminar la animación (el caso original)', () => {
    const finish = removeDuringZoom(freshLeaflet());
    expect(finish).toThrow('_leaflet_pos');
  });

  it('con la protección, quitar el mapa durante el zoom no tira error', () => {
    const L = freshLeaflet();
    installLeafletUnmountGuard(L);
    installLeafletUnmountGuard(L); // dos veces no envuelve dos veces
    const finish = removeDuringZoom(L);
    expect(finish).not.toThrow();
  });

  it('también cubre mapas creados antes de instalarla (como el de DeviceMap)', () => {
    const L = freshLeaflet();
    const host = document.createElement('div');
    document.body.appendChild(host);
    const map = L.map(host).setView([-38.0055, -57.5426], 13);
    installLeafletUnmountGuard(L);
    map.setZoom(14);
    jest.advanceTimersByTime(20);
    map.remove();
    host.remove();
    expect(() => jest.advanceTimersByTime(300)).not.toThrow();
  });
});

describe('TrackMap', () => {
  it('desmontarlo durante un zoom animado no tira error', async () => {
    const L = jest.requireActual<typeof Leaflet>('leaflet');
    const maps: Leaflet.Map[] = [];
    L.Map.addInitHook(function (this: Leaflet.Map) {
      maps.push(this);
    });

    const view = render(
      <TrackMap valid={[]} discarded={[]} showDiscarded={false} />,
    );
    await waitFor(() => expect(maps).toHaveLength(1));
    const host = view.getByRole('region', { name: 'Mapa del recorrido' });

    act(() => {
      maps[0].setZoom(14);
      jest.advanceTimersByTime(20);
    });
    expect(host.querySelector('.leaflet-zoom-anim')).not.toBeNull();

    view.unmount();
    expect(host.querySelector('.leaflet-map-pane')).toBeNull(); // se quitó
    expect(() => jest.advanceTimersByTime(300)).not.toThrow();
  });
});

describe('MapFrame', () => {
  type Callback = (entries: { contentRect: { width: number } }[]) => void;
  let observed: Callback | null = null;

  beforeEach(() => {
    observed = null;
    Object.assign(window, {
      ResizeObserver: class {
        constructor(cb: Callback) {
          observed = cb;
        }
        observe() {}
        disconnect() {}
      },
    });
  });

  afterEach(() => {
    delete (window as { ResizeObserver?: unknown }).ResizeObserver;
  });

  function setup(withMap: boolean) {
    const resize = jest.fn();
    window.addEventListener('resize', resize);
    const view = render(
      <MapFrame>{withMap && <div className="leaflet-map-pane" />}</MapFrame>,
    );
    const widen = (width: number) =>
      act(() => observed?.([{ contentRect: { width } }]));
    return { resize, view, widen };
  }

  it('avisa el cambio de ancho con un resize de la ventana', () => {
    const { resize, widen } = setup(true);
    widen(500);
    act(() => jest.advanceTimersByTime(20));
    expect(resize).toHaveBeenCalledTimes(1);
  });

  it('no avisa si se desmonta antes del aviso, ni después de desmontarse', () => {
    const { resize, view, widen } = setup(true);
    widen(500);
    view.unmount();
    widen(600); // una medición que llega tarde
    jest.advanceTimersByTime(20);
    expect(resize).not.toHaveBeenCalled();
  });

  it('no avisa si adentro no hay un mapa', () => {
    const { resize, widen } = setup(false);
    widen(500);
    act(() => jest.advanceTimersByTime(20));
    expect(resize).not.toHaveBeenCalled();
  });
});
