/**
 * Se ejecuta una vez al arrancar el servidor de Next.js.
 * Valida la configuración para fallar al inicio y no en la primera consulta.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { loadConfig, describeConfig } = await import('./modules/config/env.ts');
    const cfg = loadConfig();
    const { createLogger } = await import('./modules/observability/logger.ts');
    createLogger(cfg.logLevel).info('app.started', describeConfig(cfg));
  }
}
