'use client';

/**
 * Estado de la sesión para toda la app: token, usuario (`GET /auth/me`) y
 * variantes del backend (`GET /capabilities`).
 *
 * - Al cargar la página, si hay token guardado, recupera el usuario y las variantes.
 * - `login` / `register` guardan el token y hacen lo mismo; si algo falla, el
 *   error llega al formulario y no queda un token a medias.
 * - Si la sesión se cierra (botón "Salir", un `401` de la API u otra pestaña),
 *   pasa a `anonymous` y `RequireAuth` lleva al login.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  fetchMe,
  fetchVariants,
  loginRequest,
  registerRequest,
  type LoginData,
  type RegisterData,
} from '@/lib/auth';
import {
  clearSession,
  getAccessToken,
  onSessionChange,
  setAccessToken,
} from '@/lib/session';
import type { AuthToken, User } from '@/lib/types';

export type SessionState =
  | { status: 'loading' }
  | { status: 'anonymous' }
  | { status: 'authenticated'; user: User; variants: string[] }
  /** Había token pero no se pudo comprobar (sin conexión, error del servidor). */
  | { status: 'error'; error: unknown; retry: () => void };

export type SessionValue = SessionState & {
  login: (data: LoginData) => Promise<void>;
  register: (data: RegisterData) => Promise<void>;
  logout: () => void;
};

const SessionContext = createContext<SessionValue | null>(null);

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<SessionState>({ status: 'loading' });
  /** Token cuya sesión está cargada o cargándose; descarta respuestas viejas. */
  const current = useRef<string | null>(null);

  const load = useCallback(async (token: string) => {
    current.current = token;
    const [user, variants] = await Promise.all([fetchMe(), fetchVariants()]);
    if (current.current === token)
      setState({ status: 'authenticated', user, variants });
  }, []);

  const restore = useCallback(
    (token: string) => {
      setState({ status: 'loading' });
      load(token).catch((error) => {
        if (current.current !== token) return;
        // Un 401 ya cerró la sesión en `lib/api`: no hay nada que reintentar.
        if (getAccessToken() !== token) setState({ status: 'anonymous' });
        else setState({ status: 'error', error, retry: () => restore(token) });
      });
    },
    [load],
  );

  useEffect(() => {
    const token = getAccessToken();
    if (token) restore(token);
    else setState({ status: 'anonymous' });

    return onSessionChange((next) => {
      if (next === null) {
        current.current = null;
        setState({ status: 'anonymous' });
      } else if (next !== current.current) {
        restore(next); // entró en otra pestaña
      }
    });
  }, [restore]);

  const start = useCallback(
    async (auth: AuthToken) => {
      current.current = auth.accessToken; // así el aviso de `setAccessToken` no recarga dos veces
      setAccessToken(auth.accessToken);
      try {
        await load(auth.accessToken);
      } catch (error) {
        if (getAccessToken() === auth.accessToken) clearSession();
        throw error;
      }
    },
    [load],
  );

  const value = useMemo<SessionValue>(
    () => ({
      ...state,
      login: async (data) => start(await loginRequest(data)),
      register: async (data) => start(await registerRequest(data)),
      logout: clearSession,
    }),
    [state, start],
  );

  return (
    <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
  );
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error('useSession se usa dentro de <SessionProvider>.');
  return value;
}

/**
 * `true` solo si hay sesión y el backend anunció la variante en `/capabilities`.
 * Las pantallas de una variante se muestran únicamente con esto en `true`.
 */
export function useHasVariant(variant: string): boolean {
  const session = useSession();
  return (
    session.status === 'authenticated' && session.variants.includes(variant)
  );
}
