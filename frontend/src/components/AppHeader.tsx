'use client';

/** Encabezado: con sesión muestra el nombre y "Salir"; sin sesión, "Ingresar" y "Crear cuenta". */
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { APP_NAME } from '@/lib/brand';
import { BrandMark } from './Icons';
import { useSession } from './SessionProvider';

export function AppHeader() {
  const session = useSession();
  const router = useRouter();
  const pathname = usePathname() ?? '';

  function logout() {
    session.logout();
    router.replace('/login');
  }

  /** Marca el enlace de la sección actual (`aria-current`). */
  function current(href: string): 'page' | undefined {
    return pathname === href || pathname.startsWith(`${href}/`)
      ? 'page'
      : undefined;
  }

  return (
    <header className="app-header">
      <div className="container app-header-inner">
        <Link href="/" className="brand">
          <BrandMark size={36} />
          <span>{APP_NAME}</span>
        </Link>
        <nav className="app-nav" aria-label="Principal">
          {session.status === 'authenticated' && (
            <>
              <Link href="/mascotas" aria-current={current('/mascotas')}>
                Mis mascotas
              </Link>
              <Link href="/mapa" aria-current={current('/mapa')}>
                Mapa
              </Link>
              <span className="app-user" title={session.user.email}>
                {session.user.name}
              </span>
              <button type="button" className="link-button" onClick={logout}>
                Salir
              </button>
            </>
          )}
          {session.status === 'anonymous' && (
            <>
              <Link href="/login" aria-current={current('/login')}>
                Ingresar
              </Link>
              <Link href="/registro" aria-current={current('/registro')}>
                Crear cuenta
              </Link>
            </>
          )}
          <Link href="/diagnostico" aria-current={current('/diagnostico')}>
            Diagnóstico
          </Link>
        </nav>
      </div>
    </header>
  );
}
