/**
 * Lo que la interfaz necesita saber del modo de datos. Solo se envían al
 * navegador el modo y las placas que se pueden consultar: nunca la llave,
 * el presupuesto ni otros valores de configuración.
 */
import { loadConfig } from './env.ts';
import { DEMO_SCENARIOS, SANDBOX_PLATES } from '../providers/scenarios.ts';
import type { DataMode } from '../reports/types.ts';

export interface UiMode {
  mode: DataMode;
  /** Restricción de placas para el formulario: patrón SIM, lista cerrada o cualquiera válida. */
  allowed: { kind: 'sim' } | { kind: 'list'; plates: string[]; label: string } | { kind: 'any' };
  examples: string[];
}

export function uiMode(): UiMode {
  const cfg = loadConfig();
  if (cfg.vehicleProvider === 'placapi-live') {
    const plates = [...cfg.live!.authorizedPlates];
    return { mode: 'real', allowed: { kind: 'list', plates, label: 'placas autorizadas para la prueba real' }, examples: plates };
  }
  if (cfg.vehicleProvider === 'placapi-sandbox') {
    const plates = SANDBOX_PLATES.map((p) => p.plate);
    return { mode: 'sandbox', allowed: { kind: 'list', plates, label: 'placas de prueba del sandbox' }, examples: plates.slice(0, 2) };
  }
  return { mode: 'simulado', allowed: { kind: 'sim' }, examples: DEMO_SCENARIOS.filter((s) => s.featured).map((s) => s.plate) };
}

export const BANNER: Record<DataMode, string> = {
  simulado: 'Demostración local con datos simulados. Ningún dato corresponde a un vehículo real.',
  sandbox: 'Modo sandbox de PlacApi: datos de prueba, sin costo. No corresponden a vehículos reales.',
  real: 'MODO REAL: cada informe nuevo cobra hasta 13 créditos de PlacApi. Solo placas autorizadas. Prueba interna: no compartir.',
};
