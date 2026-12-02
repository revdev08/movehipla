/**
 * /validar/PLACA: respuesta completa de PlacApi, tal como llegó, para validarla
 * con el dueño del vehículo. Solo lee el archivo cifrado; nunca consulta ni gasta.
 * Puede mostrar datos del propietario: página privada, solo en este equipo.
 */
import type { Metadata } from 'next';
import Link from 'next/link';
import { normalizePlate } from '../../../../../poc/src/plate.ts';
import { loadConfig } from '../../../modules/config/env.ts';
import { respuestaCompleta } from '../../../modules/queries/query-service.ts';
import { flatten } from '../../../modules/reports/flatten.ts';
import { requireSession } from '../../../modules/security/guard.ts';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Validar respuesta completa', robots: { index: false, follow: false } };

const fmt = new Intl.DateTimeFormat('es-CO', { dateStyle: 'long', timeStyle: 'short', timeZone: 'America/Bogota' });

export default async function ValidarPage({ params }: { params: Promise<{ placa: string }> }) {
  const v = normalizePlate(decodeURIComponent((await params).placa).slice(0, 20));
  await requireSession(v.ok && v.normalized ? `/validar/${v.normalized}` : '/');
  const cfg = loadConfig();
  const saved = v.ok && v.normalized ? respuestaCompleta(v.normalized, { config: cfg }) : null;

  if (!saved) {
    return (
      <section className="card">
        <h1>No hay respuesta completa guardada{v.normalized ? ` para ${v.normalized}` : ''}</h1>
        <p>
          La respuesta completa solo se guarda cuando el modo validación está activo (<code>SAVE_FULL_RESPONSE=si</code> en{' '}
          <code>.env.local</code>) en el momento de la consulta. Las consultas anteriores solo guardaron el informe.
        </p>
        <p className="muted">Esta página nunca consulta al proveedor ni gasta créditos.</p>
        <Link href="/" className="btn btn-ghost">
          Volver
        </Link>
      </section>
    );
  }

  return (
    <div className="val">
      <section className="card">
        <h1>Respuesta completa de PlacApi · {saved.plate}</h1>
        <p>
          Consultada el {fmt.format(new Date(saved.savedAt))} · {saved.mode === 'real' ? 'datos reales' : 'sandbox'} · resultado: {saved.outcome}
        </p>
        <p className="val-warn">
          Puede contener datos del propietario y del vehículo (documento, VIN, motor, chasis). Úsala solo para validar con el dueño
          y no la compartas. Está cifrada en este equipo y esta página no gasta créditos.
        </p>
        <div className="rp-actions">
          <a className="btn" href={`/validar/${saved.plate}/json`} download>
            Descargar JSON
          </a>
          <Link href={`/informe/${saved.plate}`} className="btn btn-ghost">
            Volver al informe
          </Link>
        </div>
      </section>
      {saved.responses.map((r, i) => {
        const rows = flatten(r.body);
        return (
          <section className="card" key={i}>
            <h2>
              {r.endpoint} <span className="muted">· HTTP {r.httpStatus ?? 'sin respuesta'} · {rows.length} campos</span>
            </h2>
            <table className="val-table">
              <thead>
                <tr>
                  <th>Campo</th>
                  <th>Valor</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.path}>
                    <td>
                      <code>{row.path}</code>
                    </td>
                    <td>{row.value}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <details>
              <summary>Ver JSON tal como llegó</summary>
              <pre className="val-pre">{JSON.stringify(r.body, null, 2)}</pre>
            </details>
          </section>
        );
      })}
    </div>
  );
}
