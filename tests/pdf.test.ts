/**
 * Informe en PDF: se genera para todos los escenarios con informe, con
 * el semáforo y "Lo esencial", y el nombre del archivo no expone datos.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { consultarPlaca } from '../src/modules/queries/query-service.ts';
import { loadConfig } from '../src/modules/config/env.ts';
import { DEMO_SCENARIOS } from '../src/modules/providers/scenarios.ts';
import { pdfFileName, renderReportPdf } from '../src/modules/reports/pdf.ts';

const config = loadConfig({ DEMO_LATENCY_MS: '0', LOG_LEVEL: 'silent' });

test('PDF-01 cada escenario con informe produce un PDF válido', async () => {
  const ok = DEMO_SCENARIOS.filter((s) => s.expect.outcome === 'ok');
  assert.ok(ok.length >= 10);
  for (const s of ok) {
    const o = await consultarPlaca(s.plate, { config, backoffMs: () => 0 });
    assert.equal(o.kind, 'ok', s.plate);
    if (o.kind !== 'ok') continue;
    const pdf = await renderReportPdf(o.report);
    assert.equal(pdf.subarray(0, 5).toString('latin1'), '%PDF-', s.plate);
    assert.ok(pdf.length > 5000, s.plate);
    assert.match(pdfFileName(o.report), /^informe-[A-Z0-9]{6}-\d{4}-\d{2}-\d{2}\.pdf$/);
  }
});

test('PDF-02 lenguaje para el comprador: sin códigos técnicos del proveedor', async () => {
  for (const plate of ['SIM207', 'SIM206', 'SIM305']) {
    const o = await consultarPlaca(plate, { config, backoffMs: () => 0 });
    assert.equal(o.kind, 'ok');
    if (o.kind !== 'ok') continue;
    const visible = JSON.stringify([o.report.checks, o.report.alerts.map((a) => a.detail), o.report.history, o.report.legal, o.report.documents]);
    assert.doesNotMatch(visible, /\([a-z0-9]+_[a-z0-9_]+\)/, plate);
    assert.equal(o.report.verdict.tone === 'ok', false, `${plate}: incompleto nunca en verde`);
    assert.match(o.report.noRiskText, /faltan datos/);
  }
});

test('PDF-03 pasos accionables: cada riesgo dice cómo resolverlo y los enlaces solo van a sitios oficiales', async () => {
  const OFFICIAL = new Set(['www.fcm.org.co', 'www.runt.gov.co']);
  for (const s of DEMO_SCENARIOS.filter((x) => x.expect.outcome === 'ok')) {
    const o = await consultarPlaca(s.plate, { config, backoffMs: () => 0 });
    if (o.kind !== 'ok') continue;
    for (const a of o.report.alerts.filter((x) => x.kind !== 'vacio_de_informacion')) {
      if (a.severity === 'informativa') continue;
      assert.ok(a.how && a.how.length > 20, `${s.plate} ${a.code} sin "cómo"`);
    }
    const links = [...o.report.alerts.map((a) => a.link), ...o.report.beforeBuying.map((b) => b.link)].filter(Boolean);
    for (const l of links) {
      const u = new URL(l!.url);
      assert.equal(u.protocol, 'https:');
      assert.ok(OFFICIAL.has(u.hostname), `${s.plate}: enlace no oficial ${u.hostname}`);
    }
    assert.equal(o.report.beforeBuying.length, 4);
    assert.ok(o.report.beforeBuying.every((b) => b.how.length > 20));
  }
});
