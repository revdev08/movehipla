/**
 * Pruebas del MVP local (datos simulados). Ejecutar desde mvp/: npm test
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { consultarPlaca, type QueryOutcome } from '../src/modules/queries/query-service.ts';
import { DemoProvider, providerFromEnv } from '../src/modules/providers/demo-provider.ts';
import { buildReport } from '../src/modules/reports/build-report.ts';
import { DEMO_SCENARIOS } from '../src/modules/providers/scenarios.ts';
import type { ReportView } from '../src/modules/reports/types.ts';
import { emptyVehicle } from '../../poc/src/normalize/common.ts';

process.env.LOG_LEVEL = 'silent';

const fast = () => ({ provider: new DemoProvider(1), backoffMs: () => 1, timeoutMs: 500 });

async function report(plate: string): Promise<ReportView> {
  const r = await consultarPlaca(plate, fast());
  assert.equal(r.kind, 'ok', `${plate}: ${JSON.stringify(r)}`);
  return (r as Extract<QueryOutcome, { kind: 'ok' }>).report;
}

const allItems = (r: ReportView) => [...r.vehicle, ...r.registration, ...r.documents, ...r.legal, ...r.history];

test('MVP-01 placa de ejemplo llega al informe con datos simulados', async () => {
  const r = await report(' sim-001 ');
  assert.equal(r.plate, 'SIM001');
  assert.equal(r.dataMode, 'simulado');
  assert.match(r.dataNotice, /simulados/i);
  assert.equal(r.completeness, 'completo');
  assert.equal(r.registration[0].value, 'ACTIVO');
  assert.match(r.documents[0].value ?? '', /^Vigente hasta/);
  assert.equal(r.legal[0].state, 'sin_registros');
});

test('MVP-02 cada alerta trae una acción concreta; SIM003 alerta prenda y pérdida total', async () => {
  const r = await report('SIM003');
  const codes = r.alerts.map((a) => a.code);
  assert.ok(codes.includes('PRENDA'));
  assert.ok(codes.includes('PERDIDA-TOTAL'));
  for (const a of r.alerts) assert.ok(a.action.trim().length > 10, a.code);
  assert.match(r.alerts.find((a) => a.code === 'PRENDA')!.action, /paz y salvo/i);
  assert.equal(r.alerts[0].severity, 'alta', 'ordenadas por severidad');
});

test('MVP-03 placa inexistente devuelve not_found, no un error', async () => {
  const r = await consultarPlaca('SIM404', fast());
  assert.deepEqual(r, { kind: 'not_found', plate: 'SIM404' });
});

test('MVP-04 respuesta incompleta nunca se presenta como historial limpio', async () => {
  for (const plate of ['SIM207', 'SIM206']) {
    const r = await report(plate);
    assert.equal(r.completeness, 'incompleto', plate);
    assert.ok(r.missing.length > 0, plate);
    assert.match(r.headline.text, /incompleto/i, plate);
    assert.doesNotMatch(r.headline.text, /No encontramos registros/i, plate);
    assert.ok(r.alerts.some((a) => a.code === 'SIN-INFO'), plate);
  }
  const r = await report('SIM207');
  for (const label of ['Prendas (garantías mobiliarias)', 'Limitaciones a la propiedad', 'Revisión técnico-mecánica']) {
    const it = allItems(r).find((i) => i.label === label)!;
    assert.equal(it.state, 'no_disponible', label);
    assert.equal(it.value, null, label);
  }
});

test('MVP-05 distingue "no disponible" de "sin registros"', async () => {
  const complete = await report('SIM001');
  const partial = await report('SIM207');
  const liensOk = complete.legal[0];
  const liensGap = partial.legal[0];
  assert.equal(liensOk.state, 'sin_registros');
  assert.equal(liensOk.value, 'Sin prendas registradas');
  assert.equal(liensGap.state, 'no_disponible');
  assert.notEqual(liensOk.stateLabel, liensGap.stateLabel);
  assert.match(liensGap.note ?? '', /prendas/i);
});

test('MVP-06 error del proveedor se reintenta y termina en error recuperable', async () => {
  const r = await consultarPlaca('SIM503', fast());
  assert.equal(r.kind, 'provider_error');
  assert.equal((r as Extract<QueryOutcome, { kind: 'provider_error' }>).retryable, true);
});

test('MVP-07 validación: formato inválido, placas reales y la placa de referencia no se consultan', async () => {
  assert.equal((await consultarPlaca('ABC1234', fast())).kind, 'invalid');
  assert.equal((await consultarPlaca('<script>', fast())).kind, 'invalid');
  assert.equal((await consultarPlaca('R12345', fast())).kind, 'invalid');
  const provider = new DemoProvider(1);
  for (const plate of ['ABC123', 'XOS43H', 'ABC12D']) {
    const r = await consultarPlaca(plate, { ...fast(), provider });
    assert.equal(r.kind, 'out_of_demo', plate);
  }
});

// 'documents' es la sección SOAT/RTM del informe, no un documento de identidad.
const FORBIDDEN_KEY = /(nombre|name|apellido|documento|document|cedula|identificacion|propietario|owner|titular|vin|chasis|motor|serie|licencia|poliza|certificado|telefono|correo|email|direccion)/i;
function keysOf(x: unknown, out: string[] = []): string[] {
  if (Array.isArray(x)) x.forEach((y) => keysOf(y, out));
  else if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) { out.push(k); keysOf(v, out); }
  return out;
}

test('MVP-08 el informe no incluye identificadores de propietarios aunque el proveedor los envíe', async () => {
  for (const s of DEMO_SCENARIOS) {
    const r = await consultarPlaca(s.plate, fast());
    assert.deepEqual(keysOf(r).filter((k) => k !== 'documents' && FORBIDDEN_KEY.test(k)), [], s.plate);
  }
  // Vehículo con campos personales inyectados (simula un cambio de contrato del proveedor).
  const v = emptyVehicle('SIM001') as ReturnType<typeof emptyVehicle> & Record<string, unknown>;
  v.ownerName = 'NOMBRE SINTETICO';
  v.noIdentificacion = '1234567890';
  v.ownerCount = { status: 'reported', value: 3, sources: [] };
  const json = JSON.stringify(buildReport({ plate: 'SIM001', vehicle: v, warnings: [] }));
  assert.doesNotMatch(json, /NOMBRE SINTETICO|1234567890|ownerCount|propietarios":/);
});

test('MVP-09 el proveedor por defecto es el simulado y los modos PlacApi exigen llave', () => {
  assert.equal(providerFromEnv({}).environment, 'simulated');
  assert.throws(() => providerFromEnv({ VEHICLE_PROVIDER: 'placapi' }), /VEHICLE_PROVIDER debe ser uno de/);
  assert.throws(() => providerFromEnv({ VEHICLE_PROVIDER: 'placapi-sandbox' }), /PLACAPI_API_KEY/);
});
