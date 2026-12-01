/**
 * Invariantes del informe con vehículos generados al azar (semilla fija,
 * reproducible). Cada combinación de estados por bloque debe respetar:
 *  1. Un bloque faltante ⇒ informe incompleto y nunca un resumen tranquilizador.
 *  2. El resumen "no encontramos registros" solo aparece si todo llegó, nada está
 *     en conflicto y no hay hallazgos críticos, altos ni medios.
 *  3. Un dato no disponible nunca se rotula como "sin registros".
 *  4. Toda alerta trae una acción; el informe no lleva identificadores personales.
 *  5. Construir el informe nunca lanza una excepción.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildReport } from '../src/modules/reports/build-report.ts';
import { emptyVehicle } from '../../poc/src/normalize/common.ts';
import { detectContradictions } from '../../poc/src/orchestrator.ts';
import type { DataPoint, DataStatus, NormalizedVehicle, SourceRef } from '../../poc/src/types.ts';

function prng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const NOW = new Date('2026-11-27T12:00:00Z');
const STATUSES: DataStatus[] = ['reported', 'not_found', 'not_available', 'not_queried', 'conflicting', 'verified'];

function randomVehicle(rand: () => number, plate: string): NormalizedVehicle {
  const pick = <T>(xs: readonly T[]) => xs[Math.floor(rand() * xs.length)];
  const src: SourceRef = { provider: 'simulado', endpoint: '/mock', fetchedAt: new Date(NOW.getTime() - rand() * 5 * 86_400_000).toISOString(), mode: pick(['simulated', 'cache'] as const) };
  const dp = <T>(make: () => T): DataPoint<T> => {
    const status = pick(STATUSES);
    if (status === 'not_available' || status === 'not_queried') return { status, value: null, sources: [] };
    if (status === 'not_found') return { status, value: null, sources: [src] };
    if (status === 'conflicting') return { status, value: rand() < 0.5 ? null : make(), sources: [src, { ...src, provider: 'otro' }] };
    return { status, value: rand() < 0.1 ? null : make(), sources: [src] };
  };
  const date = () => (rand() < 0.15 ? null : new Date(NOW.getTime() + (rand() - 0.5) * 4 * 365 * 86_400_000).toISOString().slice(0, 10));
  const validity = () => {
    const d = date();
    return { validUntil: d, isValidAtQueryTime: d === null ? null : d >= NOW.toISOString().slice(0, 10) };
  };
  const v = emptyVehicle(plate);
  v.vehicleClass = dp(() => pick(['automovil', 'motocicleta', 'camioneta', 'otro'] as const));
  v.make = dp(() => 'MARCA');
  v.modelYear = dp(() => 1940 + Math.floor(rand() * 100));
  v.engineCc = dp(() => Math.floor(rand() * 5000));
  v.registrationStatus = dp(() => pick(['ACTIVO', 'CANCELADO', 'SUSPENDIDO']));
  v.registrationDate = dp(() => date() ?? 'fecha rara');
  v.soat = dp(validity);
  v.rtm = dp(validity);
  v.liens = dp(() => rand() < 0.3);
  v.legalLimitations = dp(() => rand() < 0.3);
  v.insuranceClaims = dp(() => Array.from({ length: Math.floor(rand() * 3) }, () => ({ date: date(), coverage: null, severity: pick(['mayor', 'menor', 'desconocida'] as const) })));
  v.totalLoss = dp(() => rand() < 0.2);
  v.theftReport = dp(() => rand() < 0.1);
  v.regrabado = dp(() => rand() < 0.1);
  if (rand() < 0.25) {
    // Variante "todo llegó y sin hallazgos", para ejercitar el resumen sin registros.
    const future = { validUntil: '2027-12-31', isValidAtQueryTime: true };
    v.registrationStatus = { status: 'reported', value: 'ACTIVO', sources: [src] };
    v.registrationDate = { status: 'reported', value: '2024-01-10', sources: [src] };
    v.modelYear = { status: 'reported', value: 2024, sources: [src] };
    v.vehicleClass = { status: 'reported', value: plate === 'SIM02M' ? 'motocicleta' : 'automovil', sources: [src] };
    v.soat = { status: 'reported', value: future, sources: [src] };
    v.rtm = rand() < 0.5 ? { status: 'reported', value: future, sources: [src] } : { status: 'not_found', value: null, sources: [src] };
    for (const k of ['liens', 'legalLimitations', 'totalLoss', 'theftReport', 'regrabado'] as const) v[k] = { status: 'not_found', value: false, sources: [src] };
    v.insuranceClaims = { status: 'not_found', value: [], sources: [src] };
  }
  // Campos personales inyectados: no deben llegar al informe.
  Object.assign(v, { ownerName: 'NOMBRE PRIVADO', noIdentificacion: '99887766', noVin: 'VIN-PRIVADO-123' });
  return v;
}

const KEY_BLOCKS: Array<keyof NormalizedVehicle> = ['registrationStatus', 'soat', 'rtm', 'liens', 'legalLimitations', 'insuranceClaims', 'totalLoss', 'theftReport'];

test('INV-01 a INV-05 con 3.000 vehículos aleatorios', () => {
  const rand = prng(20261127);
  const seen = { clean: 0, incomplete: 0, conflict: 0, critical: 0 };
  for (let i = 0; i < 3000; i++) {
    const plate = rand() < 0.8 ? 'SIM001' : 'SIM02M';
    const v = randomVehicle(rand, plate);
    const r = buildReport({ plate, vehicle: v, warnings: detectContradictions(plate, v), now: NOW });
    const ctx = `caso ${i}`;
    const gaps = KEY_BLOCKS.filter((k) => ['not_available', 'not_queried'].includes((v[k] as DataPoint<unknown>).status));
    const conflicts = KEY_BLOCKS.filter((k) => (v[k] as DataPoint<unknown>).status === 'conflicting');
    const clean = r.headline.tone === 'neutral';

    if (clean) seen.clean++;
    if (gaps.length > 0) seen.incomplete++;
    if (conflicts.length > 0) seen.conflict++;
    if (r.counts.critica > 0) seen.critical++;
    if (gaps.length > 0) {
      assert.equal(r.completeness, 'incompleto', ctx);
      assert.equal(r.missing.length, gaps.length, ctx);
      assert.equal(clean, false, ctx);
    }
    if (clean) {
      assert.equal(gaps.length, 0, ctx);
      assert.equal(conflicts.length, 0, ctx);
      assert.equal(r.counts.critica + r.counts.alta + r.counts.media, 0, ctx);
      assert.ok(r.alerts.every((a) => a.kind !== 'vacio_de_informacion' || a.code === 'PERITAJE'), ctx);
    }
    if (conflicts.length > 0) assert.ok(r.alerts.some((a) => a.code === 'CONFLICTO'), ctx);

    for (const it of [...r.registration, ...r.documents, ...r.legal, ...r.history]) {
      if (it.state === 'no_disponible' || it.state === 'no_consultado') {
        assert.equal(it.value, null, `${ctx} ${it.label}`);
        assert.equal(it.tone, 'unknown', `${ctx} ${it.label}`);
      }
      if (it.state === 'sin_registros') assert.notEqual(it.tone, 'unknown', `${ctx} ${it.label}`);
    }
    for (const a of r.alerts) assert.ok(a.action.length > 10, `${ctx} ${a.code}`);
    // INV-06 "Lo esencial": un dato faltante o en conflicto nunca se responde "Sí", y el semáforo
    // solo es verde cuando todas las respuestas son "Sí".
    assert.equal(r.checks.length, 8, ctx);
    const items = [r.registration[0], r.documents[0], r.documents[1], r.legal[0], r.legal[1], r.history[2], r.history[1], r.history[0]];
    r.checks.forEach((c, i) => {
      if (['no_disponible', 'no_consultado', 'en_conflicto'].includes(items[i].state)) assert.notEqual(c.answer, 'Sí', `${ctx} ${c.key}`);
      if (c.answer === 'Sí') assert.equal(c.tone, 'ok', `${ctx} ${c.key}`);
    });
    if (r.verdict.tone === 'ok') assert.ok(r.completeness === 'completo' && r.counts.critica + r.counts.alta + r.counts.media === 0, ctx);
    if (gaps.length > 0) assert.notEqual(r.verdict.tone, 'ok', ctx);
    const json = JSON.stringify(r);
    assert.doesNotMatch(json, /NOMBRE PRIVADO|99887766|VIN-PRIVADO|ownerName|noIdentificacion|noVin/, ctx);
  }
  // La muestra debe cubrir todos los tipos de caso, o la prueba no prueba nada.
  for (const [k, n] of Object.entries(seen)) assert.ok(n > 0, `sin casos de tipo ${k}`);
});
