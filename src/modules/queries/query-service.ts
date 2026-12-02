/**
 * Caso de uso "consultar placa" del MVP.
 *
 * Proveedores (VEHICLE_PROVIDER):
 *  - simulated: placas SIM del catálogo de demostración.
 *  - placapi-sandbox: placas de prueba del sandbox de PlacApi (0 créditos).
 *  - placapi-live: solo placas autorizadas, con presupuesto de créditos,
 *    tope por informe, un solo intento y sin repetir placas en 24 h.
 *
 * Reutiliza de la PoC: validación de placas, orquestador (contradicciones)
 * y tipos de error. Registra cada consulta con el logger redactado.
 */
import { randomUUID } from 'node:crypto';
import { normalizePlate } from '../../../../poc/src/plate.ts';
import { QueryOrchestrator } from '../../../../poc/src/orchestrator.ts';
import { ProviderError } from '../../../../poc/src/types.ts';
import type { NormalizedVehicle } from '../../../../poc/src/types.ts';
import type { Capability, VehicleDataProvider } from '../../../../poc/src/providers/provider.ts';
import { loadConfig, type AppConfig } from '../config/env.ts';
import { createLogger, maskPlate, type Logger } from '../observability/logger.ts';
import { writeEvidence } from '../observability/evidence.ts';
import { DEMO_PLATE_PATTERN } from '../providers/scenarios.ts';
import { providerFromConfig } from '../providers/factory.ts';
import { CreditLedger } from '../providers/credit-ledger.ts';
import { FULL_REPORT_MAX_CREDITS, PlacApiReportProvider } from '../providers/placapi-provider.ts';
import { buildReport } from '../reports/build-report.ts';
import { loadRaw, loadReport, saveRaw, saveReport, type SavedRaw } from '../storage/report-store.ts';
import type { DataMode, ReportView } from '../reports/types.ts';

const WANTED: Capability[] = ['vehicle_identity', 'soat', 'rtm', 'liens', 'legal_limitations', 'insurance_claims', 'total_loss', 'theft_report'];
const REPEAT_WINDOW_HOURS = 24;
/** Pausa mínima entre dos consultas reales: frena clics repetidos o scripts. */
export const MIN_MS_BETWEEN_LIVE = 20_000;
/** Cuánto tiempo se puede volver a ver el resultado de una consulta real que no produjo informe. */
const OUTCOME_TTL_MS = 30 * 60_000;

export type QueryOutcome =
  | { kind: 'ok'; report: ReportView }
  | { kind: 'invalid'; input: string; message: string }
  | { kind: 'out_of_demo'; plate: string; message: string }
  | { kind: 'not_found'; plate: string }
  | { kind: 'provider_error'; plate: string; message: string; retryable: boolean; reference: string };

export interface QueryOptions {
  provider?: VehicleDataProvider;
  config?: AppConfig;
  ledger?: CreditLedger;
  timeoutMs?: number;
  backoffMs?: (attempt: number) => number;
  now?: Date;
  logger?: Logger;
  /** Carpeta de evidencias (pruebas). `false` desactiva la escritura. */
  evidenceDir?: string | false;
  /** Carpeta de informes reales guardados (pruebas). `false` desactiva guardar y leer. */
  storeDir?: string | false;
  /** Carpeta de respuestas completas (modo validación). `false` desactiva guardar. */
  rawDir?: string | false;
}

/** Informes reales ya pagados en este proceso, para no cobrar de nuevo al recargar la página. */
const liveCache = new Map<string, { report: ReportView; at: number }>();
/** Consultas en curso por placa: dos clics seguidos no deben pagar dos veces. */
const inflight = new Map<string, Promise<QueryOutcome>>();
/** Resultado más reciente de cada consulta real (también errores), para mostrarlo sin volver a consultar. */
const lastOutcome = new Map<string, { outcome: QueryOutcome; at: number }>();
let lastLiveStart = 0;
let minLiveIntervalMs = MIN_MS_BETWEEN_LIVE;

/** Solo pruebas. Por defecto quita la pausa entre consultas reales para encadenar casos. */
export function resetLiveStateForTests(minIntervalMs = 0): void {
  minLiveIntervalMs = minIntervalMs;
  liveCache.clear();
  inflight.clear();
  lastOutcome.clear();
  lastLiveStart = 0;
}

/**
 * Modo real: devuelve lo que ya se consultó en esta sesión del servidor, sin
 * llamar al proveedor. `null` si no hay nada (la página debe pedir confirmación).
 */
