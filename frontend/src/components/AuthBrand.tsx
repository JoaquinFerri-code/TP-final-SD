/** Bienvenida con el logo y el nombre de la app, arriba del login y del registro. */
import { APP_NAME, APP_TAGLINE } from '@/lib/brand';
import { BrandMark } from './Icons';

export function AuthBrand() {
  return (
    <div className="auth-brand">
      <BrandMark size={64} />
      <p className="auth-brand-name">{APP_NAME}</p>
      <p className="auth-brand-tagline">{APP_TAGLINE}</p>
    </div>
  );
}
