import type { Metadata, Viewport } from 'next';
import Link from 'next/link';
import './globals.css';

export const metadata: Metadata = {
  title: 'Mascotas · Grupo 2',
  description: 'Seguimiento de mascotas con collar GPS y calidad de la señal.',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="es">
      <body>
        <header className="app-header">
          <div className="container app-header-inner">
            <Link href="/" className="brand">
              🐾 Mascotas
            </Link>
            <nav className="app-nav" aria-label="Principal">
              <Link href="/diagnostico">Diagnóstico</Link>
            </nav>
          </div>
        </header>
        <main className="container app-main">{children}</main>
      </body>
    </html>
  );
}
