import type { VehicleDataProvider } from '../../../../poc/src/providers/provider.ts';
import type { AppConfig } from '../config/env.ts';
import { DemoProvider } from './demo-provider.ts';
import { PlacApiReportProvider } from './placapi-provider.ts';

/** Un proveedor por proceso: así el registro de llamadas en curso es único. */
let cached: { key: string; provider: VehicleDataProvider } | null = null;

export function providerFromConfig(cfg: AppConfig): VehicleDataProvider {
  const key = `${cfg.vehicleProvider}:${cfg.providerTimeoutMs}:${cfg.demoLatencyMs}:${cfg.live?.allowReferencePlate ?? false}:${cfg.saveFullResponse}`;
  if (cached?.key === key) return cached.provider;
  let provider: VehicleDataProvider;
  switch (cfg.vehicleProvider) {
    case 'simulated':
      provider = new DemoProvider(cfg.demoLatencyMs);
      break;
    case 'placapi-sandbox':
      provider = new PlacApiReportProvider({ environment: 'sandbox', apiKey: cfg.placapiApiKey!, timeoutMs: cfg.providerTimeoutMs, keepRaw: cfg.saveFullResponse });
      break;
    case 'placapi-live':
      provider = new PlacApiReportProvider({ environment: 'production', apiKey: cfg.placapiApiKey!, timeoutMs: cfg.providerTimeoutMs, allowReferencePlate: cfg.live?.allowReferencePlate ?? false, keepRaw: cfg.saveFullResponse });
      break;
  }
  cached = { key, provider };
  return provider;
}
