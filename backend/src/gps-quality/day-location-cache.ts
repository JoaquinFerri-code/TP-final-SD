import { Injectable } from '@nestjs/common';
import { HistoryPoint, OvenbirdGateway } from '../ovenbird/ovenbird.gateway';

/**
 * En cada actualización se vuelven a pedir los últimos 5 min ya pedidos, por si
 * algún punto llegó a Ovenbird con un poco de demora. Con un reporte cada 5 a 15 s
 * son 20 a 60 puntos: entra en un solo pedido (`limit` 200).
 */
export const SYNC_OVERLAP_MS = 5 * 60 * 1000;
/** No se vuelve a pedir el historial de un collar antes de este tiempo. */
export const MIN_SYNC_INTERVAL_MS = 15 * 1000;
/** Máximo de collares en memoria; se descarta el usado hace más tiempo. */
export const MAX_CACHED_DEVICES = 50;
/**
 * Un collar que no se consulta en este tiempo se descarta (por ejemplo, se cerró el
 * mapa o se desvinculó). La pantalla refresca cada 30 s, así que mientras esté
 * abierta nunca llega a vencer.
 */
export const IDLE_TTL_MS = 15 * 60 * 1000;

interface Entry {
  /** Primer instante guardado (inicio del día menos el contexto). */
  from: number;
  /** Última consulta (el `now` que la pidió). */
  lastUsedAt: number;
  /** Puntos de `location` en `[from, syncedUntil]`, ordenados por `ts` y sin repetidos. */
  points: HistoryPoint[];
  /** Hasta dónde se pidió el historial (`null`: todavía nada). */
  syncedUntil: number | null;
  /** Actualización en curso, para que dos pedidos simultáneos no la repitan. */
  pending: Promise<void> | null;
}

/**
 * Historial crudo del DP `location` del día en curso, por collar, para
 * `filteredCount` de `/gps-quality`.
 *
 * Sin esto, cada consulta pediría a Ovenbird todo el día (con un reporte cada 15 s,
 * hasta ~5760 puntos y ~29 pedidos de 200, porque el historial no tiene cursor), y el
 * frontend la repite cada 30 s. Con el caché, la primera consulta del día trae todo
 * y las siguientes piden solo lo nuevo (más los últimos 5 min): un pedido, y como
 * mucho uno cada 15 s por collar aunque haya varias pantallas abiertas.
 *
 * Se guardan los puntos **crudos**, no la clasificación: así un cambio de umbrales
 * se aplica enseguida sin volver a pedir nada.
 *
 * **No crece sin límite:** guarda solo el día en curso (nada anterior a `from`), y
 * en cada consulta descarta las entradas de días anteriores y las de collares que
 * no se consultan hace más de 15 min; además, como mucho 50 collares.
 */
@Injectable()
export class DayLocationCache {
  private readonly entries = new Map<string, Entry>();

  constructor(private readonly ovenbird: OvenbirdGateway) {}

  /** Collares guardados en este momento. */
  get size(): number {
    return this.entries.size;
  }

  /**
   * Puntos de `location` del collar entre `from` y `now`. Si `from` cambió (empezó
   * otro día), se descarta lo guardado y se empieza de cero.
   * Si Ovenbird falla, el error sale traducido y lo guardado queda como estaba.
   */
  async pointsSince(
    deviceId: string,
    from: Date,
    now: number,
  ): Promise<HistoryPoint[]> {
    this.evictStale(from.getTime(), now);
    const entry = this.entryFor(deviceId, from.getTime(), now);
    if (entry.pending) {
      await entry.pending;
    } else if (
      entry.syncedUntil === null ||
      now - entry.syncedUntil >= MIN_SYNC_INTERVAL_MS
    ) {
      entry.pending = this.sync(deviceId, entry, now).finally(() => {
        entry.pending = null;
      });
      await entry.pending;
    }
    return entry.points;
  }

  /** Descarta las entradas de otro día y las que no se consultan hace más de 15 min. */
  private evictStale(from: number, now: number): void {
    for (const [deviceId, entry] of this.entries) {
      if (entry.from !== from || now - entry.lastUsedAt > IDLE_TTL_MS) {
        this.entries.delete(deviceId);
      }
    }
  }

  /** Busca (o crea) la entrada y la deja como la usada más recientemente. */
  private entryFor(deviceId: string, from: number, now: number): Entry {
    const current = this.entries.get(deviceId);
    this.entries.delete(deviceId);
    const entry: Entry =
      current && current.from === from
        ? current
        : {
            from,
            lastUsedAt: now,
            points: [],
            syncedUntil: null,
            pending: null,
          };
    entry.lastUsedAt = now;
    this.entries.set(deviceId, entry);
    if (this.entries.size > MAX_CACHED_DEVICES) {
      // Un `Map` recorre en orden de inserción: la primera es la menos usada.
      this.entries.delete(this.entries.keys().next().value as string);
    }
    return entry;
  }

  /** Pide lo que falta (desde `syncedUntil − 5 min`) y lo une con lo guardado. */
  private async sync(deviceId: string, entry: Entry, now: number) {
    const start =
      entry.syncedUntil === null
        ? entry.from
        : Math.max(entry.from, entry.syncedUntil - SYNC_OVERLAP_MS);
    if (now <= start) return;

    const fresh = await this.ovenbird.getLocationHistory(
      deviceId,
      new Date(start),
      new Date(now),
    );

    const byTs = new Map<number, HistoryPoint>();
    for (const point of entry.points) {
      if (point.ts.getTime() < start) byTs.set(point.ts.getTime(), point);
    }
    for (const point of fresh) {
      const ts = point.ts.getTime();
      // Descarta `ts` inválidos (NaN) y cualquier punto fuera de lo pedido.
      if (ts >= entry.from && ts <= now) byTs.set(ts, point);
    }
    entry.points = [...byTs.values()].sort(
      (a, b) => a.ts.getTime() - b.ts.getTime(),
    );
    entry.syncedUntil = now;
  }
}
