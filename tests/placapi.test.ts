/**
 * Proveedor PlacApi del MVP con respuestas grabadas (sin red, sin llave real).
 * Verifica: modos sandbox y real, cobro por endpoint, presupuesto, placas
 * autorizadas, un solo intento, no repetir placas, hurto y evidencia redactada.
 */
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { loadConfig, ConfigError } from '../src/modules/config/env.ts';
import { readdirSync as lsDir } from 'node:fs';
import { loadRaw, loadReport } from '../src/modules/storage/report-store.ts';
import { consultarPlaca, estadoConsultaReal, respuestaCompleta, MIN_MS_BETWEEN_LIVE, resetLiveStateForTests, resultadoGuardado } from '../src/modules/queries/query-service.ts';
import { PlacApiReportProvider, countTramites } from '../src/modules/providers/placapi-provider.ts';
import { normalizeReporteHurto } from '../src/modules/providers/placapi-hurto.ts';
import { CreditLedger } from '../src/modules/providers/credit-ledger.ts';
import { createLogger } from '../src/modules/observability/logger.ts';
import type { HttpResponse } from '../../poc/src/http.ts';

const FIXTURE = JSON.parse(readFileSync(new URL('../../poc/tests/fixtures/placapi-consulta-placa-ejemplo.json', import.meta.url), 'utf8'));
const KEY = 'llave-de-prueba-' + 'no-real-123456';
const CODE = 'PRUEBA-ACCESO-2026';
process.env.POC_ALLOW_PRODUCTION = 'si-autorizado-por-escrito';

const resp = (status: number, body: unknown): HttpResponse => ({ status, headers: new Headers(), body, rawText: JSON.stringify(body), latencyMs: 5 });
const consultaLive = () => {
  const b = structuredClone(FIXTURE);
  delete b.sandbox;
  delete b._nota;
  b.mode = 'live';
  b.fetchedAt = '2026-11-30T21:00:00.000Z';
  b.data.solicitudes = [
    { noSolicitud: '1', fechaSolicitud: '01/01/2020', estado: 'AUTORIZADA', tramitesRealizados: 'TRASPASO, CAMBIO DE COLOR', entidad: 'X' },
    { noSolicitud: '2', fechaSolicitud: '01/01/2022', estado: 'AUTORIZADA', tramitesRealizados: 'TRASPASO', entidad: 'X' },
    { noSolicitud: '3', fechaSolicitud: '01/01/2023', estado: 'AUTORIZADA', tramitesRealizados: 'Juan Perez 1234567', entidad: 'X' },
  ];
  return b;
};
const hurtoOk = { source: 'hurto', status: 'ok', mode: 'live', data: { placa: 'ABC123', reportadoHurto: false, denunciaHurtoActiva: false, totalRegistros: 0, registros: [] } };
const hurtoDanger = { source: 'hurto', status: 'danger', mode: 'live', data: { placa: 'ABC123', reportadoHurto: true, denunciaHurtoActiva: true, totalRegistros: 1, registros: [{ noticiaCriminal: '110016000000202300001', delitos: 'HURTO' }] } };

type Handler = (endpoint: string) => HttpResponse | Promise<HttpResponse>;
function fakePost(handler: Handler) {
  const calls: Array<{ endpoint: string; headers: Record<string, string> }> = [];
  const post = (async (url: string, _payload: unknown, headers: Record<string, string>) => {
    const endpoint = new URL(url).pathname;
    calls.push({ endpoint, headers });
    return handler(endpoint);
  }) as unknown as ConstructorParameters<typeof PlacApiReportProvider>[0]['post'];
  return { post, calls };
}

const allOk: Handler = (e) => (e === '/api/consulta-placa' ? resp(200, consultaLive()) : e === '/api/perdida-total' ? resp(404, { error: 'Sin resultado', code: 'consulta_sin_resultado' }) : resp(200, hurtoOk));

