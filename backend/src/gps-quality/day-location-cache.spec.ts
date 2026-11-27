import {
  createOvenbirdGatewayMock,
  fakeLocationPoint,
  OvenbirdGatewayMock,
} from '../../test/ovenbird.mock';
import { translateOvenbirdError } from '../ovenbird/ovenbird.errors';
import { OvenbirdGateway } from '../ovenbird/ovenbird.gateway';
import {
  DayLocationCache,
  IDLE_TTL_MS,
  MAX_CACHED_DEVICES,
  MIN_SYNC_INTERVAL_MS,
  SYNC_OVERLAP_MS,
} from './day-location-cache';

const DAY_FROM = new Date('2026-11-22T02:50:00.000Z');
const at = (iso: string) => Date.parse(iso);
const tsOf = (points: { ts: Date }[]) => points.map((p) => p.ts.toISOString());

describe('DayLocationCache', () => {
  let ovenbird: OvenbirdGatewayMock;
  let cache: DayLocationCache;

  beforeEach(() => {
    ovenbird = createOvenbirdGatewayMock();
    cache = new DayLocationCache(ovenbird as unknown as OvenbirdGateway);
  });

  /** Rango `[from, to]` que se le pidió a Ovenbird en la llamada `n`. */
  const requested = (n: number) => {
    const [deviceId, from, to] = ovenbird.getLocationHistory.mock.calls[n];
    return [deviceId, from.toISOString(), to.toISOString()];
  };

  it('la primera vez pide todo desde el inicio (con el contexto) hasta ahora', async () => {
    ovenbird.getLocationHistory.mockResolvedValueOnce([
      fakeLocationPoint('2026-11-22T10:00:00Z'),
      fakeLocationPoint('2026-11-22T10:00:15Z'),
    ]);

    const points = await cache.pointsSince(
      'dev-1',
      DAY_FROM,
      at('2026-11-22T14:00:00Z'),
    );

    expect(tsOf(points)).toEqual([
      '2026-11-22T10:00:00.000Z',
      '2026-11-22T10:00:15.000Z',
    ]);
    expect(requested(0)).toEqual([
      'dev-1',
      '2026-11-22T02:50:00.000Z',
      '2026-11-22T14:00:00.000Z',
    ]);
  });

  it('antes de 15 s no vuelve a pedir; después pide solo lo nuevo (más 5 min) y lo une', async () => {
    const t0 = at('2026-11-22T14:00:00Z');
    ovenbird.getLocationHistory.mockResolvedValueOnce([
      fakeLocationPoint('2026-11-22T10:00:00Z'),
      fakeLocationPoint('2026-11-22T13:58:00Z', { hdop: 1 }),
    ]);
    await cache.pointsSince('dev-1', DAY_FROM, t0);

    await cache.pointsSince('dev-1', DAY_FROM, t0 + MIN_SYNC_INTERVAL_MS - 1);
    expect(ovenbird.getLocationHistory).toHaveBeenCalledTimes(1);

    // La ventana repetida trae el punto de 13:58 actualizado y uno nuevo.
    ovenbird.getLocationHistory.mockResolvedValueOnce([
      fakeLocationPoint('2026-11-22T13:58:00Z', { hdop: 9 }),
      fakeLocationPoint('2026-11-22T14:00:10Z'),
    ]);
    const t1 = t0 + MIN_SYNC_INTERVAL_MS;
    const points = await cache.pointsSince('dev-1', DAY_FROM, t1);

    expect(requested(1)).toEqual([
      'dev-1',
      new Date(t0 - SYNC_OVERLAP_MS).toISOString(),
      new Date(t1).toISOString(),
    ]);
    expect(tsOf(points)).toEqual([
      '2026-11-22T10:00:00.000Z',
      '2026-11-22T13:58:00.000Z',
      '2026-11-22T14:00:10.000Z',
    ]);
    expect((points[1].value as { hdop: number }).hdop).toBe(9);
  });

  it('la ventana repetida nunca empieza antes del inicio del día', async () => {
    await cache.pointsSince('dev-1', DAY_FROM, at('2026-11-22T02:51:00Z'));
    await cache.pointsSince('dev-1', DAY_FROM, at('2026-11-22T02:52:00Z'));

    expect(requested(1)[1]).toBe('2026-11-22T02:50:00.000Z');
  });

  it('si empezó otro día, descarta lo guardado y pide desde el nuevo inicio', async () => {
    ovenbird.getLocationHistory.mockResolvedValueOnce([
      fakeLocationPoint('2026-11-22T10:00:00Z'),
    ]);
    await cache.pointsSince('dev-1', DAY_FROM, at('2026-11-22T14:00:00Z'));

    const nextDay = new Date('2026-11-23T02:50:00.000Z');
    const points = await cache.pointsSince(
      'dev-1',
      nextDay,
      at('2026-11-23T03:05:00Z'),
    );

    expect(points).toEqual([]);
    expect(requested(1)).toEqual([
      'dev-1',
      '2026-11-23T02:50:00.000Z',
      '2026-11-23T03:05:00.000Z',
    ]);
  });

  it('dos consultas simultáneas del mismo collar hacen un solo pedido', async () => {
    let release!: () => void;
    ovenbird.getLocationHistory.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = () => resolve([fakeLocationPoint('2026-11-22T10:00:00Z')]);
        }),
    );
    const now = at('2026-11-22T14:00:00Z');

    const first = cache.pointsSince('dev-1', DAY_FROM, now);
    const second = cache.pointsSince('dev-1', DAY_FROM, now + 1000);
    release();

    expect(tsOf(await first)).toEqual(['2026-11-22T10:00:00.000Z']);
    expect(tsOf(await second)).toEqual(['2026-11-22T10:00:00.000Z']);
    expect(ovenbird.getLocationHistory).toHaveBeenCalledTimes(1);
  });

  it('si Ovenbird falla, el error sale y la próxima consulta vuelve a pedir lo mismo', async () => {
    ovenbird.getLocationHistory.mockRejectedValueOnce(
      translateOvenbirdError(new Error('ECONNREFUSED')),
    );
    const now = at('2026-11-22T14:00:00Z');

    await expect(cache.pointsSince('dev-1', DAY_FROM, now)).rejects.toThrow();
    await cache.pointsSince('dev-1', DAY_FROM, now + 1000);

    expect(requested(1)[1]).toBe('2026-11-22T02:50:00.000Z');
  });

  it('descarta puntos con ts inválido o fuera de lo pedido', async () => {
    ovenbird.getLocationHistory.mockResolvedValueOnce([
      fakeLocationPoint('2026-11-22T02:00:00Z'), // antes del inicio
      fakeLocationPoint(new Date(Number.NaN)),
      fakeLocationPoint('2026-11-22T10:00:00Z'),
      fakeLocationPoint('2026-11-22T15:00:00Z'), // después de "ahora"
    ]);

    const points = await cache.pointsSince(
      'dev-1',
      DAY_FROM,
      at('2026-11-22T14:00:00Z'),
    );

    expect(tsOf(points)).toEqual(['2026-11-22T10:00:00.000Z']);
  });

  it(`guarda como máximo ${MAX_CACHED_DEVICES} collares: descarta el usado hace más tiempo`, async () => {
    const now = at('2026-11-22T14:00:00Z');
    for (let i = 0; i <= MAX_CACHED_DEVICES; i++) {
      await cache.pointsSince(`dev-${i}`, DAY_FROM, now);
    }
    ovenbird.getLocationHistory.mockClear();

    // dev-1 sigue guardado (no pide); dev-0 se descartó (vuelve a pedir todo).
    await cache.pointsSince('dev-1', DAY_FROM, now + 1000);
    expect(ovenbird.getLocationHistory).not.toHaveBeenCalled();
    await cache.pointsSince('dev-0', DAY_FROM, now + 1000);
    expect(requested(0)[1]).toBe('2026-11-22T02:50:00.000Z');
    expect(cache.size).toBe(MAX_CACHED_DEVICES);
  });

  describe('no crece sin límite', () => {
    const NEXT_DAY_FROM = new Date('2026-11-23T02:50:00.000Z');

    it('al empezar otro día, la primera consulta (de cualquier collar) descarta los puntos del día anterior de todos', async () => {
      ovenbird.getLocationHistory.mockResolvedValue([
        fakeLocationPoint('2026-11-22T10:00:00Z'),
      ]);
      await cache.pointsSince('dev-1', DAY_FROM, at('2026-11-22T23:00:00Z'));
      await cache.pointsSince('dev-2', DAY_FROM, at('2026-11-22T23:00:00Z'));
      expect(cache.size).toBe(2);

      await cache.pointsSince(
        'dev-3',
        NEXT_DAY_FROM,
        at('2026-11-23T03:05:00Z'),
      );

      expect(cache.size).toBe(1);
    });

    it('descarta los collares que no se consultan hace más de 15 min (por ejemplo, desvinculados)', async () => {
      const t0 = at('2026-11-22T14:00:00Z');
      await cache.pointsSince('dev-1', DAY_FROM, t0);
      await cache.pointsSince('dev-2', DAY_FROM, t0);

      await cache.pointsSince('dev-2', DAY_FROM, t0 + IDLE_TTL_MS + 1);

      expect(cache.size).toBe(1);
      // Si vuelve a consultarse, empieza de cero (pide todo el día).
      ovenbird.getLocationHistory.mockClear();
      await cache.pointsSince('dev-1', DAY_FROM, t0 + IDLE_TTL_MS + 2);
      expect(requested(0)[1]).toBe('2026-11-22T02:50:00.000Z');
    });

    it('un collar que se sigue consultando (cada 30 s) no se descarta', async () => {
      const t0 = at('2026-11-22T14:00:00Z');
      for (let t = t0; t <= t0 + 2 * IDLE_TTL_MS; t += 30_000) {
        await cache.pointsSince('dev-1', DAY_FROM, t);
      }

      expect(cache.size).toBe(1);
      // Solo la primera consulta pidió desde el inicio del día.
      const starts = ovenbird.getLocationHistory.mock.calls.map(([, from]) =>
        from.toISOString(),
      );
      expect(
        starts.filter((s) => s === '2026-11-22T02:50:00.000Z'),
      ).toHaveLength(1);
    });

    it('nunca guarda puntos de antes del inicio del día', async () => {
      ovenbird.getLocationHistory.mockResolvedValue([
        fakeLocationPoint('2026-11-21T23:00:00Z'),
        fakeLocationPoint('2026-11-22T02:49:59Z'),
        fakeLocationPoint('2026-11-22T02:50:00Z'),
      ]);

      const points = await cache.pointsSince(
        'dev-1',
        DAY_FROM,
        at('2026-11-22T14:00:00Z'),
      );

      expect(tsOf(points)).toEqual(['2026-11-22T02:50:00.000Z']);
    });
  });
});
