import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { Pet } from '@prisma/client';
import { AppProblem, FieldError } from '../common/errors/app-problem';
import { invalidFields } from '../common/errors/validation';
import {
  HistoryPoint,
  OvenbirdDeviceStatus,
  OvenbirdGateway,
} from '../ovenbird/ovenbird.gateway';
import { PetsService } from '../pets/pets.service';
import {
  ClassifiedPoint,
  classifyTrack,
  FILTER_REASONS,
  FilterReason,
  GpsSettings,
  JUMP_MAX_GAP_MS,
  readingQuality,
  toGpsReading,
} from './classifier';
import { DayLocationCache } from './day-location-cache';
import {
  GpsQualityDto,
  GpsTrackDto,
  GpsTrackPointDto,
  GpsTrackQueryDto,
  GpsTrackSummaryDto,
} from './gps-quality.dto';
import { GpsSettingsService } from './gps-settings.service';
import {
  DAY_MS,
  HOUR_MS,
  isoOrNull,
  parseIsoInstant,
  startOfArgentineDay,
} from './gps-time';

/**
 * Antes de cada rango se piden 10 min más, solo como contexto: el primer punto
 * necesita un "último punto válido" para detectar un `JUMP`. Son 10 min porque un
 * punto válido más viejo ya no cuenta (la regla no se aplica pasado ese tiempo).
 * Esos puntos no se devuelven ni se cuentan.
 */
export const TRACK_CONTEXT_MS = JUMP_MAX_GAP_MS;
export const TRACK_DEFAULT_RANGE_MS = 24 * HOUR_MS;
export const TRACK_MAX_RANGE_MS = 7 * DAY_MS;

/** Reloj inyectable (ms desde 1970) para las pruebas. */
export const GPS_CLOCK = Symbol('GPS_CLOCK');
export type Clock = () => number;

export function petHasNoDevice(): AppProblem {
  return new AppProblem(
    409,
    'PET_HAS_NO_DEVICE',
    'Mascota sin collar',
    'La mascota no tiene un collar vinculado',
  );
}

/**
 * Resuelve `from`/`to` con sus defaults (§5.2) y valida el rango:
 * `to > from` y como máximo 7 días → si no, `400 VALIDATION_ERROR`.
 * Sin `from`, es `to − 24 h` (que con `to` ausente da "ahora − 24 h", como pide el documento).
 */
export function resolveTrackRange(
  query: Pick<GpsTrackQueryDto, 'from' | 'to'>,
  now: number,
): { from: Date; to: Date } {
  const errors: FieldError[] = [];
  const to = query.to === undefined ? new Date(now) : parseIsoInstant(query.to);
  if (!to) errors.push(isoError('to'));
  const from =
    query.from === undefined
      ? to && new Date(to.getTime() - TRACK_DEFAULT_RANGE_MS)
      : parseIsoInstant(query.from);
  if (!from && query.from !== undefined) errors.push(isoError('from'));

  if (from && to) {
    if (to.getTime() <= from.getTime()) {
      errors.push({
        field: 'to',
        message: 'to tiene que ser posterior a from',
      });
    } else if (to.getTime() - from.getTime() > TRACK_MAX_RANGE_MS) {
      errors.push({
        field: 'to',
        message: 'el rango entre from y to no puede superar los 7 días',
      });
    }
  }
  if (errors.length > 0 || !from || !to) throw invalidFields(errors);
  return { from, to };
}

function isoError(field: 'from' | 'to'): FieldError {
  return {
    field,
    message: `${field} tiene que ser una fecha ISO 8601, por ejemplo 2026-11-22T10:00:00Z`,
  };
}

/** Rutas de la variante `gps-quality` (docs/API_Calidad_GPS.md §5.1 y §5.2), con la opción A. */
@Injectable()
export class GpsQualityService {
  private readonly logger = new Logger(GpsQualityService.name);
  private readonly now: Clock;

  constructor(
    private readonly pets: PetsService,
    private readonly ovenbird: OvenbirdGateway,
    private readonly dayCache: DayLocationCache,
    private readonly gpsSettings: GpsSettingsService,
    @Optional() @Inject(GPS_CLOCK) clock?: Clock,
  ) {
    this.now = clock ?? Date.now;
  }

