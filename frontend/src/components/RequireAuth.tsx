'use client';

/**
 * Protege una pantalla: sin sesión lleva al login (y vuelve acá después de entrar).
 * Mientras se comprueba la sesión muestra la carga; si no se pudo comprobar, el error.
 */
import { usePathname, useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { ErrorMessage } from './ErrorMessage';
import { Loading } from './Loading';
import { useSession } from './SessionProvider';

export function loginHref(next: string): string {
  return `/login?next=${encodeURIComponent(next)}`;
}

export function RequireAuth({ children }: { children: React.ReactNode }) {
  const session = useSession();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (session.status === 'anonymous') router.replace(loginHref(pathname));
  }, [session.status, router, pathname]);

  if (session.status === 'authenticated') return <>{children}</>;
  if (session.status === 'error')
    return <ErrorMessage error={session.error} onRetry={session.retry} />;
  return <Loading label="Comprobando la sesión…" />;
}
