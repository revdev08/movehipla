/**
 * Verificación de sesión dentro de páginas y Server Actions. Repite la
 * comprobación del proxy (src/proxy.ts) para que ninguna ruta que gaste
 * créditos dependa de una sola capa.
 */
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { loadConfig, type AppConfig } from '../config/env.ts';
import { isGated, isLocalHost, SESSION_COOKIE, sessionSecret, verifySessionToken } from './session.ts';

export async function hasSession(cfg: AppConfig = loadConfig()): Promise<boolean> {
  if (!isGated(cfg)) return true;
  const h = await headers();
  if (!isLocalHost(h.get('host'))) return false;
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return verifySessionToken(token, sessionSecret(cfg));
}

export async function requireSession(nextPath = '/'): Promise<void> {
  if (!(await hasSession())) redirect(`/acceso?next=${encodeURIComponent(nextPath)}`);
}
