'use client';

/** Alta de mascota (`POST /pets`). Al guardar vuelve a "Mis mascotas". */
import { useRouter } from 'next/navigation';
import { PageBand } from '@/components/PageBand';
import { RequireAuth } from '@/components/RequireAuth';
import {
  createPet,
  createPetBody,
  EMPTY_PET_FORM,
  type PetFormValues,
} from '@/lib/pets';
import { PetForm } from '../PetForm';

function NewPetContent() {
  const router = useRouter();

  async function save(values: PetFormValues) {
    await createPet(createPetBody(values));
    router.push('/mascotas');
  }

  return (
    <section className="screen screen-narrow">
      <PageBand title="Agregar mascota" icon="paw" />
      <div className="card">
        <PetForm
          initial={EMPTY_PET_FORM}
          submitLabel="Guardar"
          busyLabel="Guardando…"
          onSubmit={save}
        />
      </div>
    </section>
  );
}

export default function NewPetPage() {
  return (
    <RequireAuth>
      <NewPetContent />
    </RequireAuth>
  );
}
