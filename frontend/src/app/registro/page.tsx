import { Suspense } from 'react';
import { AuthLayout } from '@/components/AuthLayout';
import { Loading } from '@/components/Loading';
import { RegisterForm } from './RegisterForm';

export const metadata = { title: 'Crear cuenta' };

// Panel coral y formulario (ver AuthLayout).
// Suspense: el formulario lee `?next=` con useSearchParams.
export default function RegisterPage() {
  return (
    <AuthLayout>
      <Suspense fallback={<Loading />}>
        <RegisterForm />
      </Suspense>
    </AuthLayout>
  );
}
