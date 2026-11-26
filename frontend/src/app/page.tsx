import Link from 'next/link';

// Pantalla provisoria: F2 la reemplaza por el login y "Mis mascotas".
export default function HomePage() {
  return (
    <section className="card">
      <h1>Seguimiento de mascotas</h1>
      <p>
        Frontend del TP final (Grupo 2 · Calidad de GPS). Las pantallas de sesión, mascotas y mapa
        llegan en los pasos siguientes.
      </p>
      <p>
        <Link href="/diagnostico" className="button">
          Probar la conexión con el backend
        </Link>
      </p>
    </section>
  );
}
