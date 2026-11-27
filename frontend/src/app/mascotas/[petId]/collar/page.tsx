/** Emparejar, vincular y desvincular el collar de una mascota (protegida). La pantalla está en `PetDeviceScreen`. */
import { RequireAuth } from '@/components/RequireAuth';
import { PetDeviceScreen } from './PetDeviceScreen';

export default function PetDevicePage({
  params,
}: {
  params: { petId: string };
}) {
  return (
    <RequireAuth>
      <PetDeviceScreen petId={params.petId} />
    </RequireAuth>
  );
}
