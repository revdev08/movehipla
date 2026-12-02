/**
 * Configuración del servidor, validada al arrancar (src/instrumentation.ts)
 * y en cada uso. Un valor inválido detiene la aplicación con un mensaje claro
 * en lugar de producir un comportamiento silencioso.
 *
 * Variables (ver .env.example):
 *   VEHICLE_PROVIDER        simulated | placapi-sandbox | placapi-live   (por defecto simulated)
 *   DEMO_LATENCY_MS         0–10000, por defecto 1200 (solo simulado)
 *   PROVIDER_TIMEOUT_MS     500–90000, por defecto 8000 (simulado) o 30000 (PlacApi)
 *   LOG_LEVEL               debug | info | warn | error | silent, por defecto info
 *
 * Solo PlacApi (la llave nunca va en archivos: se define en la consola):
 *   PLACAPI_API_KEY         obligatoria en placapi-sandbox y placapi-live
 *   APP_ACCESS_CODE         código para entrar a la página (mín. 10 caracteres). Lo genera
 *                           `npm run iniciar` en cada arranque; nunca va en un archivo
 *
 * Solo placapi-live (consultas que cobran créditos):
 *   POC_ALLOW_PRODUCTION    debe ser exactamente "si-autorizado-por-escrito"
 *   AUTHORIZED_PLATES       placas autorizadas por su propietario, separadas por coma (obligatoria)
 *   PLACAPI_CREDIT_BUDGET   créditos máximos para toda la prueba, 1–1000 (obligatoria)
 *   MAX_CREDITS_PER_QUERY   tope por informe, 1–50, por defecto 13
 *   ALLOW_REFERENCE_PLATE   "si-es-mi-vehiculo" para permitir XOS43H en AUTHORIZED_PLATES (vehículo del fundador,
 *                           autorizado el 2026-11-30); sin esta variable sigue bloqueada
 *   PLACAPI_ALLOW_REPEAT    "si" para permitir repetir (y volver a pagar) una placa ya consultada en las últimas 24 h
 */
export type LogLevel = 'debug' | 'info' | 'warn' | 'error' | 'silent';
export type ProviderMode = 'simulated' | 'placapi-sandbox' | 'placapi-live';

export interface LiveConfig {
  authorizedPlates: Set<string>;
  creditBudget: number;
  maxCreditsPerQuery: number;
  allowRepeat: boolean;
  /** El fundador autorizó consultar la placa de referencia (su moto). */
  allowReferencePlate: boolean;
}

export interface AppConfig {
  vehicleProvider: ProviderMode;
  demoLatencyMs: number;
  providerTimeoutMs: number;
  logLevel: LogLevel;
  /** Presente solo en modos PlacApi. Nunca se registra ni se envía al navegador. */
  placapiApiKey?: string;
  /** Código de acceso a la página en modos PlacApi. Nunca se registra. */
  accessCode?: string;
  /**
   * SAVE_FULL_RESPONSE=si (solo modos PlacApi): guarda cifrada la respuesta
   * JSON completa de PlacApi para validarla campo por campo en /validar/PLACA.
   * Puede incluir datos del propietario: queda solo en este equipo.
   */
  saveFullResponse: boolean;
  live?: LiveConfig;
}

export class ConfigError extends Error {
  constructor(message: string) {
    super(`Configuración inválida: ${message}`);
    this.name = 'ConfigError';
  }
}

type Env = Record<string, string | undefined>;

function intIn(env: Env, name: string, min: number, max: number, def: number | null): number {
  const raw = env[name];
  if (raw === undefined || raw.trim() === '') {
    if (def === null) throw new ConfigError(`falta ${name} (entero entre ${min} y ${max}).`);
    return def;
  }
  if (!/^\d+$/.test(raw.trim())) throw new ConfigError(`${name} debe ser un entero entre ${min} y ${max} (recibido "${raw}").`);
  const n = Number(raw);
  if (n < min || n > max) throw new ConfigError(`${name} debe estar entre ${min} y ${max} (recibido ${n}).`);
  return n;
}

const LEVELS: LogLevel[] = ['debug', 'info', 'warn', 'error', 'silent'];
const MODES: ProviderMode[] = ['simulated', 'placapi-sandbox', 'placapi-live'];
export const LIVE_CONFIRMATION = 'si-autorizado-por-escrito';
/**
 * Placa del caso de referencia del negocio. Bloqueada salvo autorización
 * explícita del propietario (ALLOW_REFERENCE_PLATE=si-es-mi-vehiculo).
 */
export const REFERENCE_PLATES = new Set(['XOS43H']);
export const REFERENCE_PLATE_CONFIRMATION = 'si-es-mi-vehiculo';

