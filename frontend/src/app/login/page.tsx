import { Suspense } from 'react';
import { Loading } from '@/components/Loading';
import { LoginForm } from './LoginForm';

export const metadata = { title: 'Ingresar · Mascotas' };

// Suspense: el formulario lee `?next=` con useSearchParams.
export default function LoginPage() {
  return (
    <Suspense fallback={<Loading />}>
      <LoginForm />
    </Suspense>
  );
}