export function resultadoGuardado(raw: string, now = Date.now(), opts: { config?: AppConfig; storeDir?: string | false } = {}): QueryOutcome | null {
  const v = normalizePlate(String(raw ?? '').slice(0, 20));
  if (!v.ok || !v.normalized) return null;
  const cached = liveCache.get(v.normalized);
  if (cached && now - cached.at < REPEAT_WINDOW_HOURS * 3_600_000) return { kind: 'ok', report: cached.report };
  const fromDisk = savedOutcome(v.normalized, opts.config ?? loadConfig(), opts.storeDir);
  if (fromDisk) return fromDisk;
  const last = lastOutcome.get(v.normalized);
  if (last && now - last.at < OUTCOME_TTL_MS) return last.outcome;
  return null;
}

/** Informe real guardado en disco, reconstruido con el código actual. Nunca llama al proveedor. */
function savedOutcome(plate: string, cfg: AppConfig, storeDir?: string | false): QueryOutcome | null {
  if (cfg.vehicleProvider !== 'placapi-live' || !cfg.placapiApiKey || storeDir === false) return null;
  const saved = loadReport(plate, cfg.placapiApiKey, storeDir);
  if (!saved) return null;
  const report = buildReport({ plate, vehicle: saved.vehicle, warnings: saved.warnings, now: new Date(saved.savedAt), mode: 'real' });
  report.savedNotice = `Informe guardado de la consulta del ${report.generatedAtLabel.replace(/\.$/, "")}. Se abrió sin volver a consultar ni gastar créditos.`;
  liveCache.set(plate, { report, at: Date.now() });
  return { kind: 'ok', report };
}

/**
 * Respuesta completa guardada (modo validación). Solo lee el archivo cifrado;
 * nunca llama al proveedor. null fuera de los modos PlacApi o si no existe.
 */
export function respuestaCompleta(raw: string, opts: { config?: AppConfig; rawDir?: string } = {}): SavedRaw | null {
  const v = normalizePlate(String(raw ?? '').slice(0, 20));
  if (!v.ok || !v.normalized) return null;
  const cfg = opts.config ?? loadConfig();
  if (cfg.vehicleProvider === 'simulated' || !cfg.placapiApiKey) return null;
  return loadRaw(v.normalized, cfg.placapiApiKey, opts.rawDir);
}

export interface EstadoConsultaReal {
  plate: string;
  authorized: boolean;
  alreadyHave: boolean;
  repeatBlocked: boolean;
  spent: number;
  budget: number;
  maxCost: number;
  budgetOk: boolean;
}

/** Lo que la pantalla de confirmación muestra antes de gastar créditos. No consulta al proveedor. */
export function estadoConsultaReal(plate: string, opts: { config?: AppConfig; ledger?: CreditLedger; storeDir?: string | false } = {}): EstadoConsultaReal | null {
  const cfg = opts.config ?? loadConfig();
  if (cfg.vehicleProvider !== 'placapi-live') return null;
  const live = cfg.live!;
  const ledger = opts.ledger ?? new CreditLedger();
  const maxCost = Math.min(live.maxCreditsPerQuery, FULL_REPORT_MAX_CREDITS);
  const spent = ledger.spent();
  return {
    plate,
    authorized: live.authorizedPlates.has(plate),
    alreadyHave: liveCache.has(plate) || savedOutcome(plate, cfg, opts.storeDir) !== null,
    repeatBlocked: !live.allowRepeat && Boolean(ledger.recent(plate, REPEAT_WINDOW_HOURS)),
    spent,
    budget: live.creditBudget,
    maxCost,
    budgetOk: spent + maxCost <= live.creditBudget,
  };
}

function dataModeOf(cfg: AppConfig): DataMode {
  return cfg.vehicleProvider === 'simulated' ? 'simulado' : cfg.vehicleProvider === 'placapi-sandbox' ? 'sandbox' : 'real';
}

