import { redirect } from 'next/navigation';

// La entrada es "Mis mascotas"; sin sesión, RequireAuth lleva al login.
export default function HomePage() {
  redirect('/mascotas');
}
