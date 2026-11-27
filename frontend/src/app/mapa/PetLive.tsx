'use client';

/**
 * Lo que se ve debajo del mapa para la mascota elegida. Se monta con `key` = mascota,
 * así al cambiar de mascota no queda nada de la anterior.
 *
 * - `PetLive` (dentro de `OvenbirdProvider`): llama **una sola vez** a `useDeviceStatus`
 *   y se lo pasa a la ficha (F5) y, si el backend tiene la variante, al indicador de
 *   precisión (F6), que además arma el círculo de `DeviceMap`.
 * - `GpsQualityOnly`: solo el indicador, para los datos de prueba (sin Ovenbird).
 */
import { type MapZone, useDeviceStatus } from '@ovenbird/react';
import { useEffect } from 'react';
import { nextAccuracyZone } from '@/lib/gpsQuality';
import { readLocation, staleAfterMs } from '@/lib/map';
import { GpsQualityIndicator } from './GpsQualityIndicator';
import { LiveStatus, type LiveResult } from './LiveStatus';
import { useGpsQuality } from './useGpsQuality';

export type ZoneUpdate = (
  update: (prev: MapZone | null) => MapZone | null,
) => void;

type PetRef = { petId: string; deviceId: string; petName: string };

function GpsQualityLive({
  pet,
  live,
  onZone,
}: {
  pet: PetRef;
  live: LiveResult;
  onZone: ZoneUpdate;
}) {
  const location = readLocation(live.status?.dps);
  const quality = useGpsQuality(pet.petId, location?.ts ?? null);
  const lat = location?.lat ?? null;
  const lon = location?.lon ?? null;
  const accuracyM = quality.data?.accuracyM ?? null;

  // Círculo de radio `accuracyM` sobre el punto en vivo. `nextAccuracyZone` devuelve el
  // mismo objeto si no cambió de verdad, y entonces React no vuelve a dibujar el mapa.
  useEffect(() => {
    const center: [number, number] | null =
      lat !== null && lon !== null ? [lat, lon] : null;
    onZone((prev) =>
      nextAccuracyZone(prev, `accuracy-${pet.deviceId}`, center, accuracyM),
    );
  }, [lat, lon, accuracyM, pet.deviceId, onZone]);

  return (
    <GpsQualityIndicator
      petName={pet.petName}
      state={quality}
      staleMs={staleAfterMs(live.status?.dps)}
    />
  );
}

export function PetLive({
  pet,
  gps,
  onZone,
}: {
  pet: PetRef;
  gps: boolean;
  onZone: ZoneUpdate;
}) {
  const live = useDeviceStatus(pet.deviceId);
  return (
    <>
      {gps && <GpsQualityLive pet={pet} live={live} onZone={onZone} />}
      <LiveStatus live={live} petName={pet.petName} />
    </>
  );
}

export function GpsQualityOnly({ pet }: { pet: PetRef }) {
  const quality = useGpsQuality(pet.petId, null);
  return <GpsQualityIndicator petName={pet.petName} state={quality} />;
}
