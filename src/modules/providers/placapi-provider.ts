/**
 * Proveedor PlacApi del MVP: consulta-placa (10 créditos), perdida-total (2)
 * y reporte-hurto (1). Un informe completo cuesta como máximo 13 créditos.
 *
 * Reutiliza de la PoC el cliente HTTP (sin redirecciones), el mapeo de
 * errores, los normalizadores y la guarda de política. Diferencias con el
 * adaptador de la PoC:
 *  - añade reporte-hurto;
 *  - lleva la cuenta de créditos por consulta, incluidos los fallos, para el
 *    registro de créditos y el presupuesto;
 *  - entrega un resumen redactado del contrato (solo claves, estados y
 *    conteos) para la evidencia de la prueba real.
 *
 * La llave llega por configuración y solo viaja en la cabecera x-api-key.
 */
import { isAbortError, postJson, type HttpResponse } from '../../../../poc/src/http.ts';
import { mergePerdidaTotal, normalizeConsultaPlaca } from '../../../../poc/src/normalize/placapi.ts';
import { mapError } from '../../../../poc/src/providers/placapi.ts';
import { BLOCKED_PLATES, type Capability, type CapabilityCost, type ProviderResult, type QueryContext, type VehicleDataProvider } from '../../../../poc/src/providers/provider.ts';
import { ProviderError, type ProviderCallMetrics, type SourceRef } from '../../../../poc/src/types.ts';
import { shapeOf } from '../../../../poc/src/redact.ts';
import { mergeHurto } from './placapi-hurto.ts';

export const ENDPOINT_COSTS = {
  '/api/consulta-placa': 10,
  '/api/perdida-total': 2,
  '/api/reporte-hurto': 1,
} as const;
export type PlacApiEndpoint = keyof typeof ENDPOINT_COSTS;
export const FULL_REPORT_MAX_CREDITS = Object.values(ENDPOINT_COSTS).reduce((a, b) => a + b, 0);

const COSTS: CapabilityCost[] = [
  ...(['vehicle_identity', 'soat', 'rtm', 'liens', 'legal_limitations'] as Capability[]).map((capability) => ({ capability, endpoint: '/api/consulta-placa', unitsIfData: 10, unitsIfNotFound: 1, requiresOwnerDocument: false, verification: 'prueba' as const })),
  ...(['insurance_claims', 'total_loss'] as Capability[]).map((capability) => ({ capability, endpoint: '/api/perdida-total', unitsIfData: 2, unitsIfNotFound: 1, requiresOwnerDocument: false, verification: 'documental' as const })),
  { capability: 'theft_report', endpoint: '/api/reporte-hurto', unitsIfData: 1, unitsIfNotFound: 1, requiresOwnerDocument: false, verification: 'documental' },
];

export interface EndpointCall {
  endpoint: PlacApiEndpoint;
  httpStatus: number | null;
  latencyMs: number;
  outcome: string;
  /** Créditos cobrados; 'unknown' si no se puede saber (timeout, 404 fuera de la cuota gratis). */
  charged: number | 'unknown';
  mode: string | null;
  fromCache: boolean | null;
  /** Forma del cuerpo (solo claves y tipos), para detectar cambios de contrato. */
  shape?: unknown;
}

/** Resumen redactado de una consulta, para la evidencia. Sin valores del vehículo. */
export interface CallReport {
  calls: EndpointCall[];
  /** Valores distintos de solicitudes[].tramitesRealizados con su conteo (hipótesis de número de propietarios). */
  tramites?: Record<string, number>;
  /** Solo con keepRaw: cuerpos completos. NUNCA va a la evidencia (query-service lo separa). */
  raw?: Array<{ endpoint: string; httpStatus: number | null; body: unknown }>;
}

export interface PlacApiProviderOptions {
  environment: 'sandbox' | 'production';
  apiKey: string;
  timeoutMs?: number;
  baseUrl?: string;
  /** La placa de referencia (XOS43H) solo se consulta si su propietario lo autorizó. */
  allowReferencePlate?: boolean;
  /** Permite inyectar un cliente HTTP en pruebas. */
  post?: typeof postJson;
  /** Modo validación: conserva las respuestas completas para guardarlas cifradas. */
  keepRaw?: boolean;
}

const ALLOWED_HOSTS = new Set(['sandbox.placapi.com', 'placapi.com']);

export class PlacApiReportProvider implements VehicleDataProvider {
  readonly id = 'placapi';
  readonly environment: 'sandbox' | 'production';
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly post: typeof postJson;
  private readonly reports = new Map<string, CallReport>();
  private readonly allowReferencePlate: boolean;
  private readonly keepRaw: boolean;

  constructor(opts: PlacApiProviderOptions) {
    this.environment = opts.environment;
    this.apiKey = opts.apiKey;
    this.timeoutMs = opts.timeoutMs ?? 30_000;
    this.baseUrl = opts.baseUrl ?? (opts.environment === 'sandbox' ? 'https://sandbox.placapi.com' : 'https://placapi.com');
    if (!ALLOWED_HOSTS.has(new URL(this.baseUrl).hostname)) throw new Error('Host de proveedor no permitido (allowlist anti-SSRF).');
    this.post = opts.post ?? postJson;
    this.allowReferencePlate = opts.allowReferencePlate ?? false;
    this.keepRaw = opts.keepRaw ?? false;
  }

