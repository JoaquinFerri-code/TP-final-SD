import { Injectable, Logger } from '@nestjs/common';
import type { Device, DeviceStatus } from '@ovenbird/node';
import { OvenbirdService } from '@ovenbird/node/nest';
import {
  describeOvenbirdError,
  translateOvenbirdError,
} from './ovenbird.errors';

/** Dispositivo tal como lo devuelve `devices.list` (fechas como `Date`). */
export type OvenbirdDevice = Device;
/** Estado de `devices.status`: `online`, `lastSeenAt` y `dps: { [dp]: { value, ts } }`. */
export type OvenbirdDeviceStatus = DeviceStatus;

/** Un punto del historial de un DP. `value` llega sin validar (ver `docs/` y Plan §2.2). */
export interface HistoryPoint {
  ts: Date;
  value: unknown;
}

export interface PairingCodeResult {
  code: string;
  expiresAt: Date;
}

export interface EmbedTokenResult {
  token: string;
  expiresAt: Date;
}

/** Máximo de `limit` que acepta Ovenbird en `devices.list` y `devices.history` (verificado: 1..200). */
export const OVENBIRD_MAX_LIMIT = 200;
/** El historial se pide de a un día por solicitud (Plan §2.3). */
export const HISTORY_CHUNK_MS = 24 * 60 * 60 * 1000;

/**
 * Adaptador de Ovenbird: el **único** lugar del backend que usa `@ovenbird/node`.
 * Todo error del SDK sale traducido a `AppProblem` (ver `translateOvenbirdError`).
 */
@Injectable()
export class OvenbirdGateway {
  private readonly logger = new Logger(OvenbirdGateway.name);

  constructor(private readonly ob: OvenbirdService) {}

  /** Todos los dispositivos del proyecto, recorriendo `nextCursor` hasta el final. */
  async listAllDevices(): Promise<OvenbirdDevice[]> {
    const devices: OvenbirdDevice[] = [];
    const seenCursors = new Set<string>();
    let cursor: string | undefined;

    do {
      const page = await this.call('devices.list', () =>
        this.ob.devices.list({ limit: OVENBIRD_MAX_LIMIT, cursor }),
      );
      devices.push(...page.items);
      cursor = page.nextCursor || undefined;
      if (cursor && seenCursors.has(cursor)) {
        this.logger.warn('devices.list devolvió un cursor repetido; se corta');
        break;
      }
      if (cursor) seenCursors.add(cursor);
    } while (cursor);

    return devices;
  }

  /** Un dispositivo (con `createdAt` y `metadata`). No existe → `404 DEVICE_NOT_FOUND`. */
  getDevice(deviceId: string): Promise<OvenbirdDevice> {
    return this.call('devices.get', () => this.ob.devices.get(deviceId));
  }

  getStatus(deviceId: string): Promise<OvenbirdDeviceStatus> {
    return this.call('devices.status', () => this.ob.devices.status(deviceId));
  }

  /**
   * Historial completo del DP `location` entre `from` y `to`, ordenado por `ts`.
   * Sin `everyS` (no saltea puntos). Pide de a un día y de a un pedido por vez; si un
   * pedido vuelve lleno (`limit` puntos), sigue desde el `ts` del último (Plan §2.3).
   */
  async getLocationHistory(
    deviceId: string,
    from: Date,
    to: Date,
  ): Promise<HistoryPoint[]> {
    const byTs = new Map<number, HistoryPoint>();
    const end = to.getTime();
    for (let start = from.getTime(); start < end; start += HISTORY_CHUNK_MS) {
      await this.collectHistory(
        deviceId,
        start,
        Math.min(start + HISTORY_CHUNK_MS, end),
        byTs,
      );
    }
    return [...byTs.values()].sort((a, b) => a.ts.getTime() - b.ts.getTime());
  }

  createPairingCode(label?: string): Promise<PairingCodeResult> {
    return this.call('pairing.createCode', () =>
      this.ob.pairing.createCode(label === undefined ? {} : { label }),
    );
  }

  createEmbedToken(
    deviceIds: string[],
    ttlS?: number,
  ): Promise<EmbedTokenResult> {
    return this.call('embed.createToken', () =>
      this.ob.embed.createToken(
        ttlS === undefined ? { deviceIds } : { deviceIds, ttlS },
      ),
    );
  }

  /**
   * Pide `[start, end]` y guarda los puntos en `out`, por `ts` (así no se repiten).
   *
   * Cuando corta en `limit`, Ovenbird devuelve los puntos **más viejos** del rango,
   * en orden, y `from` es inclusivo (verificado el 27/11, Plan §2.3). Por eso, si un
   * pedido vuelve lleno, el siguiente empieza en el `ts` del último punto recibido:
   * ese punto vuelve a llegar y se descarta por `ts`. El inicio avanza siempre, así
   * que no puede quedar en un bucle:
   * - Si los `limit` puntos tienen todos el mismo `ts`, se sigue 1 ms después (no se
   *   pierde nada: los puntos con el mismo `ts` igual se guardan como uno solo).
   * - Si Ovenbird devolviera solo puntos anteriores al inicio pedido, se corta.
   */
  private async collectHistory(
    deviceId: string,
    start: number,
    end: number,
    out: Map<number, HistoryPoint>,
  ): Promise<void> {
    let cursor = start;
    while (cursor <= end) {
      const from = cursor;
      const points = await this.call('devices.history', () =>
        this.ob.devices.history(deviceId, {
          dp: 'location',
          from: new Date(from),
          to: new Date(end),
          limit: OVENBIRD_MAX_LIMIT,
        }),
      );
      let last = -Infinity;
      for (const point of points) {
        const ts = point.ts.getTime();
        out.set(ts, { ts: point.ts, value: point.value });
        if (ts > last) last = ts;
      }

      if (points.length < OVENBIRD_MAX_LIMIT) return;
      if (last > cursor) {
        cursor = last;
      } else if (last === cursor) {
        this.logger.warn(
          `devices.history: ${points.length} puntos con el mismo ts; se sigue 1 ms después`,
        );
        cursor += 1;
      } else {
        this.logger.warn(
          'devices.history devolvió puntos anteriores al from pedido; se corta',
        );
        return;
      }
    }
  }

  private async call<T>(operation: string, fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (error) {
      this.logger.warn(
        `Ovenbird ${operation} falló: ${describeOvenbirdError(error)}`,
      );
      throw translateOvenbirdError(error);
    }
  }
}
