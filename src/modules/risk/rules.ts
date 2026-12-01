/**
 * Motor de alertas del MVP.
 *
 * Parte del motor de la PoC (poc/src/engine/alerts.ts), que no se modifica, y
 * añade las reglas que el catálogo de docs/VEHICLE_ANALYSIS_ENGINE.md marca
 * como planificadas o que la PoC no cubre:
 *  - SOAT-SIN-REGISTRO, RTM-SIN-REGISTRO: la fuente confirma que no hay registros.
 *  - SOAT-PROXIMO, RTM-PROXIMA: vigencia que vence pronto.
 *  - VIGENCIA-SIN-FECHA: hay póliza o revisión, pero sin fecha de vencimiento.
 *  - SINIESTRO-MENOR: siniestros sin pérdida total.
 *  - CONFLICTO: dos fuentes discrepan sobre un dato (estado "conflicting").
 *  - DATO-ANTIGUO: datos de caché o con más de 24 horas.
 * Sin IA y sin puntaje numérico (ADR-008).
 */
import { evaluate, type Alert } from '../../../../poc/src/engine/alerts.ts';
import type { DataPoint, NormalizedVehicle } from '../../../../poc/src/types.ts';

export type { Alert };

export const ENGINE_VERSION = 'alerts-v1.1.0-mvp';

const DAY = 86_400_000;
const SOAT_SOON_DAYS = 30;
const RTM_SOON_DAYS = 60;
const STALE_HOURS = 24;

const ev = (d: DataPoint<unknown>) => d.sources.map((s) => `${s.provider}:${s.endpoint}${s.upstream ? ` (${s.upstream})` : ''}`);

function daysUntil(iso: string | null, now: Date): number | null {
  if (!iso) return null;
  const t = Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(t)) return null;
  const today = Date.parse(`${now.toISOString().slice(0, 10)}T00:00:00Z`);
  return Math.round((t - today) / DAY);
}

function yearsSince(iso: string | null, now: Date): number | null {
  if (!iso) return null;
  const t = Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(t)) return null;
  return (now.getTime() - t) / (365.25 * DAY);
}

/** Bloques que, si están en conflicto, deben bloquear cualquier lectura tranquilizadora. */
function conflictBlocks(v: NormalizedVehicle): Array<[string, DataPoint<unknown>]> {
  return [
    ['el estado de la matrícula', v.registrationStatus],
    ['el SOAT', v.soat],
    ['la revisión técnico-mecánica', v.rtm],
    ['las prendas', v.liens],
    ['las limitaciones a la propiedad', v.legalLimitations],
    ['los siniestros', v.insuranceClaims],
    ['la pérdida total', v.totalLoss],
    ['el reporte de hurto', v.theftReport],
    ['la clase del vehículo', v.vehicleClass],
  ];
}

