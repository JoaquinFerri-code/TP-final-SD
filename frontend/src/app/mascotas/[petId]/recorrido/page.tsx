/** Recorrido de una mascota (protegida, variante gps-quality). La pantalla está en `TrackScreen`. */
import { RequireAuth } from '@/components/RequireAuth';
import { TrackScreen } from './TrackScreen';

export default function PetTrackPage({
  params,
}: {
  params: { petId: string };
}) {
  return (
    <RequireAuth>
      <TrackScreen petId={params.petId} />
    </RequireAuth>
  );
}
