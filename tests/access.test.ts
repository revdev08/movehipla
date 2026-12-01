/**
 * Protección de la página en modos PlacApi: código de acceso, sesión firmada,
 * límite de intentos, solo localhost y una sola vía que gasta créditos.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { loadConfig, describeConfig } from '../src/modules/config/env.ts';
import {
  accessCodeMatches,
  createSessionToken,
  isGated,
  isLocalHost,
  LoginLimiter,
  safeNext,
  sessionSecret,
  SESSION_TTL_SECONDS,
  verifySessionToken,
} from '../src/modules/security/session.ts';

const KEY = 'llave-de-prueba-' + 'no-real-123456';
const env = { VEHICLE_PROVIDER: 'placapi-sandbox', PLACAPI_API_KEY: KEY, APP_ACCESS_CODE: 'abcd-efgh-jkmn', LOG_LEVEL: 'silent' };

test('AC-01 los modos PlacApi exigen código de acceso; el simulado no', () => {
  assert.throws(() => loadConfig({ ...env, APP_ACCESS_CODE: '' }), /APP_ACCESS_CODE/);
  assert.throws(() => loadConfig({ ...env, APP_ACCESS_CODE: 'corto' }), /APP_ACCESS_CODE/);
  const cfg = loadConfig(env);
  assert.equal(isGated(cfg), true);
  assert.equal(isGated(loadConfig({})), false);
  const described = JSON.stringify(describeConfig(cfg));
  assert.doesNotMatch(described, /ABCD|EFGH|llave/i, 'el código y la llave no se registran');
});

test('AC-02 código: ignora mayúsculas, espacios y guiones; rechaza el resto', () => {
  const cfg = loadConfig(env);
  assert.equal(accessCodeMatches('ABCD-EFGH-JKMN', cfg), true);
  assert.equal(accessCodeMatches(' abcd efgh jkmn ', cfg), true);
  assert.equal(accessCodeMatches('ABCD-EFGH-JKMX', cfg), false);
  assert.equal(accessCodeMatches('', cfg), false);
});

test('AC-03 sesión firmada: válida, caduca, no se puede alterar y cambia con el código', () => {
  const cfg = loadConfig(env);
  const secret = sessionSecret(cfg);
  const now = Date.now();
  const t = createSessionToken(secret, now);
  assert.equal(verifySessionToken(t, secret, now), true);
  assert.equal(verifySessionToken(t, secret, now + (SESSION_TTL_SECONDS + 1) * 1000), false);
  const parts = t.split('.');
  const longer = [parts[0], String(Number(parts[1]) + 99999), parts[2], parts[3]].join('.');
  assert.equal(verifySessionToken(longer, secret, now), false, 'no se puede extender la caducidad');
  assert.equal(verifySessionToken(t.slice(0, -2) + 'xx', secret, now), false);
  assert.equal(verifySessionToken(undefined, secret, now), false);
  assert.equal(verifySessionToken('basura', secret, now), false);
  const other = sessionSecret(loadConfig({ ...env, APP_ACCESS_CODE: 'otro-codigo-nuevo' }));
  assert.equal(verifySessionToken(t, other, now), false, 'reiniciar con otro código invalida las sesiones');
});

test('AC-04 cinco fallos bloquean el ingreso 15 minutos', () => {
  const l = new LoginLimiter();
  const t0 = 1_000_000;
  for (let i = 0; i < 4; i++) l.fail(t0 + i);
  assert.equal(l.lockedFor(t0 + 5), 0);
  l.fail(t0 + 5);
  assert.ok(l.lockedFor(t0 + 6) > 14 * 60_000);
  assert.equal(l.lockedFor(t0 + 16 * 60_000), 0);
});

test('AC-05 solo localhost y sin redirecciones abiertas', () => {
  for (const h of ['localhost:3000', '127.0.0.1:3000', 'LOCALHOST', '[::1]:3000']) assert.equal(isLocalHost(h), true, h);
  for (const h of ['192.168.1.20:3000', 'evil.com', 'localhost.evil.com', '', null]) assert.equal(isLocalHost(h), false, String(h));
  assert.equal(safeNext('/confirmar/ABC123'), '/confirmar/ABC123');
  for (const bad of ['//evil.com', 'https://evil.com', '/\\evil', '/acceso', undefined, '/x?y=1']) assert.equal(safeNext(bad), '/', String(bad));
});

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = path.join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

test('AC-06 solo tres lugares llaman al proveedor: la acción de confirmar (POST), y el informe y el PDF fuera del modo real', () => {
  const root = new URL('../src/app', import.meta.url).pathname;
  const callers = walk(root)
    .filter((f) => /\.tsx?$/.test(f) && /consultarPlaca\(/.test(readFileSync(f, 'utf8')))
    .map((f) => path.relative(root, f).split(path.sep).join('/'))
    .sort();
  assert.deepEqual(callers, ['confirmar/[placa]/actions.ts', 'informe/[placa]/page.tsx', 'informe/[placa]/pdf/route.ts']);
  const pdfRoute = readFileSync(path.join(root, 'informe/[placa]/pdf/route.ts'), 'utf8');
  assert.match(pdfRoute, /hasSession[\s\S]*placapi-live' \? resultadoGuardado/, 'el PDF en modo real solo usa lo ya consultado');
  const informe = readFileSync(path.join(root, 'informe/[placa]/page.tsx'), 'utf8');
  assert.match(informe, /placapi-live[\s\S]*resultadoGuardado[\s\S]*else[\s\S]*consultarPlaca\(/, 'en modo real el informe solo lee lo guardado');
  const action = readFileSync(path.join(root, 'confirmar/[placa]/actions.ts'), 'utf8');
  assert.match(action, /^'use server'/);
  assert.match(action, /hasSession[\s\S]*acepto[\s\S]*consultarPlaca\(/, 'sesión y confirmación antes de consultar');
  const proxy = readFileSync(new URL('../src/proxy.ts', import.meta.url), 'utf8');
  assert.match(proxy, /isLocalHost/);
  assert.match(proxy, /verifySessionToken/);
});
