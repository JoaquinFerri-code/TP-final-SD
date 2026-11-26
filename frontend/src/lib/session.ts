/**
 * Guarda el accessToken de la sesión. Es el único lugar que lo lee o lo escribe.
 *
 * En el navegador usa localStorage (sobrevive a recargar la página); en el servidor
 * o si localStorage no está disponible, queda en memoria. Avisa a los suscriptores
 * cada vez que la sesión cambia, para que la interfaz (F2) reaccione, por ejemplo
 * llevando al login cuando la API responde 401.
 */
const STORAGE_KEY = 'tp-mascotas.accessToken';

type Listener = (token: string | null) => void;

const listeners = new Set<Listener>();
let memoryToken: string | null = null;

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null; // por ejemplo, almacenamiento bloqueado por el navegador
  }
}

function notify(token: string | null): void {
  listeners.forEach((listener) => listener(token));
}

export function getAccessToken(): string | null {
  const store = storage();
  return store ? store.getItem(STORAGE_KEY) : memoryToken;
}

export function setAccessToken(token: string): void {
  const store = storage();
  if (store) store.setItem(STORAGE_KEY, token);
  else memoryToken = token;
  notify(token);
}

/** Cierra la sesión: borra el token y avisa a los suscriptores. */
export function clearSession(): void {
  const store = storage();
  if (store) store.removeItem(STORAGE_KEY);
  memoryToken = null;
  notify(null);
}

/** Se suscribe a los cambios de sesión. Devuelve la función para desuscribirse. */
export function onSessionChange(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
