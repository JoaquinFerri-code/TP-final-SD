'use client';

/**
 * Barra lateral coral (reemplaza al encabezado): arriba el logo y el nombre de la
 * app, con sesión un saludo con el nombre del usuario (`/auth/me`), después las
 * secciones con su ícono y abajo "Salir". En el celular (< 768 px) pasa a ser una
 * barra de íconos fija abajo, sin el saludo (solo CSS).
 * Sin sesión ofrece "Ingresar" y "Crear cuenta". No se muestra en el login ni en
 * el registro: ahí el logo está en su panel (ver AuthLayout).
 */
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { APP_NAME } from '@/lib/brand';
import { BrandMark, Icon, UserAvatar, type IconName } from './Icons';
import { useSession } from './SessionProvider';

/** Pantallas sin barra: el logo ya está en su panel. */
const HIDDEN_ON = ['/login', '/registro'];

type Section = { href: string; label: string; icon: IconName };

const PRIVATE: Section[] = [
  { href: '/mascotas', label: 'Mis mascotas', icon: 'paw' },
  { href: '/mapa', label: 'Mapa', icon: 'map' },
];

const PUBLIC: Section[] = [
  { href: '/login', label: 'Ingresar', icon: 'login' },
  { href: '/registro', label: 'Crear cuenta', icon: 'userPlus' },
];

const DIAGNOSTICS: Section = {
  href: '/diagnostico',
  label: 'Diagnóstico',
  icon: 'pulse',
};

export function AppSidebar() {
  const session = useSession();
  const router = useRouter();
  const pathname = usePathname() ?? '';

  function logout() {
    session.logout();
    router.replace('/login');
  }

  if (HIDDEN_ON.includes(pathname)) return null;

  /** Marca la sección actual (`aria-current`). */
  function current(href: string): 'page' | undefined {
    return pathname === href || pathname.startsWith(`${href}/`)
      ? 'page'
      : undefined;
  }

  const sections = [
    ...(session.status === 'authenticated' ? PRIVATE : []),
    ...(session.status === 'anonymous' ? PUBLIC : []),
    DIAGNOSTICS,
  ];

  return (
    <header className="app-sidebar">
      <Link href="/" className="sidebar-brand">
        <BrandMark size={40} />
        <span>{APP_NAME}</span>
      </Link>
      {session.status === 'authenticated' && (
        <div className="sidebar-greeting">
          <UserAvatar />
          <p className="sidebar-hello">
            <span>¡Hola,</span>
            <span className="sidebar-hello-name" title={session.user.name}>
              {session.user.name}
            </span>
            <span>!</span>
            <span className="sidebar-hello-wave" aria-hidden="true">
              👋
            </span>
          </p>
          <p className="sidebar-hello-sub">¿A quién buscamos hoy?</p>
        </div>
      )}
      <nav className="sidebar-nav" aria-label="Principal">
        <ul className="sidebar-links">
          {sections.map((section) => (
            <li key={section.href}>
              <Link
                href={section.href}
                className="sidebar-link"
                aria-current={current(section.href)}
              >
                <Icon name={section.icon} />
                <span>{section.label}</span>
              </Link>
            </li>
          ))}
        </ul>
        {session.status === 'authenticated' && (
          <div className="sidebar-foot">
            <button
              type="button"
              className="sidebar-link"
              onClick={logout}
              title={`Cerrar la sesión de ${session.user.name}`}
            >
              <Icon name="logout" />
              <span>Salir</span>
            </button>
          </div>
        )}
      </nav>
    </header>
  );
}