function liveSetup(handler: Handler, envExtra: Record<string, string> = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'placapi-'));
  const config = loadConfig({
    VEHICLE_PROVIDER: 'placapi-live',
    PLACAPI_API_KEY: KEY, APP_ACCESS_CODE: CODE,
    POC_ALLOW_PRODUCTION: 'si-autorizado-por-escrito',
    AUTHORIZED_PLATES: 'ABC123, xyz-98a',
    PLACAPI_CREDIT_BUDGET: '30',
    LOG_LEVEL: 'silent',
    ...envExtra,
  });
  const { post, calls } = fakePost(handler);
  const provider = new PlacApiReportProvider({ environment: 'production', apiKey: KEY, post });
  const ledger = new CreditLedger(path.join(dir, 'ledger.json'));
  const lines: string[] = [];
  const logger = createLogger('debug', (l) => lines.push(l));
  return { config, provider, ledger, calls, dir, lines, opts: { config, provider, ledger, logger, evidenceDir: path.join(dir, 'evidencia'), storeDir: false as const } };
}

beforeEach(() => resetLiveStateForTests());

test('PA-01 configuración: el modo real exige confirmación, llave, placas autorizadas y presupuesto', () => {
  const base = { VEHICLE_PROVIDER: 'placapi-live', PLACAPI_API_KEY: KEY, APP_ACCESS_CODE: CODE, POC_ALLOW_PRODUCTION: 'si-autorizado-por-escrito', AUTHORIZED_PLATES: 'ABC123', PLACAPI_CREDIT_BUDGET: '26' };
  assert.equal(loadConfig(base).live?.creditBudget, 26);
  assert.equal(loadConfig(base).live?.maxCreditsPerQuery, 13);
  for (const [k, v] of [['POC_ALLOW_PRODUCTION', 'si'], ['PLACAPI_API_KEY', ''], ['AUTHORIZED_PLATES', ''], ['AUTHORIZED_PLATES', 'XOS43H'], ['AUTHORIZED_PLATES', 'ABC1234'], ['PLACAPI_CREDIT_BUDGET', ''], ['PLACAPI_CREDIT_BUDGET', '0']]) {
    assert.throws(() => loadConfig({ ...base, [k]: v }), ConfigError, `${k}=${v}`);
  }
  assert.throws(() => loadConfig({ VEHICLE_PROVIDER: 'placapi-sandbox' }), /PLACAPI_API_KEY/);
  assert.equal(loadConfig({ VEHICLE_PROVIDER: 'placapi-sandbox', PLACAPI_API_KEY: KEY, APP_ACCESS_CODE: CODE }).providerTimeoutMs, 30_000);
});

test('PA-02 sandbox: informe completo con hurto y siniestros, 0 créditos y evidencia sin llave ni placa', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'sbx-'));
  const config = loadConfig({ VEHICLE_PROVIDER: 'placapi-sandbox', PLACAPI_API_KEY: KEY, APP_ACCESS_CODE: CODE, LOG_LEVEL: 'silent' });
  const { post, calls } = fakePost((e) => (e === '/api/consulta-placa' ? resp(200, FIXTURE) : e === '/api/perdida-total' ? resp(404, { code: 'consulta_sin_resultado' }) : resp(200, { ...hurtoOk, mode: 'live' })));
  const provider = new PlacApiReportProvider({ environment: 'sandbox', apiKey: KEY, post });
  const r = await consultarPlaca('ABC123', { config, provider, evidenceDir: dir });
  assert.equal(r.kind, 'ok');
  if (r.kind !== 'ok') return;
  assert.equal(r.report.dataMode, 'sandbox');
  assert.equal(r.report.history.find((i) => i.label === 'Reporte de hurto')?.state, 'sin_registros');
  assert.equal(r.report.history[0].state, 'sin_registros');
  assert.deepEqual(calls.map((c) => c.endpoint), ['/api/consulta-placa', '/api/perdida-total', '/api/reporte-hurto']);
  assert.ok(calls.every((c) => c.headers['x-api-key'] === KEY));
  const files = readdirSync(dir);
  assert.equal(files.length, 1);
  const ev = readFileSync(path.join(dir, files[0]), 'utf8');
  assert.doesNotMatch(ev, new RegExp(KEY));
  assert.doesNotMatch(ev, /ABC123/);
  assert.equal(JSON.parse(ev).creditsCharged, 0);
  assert.doesNotMatch(ev, /SINTETICO0000000V|ROJO/, 'sin valores del vehículo');
});

