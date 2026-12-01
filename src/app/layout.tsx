import type { Metadata } from 'next';
import Link from 'next/link';
import './globals.css';
import { BANNER, uiMode } from '../modules/config/ui-mode.ts';
import { loadConfig } from '../modules/config/env.ts';
import { hasSession } from '../modules/security/guard.ts';
import { isGated } from '../modules/security/session.ts';
import { salir } from './acceso/actions.ts';

// El modo de datos se lee al atender cada solicitud, no al compilar.
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Informe vehicular (MVP local)',
  description: 'Qué verificar antes de comprar un carro usado en Colombia. Versión local.',
  robots: { index: false, follow: false },
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const { mode } = uiMode();
  const cfg = loadConfig();
  const showLogout = isGated(cfg) && (await hasSession(cfg));
  return (
    <html lang="es-CO">
      <body>
        <div className={`sim-banner banner-${mode}`} role="note">
          {BANNER[mode]}
        </div>
        <header className="topbar">
          <Link href="/" className="brand">
            Informe vehicular
          </Link>
          <span className="topbar-tag">MVP local</span>
          {showLogout ? (
            <form action={salir}>
              <button type="submit" className="link-btn">
                Cerrar sesión
              </button>
            </form>
          ) : null}
        </header>
        <main className="container">{children}</main>
        <footer className="footer">Informe vehicular · MVP local</footer>
      </body>
    </html>
  );
}
