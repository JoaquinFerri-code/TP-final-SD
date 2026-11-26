import { Suspense } from 'react';
import { Loading } from '@/components/Loading';
import { RegisterForm } from './RegisterForm';

export const metadata = { title: 'Crear cuenta · Mascotas' };

// Suspense: el formulario lee `?next=` con useSearchParams.
export default function RegisterPage() {
  return (
    <Suspense fallback={<Loading />}>
      <RegisterForm />
    </Suspense>
  );
}
