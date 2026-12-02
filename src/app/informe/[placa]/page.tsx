import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { normalizePlate } from '../../../../../poc/src/plate.ts';
import { loadConfig } from '../../../modules/config/env.ts';
import { consultarPlaca, respuestaCompleta, resultadoGuardado, type QueryOutcome } from '../../../modules/queries/query-service.ts';
import { requireSession } from '../../../modules/security/guard.ts';
import { Report } from '../../Report.tsx';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'Informe vehicular' };

export default async function InformePage({ params }: { params: Promise<{ placa: string }> }) {
  const { placa } = await params;
  const raw = decodeURIComponent(placa).slice(0, 20);
  const v = normalizePlate(raw);
  await requireSession(v.ok && v.normalized ? `/informe/${v.normalized}` : '/');
  const cfg = loadConfig();
  let outcome: QueryOutcome;
  if (cfg.vehicleProvider === 'placapi-live' && v.ok && v.normalized && v.inScope) {
    // Modo real: abrir esta dirección nunca gasta créditos. Solo muestra lo ya
    // consultado; si no hay nada, pide confirmación (POST) en /confirmar.
    const saved = resultadoGuardado(v.normalized);
    if (!saved) redirect(`/confirmar/${v.normalized}`);
    outcome = saved;
  } else {
    outcome = await consultarPlaca(raw, { config: cfg });
  }

  switch (outcome.kind) {
    case 'ok':
      return <Report report={outcome.report} validarHref={respuestaCompleta(outcome.report.plate, { config: cfg }) ? `/validar/${outcome.report.plate}` : undefined} />;
    case 'not_found':
      return (
        <StateCard tone="neutral" title={`No encontramos un vehículo con la placa ${outcome.plate}`}>
          <p>La fuente respondió que no tiene registros para esta placa. Revisa que esté bien escrita.</p>
          <p className="muted">
            Si el vendedor insiste en que la placa es correcta, pide la tarjeta de propiedad y el certificado de tradición antes de
            continuar.
          </p>
        </StateCard>
      );
    case 'provider_error':
      return (
        <StateCard tone="warn" title="No pudimos completar la consulta">
          <p>
            {outcome.message}{' '}
            {outcome.retryable ? 'No fue posible obtener los datos.' : 'No reintentes de inmediato.'}
          </p>
          <p className="muted">No se generó ningún informe parcial. Referencia de soporte: {outcome.reference}.</p>
          {outcome.retryable ? (
            <p>
              <Link className="btn" href={`/informe/${outcome.plate}`} prefetch={false}>
                Reintentar consulta
              </Link>
            </p>
          ) : null}
        </StateCard>
      );
    case 'out_of_demo':
      return (
        <StateCard tone="neutral" title={`No se consultó la placa ${outcome.plate}`}>
          <p>{outcome.message}</p>
        </StateCard>
      );
    case 'invalid':
      return (
        <StateCard tone="warn" title="La placa no tiene un formato válido">
          <p>{outcome.message} Usa el formato ABC123 (carro) o ABC12D (moto).</p>
        </StateCard>
      );
  }
}

function StateCard({ tone, title, children }: { tone: 'neutral' | 'warn'; title: string; children: React.ReactNode }) {
  return (
    <section className={`card state-card tone-${tone}`} role={tone === 'warn' ? 'alert' : 'status'}>
      <h1>{title}</h1>
      {children}
      <p>
        <Link href="/">← Consultar otra placa</Link>
      </p>
    </section>
  );
}