test('PA-03 real: cobra según la respuesta, registra en el libro y no vuelve a cobrar la misma placa', async () => {
  const s = liveSetup(allOk);
  const r1 = await consultarPlaca('abc-123', s.opts);
  assert.equal(r1.kind, 'ok');
  if (r1.kind === 'ok') assert.equal(r1.report.dataMode, 'real');
  assert.equal(s.calls.length, 3);
  // 10 (consulta) + 1 (hurto) + 1 (404 de pérdida total, peor caso documentado) = 12
  assert.equal(s.ledger.spent(), 12);
  // Recargar la página: no llama al proveedor.
  const r2 = await consultarPlaca('ABC123', s.opts);
  assert.equal(r2.kind, 'ok');
  assert.equal(s.calls.length, 3);
  // Reinicio del servidor (se pierde la memoria): el libro impide repetir en 24 h.
  resetLiveStateForTests();
  const r3 = await consultarPlaca('ABC123', s.opts);
  assert.equal(r3.kind, 'out_of_demo');
  if (r3.kind === 'out_of_demo') assert.match(r3.message, /últimas 24 horas/);
  assert.equal(s.calls.length, 3);
  const ev = readdirSync(path.join(s.dir, 'evidencia'));
  const doc = JSON.parse(readFileSync(path.join(s.dir, 'evidencia', ev[0]), 'utf8'));
  assert.deepEqual(doc.tramites, { TRASPASO: 2, 'CAMBIO DE COLOR': 1, '(OTRO)': 1 });
  assert.equal(doc.plate, '***123');
  assert.ok(s.lines.every((l) => !l.includes(KEY) && !l.includes('ABC123')));
});

test('PA-04 real: dos clics simultáneos pagan una sola vez', async () => {
  const s = liveSetup(async (e) => {
    await new Promise((r) => setTimeout(r, 20));
    return allOk(e);
  });
  const [a, b] = await Promise.all([consultarPlaca('ABC123', s.opts), consultarPlaca('ABC123', s.opts)]);
  assert.equal(a.kind, 'ok');
  assert.equal(b.kind, 'ok');
  assert.equal(s.calls.filter((c) => c.endpoint === '/api/consulta-placa').length, 1);
});

test('PA-05 real: placa no autorizada y presupuesto agotado no llaman al proveedor', async () => {
  const s = liveSetup(allOk, { PLACAPI_CREDIT_BUDGET: '20' });
  assert.equal((await consultarPlaca('DEF456', s.opts)).kind, 'out_of_demo');
  assert.equal((await consultarPlaca('XOS43H', s.opts)).kind, 'out_of_demo');
  assert.equal(s.calls.length, 0);
  assert.equal((await consultarPlaca('ABC123', s.opts)).kind, 'ok');
  const r = await consultarPlaca('XYZ98A', s.opts);
  assert.equal(r.kind, 'out_of_demo');
  if (r.kind === 'out_of_demo') assert.match(r.message, /Presupuesto/);
  assert.equal(s.calls.length, 3);
});

test('PA-06 real: un timeout no se reintenta, no ofrece reintento y cuenta el peor caso', async () => {
  const s = liveSetup((e) => {
    if (e === '/api/consulta-placa') throw Object.assign(new Error('timeout'), { name: 'TimeoutError' });
    return allOk(e);
  });
  const r = await consultarPlaca('ABC123', s.opts);
  assert.equal(r.kind, 'provider_error');
  if (r.kind === 'provider_error') assert.equal(r.retryable, false);
  assert.equal(s.calls.length, 1);
  assert.equal(s.ledger.spent(), 10);
});

test('PA-07 real: sin créditos en PlacApi (402) se informa sin cobrar', async () => {
  const s = liveSetup(() => resp(402, { error: 'sin saldo', code: 'no_credits' }));
  const r = await consultarPlaca('ABC123', s.opts);
  assert.equal(r.kind, 'provider_error');
  assert.equal(s.ledger.spent(), 0);
});