export async function consultarPlaca(raw: string, opts: QueryOptions = {}): Promise<QueryOutcome> {
  const cfg = opts.config ?? loadConfig();
  const log = opts.logger ?? createLogger(cfg.logLevel);
  const input = String(raw ?? '').slice(0, 20);
  const v = normalizePlate(input);
  if (!v.ok || !v.normalized || !v.inScope) {
    log.info('query.rejected', { reason: 'invalid_format' });
    return { kind: 'invalid', input, message: v.reason ?? 'Formato de placa no reconocido.' };
  }
  const plate = v.normalized;

  if (cfg.vehicleProvider === 'simulated' && !DEMO_PLATE_PATTERN.test(plate)) {
    log.info('query.rejected', { reason: 'out_of_demo', plate: maskPlate(plate) });
    return {
      kind: 'out_of_demo',
      plate,
      message: 'El formato es válido, pero esta versión solo consulta placas simuladas (empiezan por SIM). Las consultas reales llegan en una fase posterior.',
    };
  }

  if (cfg.vehicleProvider === 'placapi-live') {
    const live = cfg.live!;
    if (!live.authorizedPlates.has(plate)) {
      log.warn('query.rejected', { reason: 'not_authorized', plate: maskPlate(plate) });
      return { kind: 'out_of_demo', plate, message: 'Esta placa no está en la lista de placas autorizadas para la prueba con datos reales. No se consultó ni se gastaron créditos.' };
    }
    const cached = liveCache.get(plate);
    if (cached && Date.now() - cached.at < REPEAT_WINDOW_HOURS * 3_600_000) {
      log.info('query.cache_hit', { plate: maskPlate(plate) });
      return { kind: 'ok', report: cached.report };
    }
    const fromDisk = savedOutcome(plate, cfg, opts.storeDir);
    if (fromDisk) {
      log.info('query.saved_hit', { plate: maskPlate(plate) });
      return fromDisk;
    }
    const running = inflight.get(plate);
    if (running) return running;
    const now = Date.now();
    if (now - lastLiveStart < minLiveIntervalMs) {
      log.warn('query.rejected', { reason: 'too_fast', plate: maskPlate(plate) });
      return { kind: 'out_of_demo', plate, message: 'Acabas de hacer una consulta real. Espera unos segundos antes de la siguiente. No se consultó ni se gastaron créditos.' };
    }
    lastLiveStart = now;
    const p = runLive(plate, cfg, opts, log)
      .then((o) => {
        lastOutcome.set(plate, { outcome: o, at: Date.now() });
        return o;
      })
      .finally(() => inflight.delete(plate));
    inflight.set(plate, p);
    return p;
  }

  return run(plate, cfg, opts, log);
}

async function runLive(plate: string, cfg: AppConfig, opts: QueryOptions, log: Logger): Promise<QueryOutcome> {
  const live = cfg.live!;
  const ledger = opts.ledger ?? new CreditLedger();
  if (!live.allowRepeat && ledger.recent(plate, REPEAT_WINDOW_HOURS)) {
    log.warn('query.rejected', { reason: 'repeat_within_24h', plate: maskPlate(plate) });
    return {
      kind: 'out_of_demo',
      plate,
      message: 'Esta placa ya se consultó con datos reales en las últimas 24 horas. Para no pagar dos veces no se volvió a consultar. Si de verdad quieres repetirla, reinicia el servidor con PLACAPI_ALLOW_REPEAT=si.',
    };
  }
  const reserve = Math.min(live.maxCreditsPerQuery, FULL_REPORT_MAX_CREDITS);
  const spent = ledger.spent();
  if (spent + reserve > live.creditBudget) {
    log.warn('query.rejected', { reason: 'budget', spent, budget: live.creditBudget });
    return {
      kind: 'out_of_demo',
      plate,
      message: `Presupuesto de la prueba agotado: van ${spent} de ${live.creditBudget} créditos y un informe puede costar hasta ${reserve}. No se consultó.`,
    };
  }
  const outcome = await run(plate, cfg, opts, log, { ledger, reserve });
  if (outcome.kind === 'ok') liveCache.set(plate, { report: outcome.report, at: Date.now() });
  return outcome;
}

interface FinishExtra {
  vehicle?: NormalizedVehicle;
  alertCodes?: string[];
  completeness?: string;
}

