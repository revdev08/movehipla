import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { loadConfig } from '../../modules/config/env.ts';
import { hasSession } from '../../modules/security/guard.ts';
import { isGated, safeNext } from '../../modules/security/session.ts';
import { LoginForm } from './LoginForm.tsx';

export const metadata: Metadata = { title: 'Acceso' };

export default async function AccesoPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeNext((await searchParams).next);
  const cfg = loadConfig();
  if (!isGated(cfg) || (await hasSession(cfg))) redirect(next);
  return (
    <section className="card">
      <h1>Ingresa para consultar</h1>
      <p>
        Esta página usa tu cuenta de PlacApi. Para que nadie más gaste tus créditos, solo se puede usar desde este equipo y con el
        código que aparece en la consola.
      </p>
      <LoginForm next={next} />
    </section>
  );
}