test('PA-08 real: placa sin registro (404) es "inexistente" y cuenta 1 crédito como peor caso', async () => {
  const s = liveSetup(() => resp(404, { error: 'no registrado', code: 'vehiculo_no_registrado' }));
  const r = await consultarPlaca('ABC123', s.opts);
  assert.equal(r.kind, 'not_found');
  assert.equal(s.ledger.spent(), 1);
  assert.equal(s.calls.length, 1);
});

test('PA-09 hurto activo genera alerta crítica; hurto caído deja el informe incompleto', async () => {
  const s1 = liveSetup((e) => (e === '/api/reporte-hurto' ? resp(200, hurtoDanger) : allOk(e)));
  const r1 = await consultarPlaca('ABC123', s1.opts);
  assert.equal(r1.kind, 'ok');
  if (r1.kind === 'ok') {
    assert.equal(r1.report.alerts[0].code, 'HURTO');
    assert.doesNotMatch(JSON.stringify(r1.report), /110016000000202300001/, 'sin la noticia criminal');
  }
  resetLiveStateForTests();
  const s2 = liveSetup((e) => (e === '/api/reporte-hurto' ? resp(502, { code: 'source_error' }) : allOk(e)));
  const r2 = await consultarPlaca('ABC123', s2.opts);
  assert.equal(r2.kind, 'ok');
  if (r2.kind === 'ok') {
    assert.equal(r2.report.completeness, 'incompleto');
    assert.ok(r2.report.missing.includes('reporte de hurto'));
  }
});

test('PA-10 pérdida total: solo "consulta_sin_resultado" cuenta como sin siniestros', async () => {
  const s = liveSetup((e) => (e === '/api/perdida-total' ? resp(404, { code: 'vehiculo_no_registrado' }) : allOk(e)));
  const r = await consultarPlaca('ABC123', s.opts);
  assert.equal(r.kind, 'ok');
  if (r.kind === 'ok') assert.ok(r.report.missing.includes('siniestros'));
});

test('PA-11 normalización de hurto tolerante a SI/NO y estados desconocidos', () => {
  const src = { provider: 'placapi', endpoint: '/api/reporte-hurto', fetchedAt: '2026-11-30T00:00:00Z', mode: 'live' as const };
  assert.equal(normalizeReporteHurto({ status: 'ok', data: { denunciaHurtoActiva: 'NO', totalRegistros: 0 } }, src).theftReport.status, 'not_found');
  assert.equal(normalizeReporteHurto({ status: 'ok', data: { denunciaHurtoActiva: 'SI' } }, src).theftReport.value, true);
  assert.equal(normalizeReporteHurto({ status: 'raro' }, src).theftReport.status, 'not_available');
  assert.equal(normalizeReporteHurto(null, src).theftReport.status, 'not_available');
  const archived = normalizeReporteHurto({ status: 'ok', data: { denunciaHurtoActiva: false, reportadoHurto: true, totalRegistros: 2 } }, src).theftReport;
  assert.equal(archived.status, 'reported');
  assert.equal(archived.value, false);
  assert.match(archived.note ?? '', /2 registros/);
});

test('PA-12 trámites: solo nombres de trámite, nunca otros textos', () => {
  assert.deepEqual(countTramites({ data: { solicitudes: [{ tramitesRealizados: 'TRASPASO' }, { tramitesRealizados: 'CC 1234567' }, {}] } }), { TRASPASO: 1, '(OTRO)': 1, '(SIN TRÁMITE)': 1 });
  assert.equal(countTramites({ data: {} }), undefined);
});