async function run(
  plate: string,
  cfg: AppConfig,
  opts: QueryOptions,
  log: Logger,
  budget?: { ledger: CreditLedger; reserve: number },
): Promise<QueryOutcome> {
  const correlationId = randomUUID();
  const startedAt = new Date();
  const started = performance.now();
  const provider = opts.provider ?? providerFromConfig(cfg);
  const isPlacApi = provider instanceof PlacApiReportProvider;
  const mode = dataModeOf(cfg);
  const orchestrator = new QueryOrchestrator({
    primary: provider,
    // Con PlacApi, un solo intento: un reintento puede cobrar dos veces.
    maxAttemptsPerProvider: isPlacApi ? 1 : 2,
    // Con PlacApi el tiempo por llamada lo controla el proveedor; aquí va el total de las 3 llamadas.
    timeoutMs: opts.timeoutMs ?? (isPlacApi ? cfg.providerTimeoutMs * 3 + 5000 : cfg.providerTimeoutMs),
    backoffMs: opts.backoffMs ?? (() => 600),
    maxUnits: budget?.reserve ?? 20,
  });
  const base = { correlationId, plate: maskPlate(plate), provider: cfg.vehicleProvider };
  budget?.ledger.reserve(correlationId, plate, budget.reserve, ['/api/consulta-placa', '/api/perdida-total', '/api/reporte-hurto']);

  const finish = (outcome: string, extra: FinishExtra = {}) => {
    if (!isPlacApi) return { charged: 0, unknown: false };
    const callReport = (provider as PlacApiReportProvider).takeReport(correlationId);
    // La respuesta completa nunca va a la evidencia ni al log: solo al archivo cifrado.
    const raw = callReport?.raw;
    if (callReport) delete callReport.raw;
    if (raw?.length && cfg.saveFullResponse && cfg.placapiApiKey && opts.rawDir !== false && mode !== 'simulado') {
      try {
        saveRaw({ plate, savedAt: startedAt.toISOString(), mode, outcome, responses: raw }, cfg.placapiApiKey, opts.rawDir);
        log.info('raw.saved', { correlationId, responses: raw.length });
      } catch (e) {
        log.error('raw.save_failed', { correlationId, error: e instanceof Error ? e.message : 'unknown' });
      }
    }
    const credits = callReport ? PlacApiReportProvider.creditsOf(callReport.calls) : { charged: 0, unknown: false };
    const charged = mode === 'sandbox' ? 0 : credits.charged;
    budget?.ledger.settle(correlationId, charged, outcome);
    if (opts.evidenceDir !== false) {
      try {
        const file = writeEvidence({
          mode: mode === 'real' ? 'live' : 'sandbox',
          plate,
          correlationId,
          startedAt: startedAt.toISOString(),
          outcome,
          report: callReport,
          creditsCharged: charged,
          creditsUnknown: credits.unknown,
          secrets: [cfg.placapiApiKey ?? '', plate],
          ...(typeof opts.evidenceDir === 'string' ? { dir: opts.evidenceDir } : {}),
          ...extra,
        });
        log.info('evidence.written', { correlationId, file: file.split(/[\\/]/).slice(-2).join('/') });
      } catch (e) {
        log.error('evidence.failed', { correlationId, error: e instanceof Error ? e.message : 'unknown' });
      }
    }
    return { charged, unknown: credits.unknown };
  };

  try {
    const res = await orchestrator.run(correlationId, plate, WANTED);
    const report = buildReport({ plate, vehicle: res.vehicle, warnings: res.warnings, now: opts.now, mode });
    const credits = finish('ok', { vehicle: res.vehicle, alertCodes: report.alerts.map((a) => a.code), completeness: report.completeness });
    if (mode === 'real' && cfg.placapiApiKey && opts.storeDir !== false) {
      try {
        saveReport({ plate, savedAt: startedAt.toISOString(), vehicle: res.vehicle, warnings: res.warnings }, cfg.placapiApiKey, opts.storeDir);
        log.info('report.saved', { correlationId });
      } catch (e) {
        log.error('report.save_failed', { correlationId, error: e instanceof Error ? e.message : 'unknown' });
      }
    }
    log.info('query.completed', {
      ...base,
      outcome: 'ok',
      attempts: res.attempts,
      creditsUsed: credits.charged,
      latencyMs: Math.round(performance.now() - started),
      completeness: report.completeness,
      alertCodes: report.alerts.map((a) => a.code),
    });
    return { kind: 'ok', report };
  } catch (e) {
    const latencyMs = Math.round(performance.now() - started);
    if (e instanceof ProviderError) {
      const credits = finish(e.kind);
      if (e.kind === 'not_found') {
        log.info('query.completed', { ...base, outcome: 'not_found', latencyMs, creditsUsed: credits.charged });
        return { kind: 'not_found', plate };
      }
      log.warn('query.failed', { ...base, outcome: e.kind, retryable: e.retryable, httpStatus: e.httpStatus, providerCode: e.providerCode, latencyMs, creditsUsed: credits.charged });
      if (e.kind === 'invalid_input' && mode === 'sandbox') {
        return { kind: 'out_of_demo', plate, message: 'El sandbox de PlacApi solo responde sus placas de prueba. Usa una de la lista de la pantalla inicial.' };
      }
      // El comprador ve un mensaje general y una referencia; el detalle técnico queda en el log.
      return {
        kind: 'provider_error',
        plate,
        message: e.retryable ? 'La fuente de información no respondió a tiempo.' : 'La fuente de información no está disponible para nuevas consultas en este momento.',
        // Con datos reales no se ofrece reintento automático: podría cobrar dos veces.
        retryable: e.retryable && mode !== 'real',
        reference: correlationId.slice(0, 8),
      };
    }
    finish('crashed');
    log.error('query.crashed', { ...base, latencyMs, error: e instanceof Error ? e.name : 'unknown' });
    throw e;
  }
}
