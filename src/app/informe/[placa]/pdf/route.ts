/**
 * GET /informe/PLACA/pdf: descarga el informe en PDF.
 *
 * - Exige la misma sesión que las páginas (además del proxy).
 * - En modo real nunca consulta al proveedor: solo usa el informe ya pagado
 *   en esta sesión del servidor. Si no existe, responde 404 sin gastar créditos.
 * - El PDF se arma con el mismo ReportView (lista de permitidos) que ve el navegador.
 */
import { normalizePlate } from '../../../../../../poc/src/plate.ts';
import { loadConfig } from '../../../../modules/config/env.ts';
import { consultarPlaca, resultadoGuardado } from '../../../../modules/queries/query-service.ts';
import { pdfFileName, renderReportPdf } from '../../../../modules/reports/pdf.ts';
import { hasSession } from '../../../../modules/security/guard.ts';

export const dynamic = 'force-dynamic';

const text = (status: number, body: string) =>
  new Response(body, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });

export async function GET(_req: Request, { params }: { params: Promise<{ placa: string }> }) {
  const cfg = loadConfig();
  if (!(await hasSession(cfg))) return text(401, 'Sesión requerida.');
  const v = normalizePlate(decodeURIComponent((await params).placa).slice(0, 20));
  if (!v.ok || !v.normalized || !v.inScope) return text(400, 'Placa no válida.');

  const outcome = cfg.vehicleProvider === 'placapi-live' ? resultadoGuardado(v.normalized) : await consultarPlaca(v.normalized, { config: cfg });
  if (!outcome || outcome.kind !== 'ok') return text(404, 'No hay un informe disponible para esta placa. Consulta primero la placa en la página.');

  const pdf = await renderReportPdf(outcome.report);
  return new Response(new Uint8Array(pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${pdfFileName(outcome.report)}"`,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