  /**
   * Calidad de la última `location` (de `devices.status`) y descartados del día.
   * `filteredCount` sale del historial desde las 00:00 hora argentina (más 10 min de
   * contexto antes, que no se cuentan), a través del caché del día. El caché guarda
   * puntos crudos y se clasifica en cada consulta con los umbrales de la mascota
   * (B9), así que un cambio de umbrales se refleja en la consulta siguiente.
   */
  async quality(userId: string, petId: string): Promise<GpsQualityDto> {
    const pet = await this.pets.findOwnedPetOrThrow(userId, petId);
    const deviceId = linkedDeviceOrThrow(pet);
    const now = this.now();
    const since = startOfArgentineDay(now);

    const [status, dayPoints, settings] = await Promise.all([
      this.ovenbird.getStatus(deviceId),
      this.dayCache.pointsSince(
        deviceId,
        new Date(since.getTime() - TRACK_CONTEXT_MS),
        now,
      ),
      this.gpsSettings.forPet(pet.id),
    ]);

    const filteredCount = this.classify(dayPoints, settings).filter(
      (point) => point.filtered && point.ts.getTime() >= since.getTime(),
    ).length;

    return {
      petId: pet.id,
      deviceId,
      ...lastReading(status),
      filteredCount,
      filteredSince: since.toISOString(),
    };
  }

  /**
   * Recorrido clasificado entre `from` y `to` (incluidos). Pide el historial con 10
   * min de contexto antes de `from`. El resumen cuenta todos los puntos del rango;
   * `points` lleva solo los válidos (o todos con `includeFiltered`), y nunca los que
   * llegaron sin `lat`/`lon`. Clasifica con los umbrales de la mascota (B9).
   */
  async track(
    userId: string,
    petId: string,
    query: GpsTrackQueryDto,
  ): Promise<GpsTrackDto> {
    const { from, to } = resolveTrackRange(query, this.now());
    const pet = await this.pets.findOwnedPetOrThrow(userId, petId);
    const deviceId = linkedDeviceOrThrow(pet);

    const [history, settings] = await Promise.all([
      this.ovenbird.getLocationHistory(
        deviceId,
        new Date(from.getTime() - TRACK_CONTEXT_MS),
        to,
      ),
      this.gpsSettings.forPet(pet.id),
    ]);
    const inRange = this.classify(history, settings).filter(
      (point) =>
        point.ts.getTime() >= from.getTime() &&
        point.ts.getTime() <= to.getTime(),
    );

    return {
      petId: pet.id,
      from: from.toISOString(),
      to: to.toISOString(),
      summary: summarize(inRange),
      points: inRange
        .filter(
          (point) =>
            point.lat !== null &&
            point.lon !== null &&
            (query.includeFiltered === true || !point.filtered),
        )
        .map(toTrackPoint),
    };
  }

  /** Clasifica con los umbrales dados. Un punto con `ts` inválido no se puede ubicar: se ignora. */
  private classify(
    points: readonly HistoryPoint[],
    settings: GpsSettings,
  ): ClassifiedPoint[] {
    const valid = points.filter((p) => Number.isFinite(p.ts.getTime()));
    if (valid.length < points.length) {
      this.logger.warn(
        `Historial con ${points.length - valid.length} punto(s) sin ts válido; se ignoran`,
      );
    }
    return classifyTrack(valid.map(toGpsReading), settings);
  }
}

function linkedDeviceOrThrow(pet: Pet): string {
  if (pet.deviceId === null) throw petHasNoDevice();
  return pet.deviceId;
}

/** Campos de la última lectura. Sin DP `location`: `NONE`, `fix: "none"` y el resto en `null` (§5.1). */
function lastReading(
  status: OvenbirdDeviceStatus,
): Pick<
  GpsQualityDto,
  'accuracy' | 'accuracyM' | 'hdop' | 'fix' | 'lastFixAt'
> {
  const location = status.dps?.location;
  if (!location) {
    return {
      accuracy: 'NONE',
      accuracyM: null,
      hdop: null,
      fix: 'none',
      lastFixAt: null,
    };
  }
  const reading = toGpsReading({ ts: location.ts, value: location.value });
  return {
    ...readingQuality(reading),
    hdop: reading.hdop,
    fix: reading.fix,
    lastFixAt: isoOrNull(location.ts),
  };
}

function summarize(points: readonly ClassifiedPoint[]): GpsTrackSummaryDto {
  const filteredByReason = Object.fromEntries(
    FILTER_REASONS.map((reason) => [reason, 0]),
  ) as Record<FilterReason, number>;
  let validPoints = 0;
  for (const point of points) {
    if (!point.filtered) validPoints++;
    else if (point.reason) filteredByReason[point.reason]++;
  }
  return { totalPoints: points.length, validPoints, filteredByReason };
}

/** Solo se llama con puntos que tienen `lat` y `lon`. */
function toTrackPoint(point: ClassifiedPoint): GpsTrackPointDto {
  return {
    lat: point.lat as number,
    lon: point.lon as number,
    ts: point.ts.toISOString(),
    hdop: point.hdop,
    fix: point.fix,
    accuracyM: point.accuracyM,
    accuracy: point.accuracy,
    filtered: point.filtered,
    ...(point.reason ? { reason: point.reason } : {}),
  };
}
