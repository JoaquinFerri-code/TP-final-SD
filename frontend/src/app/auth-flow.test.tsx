/**
 * Recorrido de F2 con los datos de prueba (sin backend): registrarse, ver
 * "Mis mascotas" vacío, salir, volver a entrar, y los errores de cada formulario.
 */
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { AppSidebar } from '@/components/AppSidebar';
import { AuthLayout } from '@/components/AuthLayout';
import { SessionProvider, useHasVariant } from '@/components/SessionProvider';
import { AUTH_PANEL_TITLE } from '@/lib/brand';
import { DEMO_USER, resetMockUsers } from '@/lib/mocks/auth';
import { resetMockPets } from '@/lib/mocks/pets';
import { clearSession, getAccessToken, setAccessToken } from '@/lib/session';
import { LoginForm } from './login/LoginForm';
import PetsPage from './mascotas/page';
import { RegisterForm } from './registro/RegisterForm';

const router = {
  replace: jest.fn(),
  push: jest.fn(),
  prefetch: jest.fn(),
  back: jest.fn(),
  refresh: jest.fn(),
};
let pathname = '/';
let search = new URLSearchParams();

jest.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => pathname,
  useSearchParams: () => search,
}));

const WAIT = { timeout: 4000 };

function VariantProbe() {
  return <p>gps: {useHasVariant('gps-quality') ? 'sí' : 'no'}</p>;
}

function renderApp(page: React.ReactNode) {
  return render(
    <SessionProvider>
      <AppSidebar />
      <VariantProbe />
      {page}
    </SessionProvider>,
  );
}

function type(label: string | RegExp, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

beforeEach(() => {
  process.env.NEXT_PUBLIC_USE_MOCKS = 'true';
  resetMockUsers();
  resetMockPets();
  clearSession();
  jest.clearAllMocks();
  pathname = '/';
  search = new URLSearchParams();
});

it('registrarse, ver "Mis mascotas" vacío y salir', async () => {
  pathname = '/registro';
  const { unmount } = renderApp(<RegisterForm />);

  type('Nombre', 'Ana Pérez');
  type('Email', 'ana@example.com');
  type('Contraseña', '12345678');
  type('Repetir contraseña', '12345678');
  fireEvent.click(screen.getByRole('button', { name: 'Crear cuenta' }));

  await waitFor(
    () => expect(router.replace).toHaveBeenCalledWith('/mascotas'),
    WAIT,
  );
  expect(getAccessToken()).toMatch(/^mock\./);
  expect(screen.getByText('gps: sí')).toBeTruthy(); // variants de /capabilities
  unmount();

  // "Mis mascotas" con la sesión recuperada del token guardado.
  pathname = '/mascotas';
  renderApp(<PetsPage />);
  expect(
    await screen.findByText('Todavía no cargaste ninguna mascota.', {}, WAIT),
  ).toBeTruthy();
  expect(screen.getByText('Ana Pérez')).toBeTruthy(); // nombre en la barra lateral (de /auth/me)
  const nav = within(screen.getByRole('navigation', { name: 'Principal' }));
  expect(nav.getAllByRole('link').map((link) => link.textContent)).toEqual([
    'Mis mascotas',
    'Mapa',
    'Diagnóstico',
  ]);
  expect(
    nav
      .getByRole('link', { name: 'Mis mascotas' })
      .getAttribute('aria-current'),
  ).toBe('page');
  expect(
    nav.getByRole('link', { name: 'Mapa' }).getAttribute('aria-current'),
  ).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: 'Salir' }));
  expect(getAccessToken()).toBeNull();
  await waitFor(() =>
    expect(router.replace).toHaveBeenCalledWith('/login?next=%2Fmascotas'),
  );
  expect(screen.getByText('gps: no')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Ingresar' })).toBeTruthy();
});

it('sin sesión, "Mis mascotas" lleva al login', async () => {
  pathname = '/mascotas';
  renderApp(<PetsPage />);
  await waitFor(() =>
    expect(router.replace).toHaveBeenCalledWith('/login?next=%2Fmascotas'),
  );
});

