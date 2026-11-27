'use client';

/**
 * Para el login y el registro: con sesión iniciada lleva a `next` (por defecto
 * "Mis mascotas"); sin sesión muestra el formulario.
 */
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect } from 'react';
import { safeNextPath } from '@/lib/forms';
import { Loading } from './Loading';
import { useSession } from './SessionProvider';

/** Ruta a la que volver después de entrar, tomada de `?next=` (solo rutas internas). */
export function useNextPath(): string {
  return safeNextPath(useSearchParams().get('next'));
}

export function GuestOnly({ children }: { children: React.ReactNode }) {
  const session = useSession();
  const router = useRouter();
  const next = useNextPath();

  useEffect(() => {
    if (session.status === 'authenticated') router.replace(next);
  }, [session.status, router, next]);

  if (session.status === 'loading' || session.status === 'authenticated')
    return <Loading />;
  return <>{children}</>;
}
