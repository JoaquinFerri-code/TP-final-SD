'use client';

/** Alta de mascota (`POST /pets`). Al guardar vuelve a "Mis mascotas". */
import { useRouter } from 'next/navigation';
import { RequireAuth } from '@/components/RequireAuth';
import { createPet, createPetBody, EMPTY_PET_FORM, type PetFormValues } from '@/lib/pets';
import { PetForm } from '../PetForm';

function NewPetContent() {
  const router = useRouter();

  async function save(values: PetFormValues) {
    await createPet(createPetBody(values));
    router.push('/mascotas');
  }

  return (
    <section className="card form-card">
      <h1>Agregar mascota</h1>
      <PetForm initial={EMPTY_PET_FORM} submitLabel="Guardar" busyLabel="Guardando…" onSubmit={save} />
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
