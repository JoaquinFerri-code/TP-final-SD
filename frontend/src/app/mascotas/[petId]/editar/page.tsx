/** Edición de mascota (protegida). La pantalla está en `EditPetScreen`. */
import { RequireAuth } from '@/components/RequireAuth';
import { EditPetScreen } from './EditPetScreen';

export default function EditPetPage({ params }: { params: { petId: string } }) {
  return (
    <RequireAuth>
      <EditPetScreen petId={params.petId} />
    </RequireAuth>
  );
}