  capabilities(): CapabilityCost[] {
    return COSTS;
  }

  /** Resumen de la consulta con ese correlationId. Se entrega una sola vez. */
  takeReport(correlationId: string): CallReport | undefined {
    const r = this.reports.get(correlationId);
    this.reports.delete(correlationId);
    return r;
  }

  /** Créditos de una lista de llamadas; lo desconocido cuenta como el peor caso. */
  static creditsOf(calls: EndpointCall[]): { charged: number; unknown: boolean } {
    let charged = 0;
    let unknown = false;
    for (const c of calls) {
      if (c.charged === 'unknown') {
        unknown = true;
        charged += c.httpStatus === 404 ? 1 : ENDPOINT_COSTS[c.endpoint];
      } else charged += c.charged;
    }
    return { charged, unknown };
  }

  async queryByPlate(plate: string, wanted: Capability[], ctx: QueryContext): Promise<ProviderResult> {
    // Misma política que assertPolicy de la PoC, con una excepción explícita para la
    // placa de referencia cuando su propietario la autorizó (2026-11-30).
    if (BLOCKED_PLATES.has(plate) && !this.allowReferencePlate) {
      throw new ProviderError('blocked_by_policy', `La placa ${plate} no está autorizada para consultas reales.`, { retryable: false, charged: false });
    }
    if (this.environment === 'production' && process.env.POC_ALLOW_PRODUCTION !== 'si-autorizado-por-escrito') {
      throw new ProviderError('blocked_by_policy', 'Consultas de producción deshabilitadas (generan cobros).', { retryable: false, charged: false });
    }
    const endpoints = [...new Set(COSTS.filter((c) => wanted.includes(c.capability)).map((c) => c.endpoint as PlacApiEndpoint))];
    if (!endpoints.includes('/api/consulta-placa')) throw new ProviderError('invalid_input', 'El informe necesita consulta-placa.', { retryable: false, charged: false });
    const planned = endpoints.reduce((n, e) => n + ENDPOINT_COSTS[e], 0);
    if (this.environment === 'production' && planned > ctx.maxUnits) {
      throw new ProviderError('blocked_by_policy', `Costo planificado ${planned} supera el máximo ${ctx.maxUnits}.`, { retryable: false, charged: false });
    }

    const report: CallReport = { calls: [] };
    this.reports.set(ctx.correlationId, report);
    const metrics: ProviderCallMetrics[] = [];

    const main = await this.call('/api/consulta-placa', plate, ctx, report, metrics);
    let vehicle = normalizeConsultaPlaca(main.body, this.src('/api/consulta-placa', 'RUNT', main.body));
    report.tramites = countTramites(main.body);

    // Bloques secundarios: si fallan, el informe sigue y el bloque queda "no disponible".
    const partial = async (endpoint: PlacApiEndpoint, upstream: string, apply: (body: unknown, src: SourceRef) => void, onFail: (kind: string, code?: string) => void) => {
      if (!endpoints.includes(endpoint)) return;
      try {
        const res = await this.call(endpoint, plate, ctx, report, metrics);
        apply(res.body, this.src(endpoint, upstream, res.body));
      } catch (e) {
        if (e instanceof ProviderError && (e.kind === 'auth' || e.kind === 'no_credits')) throw e;
        onFail(e instanceof ProviderError ? e.kind : 'provider_error', e instanceof ProviderError ? e.providerCode : undefined);
      }
    };
    await partial(
      '/api/perdida-total',
      'FASECOLDA',
      (body, src) => {
        vehicle = mergePerdidaTotal(vehicle, body, src);
      },
      (kind, code) => {
        // 404 "consulta_sin_resultado" en pérdida total: la fuente respondió y no hay siniestros.
        // Otros 404 (p. ej. vehiculo_no_registrado) se tratan como dato no disponible.
        // Interpretación pendiente de confirmar con PlacApi (pregunta 12 de PROVIDER_COMPARISON.md).
        if (kind === 'not_found' && code === 'consulta_sin_resultado') {
          const src: SourceRef = { provider: this.id, endpoint: '/api/perdida-total', upstream: 'FASECOLDA', fetchedAt: new Date().toISOString(), mode: this.environment === 'sandbox' ? 'sandbox' : 'live' };
          vehicle.insuranceClaims = { status: 'not_found', value: [], sources: [src], note: 'La fuente respondió que no hay siniestros registrados.' };
          vehicle.totalLoss = { status: 'not_found', value: false, sources: [src] };
          return;
        }
        vehicle.insuranceClaims = { status: 'not_available', value: null, sources: [], note: `Fuente de siniestros no disponible: ${kind}` };
        vehicle.totalLoss = { status: 'not_available', value: null, sources: [], note: `Fuente de siniestros no disponible: ${kind}` };
      },
    );
    await partial(
      '/api/reporte-hurto',
      'POLICÍA / FISCALÍA',
      (body, src) => {
        vehicle = mergeHurto(vehicle, body, src);
      },
      (kind) => {
        vehicle.theftReport = { status: 'not_available', value: null, sources: [], note: `Fuente de hurto no disponible: ${kind}` };
      },
    );

    const { charged } = PlacApiReportProvider.creditsOf(report.calls);
    return { vehicle, metrics, unitsSpent: this.environment === 'sandbox' ? 0 : charged };
  }

