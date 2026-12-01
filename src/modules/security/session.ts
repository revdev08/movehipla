/**
 * Acceso a la aplicación en los modos PlacApi (sandbox y real).
 *
 * - El código de acceso (APP_ACCESS_CODE) lo genera el script de arranque en
 *   cada inicio y solo vive en la consola. Nunca se guarda en un archivo.
 * - La sesión es una cookie firmada con HMAC-SHA256. La clave de firma se
 *   deriva de la llave de PlacApi y del código de acceso: al reiniciar con un
 *   código nuevo, todas las sesiones anteriores dejan de valer.
 * - Sin estado compartido: el proxy y las páginas verifican la cookie con la
 *   misma función, cada uno por su cuenta (defensa en profundidad).
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { AppConfig } from '../config/env.ts';

export const SESSION_COOKIE = 'mv_sesion';
export const SESSION_TTL_SECONDS = 8 * 3600;

export function isGated(cfg: AppConfig): boolean {
  return cfg.vehicleProvider !== 'simulated';
}

export function sessionSecret(cfg: AppConfig): Buffer {
  if (!cfg.placapiApiKey || !cfg.accessCode) throw new Error('sessionSecret sin configuración de acceso');
  return createHash('sha256').update(`mvehipla-sesion-v1|${cfg.placapiApiKey}|${cfg.accessCode}`).digest();
}

function mac(secret: Buffer, payload: string): string {
  return createHmac('sha256', secret).update(payload).digest('base64url');
}

export function createSessionToken(secret: Buffer, nowMs = Date.now()): string {
  const exp = Math.floor(nowMs / 1000) + SESSION_TTL_SECONDS;
  const payload = `v1.${exp}.${randomBytes(12).toString('base64url')}`;
  return `${payload}.${mac(secret, payload)}`;
}

export function verifySessionToken(token: string | undefined | null, secret: Buffer, nowMs = Date.now()): boolean {
  if (!token || token.length > 200) return false;
  const parts = token.split('.');
  if (parts.length !== 4 || parts[0] !== 'v1' || !/^\d{1,12}$/.test(parts[1])) return false;
  const payload = parts.slice(0, 3).join('.');
  const expected = Buffer.from(mac(secret, payload));
  const given = Buffer.from(parts[3]);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return false;
  return Number(parts[1]) * 1000 > nowMs;
}

/** Comparación en tiempo constante (se comparan los hash para igualar longitudes). */
export function accessCodeMatches(input: string, cfg: AppConfig): boolean {
  if (!cfg.accessCode) return false;
  const norm = (s: string) => createHash('sha256').update(s.trim().toUpperCase().replace(/[\s-]/g, '')).digest();
  return timingSafeEqual(norm(String(input ?? '').slice(0, 100)), norm(cfg.accessCode));
}

/** Solo se atiende en localhost: evita que otro equipo de la red o un DNS rebinding use la sesión. */
export function isLocalHost(hostHeader: string | null | undefined): boolean {
  if (!hostHeader) return false;
  const host = hostHeader.toLowerCase().replace(/:\d+$/, '');
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
}

/**
 * Límite de intentos fallidos del código de acceso: tras `max` fallos en la
 * ventana, se bloquea el ingreso hasta que pase `lockMs`.
 */
export class LoginLimiter {
  private failures: number[] = [];
  private lockedUntil = 0;
  private readonly max: number;
  private readonly windowMs: number;
  private readonly lockMs: number;
  constructor(max = 5, windowMs = 15 * 60_000, lockMs = 15 * 60_000) {
    this.max = max;
    this.windowMs = windowMs;
    this.lockMs = lockMs;
  }

  lockedFor(now = Date.now()): number {
    return Math.max(0, this.lockedUntil - now);
  }

  fail(now = Date.now()): void {
    this.failures = this.failures.filter((t) => now - t < this.windowMs);
    this.failures.push(now);
    if (this.failures.length >= this.max) {
      this.lockedUntil = now + this.lockMs;
      this.failures = [];
    }
  }

  success(): void {
    this.failures = [];
  }
}

/** Ruta interna segura para volver después del ingreso (evita redirecciones abiertas). */
export function safeNext(raw: unknown): string {
  const s = typeof raw === 'string' ? raw : '';
  return /^\/(?!\/)[A-Za-z0-9/_\-]{0,60}$/.test(s) && !s.startsWith('/acceso') ? s : '/';
}
