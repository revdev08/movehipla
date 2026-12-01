/**
 * Normalización de POST /api/reporte-hurto de PlacApi (1 crédito con respuesta,
 * incluso sin registros). Contrato tomado de https://placapi.com/docs/reporte-hurto
 * (consultado el 2026-11-30): `status` = "danger" con denuncia de hurto activa,
 * "ok" sin registros; `data.reportadoHurto`, `data.denunciaHurtoActiva`,
 * `data.totalRegistros`, `data.registros[]`.
 *
 * Pendiente de validar con una respuesta real. Solo se usan banderas y
 * conteos: nunca la noticia criminal, delitos, seccional ni otros detalles.
 */
import type { DataPoint, NormalizedVehicle, SourceRef } from '../../../../poc/src/types.ts';

type Json = Record<string, unknown>;

function flag(v: unknown): boolean | null {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0;
  if (typeof v === 'string') {
    const s = v.trim().toUpperCase();
    if (['SI', 'SÍ', 'S', 'TRUE', '1', 'ACTIVA', 'ACTIVO'].includes(s)) return true;
    if (['NO', 'N', 'FALSE', '0', ''].includes(s)) return false;
  }
  return null;
}

export function normalizeReporteHurto(body: unknown, src: SourceRef): { theftReport: DataPoint<boolean>; warnings: string[] } {
  const root = (body ?? {}) as Json;
  const data = (root.data ?? null) as Json | null;
  const status = typeof root.status === 'string' ? root.status.toLowerCase() : null;
  const warnings: string[] = [];
  if (!data && !status) {
    return { theftReport: { status: 'not_available', value: null, sources: [src], note: 'La fuente de hurto respondió sin datos reconocibles.' }, warnings };
  }
  const active = flag(data?.denunciaHurtoActiva);
  const reportedFlag = flag(data?.reportadoHurto);
  const total = typeof data?.totalRegistros === 'number' ? data.totalRegistros : Array.isArray(data?.registros) ? data.registros.length : null;

  const isTheft = status === 'danger' || active === true;
  if (status === 'ok' && active === true) warnings.push('La fuente de hurto marca estado "ok" pero reporta una denuncia activa.');

  if (isTheft) {
    return { theftReport: { status: 'reported', value: true, sources: [src], note: 'La fuente reporta una denuncia de hurto activa.' }, warnings };
  }
  if (status === 'ok' || active === false) {
    const extra = total && total > 0
      ? `La fuente tiene ${total} registro${total === 1 ? '' : 's'} sin denuncia de hurto activa${reportedFlag ? ' (hubo un reporte de hurto ya no activo)' : ''}. Pide el certificado de tradición.`
      : undefined;
    return {
      theftReport: total && total > 0
        ? { status: 'reported', value: false, sources: [src], note: extra }
        : { status: 'not_found', value: false, sources: [src] },
      warnings,
    };
  }
  return { theftReport: { status: 'not_available', value: null, sources: [src], note: `Estado de la fuente de hurto no reconocido: ${status ?? 'sin estado'}.` }, warnings };
}

export function mergeHurto(v: NormalizedVehicle, body: unknown, src: SourceRef): NormalizedVehicle {
  const { theftReport, warnings } = normalizeReporteHurto(body, src);
  v.theftReport = theftReport;
  v.providerWarnings.push(...warnings);
  return v;
}