  private src(endpoint: string, upstream: string, body: unknown): SourceRef {
    const b = (body ?? {}) as Record<string, unknown>;
    return {
      provider: this.id,
      endpoint,
      upstream,
      fetchedAt: typeof b.fetchedAt === 'string' ? b.fetchedAt : new Date().toISOString(),
      mode: this.environment === 'sandbox' || b.sandbox === true ? 'sandbox' : b.fromCache === true ? 'cache' : 'live',
    };
  }

  private chargeOf(res: HttpResponse, endpoint: PlacApiEndpoint): number {
    if (this.environment === 'sandbox') return 0;
    const b = (res.body ?? {}) as Record<string, unknown>;
    if (b.fromCache === true || b.sandbox === true) return 0;
    return res.status === 200 ? ENDPOINT_COSTS[endpoint] : 0;
  }

  private async call(endpoint: PlacApiEndpoint, plate: string, ctx: QueryContext, report: CallReport, metrics: ProviderCallMetrics[]): Promise<HttpResponse> {
    let res: HttpResponse;
    try {
      res = await this.post(this.baseUrl + endpoint, { placa: plate }, { 'x-api-key': this.apiKey }, this.timeoutMs, ctx.signal);
    } catch (e) {
      const kind = isAbortError(e) ? 'timeout' : 'provider_error';
      const charged = this.environment === 'sandbox' ? 0 : 'unknown';
      report.calls.push({ endpoint, httpStatus: null, latencyMs: this.timeoutMs, outcome: kind, charged, mode: null, fromCache: null });
      metrics.push({ provider: this.id, endpoint, latencyMs: this.timeoutMs, httpStatus: null, creditsCharged: charged, outcome: kind });
      // Sin reintento automático aquí: el orquestador del MVP usa un solo intento con PlacApi.
      throw new ProviderError(kind, `Fallo de red o timeout en ${endpoint}`, { retryable: true, charged: charged === 0 ? false : 'unknown' });
    }
    if (this.keepRaw) (report.raw ??= []).push({ endpoint, httpStatus: res.status, body: res.body });
    const b = (res.body ?? {}) as Record<string, unknown>;
    const mode = typeof b.mode === 'string' ? b.mode : null;
    const fromCache = typeof b.fromCache === 'boolean' ? b.fromCache : null;
    if (res.status === 200) {
      const charged = this.chargeOf(res, endpoint);
      report.calls.push({ endpoint, httpStatus: 200, latencyMs: Math.round(res.latencyMs), outcome: 'ok', charged, mode, fromCache, shape: shapeOf(res.body) });
      metrics.push({ provider: this.id, endpoint, latencyMs: res.latencyMs, httpStatus: 200, creditsCharged: charged, outcome: 'ok' });
      return res;
    }
    const err = mapError(res);
    const charged = this.environment === 'sandbox' ? 0 : err.charged === true ? 1 : err.charged === false ? 0 : 'unknown';
    report.calls.push({ endpoint, httpStatus: res.status, latencyMs: Math.round(res.latencyMs), outcome: err.kind, charged, mode, fromCache, shape: shapeOf(res.body) });
    metrics.push({ provider: this.id, endpoint, latencyMs: res.latencyMs, httpStatus: res.status, creditsCharged: charged, outcome: err.kind });
    throw err;
  }
}

/**
 * Cuenta los valores de solicitudes[].tramitesRealizados. Solo se aceptan
 * textos con forma de nombre de trámite (mayúsculas, sin dígitos largos);
 * cualquier otra cosa se cuenta como "otro" para no guardar datos personales.
 */
export function countTramites(body: unknown): Record<string, number> | undefined {
  const data = ((body ?? {}) as Record<string, unknown>).data as Record<string, unknown> | undefined;
  const list = data?.solicitudes;
  if (!Array.isArray(list)) return undefined;
  const out: Record<string, number> = {};
  for (const s of list) {
    const raw = s && typeof s === 'object' ? (s as Record<string, unknown>).tramitesRealizados : null;
    const parts = typeof raw === 'string' ? raw.split(/[,;|]/).map((x) => x.trim().toUpperCase()).filter(Boolean) : ['(SIN TRÁMITE)'];
    for (const p of parts) {
      const safe = /^[A-ZÁÉÍÓÚÑÜ /().-]{3,80}$/.test(p) ? p : '(OTRO)';
      out[safe] = (out[safe] ?? 0) + 1;
    }
  }
  return out;
}