test('PA-13 placa de referencia: bloqueada por defecto, permitida solo con autorización explícita', async () => {
  const base = { VEHICLE_PROVIDER: 'placapi-live', PLACAPI_API_KEY: KEY, APP_ACCESS_CODE: CODE, POC_ALLOW_PRODUCTION: 'si-autorizado-por-escrito', PLACAPI_CREDIT_BUDGET: '26', LOG_LEVEL: 'silent' };
  assert.throws(() => loadConfig({ ...base, AUTHORIZED_PLATES: 'XOS43H' }), /ALLOW_REFERENCE_PLATE/);
  assert.throws(() => loadConfig({ ...base, AUTHORIZED_PLATES: 'XOS43H', ALLOW_REFERENCE_PLATE: 'si' }), /ALLOW_REFERENCE_PLATE/);
  const config = loadConfig({ ...base, AUTHORIZED_PLATES: 'XOS43H', ALLOW_REFERENCE_PLATE: 'si-es-mi-vehiculo' });
  assert.equal(config.live?.allowReferencePlate, true);
  const dir = mkdtempSync(path.join(tmpdir(), 'ref-'));
  const ledger = new CreditLedger(path.join(dir, 'l.json'));
  // Proveedor sin la autorización: se niega aunque la configuración la permita.
  const blocked = fakePost(allOk);
  const r1 = await consultarPlaca('XOS43H', { config, ledger, evidenceDir: false, storeDir: false, provider: new PlacApiReportProvider({ environment: 'production', apiKey: KEY, post: blocked.post }) });
  assert.equal(r1.kind, 'provider_error');
  assert.equal(blocked.calls.length, 0);
  assert.equal(ledger.spent(), 0);
  resetLiveStateForTests();
  const allowed = fakePost(allOk);
  const r2 = await consultarPlaca('XOS43H', { config, ledger, evidenceDir: false, storeDir: false, provider: new PlacApiReportProvider({ environment: 'production', apiKey: KEY, post: allowed.post, allowReferencePlate: true }) });
  assert.equal(r2.kind, 'ok');
  assert.equal(allowed.calls.length, 3);
});

test('PA-14 real: la página solo lee lo guardado; sin consulta previa no hay nada que mostrar', async () => {
  const s = liveSetup(allOk);
  assert.equal(resultadoGuardado('ABC123'), null);
  const st0 = estadoConsultaReal('ABC123', { config: s.config, ledger: s.ledger })!;
  assert.deepEqual(
    { authorized: st0.authorized, alreadyHave: st0.alreadyHave, repeatBlocked: st0.repeatBlocked, spent: st0.spent, maxCost: st0.maxCost, budgetOk: st0.budgetOk },
    { authorized: true, alreadyHave: false, repeatBlocked: false, spent: 0, maxCost: 13, budgetOk: true },
  );
  assert.equal(estadoConsultaReal('DEF456', { config: s.config, ledger: s.ledger })!.authorized, false);
  assert.equal(s.calls.length, 0, 'mostrar la confirmación no llama al proveedor');
  await consultarPlaca('ABC123', s.opts);
  assert.equal(resultadoGuardado('abc 123')?.kind, 'ok');
  const st1 = estadoConsultaReal('ABC123', { config: s.config, ledger: s.ledger })!;
  assert.equal(st1.alreadyHave, true);
  assert.equal(st1.repeatBlocked, true);
  assert.equal(st1.spent, 12);
});

test('PA-15 real: pausa mínima entre consultas reales', async () => {
  resetLiveStateForTests(MIN_MS_BETWEEN_LIVE);
  const s = liveSetup(allOk);
  assert.equal((await consultarPlaca('ABC123', s.opts)).kind, 'ok');
  const r = await consultarPlaca('XYZ98A', s.opts);
  assert.equal(r.kind, 'out_of_demo');
  if (r.kind === 'out_of_demo') assert.match(r.message, /Espera unos segundos/);
  assert.equal(s.calls.length, 3);
  // El rechazo también queda visible sin volver a consultar.
  assert.equal(resultadoGuardado('XYZ98A'), null, 'un rechazo por pausa no se guarda como resultado');
});

