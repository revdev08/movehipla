/**
 * Proveedor de la demo. Implementa la interfaz de la PoC y delega en el
 * proveedor simulado de la PoC (poc/src/providers/mock.ts) sin modificarlo.
 *
 * Añade:
 *  - una latencia visible, para que la pantalla de carga se pueda observar;
 *  - escenarios nuevos (SIM207, SIM301–SIM308) construidos sobre la respuesta
 *    base del simulador;
 *  - "placa inexistente" para cualquier placa SIM fuera del catálogo, para
 *    que una placa inventada nunca reciba un informe completo.
 */
import { MockProvider } from '../../../../poc/src/providers/mock.ts';
import type {
  Capability,
  CapabilityCost,
  ProviderResult,
  QueryContext,
  VehicleDataProvider,
} from '../../../../poc/src/providers/provider.ts';
import { ProviderError, type DataPoint, type NormalizedVehicle, type SourceRef } from '../../../../poc/src/types.ts';
import { loadConfig } from '../config/env.ts';
import { KNOWN_DEMO_PLATES } from './scenarios.ts';

export const DEMO_PROVIDER_ID = 'simulado';

const DAY = 86_400_000;
const isoDay = (t: number) => new Date(t).toISOString().slice(0, 10);

function missing<T>(note: string): DataPoint<T> {
  return { status: 'not_available', value: null, sources: [], note };
}

/** Recorre los datos del vehículo y aplica `fn` a cada lista de fuentes. */
function mapSources(v: NormalizedVehicle, fn: (s: SourceRef) => SourceRef): void {
  for (const dp of Object.values(v)) {
    if (dp && typeof dp === 'object' && 'sources' in dp) {
      (dp as DataPoint<unknown>).sources = (dp as DataPoint<unknown>).sources.map(fn);
    }
  }
}

type Mutator = (v: NormalizedVehicle, src: SourceRef, now: number) => void;

const SCENARIO_MUTATORS: Record<string, Mutator> = {
  // Respuesta incompleta del registro.
  SIM207: (v) => {
    v.rtm = missing('El registro respondió sin el bloque de revisión técnico-mecánica.');
    v.liens = missing('El registro respondió sin el bloque de garantías mobiliarias (prendas).');
    v.legalLimitations = missing('El registro respondió sin el bloque de limitaciones a la propiedad.');
    v.insuranceClaims = missing('Fuente de siniestros no disponible (upstream_unavailable).');
    v.totalLoss = missing('Fuente de siniestros no disponible (upstream_unavailable).');
  },
  // Hurto reportado.
  SIM301: (v, src) => {
    v.theftReport = { status: 'reported', value: true, sources: [src] };
  },
  // Motor regrabado y embargo.
  SIM302: (v, src) => {
    v.regrabado = { status: 'reported', value: true, sources: [src], note: 'La fuente reporta el número de motor como regrabado.' };
    v.legalLimitations = { status: 'reported', value: true, sources: [src], note: 'Embargo reportado por un juzgado (simulado).' };
  },
  // Revisión por vencer y siniestro menor.
  SIM303: (v, src, now) => {
    v.rtm = { status: 'reported', value: { validUntil: isoDay(now + 30 * DAY), isValidAtQueryTime: true }, sources: [src] };
    v.insuranceClaims = { status: 'reported', value: [{ date: '2024-02-14', coverage: 'DAÑOS PARCIALES', severity: 'menor' }], sources: [src] };
  },
  // Sin SOAT y revisión vencida, vehículo de 2012.
  SIM304: (v, src, now) => {
    v.modelYear = { status: 'reported', value: 2012, sources: [src] };
    v.registrationDate = { status: 'reported', value: '2012-03-15', sources: [src] };
    v.soat = { status: 'not_found', value: null, sources: [src] };
    v.rtm = { status: 'reported', value: { validUntil: isoDay(now - 90 * DAY), isValidAtQueryTime: false }, sources: [src] };
  },
  // Solo ficha técnica.
  SIM305: (v) => {
    const note = 'El proveedor solo entregó la ficha técnica en esta consulta.';
    v.registrationStatus = missing(note);
    v.registrationDate = missing(note);
    v.transitAuthority = missing(note);
    v.soat = missing(note);
    v.rtm = missing(note);
    v.liens = missing(note);
    v.legalLimitations = missing(note);
    v.insuranceClaims = missing(note);
    v.totalLoss = missing(note);
    v.theftReport = missing(note);
  },
  // Datos de caché con tres días.
  SIM306: (v, _src, now) => {
    mapSources(v, (s) => ({ ...s, mode: 'cache', fetchedAt: new Date(now - 3 * DAY).toISOString() }));
  },
  // Vigencias sin fecha y campos vacíos.
  SIM307: (v, src) => {
    v.soat = { status: 'reported', value: { validUntil: null, isValidAtQueryTime: null }, sources: [src] };
    v.rtm = { status: 'reported', value: { validUntil: null, isValidAtQueryTime: null }, sources: [src] };
    v.modelYear = { status: 'not_available', value: null, sources: [src], note: 'La fuente respondió sin este dato.' };
    v.color = { status: 'not_available', value: null, sources: [src], note: 'La fuente respondió sin este dato.' };
  },
  // Dos fuentes discrepan sobre prendas.
  SIM308: (v, src) => {
    const other: SourceRef = { ...src, provider: 'simulado-b', upstream: 'SIMULADO-B' };
    v.liens = { status: 'conflicting', value: null, sources: [src, other], note: 'Una fuente reporta prenda vigente y la otra no reporta prendas.' };
  },
};

export class DemoProvider implements VehicleDataProvider {
  readonly id = DEMO_PROVIDER_ID;
  readonly environment = 'simulated' as const;
  private readonly inner: MockProvider;
  private readonly clock: () => number;

  constructor(latencyMs = 1200, clock: () => number = Date.now) {
    this.inner = new MockProvider(DEMO_PROVIDER_ID, latencyMs);
    this.clock = clock;
  }

  capabilities(): CapabilityCost[] {
    return this.inner.capabilities();
  }

  async queryByPlate(plate: string, wanted: Capability[], ctx: QueryContext): Promise<ProviderResult> {
    if (!KNOWN_DEMO_PLATES.has(plate)) {
      throw new ProviderError('not_found', 'Simulado: placa fuera del catálogo de demostración', { retryable: false, charged: false, httpStatus: 404 });
    }
    const res = await this.inner.queryByPlate(plate, wanted, ctx);
    const mutate = SCENARIO_MUTATORS[plate];
    if (mutate) {
      const src: SourceRef = res.vehicle.make.sources[0] ?? { provider: this.id, endpoint: '/mock', upstream: 'SIMULADO', fetchedAt: new Date(this.clock()).toISOString(), mode: 'simulated' };
      mutate(res.vehicle, src, this.clock());
    }
    return res;
  }
}

/** Proveedor simulado según la configuración (para el modo simulated). */
export function providerFromEnv(env: Record<string, string | undefined> = process.env, latencyMs?: number): VehicleDataProvider {
  const cfg = loadConfig(env);
  if (cfg.vehicleProvider !== 'simulated') throw new Error(`providerFromEnv solo crea el proveedor simulado (configurado: ${cfg.vehicleProvider}).`);
  return new DemoProvider(latencyMs ?? cfg.demoLatencyMs);
}
