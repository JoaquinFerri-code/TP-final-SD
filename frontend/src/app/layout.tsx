import type { Metadata, Viewport } from 'next';
import { Fredoka, Nunito } from 'next/font/google';
import { AppHeader } from '@/components/AppHeader';
import { SessionProvider } from '@/components/SessionProvider';
import { APP_NAME } from '@/lib/brand';
import './globals.css';

// Títulos: redondeada y gruesa. Texto común: sans legible. Se sirven desde la app (next/font).
const display = Fredoka({
  subsets: ['latin'],
  variable: '--font-display',
  display: 'swap',
});
const body = Nunito({
  subsets: ['latin'],
  variable: '--font-body',
  display: 'swap',
});

export const metadata: Metadata = {
  title: { default: APP_NAME, template: `%s · ${APP_NAME}` },
  description: 'Seguimiento de mascotas con collar GPS y calidad de la señal.',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#fff7ec' },
    { media: '(prefers-color-scheme: dark)', color: '#1c1512' },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="es" className={`${display.variable} ${body.variable}`}>
      <body>
        <SessionProvider>
          <AppHeader />
          <main className="container app-main">{children}</main>
        </SessionProvider>
      </body>
    </html>
  );
}
