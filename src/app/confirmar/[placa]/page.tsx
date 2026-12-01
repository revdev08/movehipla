import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { normalizePlate } from '../../../../../poc/src/plate.ts';
import { loadConfig } from '../../../modules/config/env.ts';
import { estadoConsultaReal } from '../../../modules/queries/query-service.ts';
import { requireSession } from '../../../modules/security/guard.ts';
import { confirmarConsulta } from './actions.ts';
import { ConfirmButton } from './ConfirmButton.tsx';

export const metadata: Metadata = { title: 'Confirmar consulta' };

/** Esta página nunca consulta al proveedor: solo muestra el costo y pide confirmación. */
export default async function ConfirmarPage({
  params,
  searchParams,
}: {
  params: Promise<{ placa: string }>;
  searchParams: Promise<{ falta?: string }>;
}) {
  const { placa } = await params;
  const v = normalizePlate(decodeURIComponent(placa).slice(0, 20));
  if (!v.ok || !v.normalized || !v.inScope) redirect('/');
  const plate = v.normalized;
  await requireSession(`/confirmar/${plate}`);
  const cfg = loadConfig();
  if (cfg.vehicleProvider !== 'placapi-live') redirect(`/informe/${plate}`);
  const st = estadoConsultaReal(plate, { config: cfg })!;
  if (st.alreadyHave) redirect(`/informe/${plate}`);
  const falta = (await searchParams).falta === 'confirmacion';

  const blocked = !st.authorized
    ? 'Esta placa no está en la lista de placas autorizadas para la prueba con datos reales.'
    : st.repeatBlocked
      ? 'Esta placa ya se consultó con datos reales en las últimas 24 horas. Para no pagar dos veces no se puede repetir.'
      : !st.budgetOk
        ? `Presupuesto agotado: van ${st.spent} de ${st.budget} créditos y un informe puede costar hasta ${st.maxCost}.`
        : null;

  return (
    <section className="card live-warning">
      <h1>
        Confirmar consulta real de <span className="plate-chip">{plate}</span>
      </h1>
      <ul>
        <li>
          Costo máximo de este informe: <strong>{st.maxCost} créditos</strong> (datos del vehículo 10, pérdida total 2, hurto 1).
        </li>
        <li>
          Créditos usados en esta prueba: {st.spent} de {st.budget}.
        </li>
        <li>Se hace un solo intento. Si la fuente falla, no se reintenta automáticamente.</li>
      </ul>
      {blocked ? (
        <p role="alert">
          <strong>No se puede consultar.</strong> {blocked} No se gastaron créditos.
        </p>
      ) : (
        <form action={confirmarConsulta} className="confirm-form">
          <input type="hidden" name="placa" value={plate} />
          <label className="check">
            <input type="checkbox" name="acepto" value="si" required /> Entiendo que esta consulta gasta créditos de PlacApi y no se
            puede deshacer.
          </label>
          {falta ? (
            <p className="field-error" role="alert">
              Marca la casilla para confirmar.
            </p>
          ) : null}
          <ConfirmButton cost={st.maxCost} />
        </form>
      )}
      <p>
        <Link href="/">← Cancelar</Link>
      </p>
    </section>
  );
}
