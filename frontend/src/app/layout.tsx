import type { Metadata, Viewport } from 'next';
import { AppHeader } from '@/components/AppHeader';
import { SessionProvider } from '@/components/SessionProvider';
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
        <SessionProvider>
          <AppHeader />
          <main className="container app-main">{children}</main>
        </SessionProvider>
      </body>
    </html>
  );
}
