'use server';

import { redirect } from 'next/navigation';
import { normalizePlate } from '../../../../../poc/src/plate.ts';
import { loadConfig } from '../../../modules/config/env.ts';
import { consultarPlaca } from '../../../modules/queries/query-service.ts';
import { hasSession } from '../../../modules/security/guard.ts';

/**
 * Única vía que gasta créditos reales: un POST (Server Action, que Next.js
 * solo acepta desde el mismo origen), con sesión válida y confirmación
 * marcada. Las reglas de placa autorizada, presupuesto, repetición y pausa
 * entre consultas se aplican de nuevo en consultarPlaca.
 */
export async function confirmarConsulta(form: FormData): Promise<void> {
  const cfg = loadConfig();
  const v = normalizePlate(String(form.get('placa') ?? '').slice(0, 20));
  if (!v.ok || !v.normalized) redirect('/');
  const plate = v.normalized;
  if (!(await hasSession(cfg))) redirect(`/acceso?next=${encodeURIComponent(`/confirmar/${plate}`)}`);
  if (cfg.vehicleProvider !== 'placapi-live') redirect(`/informe/${plate}`);
  if (form.get('acepto') !== 'si') redirect(`/confirmar/${plate}?falta=confirmacion`);
  await consultarPlaca(plate, { config: cfg });
  redirect(`/informe/${plate}`);
}