test('PA-16 real: el informe pagado se guarda cifrado y se reabre tras reiniciar sin volver a pagar', async () => {
  const s = liveSetup(allOk);
  const store = path.join(s.dir, 'informes');
  const opts = { ...s.opts, storeDir: store };
  const r1 = await consultarPlaca('ABC123', opts);
  assert.equal(r1.kind, 'ok');
  assert.equal(s.calls.length, 3);
  const files = lsDir(store);
  assert.equal(files.length, 1);
  const raw = readFileSync(path.join(store, files[0]), 'utf8');
  assert.doesNotMatch(raw, /ABC123|SINTETICO|ROJO|MARCA/i, 'el archivo está cifrado y su nombre no revela la placa');
  assert.doesNotMatch(files[0], /ABC123/);
  assert.equal(loadReport('ABC123', 'otra-llave-distinta-000000', store), null, 'sin la llave no se puede leer');

  // Reinicio del servidor: la memoria se pierde, pero el informe se reabre desde disco.
  resetLiveStateForTests();
  assert.equal(resultadoGuardado('ABC123', Date.now(), { config: s.config, storeDir: store })?.kind, 'ok');
  resetLiveStateForTests();
  const r2 = await consultarPlaca('ABC123', opts);
  assert.equal(r2.kind, 'ok');
  if (r2.kind === 'ok') assert.match(r2.report.savedNotice ?? '', /sin volver a consultar/);
  assert.equal(s.calls.length, 3, 'no volvió a llamar al proveedor');
  assert.equal(s.ledger.spent(), 12, 'no volvió a cobrar');
  resetLiveStateForTests();
  assert.equal(estadoConsultaReal('ABC123', { config: s.config, ledger: s.ledger, storeDir: store })!.alreadyHave, true);
});

test('PA-17 modo validación: guarda cifrada la respuesta completa, fuera de la evidencia y del log', async () => {
  const s = liveSetup(allOk, { SAVE_FULL_RESPONSE: 'si' });
  assert.equal(s.config.saveFullResponse, true);
  const { post, calls } = fakePost(allOk);
  const provider = new PlacApiReportProvider({ environment: 'production', apiKey: KEY, post, keepRaw: true });
  const rawDir = path.join(s.dir, 'respuestas');
  const r = await consultarPlaca('ABC123', { ...s.opts, provider, rawDir });
  assert.equal(r.kind, 'ok');
  assert.equal(calls.length, 3);
  const files = lsDir(rawDir);
  assert.equal(files.length, 1);
  assert.doesNotMatch(readFileSync(path.join(rawDir, files[0]), 'utf8'), /ABC123|SINTETICO/, "cifrado");
  const saved = loadRaw('ABC123', KEY, rawDir)!;
  assert.equal(saved.mode, 'real');
  assert.equal(saved.outcome, 'ok');
  assert.deepEqual(saved.responses.map((x) => x.endpoint).sort(), ['/api/consulta-placa', '/api/perdida-total', '/api/reporte-hurto']);
  const full = saved.responses.find((x) => x.endpoint === '/api/consulta-placa')!;
  assert.deepEqual(full.body, consultaLive(), 'el JSON llega completo, sin normalizar');
  assert.equal(loadRaw('ABC123', 'otra-llave-distinta-000000', rawDir), null);
  assert.equal(respuestaCompleta('abc-123', { config: s.config, rawDir })?.plate, 'ABC123');
  // Nada de la respuesta completa en evidencia ni en el log.
  const ev = lsDir(path.join(s.dir, 'evidencia')).map((f) => readFileSync(path.join(s.dir, 'evidencia', f), 'utf8')).join('\n');
  assert.doesNotMatch(ev, /"raw"|responses/);
  assert.doesNotMatch(s.lines.join("\n"), /"raw"|"body"|SINTETICO|ABC123/);

  // Sin el modo activado no se guarda nada aunque el proveedor conserve el cuerpo.
  resetLiveStateForTests();
  const off = liveSetup(allOk);
  assert.equal(off.config.saveFullResponse, false);
  const p2 = new PlacApiReportProvider({ environment: 'production', apiKey: KEY, post: fakePost(allOk).post, keepRaw: true });
  const offDir = path.join(off.dir, 'respuestas');
  await consultarPlaca('ABC123', { ...off.opts, provider: p2, rawDir: offDir });
  assert.throws(() => lsDir(offDir));
  assert.throws(() => loadConfig({ VEHICLE_PROVIDER: 'placapi-sandbox', PLACAPI_API_KEY: KEY, APP_ACCESS_CODE: CODE, SAVE_FULL_RESPONSE: 'tal vez' }), ConfigError);
});
