/**
 * Fundamentos: configuración validada, logger con redacción, cabeceras de
 * seguridad y escaneo de secretos.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { loadConfig, ConfigError } from '../src/modules/config/env.ts';
import { createLogger } from '../src/modules/observability/logger.ts';
import { securityHeaders } from '../src/modules/config/security-headers.ts';
import { consultarPlaca } from '../src/modules/queries/query-service.ts';
import { DemoProvider } from '../src/modules/providers/demo-provider.ts';
import { scanDir, scanText } from '../scripts/scan-secrets.mjs';

test('FUN-01 configuración: valores por defecto y rechazo de valores inválidos', () => {
  assert.deepEqual(loadConfig({}), { vehicleProvider: 'simulated', demoLatencyMs: 1200, providerTimeoutMs: 8000, logLevel: 'info', saveFullResponse: false });
  assert.equal(loadConfig({ DEMO_LATENCY_MS: '0', LOG_LEVEL: 'silent' }).demoLatencyMs, 0);
  for (const env of [{ VEHICLE_PROVIDER: 'placapi' }, { DEMO_LATENCY_MS: '-1' }, { DEMO_LATENCY_MS: 'rápido' }, { PROVIDER_TIMEOUT_MS: '100' }, { PROVIDER_TIMEOUT_MS: '99999' }, { LOG_LEVEL: 'verbose' }]) {
    assert.throws(() => loadConfig(env), ConfigError, JSON.stringify(env));
  }
});

test('FUN-02 logger: JSON por línea, placa enmascarada, claves sensibles redactadas', async () => {
  const lines: string[] = [];
  const logger = createLogger('debug', (l) => lines.push(l));
  logger.info('prueba', { ownerName: 'NOMBRE PRIVADO', documento: '1234567890', nested: { noVin: 'ABCDEFGHIJKLMNOP' } });
  const r = await consultarPlaca('SIM003', { provider: new DemoProvider(1), backoffMs: () => 1, timeoutMs: 300, logger });
  assert.equal(r.kind, 'ok');
  const all = lines.join('\n');
  for (const l of lines) JSON.parse(l);
  assert.doesNotMatch(all, /NOMBRE PRIVADO|1234567890|ABCDEFGHIJKLMNOP/);
  assert.doesNotMatch(all, /SIM003/, 'la placa no se registra completa');
  const done = JSON.parse(lines.find((l) => l.includes('query.completed'))!);
  assert.equal(done.plate, '***003');
  assert.ok(done.correlationId && done.alertCodes.includes('PRENDA'));
  assert.equal(done.report, undefined, 'nunca se registra el informe');
});

test('FUN-03 logger: respeta el nivel', () => {
  const lines: string[] = [];
  const logger = createLogger('warn', (l) => lines.push(l));
  logger.info('no');
  logger.warn('si');
  assert.equal(lines.length, 1);
});

test('FUN-04 cabeceras de seguridad: CSP estricta en producción', () => {
  const prod = Object.fromEntries(securityHeaders(false).map((h) => [h.key, h.value]));
  assert.match(prod['Content-Security-Policy'], /default-src 'self'/);
  assert.match(prod['Content-Security-Policy'], /frame-ancestors 'none'/);
  assert.match(prod['Content-Security-Policy'], /object-src 'none'/);
  assert.doesNotMatch(prod['Content-Security-Policy'], /unsafe-eval/);
  assert.equal(prod['X-Frame-Options'], 'DENY');
  assert.equal(prod['X-Content-Type-Options'], 'nosniff');
  assert.ok(prod['Permissions-Policy']);
  const dev = Object.fromEntries(securityHeaders(true).map((h) => [h.key, h.value]));
  assert.match(dev['Content-Security-Policy'], /unsafe-eval/);
});

// Los valores falsos se arman por partes para que el propio escáner no los marque en este archivo.
const FAKE = {
  aws: 'AKIA' + 'ABCDEFGHIJKLMNOP',
  gh: 'ghp_' + 'a'.repeat(36),
  literal: 'PLACAPI_SANDBOX_KEY="' + 'pk_' + 'x1y2z3w4v5u6t7s8r9' + '"',
  header: "'x-api-key': '" + 'live_' + '0123456789abcdef' + "'",
  pem: '-----BEGIN ' + 'PRIVATE KEY-----',
};

test('FUN-05 escaneo de secretos: detecta llaves y no marca referencias a variables de entorno', () => {
  for (const [name, text] of Object.entries(FAKE)) assert.equal(scanText(text).length, 1, name);
  for (const ok of ['const key = process.env.PLACAPI_SANDBOX_KEY;', '$env:PLACAPI_SANDBOX_KEY="..."', "headers: { 'x-api-key': apiKey }", 'API_KEY="<tu-llave-aqui-de-prueba>"']) {
    assert.deepEqual(scanText(ok), [], ok);
  }
});

test('FUN-06 escaneo de secretos: recorre carpetas, marca .env y omite node_modules', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'scan-'));
  mkdirSync(path.join(dir, 'node_modules'));
  writeFileSync(path.join(dir, 'node_modules', 'x.js'), FAKE.aws);
  writeFileSync(path.join(dir, 'limpio.ts'), 'export const a = 1;');
  assert.deepEqual(scanDir(dir), []);
  writeFileSync(path.join(dir, '.env.local'), 'X=1');
  writeFileSync(path.join(dir, '.env.example'), 'X=1');
  writeFileSync(path.join(dir, 'filtrado.md'), `uso\n${FAKE.literal}\n`);
  const found = scanDir(dir).map((f: { file: string; line: number; rule: string }) => `${f.file}:${f.line}:${f.rule}`).sort();
  assert.deepEqual(found, ['.env.local:0:archivo-env', 'filtrado.md:2:credencial-literal']);
});
