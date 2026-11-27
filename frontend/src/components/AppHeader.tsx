'use client';

/** Encabezado: con sesión muestra el nombre y "Salir"; sin sesión, "Ingresar" y "Crear cuenta". */
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useSession } from './SessionProvider';

export function AppHeader() {
  const session = useSession();
  const router = useRouter();

  function logout() {
    session.logout();
    router.replace('/login');
  }

  return (
    <header className="app-header">
      <div className="container app-header-inner">
        <Link href="/" className="brand">
          🐾 Mascotas
        </Link>
        <nav className="app-nav" aria-label="Principal">
          {session.status === 'authenticated' && (
            <>
              <Link href="/mascotas">Mis mascotas</Link>
              <Link href="/mapa">Mapa</Link>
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
              <Link href="/login">Ingresar</Link>
              <Link href="/registro">Crear cuenta</Link>
            </>
          )}
          <Link href="/diagnostico">Diagnóstico</Link>
        </nav>
      </div>
    </header>
  );
}
