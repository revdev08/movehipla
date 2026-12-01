/**
 * Contrato de cada placa de demostración: resultado, completitud y alertas
 * obligatorias (definidas en src/modules/providers/scenarios.ts).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { consultarPlaca } from '../src/modules/queries/query-service.ts';
import { DemoProvider } from '../src/modules/providers/demo-provider.ts';
import { DEMO_SCENARIOS } from '../src/modules/providers/scenarios.ts';
import { normalizePlate } from '../../poc/src/plate.ts';

process.env.LOG_LEVEL = 'silent';
const fast = () => ({ provider: new DemoProvider(1), backoffMs: () => 1, timeoutMs: 300 });

test('ESC-00 el catálogo no repite placas y todas tienen formato válido', () => {
  const plates = DEMO_SCENARIOS.map((s) => s.plate);
  assert.equal(new Set(plates).size, plates.length);
  for (const p of plates) assert.equal(normalizePlate(p).ok, true, p);
  assert.ok(DEMO_SCENARIOS.filter((s) => s.featured).length >= 1);
});

for (const s of DEMO_SCENARIOS) {
  test(`ESC ${s.plate} ${s.title}`, async () => {
    const r = await consultarPlaca(s.plate, fast());
    assert.equal(r.kind, s.expect.outcome);
    if (r.kind !== 'ok') return;
    const codes = r.report.alerts.map((a) => a.code);
    if (s.expect.completeness) assert.equal(r.report.completeness, s.expect.completeness);
    for (const c of s.expect.alerts ?? []) assert.ok(codes.includes(c), `${s.plate}: falta ${c} en [${codes}]`);
    assert.equal(codes.at(-1), 'PERITAJE', 'el recordatorio de peritaje va al final');
  });
}

test('ESC-90 una placa SIM fuera del catálogo es "inexistente", no un informe', async () => {
  assert.equal((await consultarPlaca('SIM999', fast())).kind, 'not_found');
  assert.equal((await consultarPlaca('SIM55X', fast())).kind, 'not_found');
});

test('ESC-91 los errores no recuperables no se reintentan y los recuperables sí', async () => {
  for (const [plate, retryable] of [['SIM401', false], ['SIM402', false], ['SIM429', true], ['SIM503', true], ['SIM408', true]] as const) {
    const provider = new DemoProvider(1);
    const r = await consultarPlaca(plate, { ...fast(), provider });
    assert.equal(r.kind, 'provider_error', plate);
    if (r.kind === 'provider_error') {
      assert.equal(r.retryable, retryable, plate);
      assert.match(r.reference, /^[0-9a-f]{8}$/);
      assert.doesNotMatch(r.message, /credencial|crédito|auth|401|402/i, 'sin detalles técnicos para el comprador');
    }
  }
});

test('ESC-92 hallazgos críticos encabezan el informe y el resumen lo dice', async () => {
  for (const plate of ['SIM301', 'SIM409']) {
    const r = await consultarPlaca(plate, fast());
    assert.equal(r.kind, 'ok');
    if (r.kind === 'ok') {
      assert.equal(r.report.alerts[0].severity, 'critica', plate);
      assert.equal(r.report.headline.tone, 'bad', plate);
    }
  }
});

test('ESC-93 conflicto entre fuentes: no se muestra como "sin prendas"', async () => {
  const r = await consultarPlaca('SIM308', fast());
  assert.equal(r.kind, 'ok');
  if (r.kind === 'ok') {
    const liens = r.report.legal[0];
    assert.equal(liens.state, 'en_conflicto');
    assert.doesNotMatch(liens.value ?? '', /Sin prendas/);
    assert.notEqual(r.report.headline.tone, 'neutral');
  }
});

test('ESC-94 vigencias sin fecha no se muestran como vigentes ni vencidas', async () => {
  const r = await consultarPlaca('SIM307', fast());
  assert.equal(r.kind, 'ok');
  if (r.kind === 'ok') {
    for (const d of r.report.documents) {
      assert.doesNotMatch(d.value ?? '', /Vigente|Vencid/, d.label);
      assert.equal(d.tone, 'unknown', d.label);
    }
  }
});

test('ESC-95 datos antiguos o vigencias sin fecha impiden el resumen tranquilizador', async () => {
  for (const plate of ['SIM306', 'SIM307']) {
    const r = await consultarPlaca(plate, fast());
    assert.equal(r.kind, 'ok');
    if (r.kind === 'ok') {
      assert.equal(r.report.headline.tone, 'unknown', plate);
      assert.match(r.report.headline.text, /datos por confirmar/, plate);
    }
  }
});
