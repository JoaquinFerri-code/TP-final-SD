/**
 * Configuración pública del frontend. Todo lo que está acá llega al navegador:
 * nunca agregar secretos (en particular, nunca OVENBIRD_CLIENT_SECRET).
 *
 * Next reemplaza `process.env.NEXT_PUBLIC_*` al compilar, por eso cada variable
 * se nombra completa (no se puede leer con una clave dinámica).
 */
export type AppConfig = {
  /** URL base del backend, con el prefijo `/api/v1` y sin `/` final. */
  apiUrl: string;
  /** URL de Ovenbird Cloud para `@ovenbird/react`. */
  ovenbirdUrl: string;
  /** `true` = las llamadas a la API las responden los datos de prueba (`lib/mocks`). */
  useMocks: boolean;
};

const DEFAULT_API_URL = 'http://localhost:3001/api/v1';
const DEFAULT_OVENBIRD_URL = 'https://iotplatform.ovenbirdconsulting.com.ar';

function withoutTrailingSlash(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

export function getConfig(): AppConfig {
  return {
    apiUrl: withoutTrailingSlash(
      process.env.NEXT_PUBLIC_API_URL || DEFAULT_API_URL,
    ),
    ovenbirdUrl: withoutTrailingSlash(
      process.env.NEXT_PUBLIC_OVENBIRD_URL || DEFAULT_OVENBIRD_URL,
    ),
    useMocks: process.env.NEXT_PUBLIC_USE_MOCKS === 'true',
  };
}
