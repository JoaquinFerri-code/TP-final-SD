import { Logger } from '@nestjs/common';
import { OvenbirdNotFoundError } from '@ovenbird/node';
import type { OvenbirdService } from '@ovenbird/node/nest';
import { fakeDevice, fakeLocationPoint } from '../../test/ovenbird.mock';
import { AppProblem } from '../common/errors/app-problem';
import {
  HISTORY_CHUNK_MS,
  HistoryPoint,
  OVENBIRD_MAX_LIMIT,
  OvenbirdGateway,
} from './ovenbird.gateway';

/** SDK falso: solo los métodos que usa el gateway. */
function createSdk() {
  const sdk = {
    devices: {
      list: jest.fn(),
      get: jest.fn(),
      status: jest.fn(),
      history: jest.fn(),
    },
    pairing: { createCode: jest.fn() },
    embed: { createToken: jest.fn() },
  };
  const gateway = new OvenbirdGateway(sdk as unknown as OvenbirdService);
  return { sdk, gateway };
}

describe('OvenbirdGateway', () => {
  beforeAll(() => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterAll(() => jest.restoreAllMocks());

  describe('listAllDevices', () => {
    it('recorre nextCursor hasta el final con limit 200', async () => {
      const { sdk, gateway } = createSdk();
      sdk.devices.list
        .mockResolvedValueOnce({
          items: [fakeDevice({ deviceId: 'a' }), fakeDevice({ deviceId: 'b' })],
          nextCursor: 'c1',
        })
        .mockResolvedValueOnce({
          items: [fakeDevice({ deviceId: 'c' })],
          nextCursor: 'c2',
        })
        .mockResolvedValueOnce({ items: [fakeDevice({ deviceId: 'd' })] });

      const devices = await gateway.listAllDevices();

      expect(devices.map((d) => d.deviceId)).toEqual(['a', 'b', 'c', 'd']);
      expect(sdk.devices.list.mock.calls).toEqual([
        [{ limit: OVENBIRD_MAX_LIMIT, cursor: undefined }],
        [{ limit: OVENBIRD_MAX_LIMIT, cursor: 'c1' }],
        [{ limit: OVENBIRD_MAX_LIMIT, cursor: 'c2' }],
      ]);
    });

    it('una sola página vacía → lista vacía', async () => {
      const { sdk, gateway } = createSdk();
      sdk.devices.list.mockResolvedValueOnce({ items: [] });

      await expect(gateway.listAllDevices()).resolves.toEqual([]);
      expect(sdk.devices.list).toHaveBeenCalledTimes(1);
    });

    it('corta si Ovenbird repite un cursor (no queda en un bucle infinito)', async () => {
      const { sdk, gateway } = createSdk();
      sdk.devices.list.mockResolvedValue({
        items: [fakeDevice()],
        nextCursor: 'siempre-igual',
      });

      const devices = await gateway.listAllDevices();

      expect(sdk.devices.list).toHaveBeenCalledTimes(2);
      expect(devices).toHaveLength(2);
    });

    it('un error en una página sale traducido', async () => {
      const { sdk, gateway } = createSdk();
      sdk.devices.list
        .mockResolvedValueOnce({ items: [fakeDevice()], nextCursor: 'c1' })
        .mockRejectedValueOnce(new Error('fetch failed'));

      await expect(gateway.listAllDevices()).rejects.toMatchObject({
        code: 'OVENBIRD_UNAVAILABLE',
      });
    });
  });

  describe('getDevice / getStatus / createPairingCode / createEmbedToken', () => {
    it('getDevice devuelve el dispositivo de devices.get y traduce NotFound', async () => {
      const { sdk, gateway } = createSdk();
      const device = fakeDevice({ deviceId: 'dev-1' });
      sdk.devices.get.mockResolvedValueOnce(device);
      sdk.devices.get.mockRejectedValueOnce(
        new OvenbirdNotFoundError(
          404,
          'not_found',
          'Dispositivo no encontrado',
        ),
      );

      await expect(gateway.getDevice('dev-1')).resolves.toBe(device);
      await expect(gateway.getDevice('x')).rejects.toMatchObject({
        code: 'DEVICE_NOT_FOUND',
      });
      expect(sdk.devices.get.mock.calls).toEqual([['dev-1'], ['x']]);
    });

    it('traduce NotFound a 404 DEVICE_NOT_FOUND', async () => {
      const { sdk, gateway } = createSdk();
      sdk.devices.status.mockRejectedValue(
        new OvenbirdNotFoundError(
          404,
          'not_found',
          'Dispositivo no encontrado',
        ),
      );

      const error = await gateway.getStatus('x').catch((e: unknown) => e);

      expect(error).toBeInstanceOf(AppProblem);
      expect((error as AppProblem).toProblem()).toMatchObject({
        status: 404,
        code: 'DEVICE_NOT_FOUND',
      });
    });

    it('pasa label y ttlS solo si vienen', async () => {
      const { sdk, gateway } = createSdk();
      sdk.pairing.createCode.mockResolvedValue({
        code: '1',
        expiresAt: new Date(),
      });
      sdk.embed.createToken.mockResolvedValue({
        token: 't',
        expiresAt: new Date(),
      });

      await gateway.createPairingCode();
      await gateway.createPairingCode('Collar');
      await gateway.createEmbedToken(['d1']);
      await gateway.createEmbedToken(['d1', 'd2'], 600);

      expect(sdk.pairing.createCode.mock.calls).toEqual([
        [{}],
        [{ label: 'Collar' }],
      ]);
      expect(sdk.embed.createToken.mock.calls).toEqual([
        [{ deviceIds: ['d1'] }],
        [{ deviceIds: ['d1', 'd2'], ttlS: 600 }],
      ]);
    });
  });

  describe('getLocationHistory', () => {
    const from = new Date('2026-11-20T00:00:00.000Z');

    /**
     * Historial falso con el comportamiento verificado de Ovenbird: los puntos de `all`
     * dentro de `[from, to]` (las dos puntas incluidas), los más viejos primero,
     * cortados en `limit`. Con `maxCalls`, falla en vez de quedar en un bucle.
     */
    function serveHistory(
      sdk: ReturnType<typeof createSdk>['sdk'],
      all: HistoryPoint[],
      { maxCalls = Infinity }: { maxCalls?: number } = {},
    ) {
      const sorted = [...all].sort((a, b) => a.ts.getTime() - b.ts.getTime());
      sdk.devices.history.mockImplementation(
        async (
          _id: string,
          q: { dp: string; from: Date; to: Date; limit: number },
        ) => {
          if (sdk.devices.history.mock.calls.length > maxCalls) {
            throw new Error('demasiados pedidos: ¿bucle?');
          }
          return sorted
            .filter((p) => p.ts >= q.from && p.ts <= q.to)
            .slice(0, q.limit);
        },
      );
    }

    it('pide de a un día, solo el DP location, sin everyS', async () => {
      const { sdk, gateway } = createSdk();
      serveHistory(sdk, []);
      const to = new Date(from.getTime() + 2.5 * HISTORY_CHUNK_MS);

      await gateway.getLocationHistory('dev', from, to);

      const ranges = sdk.devices.history.mock.calls.map(([, q]) => q);
      expect(ranges).toHaveLength(3);
      expect(ranges[0].from).toEqual(from);
      expect(ranges[2].to).toEqual(to);
      for (const q of ranges) {
        expect(q).toMatchObject({ dp: 'location', limit: OVENBIRD_MAX_LIMIT });
        expect(q).not.toHaveProperty('everyS');
        expect(q.to.getTime() - q.from.getTime()).toBeLessThanOrEqual(
          HISTORY_CHUNK_MS,
        );
      }
    });

    /** Inicio (`from`) de cada pedido de historial, en ms desde `from`. */
    const requestedStarts = (sdk: ReturnType<typeof createSdk>['sdk']) =>
      sdk.devices.history.mock.calls.map(
        ([, q]) => q.from.getTime() - from.getTime(),
      );

    it('si un pedido vuelve lleno, sigue desde el ts del último punto (que se repite y se descarta)', async () => {
      const { sdk, gateway } = createSdk();
      // 450 puntos en un solo día, uno por minuto: no entran en un pedido de 200.
      const all = Array.from({ length: 450 }, (_, i) =>
        fakeLocationPoint(new Date(from.getTime() + i * 60_000)),
      );
      serveHistory(sdk, all);
      const to = new Date(from.getTime() + HISTORY_CHUNK_MS);

      const points = await gateway.getLocationHistory('dev', from, to);

      expect(points).toHaveLength(450);
      expect(points.map((p) => p.ts)).toEqual(all.map((p) => p.ts));
      // 0..199, 199..398 y 398..449: cada pedido arranca en el último del anterior.
      expect(requestedStarts(sdk)).toEqual([0, 199 * 60_000, 398 * 60_000]);
      for (const [, q] of sdk.devices.history.mock.calls) {
        expect(q.to).toEqual(to);
      }
    });

    it('un día con un reporte cada 15 s: 29 pedidos (partiendo en dos eran 63)', async () => {
      const { sdk, gateway } = createSdk();
      const to = new Date(from.getTime() + HISTORY_CHUNK_MS);
      const all: HistoryPoint[] = [];
      for (let t = from.getTime(); t <= to.getTime(); t += 15_000) {
        all.push(fakeLocationPoint(new Date(t)));
      }
      serveHistory(sdk, all);

      const points = await gateway.getLocationHistory('dev', from, to);

      expect(points).toHaveLength(5761);
      expect(sdk.devices.history).toHaveBeenCalledTimes(29);
    });

    it('si los 200 puntos tienen el mismo ts, sigue 1 ms después (no queda en un bucle)', async () => {
      const { sdk, gateway } = createSdk();
      const same = new Date(from.getTime() + 5000);
      const all = [
        ...Array.from({ length: 250 }, () => fakeLocationPoint(same)),
        fakeLocationPoint(new Date(from.getTime() + 9000)),
      ];
      serveHistory(sdk, all, { maxCalls: 10 });

      const points = await gateway.getLocationHistory(
        'dev',
        from,
        new Date(from.getTime() + 60_000),
      );

      // Los 250 con el mismo ts quedan como uno solo (igual que antes).
      expect(points.map((p) => p.ts.getTime() - from.getTime())).toEqual([
        5000, 9000,
      ]);
      expect(requestedStarts(sdk)).toEqual([0, 5000, 5001]);
    });

    it('también si el ts repetido es justo el inicio del pedido', async () => {
      const { sdk, gateway } = createSdk();
      serveHistory(
        sdk,
        Array.from({ length: 200 }, () => fakeLocationPoint(from)),
        { maxCalls: 10 },
      );

      const points = await gateway.getLocationHistory(
        'dev',
        from,
        new Date(from.getTime() + 60_000),
      );

      expect(points).toHaveLength(1);
      expect(requestedStarts(sdk)).toEqual([0, 1]);
    });

    it('si Ovenbird ignorara el from y repitiera los mismos puntos, corta (no queda en un bucle)', async () => {
      const { sdk, gateway } = createSdk();
      const page = Array.from({ length: 200 }, (_, i) =>
        fakeLocationPoint(new Date(from.getTime() + i * 1000)),
      );
      sdk.devices.history.mockResolvedValue(page);

      const points = await gateway.getLocationHistory(
        'dev',
        from,
        new Date(from.getTime() + 60 * 60_000),
      );

      expect(points).toHaveLength(200);
      // 0 → 199 s (último) → 199 s + 1 ms → vuelven puntos anteriores: corta.
      expect(requestedStarts(sdk)).toEqual([0, 199_000, 199_001]);
    });

    it('pide de a un pedido por vez, sin paralelizar', async () => {
      const { sdk, gateway } = createSdk();
      const to = new Date(from.getTime() + 2 * HISTORY_CHUNK_MS);
      const all: HistoryPoint[] = [];
      for (let t = from.getTime(); t <= to.getTime(); t += 60_000) {
        all.push(fakeLocationPoint(new Date(t)));
      }
      let inFlight = 0;
      let maxInFlight = 0;
      sdk.devices.history.mockImplementation(
        async (_id: string, q: { from: Date; to: Date; limit: number }) => {
          inFlight++;
          maxInFlight = Math.max(maxInFlight, inFlight);
          await new Promise((resolve) => setImmediate(resolve));
          inFlight--;
          return all
            .filter((p) => p.ts >= q.from && p.ts <= q.to)
            .slice(0, q.limit);
        },
      );

      const points = await gateway.getLocationHistory('dev', from, to);

      expect(points).toHaveLength(all.length);
      expect(sdk.devices.history.mock.calls.length).toBeGreaterThan(2);
      expect(maxInFlight).toBe(1);
    });

    it('no duplica un punto que cae justo en el borde entre dos partes', async () => {
      const { sdk, gateway } = createSdk();
      const border = new Date(from.getTime() + HISTORY_CHUNK_MS);
      serveHistory(sdk, [fakeLocationPoint(border)]);
      const to = new Date(from.getTime() + 2 * HISTORY_CHUNK_MS);

      const points = await gateway.getLocationHistory('dev', from, to);

      expect(points).toHaveLength(1);
    });

    it('devuelve los puntos ordenados por ts aunque Ovenbird los mande al revés', async () => {
      const { sdk, gateway } = createSdk();
      const a = fakeLocationPoint(new Date(from.getTime() + 1000));
      const b = fakeLocationPoint(new Date(from.getTime() + 2000));
      sdk.devices.history.mockResolvedValueOnce([b, a]);

      const points = await gateway.getLocationHistory(
        'dev',
        from,
        new Date(from.getTime() + 60_000),
      );

      expect(points).toEqual([a, b]);
    });

    it('rango vacío o invertido → sin pedidos', async () => {
      const { sdk, gateway } = createSdk();

      await expect(
        gateway.getLocationHistory('dev', from, from),
      ).resolves.toEqual([]);
      await expect(
        gateway.getLocationHistory('dev', from, new Date(from.getTime() - 1)),
      ).resolves.toEqual([]);
      expect(sdk.devices.history).not.toHaveBeenCalled();
    });

    it('un error del historial sale traducido', async () => {
      const { sdk, gateway } = createSdk();
      sdk.devices.history.mockRejectedValue(
        Object.assign(new Error('limit inválido'), {
          name: 'OvenbirdValidationError',
          status: 422,
        }),
      );

      await expect(
        gateway.getLocationHistory(
          'dev',
          from,
          new Date(from.getTime() + 1000),
        ),
      ).rejects.toMatchObject({ code: 'OVENBIRD_VALIDATION' });
    });
  });
});