function parsePlates(raw: string | undefined, allowReference: boolean): Set<string> {
  const plates = (raw ?? '')
    .split(',')
    .map((p) => p.normalize('NFKC').toUpperCase().replace(/[\s\-.]/g, ''))
    .filter(Boolean);
  for (const p of plates) {
    if (!/^[A-Z]{3}\d{2}[A-Z0-9]$/.test(p)) throw new ConfigError(`AUTHORIZED_PLATES contiene una placa con formato inválido.`);
    if (REFERENCE_PLATES.has(p) && !allowReference) {
      throw new ConfigError(`AUTHORIZED_PLATES incluye la placa de referencia ${p}: solo se permite con ALLOW_REFERENCE_PLATE=${REFERENCE_PLATE_CONFIRMATION}.`);
    }
  }
  return new Set(plates);
}

export function loadConfig(env: Env = process.env): AppConfig {
  const provider = (env.VEHICLE_PROVIDER ?? 'simulated').trim() as ProviderMode;
  if (!MODES.includes(provider)) {
    throw new ConfigError(`VEHICLE_PROVIDER debe ser uno de ${MODES.join(', ')} (recibido "${provider}").`);
  }
  const level = (env.LOG_LEVEL ?? 'info').trim() as LogLevel;
  if (!LEVELS.includes(level)) throw new ConfigError(`LOG_LEVEL debe ser uno de ${LEVELS.join(', ')}.`);
  const isPlacApi = provider !== 'simulated';

  const cfg: AppConfig = {
    vehicleProvider: provider,
    demoLatencyMs: intIn(env, 'DEMO_LATENCY_MS', 0, 10_000, 1200),
    providerTimeoutMs: intIn(env, 'PROVIDER_TIMEOUT_MS', 500, 90_000, isPlacApi ? 30_000 : 8000),
    logLevel: level,
    saveFullResponse: false,
  };

  if (isPlacApi) {
    const key = env.PLACAPI_API_KEY?.trim();
    if (!key) throw new ConfigError(`${provider} requiere PLACAPI_API_KEY (en .env.local, que Git ignora, o en la consola con "npm run iniciar").`);
    cfg.placapiApiKey = key;
    const code = env.APP_ACCESS_CODE?.trim().toUpperCase().replace(/[\s-]/g, '');
    if (!code || code.length < 10) {
      throw new ConfigError(`${provider} requiere APP_ACCESS_CODE (mín. 10 caracteres) para proteger la página. Defínelo en .env.local o usa "npm run iniciar", que lo genera.`);
    }
    cfg.accessCode = code;
    const full = (env.SAVE_FULL_RESPONSE ?? '').trim().toLowerCase();
    if (full !== '' && full !== 'si' && full !== 'no') throw new ConfigError('SAVE_FULL_RESPONSE debe ser "si" o "no".');
    cfg.saveFullResponse = full === 'si';
  }

  if (provider === 'placapi-live') {
    if (env.POC_ALLOW_PRODUCTION !== LIVE_CONFIRMATION) {
      throw new ConfigError(`placapi-live cobra créditos: define POC_ALLOW_PRODUCTION=${LIVE_CONFIRMATION} para confirmarlo.`);
    }
    const allowReferencePlate = env.ALLOW_REFERENCE_PLATE === REFERENCE_PLATE_CONFIRMATION;
    const authorizedPlates = parsePlates(env.AUTHORIZED_PLATES, allowReferencePlate);
    if (authorizedPlates.size === 0) throw new ConfigError('placapi-live requiere AUTHORIZED_PLATES con al menos una placa autorizada por su propietario.');
    const creditBudget = intIn(env, 'PLACAPI_CREDIT_BUDGET', 1, 1000, null);
    const maxCreditsPerQuery = intIn(env, 'MAX_CREDITS_PER_QUERY', 1, 50, 13);
    cfg.live = { authorizedPlates, creditBudget, maxCreditsPerQuery, allowRepeat: env.PLACAPI_ALLOW_REPEAT === 'si', allowReferencePlate };
  }
  return cfg;
}

/** Versión segura para registrar: sin llave y sin la lista de placas. */
export function describeConfig(cfg: AppConfig): Record<string, unknown> {
  return {
    provider: cfg.vehicleProvider,
    providerTimeoutMs: cfg.providerTimeoutMs,
    apiKeyPresent: Boolean(cfg.placapiApiKey),
    accessGate: Boolean(cfg.accessCode),
    saveFullResponse: cfg.saveFullResponse,
    ...(cfg.live ? { authorizedPlates: cfg.live.authorizedPlates.size, creditBudget: cfg.live.creditBudget, maxCreditsPerQuery: cfg.live.maxCreditsPerQuery } : {}),
  };
}