it('login: valida en el navegador, muestra credenciales incorrectas y entra volviendo a next', async () => {
  pathname = '/login';
  search = new URLSearchParams({ next: '/mascotas/abc' });
  renderApp(
    <AuthLayout>
      <LoginForm />
    </AuthLayout>,
  );

  // Sin barra lateral: el logo, con el nombre de la app, está en el panel coral.
  expect(screen.queryByRole('banner')).toBeNull();
  expect(
    screen
      .getByRole('link', { name: 'PATROCLO ¿Dónde está?' })
      .getAttribute('href'),
  ).toBe('/');
  expect(screen.getByText(AUTH_PANEL_TITLE)).toBeTruthy();
  expect(
    screen.getByRole('link', { name: 'Creá una' }).getAttribute('href'),
  ).toBe('/registro?next=%2Fmascotas%2Fabc');
  await screen.findByRole('heading', { name: 'Ingresar' });

  fireEvent.click(screen.getByRole('button', { name: 'Ingresar' }));
  expect(screen.getByText('Ingresá tu email.')).toBeTruthy();
  expect(screen.getByText('Ingresá tu contraseña.')).toBeTruthy();

  type('Email', DEMO_USER.email);
  type('Contraseña', 'clave-incorrecta');
  fireEvent.click(screen.getByRole('button', { name: 'Ingresar' }));
  expect(
    await screen.findByText('Email o contraseña incorrectos', {}, WAIT),
  ).toBeTruthy();
  expect(getAccessToken()).toBeNull();

  type('Contraseña', DEMO_USER.password);
  fireEvent.click(screen.getByRole('button', { name: 'Ingresar' }));
  await waitFor(
    () => expect(router.replace).toHaveBeenCalledWith('/mascotas/abc'),
    WAIT,
  );
});

it('sin sesión, la barra lateral ofrece entrar o crear cuenta y marca la sección actual', async () => {
  pathname = '/diagnostico';
  renderApp(null);

  expect(screen.getByRole('banner')).toBeTruthy();
  expect(
    screen
      .getByRole('link', { name: 'PATROCLO ¿Dónde está?' })
      .getAttribute('href'),
  ).toBe('/');
  expect(
    await screen.findByRole('link', { name: 'Ingresar' }, WAIT),
  ).toBeTruthy();
  expect(
    screen
      .getByRole('link', { name: 'Diagnóstico' })
      .getAttribute('aria-current'),
  ).toBe('page');
  expect(
    screen
      .getByRole('link', { name: 'Crear cuenta' })
      .getAttribute('aria-current'),
  ).toBeNull();
});

it('registro con email repetido muestra el error en el campo email', async () => {
  pathname = '/registro';
  renderApp(<RegisterForm />);

  type('Nombre', 'Otra persona');
  type('Email', DEMO_USER.email);
  type('Contraseña', '12345678');
  type('Repetir contraseña', '12345678');
  fireEvent.click(screen.getByRole('button', { name: 'Crear cuenta' }));

  expect(
    await screen.findByText('Ya hay una cuenta con este email.', {}, WAIT),
  ).toBeTruthy();
  expect(screen.getByLabelText('Email').getAttribute('aria-invalid')).toBe(
    'true',
  );
  expect(getAccessToken()).toBeNull();
});

it('un token rechazado por la API (401) cierra la sesión', async () => {
  setAccessToken('token-que-el-backend-no-reconoce');
  pathname = '/mascotas';
  renderApp(<PetsPage />);

  await waitFor(
    () =>
      expect(router.replace).toHaveBeenCalledWith('/login?next=%2Fmascotas'),
    WAIT,
  );
  expect(getAccessToken()).toBeNull();
});

it('cerrar la sesión en otra pestaña la cierra también acá', async () => {
  const { accessToken } = await act(async () => {
    const { loginRequest } = await import('@/lib/auth');
    return loginRequest(DEMO_USER);
  });
  setAccessToken(accessToken);
  pathname = '/mascotas';
  renderApp(<PetsPage />);
  expect(await screen.findByText('Firulais', {}, WAIT)).toBeTruthy(); // mascota del usuario demo

  // Otra pestaña borró el token: el navegador avisa con un evento "storage".
  act(() => {
    window.localStorage.clear();
    window.dispatchEvent(new StorageEvent('storage', { key: null }));
  });
  await waitFor(() =>
    expect(router.replace).toHaveBeenCalledWith('/login?next=%2Fmascotas'),
  );
});