export function extraRules(v: NormalizedVehicle, now: Date): Alert[] {
  const a: Alert[] = [];

  // SOAT
  if (v.soat.status === 'not_found') {
    a.push({ code: 'SOAT-SIN-REGISTRO', severity: 'media', title: 'La fuente no reporta SOAT', detail: 'No hay pólizas SOAT registradas para esta placa.', action: 'Pide al vendedor la póliza vigente o descuenta su costo del precio. Sin SOAT el vehículo no puede circular.', evidence: ev(v.soat), kind: 'riesgo_documental' });
  } else if (v.soat.value) {
    const d = daysUntil(v.soat.value.validUntil, now);
    if (v.soat.value.isValidAtQueryTime === true && d !== null && d <= SOAT_SOON_DAYS) {
      a.push({ code: 'SOAT-PROXIMO', severity: 'informativa', title: `SOAT vence en ${d} día${d === 1 ? '' : 's'}`, detail: `Vigencia hasta ${v.soat.value.validUntil}.`, action: 'Acuerda con el vendedor quién paga la renovación antes de cerrar el negocio.', evidence: ev(v.soat), kind: 'riesgo_documental' });
    }
    if (v.soat.value.isValidAtQueryTime === null) {
      a.push({ code: 'VIGENCIA-SIN-FECHA', severity: 'informativa', title: 'No se pudo determinar la vigencia del SOAT', detail: 'La fuente reporta pólizas, pero sin fecha de vencimiento.', action: 'Pide la póliza al vendedor y revisa su fecha de vencimiento.', evidence: ev(v.soat), kind: 'vacio_de_informacion' });
    }
  }

  // Revisión técnico-mecánica
  if (v.rtm.status === 'not_found') {
    const age = yearsSince(v.registrationDate.value, now);
    const moto = v.vehicleClass.value === 'motocicleta';
    const threshold = moto ? 2 : 5;
    const likelyRequired = age !== null && age >= threshold;
    a.push({
      code: 'RTM-SIN-REGISTRO',
      severity: likelyRequired ? 'media' : 'informativa',
      title: 'La fuente no reporta revisión técnico-mecánica',
      detail: likelyRequired
        ? `El vehículo fue matriculado hace más de ${threshold} años: por regla general ya debería tener revisión vigente.`
        : 'Puede ser normal si el vehículo es reciente y todavía no la requiere.',
      action: likelyRequired
        ? 'Pide el certificado de revisión vigente o descuenta el costo de la revisión y de posibles reparaciones.'
        : 'Confirma con la fecha de matrícula cuándo le corresponde la primera revisión.',
      evidence: ev(v.rtm),
      kind: 'riesgo_documental',
    });
  } else if (v.rtm.value) {
    const d = daysUntil(v.rtm.value.validUntil, now);
    if (v.rtm.value.isValidAtQueryTime === true && d !== null && d <= RTM_SOON_DAYS) {
      a.push({ code: 'RTM-PROXIMA', severity: 'informativa', title: `Revisión técnico-mecánica vence en ${d} día${d === 1 ? '' : 's'}`, detail: `Vigencia hasta ${v.rtm.value.validUntil}.`, action: 'Considera el costo de la revisión y de los arreglos que pueda exigir en la negociación.', evidence: ev(v.rtm), kind: 'riesgo_documental' });
    }
    if (v.rtm.value.isValidAtQueryTime === null) {
      a.push({ code: 'VIGENCIA-SIN-FECHA', severity: 'informativa', title: 'No se pudo determinar la vigencia de la revisión técnico-mecánica', detail: 'La fuente reporta revisiones, pero sin fecha de vencimiento.', action: 'Pide el certificado de revisión al vendedor y revisa su fecha de vencimiento.', evidence: ev(v.rtm), kind: 'vacio_de_informacion' });
    }
  }

  // Siniestros menores (la pérdida total la cubre la PoC).
  const claims = v.insuranceClaims.value ?? [];
  const minor = claims.filter((c) => c.severity !== 'mayor');
  if (minor.length > 0 && v.totalLoss.value !== true) {
    a.push({ code: 'SINIESTRO-MENOR', severity: 'media', title: `${minor.length} siniestro${minor.length === 1 ? '' : 's'} reportado${minor.length === 1 ? '' : 's'} por aseguradoras`, detail: 'Hubo reclamaciones sin pérdida total. Pueden indicar reparaciones de carrocería o mecánica.', action: 'Pide al vendedor los soportes de la reparación y que el peritaje revise carrocería y pintura.', evidence: ev(v.insuranceClaims), kind: 'riesgo_documental' });
  }

  // Conflictos entre fuentes: nunca se elige un ganador en silencio.
  for (const [label, dp] of conflictBlocks(v)) {
    if (dp.status === 'conflicting') {
      a.push({ code: 'CONFLICTO', severity: 'alta', title: `Las fuentes no coinciden sobre ${label}`, detail: dp.note ?? 'Dos fuentes reportan valores distintos.', action: 'No asumas ninguno de los dos valores. Verifícalo en el certificado de tradición antes de pagar.', evidence: ev(dp), kind: 'consistencia' });
    }
  }

  // Frescura de los datos.
  let oldest: number | null = null;
  let fromCache = false;
  for (const dp of Object.values(v)) {
    if (!dp || typeof dp !== 'object' || !('sources' in dp)) continue;
    for (const s of (dp as DataPoint<unknown>).sources) {
      const t = Date.parse(s.fetchedAt);
      if (!Number.isNaN(t) && (oldest === null || t < oldest)) oldest = t;
      if (s.mode === 'cache') fromCache = true;
    }
  }
  if (oldest !== null) {
    const hours = (now.getTime() - oldest) / 3_600_000;
    if (hours > STALE_HOURS) {
      const days = Math.floor(hours / 24);
      a.push({ code: 'DATO-ANTIGUO', severity: 'informativa', title: `Parte de los datos se consultó hace ${days} día${days === 1 ? '' : 's'}`, detail: fromCache ? 'La respuesta provino de una copia guardada (caché) del proveedor.' : 'La fuente entregó datos con fecha anterior a esta consulta.', action: 'Antes de pagar, confirma SOAT, prendas y limitaciones con un certificado de tradición reciente.', evidence: [], kind: 'vacio_de_informacion' });
    }
  }

  return a;
}

const SEVERITY_ORDER = ['critica', 'alta', 'media', 'informativa'] as const;

/** Reglas de la PoC más las del MVP, ordenadas por severidad. */
export function evaluateReport(v: NormalizedVehicle, warnings: string[], now: Date): Alert[] {
  const base = evaluate(v, warnings);
  // El recordatorio de peritaje de la PoC va siempre al final.
  const peritaje = base.filter((x) => x.code === 'PERITAJE');
  const rest = [...base.filter((x) => x.code !== 'PERITAJE'), ...extraRules(v, now)];
  rest.sort((x, y) => SEVERITY_ORDER.indexOf(x.severity) - SEVERITY_ORDER.indexOf(y.severity));
  return [...rest, ...peritaje];
}
