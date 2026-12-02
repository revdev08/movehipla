'use server';

import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { loadConfig } from '../../modules/config/env.ts';
import { createLogger } from '../../modules/observability/logger.ts';
import {
  accessCodeMatches,
  createSessionToken,
  isGated,
  isLocalHost,
  LoginLimiter,
  safeNext,
  SESSION_COOKIE,
  SESSION_TTL_SECONDS,
  sessionSecret,
} from '../../modules/security/session.ts';

const limiter = new LoginLimiter();

export interface LoginState {
  error?: string;
}

export async function ingresar(_prev: LoginState, form: FormData): Promise<LoginState> {
  const cfg = loadConfig();
  const log = createLogger(cfg.logLevel);
  const next = safeNext(form.get('next'));
  if (!isGated(cfg)) redirect(next);
  if (!isLocalHost((await headers()).get('host'))) return { error: 'Solo se puede ingresar desde este equipo.' };

  const wait = limiter.lockedFor();
  if (wait > 0) {
    return { error: `Demasiados intentos fallidos. Espera ${Math.ceil(wait / 60_000)} minutos o reinicia el servidor con un código nuevo.` };
  }
  if (!accessCodeMatches(String(form.get('codigo') ?? ''), cfg)) {
    limiter.fail();
    log.warn('auth.failed', {});
    await new Promise((r) => setTimeout(r, 600));
    return { error: 'Código incorrecto. Es el APP_ACCESS_CODE de tu .env.local o el que muestra la consola.' };
  }
  limiter.success();
  (await cookies()).set(SESSION_COOKIE, createSessionToken(sessionSecret(cfg)), {
    httpOnly: true,
    sameSite: 'strict',
    secure: false, // localhost por HTTP; con HTTPS al desplegar debe ser true
    path: '/',
    maxAge: SESSION_TTL_SECONDS,
  });
  log.info('auth.ok', {});
  redirect(next);
}

export async function salir(): Promise<void> {
  (await cookies()).delete(SESSION_COOKIE);
  redirect('/acceso');
}
