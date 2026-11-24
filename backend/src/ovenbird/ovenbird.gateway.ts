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
/** Debajo de este rango no se sigue partiendo aunque la parte venga llena. */
export const HISTORY_MIN_SPLIT_MS = 1000;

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
   * Sin `everyS` (no saltea puntos). Pide de a un día; si una parte vuelve llena
   * (`limit` puntos), la parte en dos y vuelve a pedir cada mitad (Plan §2.3).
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

  /** Pide `[start, end]` y guarda los puntos en `out` (por `ts`, así los bordes no se duplican). */
  private async collectHistory(
    deviceId: string,
    start: number,
    end: number,
    out: Map<number, HistoryPoint>,
  ): Promise<void> {
    const points = await this.call('devices.history', () =>
      this.ob.devices.history(deviceId, {
        dp: 'location',
        from: new Date(start),
        to: new Date(end),
        limit: OVENBIRD_MAX_LIMIT,
      }),
    );

    if (points.length >= OVENBIRD_MAX_LIMIT) {
      if (end - start > HISTORY_MIN_SPLIT_MS) {
        const mid = start + Math.floor((end - start) / 2);
        await this.collectHistory(deviceId, start, mid, out);
        await this.collectHistory(deviceId, mid, end, out);
        return;
      }
      this.logger.warn(
        `devices.history: ${points.length} puntos en ${end - start} ms; puede faltar alguno`,
      );
    }

    for (const point of points) {
      out.set(point.ts.getTime(), { ts: point.ts, value: point.value });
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
