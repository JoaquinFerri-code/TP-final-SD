import { Suspense } from 'react';
import { AuthLayout } from '@/components/AuthLayout';
import { Loading } from '@/components/Loading';
import { LoginForm } from './LoginForm';

export const metadata = { title: 'Ingresar' };

// Panel coral y formulario (ver AuthLayout).
// Suspense: el formulario lee `?next=` con useSearchParams.
export default function LoginPage() {
  return (
    <AuthLayout>
      <Suspense fallback={<Loading />}>
        <LoginForm />
      </Suspense>
    </AuthLayout>
  );
}
