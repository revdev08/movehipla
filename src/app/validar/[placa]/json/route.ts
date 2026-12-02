/**
 * GET /validar/PLACA/json: descarga la respuesta completa guardada.
 * Exige sesión; solo lee el archivo cifrado y nunca consulta al proveedor.
 */
import { normalizePlate } from '../../../../../../poc/src/plate.ts';
import { loadConfig } from '../../../../modules/config/env.ts';
import { respuestaCompleta } from '../../../../modules/queries/query-service.ts';
import { hasSession } from '../../../../modules/security/guard.ts';

export const dynamic = 'force-dynamic';

const text = (status: number, body: string) =>
  new Response(body, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });

export async function GET(_req: Request, { params }: { params: Promise<{ placa: string }> }) {
  const cfg = loadConfig();
  if (!(await hasSession(cfg))) return text(401, 'Sesión requerida.');
  const v = normalizePlate(decodeURIComponent((await params).placa).slice(0, 20));
  if (!v.ok || !v.normalized) return text(400, 'Placa no válida.');
  const saved = respuestaCompleta(v.normalized, { config: cfg });
  if (!saved) return text(404, 'No hay respuesta completa guardada para esta placa.');
  const day = saved.savedAt.slice(0, 10);
  return new Response(JSON.stringify(saved, null, 2), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="respuesta-placapi-${saved.plate}-${day}.json"`,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
