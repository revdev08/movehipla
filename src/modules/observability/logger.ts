/**
 * Logger estructurado (una línea JSON por evento) con redacción.
 *
 * - Todo el contexto pasa por redactDeep de la PoC: claves como nombre,
 *   documento, VIN, motor o póliza nunca se escriben en claro.
 * - La placa se registra enmascarada (solo los 3 últimos caracteres).
 * - Nunca se registra el informe completo ni la respuesta del proveedor.
 */
import { maskId, redactDeep } from '../../../../poc/src/redact.ts';
import type { LogLevel } from '../config/env.ts';

const ORDER: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40, silent: 100 };

export type LogSink = (line: string) => void;

export interface Logger {
  debug(event: string, ctx?: Record<string, unknown>): void;
  info(event: string, ctx?: Record<string, unknown>): void;
  warn(event: string, ctx?: Record<string, unknown>): void;
  error(event: string, ctx?: Record<string, unknown>): void;
}

export function maskPlate(plate: string): string {
  return maskId(plate);
}

export function createLogger(level: LogLevel = 'info', sink: LogSink = (l) => process.stdout.write(l + '\n')): Logger {
  const emit = (lvl: Exclude<LogLevel, 'silent'>, event: string, ctx: Record<string, unknown> = {}) => {
    if (ORDER[lvl] < ORDER[level]) return;
    const safe = redactDeep(ctx) as Record<string, unknown>;
    sink(JSON.stringify({ ts: new Date().toISOString(), level: lvl, event, ...safe }));
  };
  return {
    debug: (e, c) => emit('debug', e, c),
    info: (e, c) => emit('info', e, c),
    warn: (e, c) => emit('warn', e, c),
    error: (e, c) => emit('error', e, c),
  };
}
