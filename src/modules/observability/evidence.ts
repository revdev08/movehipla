/**
 * Evidencia redactada de las consultas a PlacApi (sandbox y real), en
 * mvehipla/results/placapi/. Guarda solo: placa enmascarada, estados por
 * campo, forma del JSON (claves y tipos), conteos de trámites, códigos de
 * alerta, latencias y créditos. Nunca valores del vehículo, la llave ni la placa completa.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { maskId } from '../../../../poc/src/redact.ts';
import type { NormalizedVehicle } from '../../../../poc/src/types.ts';
import type { CallReport } from '../providers/placapi-provider.ts';

export interface EvidenceInput {
  mode: string;
  plate: string;
  correlationId: string;
  startedAt: string;
  outcome: string;
  report?: CallReport;
  vehicle?: NormalizedVehicle;
  alertCodes?: string[];
  completeness?: string;
  creditsCharged?: number;
  creditsUnknown?: boolean;
  /** Valores que nunca deben aparecer en el archivo (llave, placa completa). */
  secrets: string[];
  dir?: string;
}

export function fieldStatus(v: NormalizedVehicle): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, dp] of Object.entries(v)) {
    if (dp && typeof dp === 'object' && 'status' in dp) out[k] = (dp as { status: string }).status;
  }
  return out;
}

export function buildEvidence(e: EvidenceInput): Record<string, unknown> {
  return {
    mode: e.mode,
    plate: maskId(e.plate),
    correlationId: e.correlationId,
    startedAt: e.startedAt,
    outcome: e.outcome,
    creditsCharged: e.creditsCharged ?? null,
    creditsUnknown: e.creditsUnknown ?? false,
    completeness: e.completeness ?? null,
    alerts: e.alertCodes ?? [],
    vehicleClass: e.vehicle?.vehicleClass.value ?? null,
    fieldStatus: e.vehicle ? fieldStatus(e.vehicle) : null,
    unmappedFields: e.vehicle?.unmappedFields ?? [],
    providerWarnings: e.vehicle?.providerWarnings.length ?? 0,
    tramites: e.report?.tramites ?? null,
    calls: e.report?.calls ?? [],
  };
}

export function writeEvidence(e: EvidenceInput): string {
  const doc = buildEvidence(e);
  const text = JSON.stringify(doc, null, 2);
  for (const s of e.secrets) {
    if (s && s.length >= 4 && text.includes(s)) throw new Error('La evidencia contiene un valor sensible; no se escribe.');
  }
  const dir = e.dir ?? path.join(process.cwd(), 'results', 'placapi');
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${e.mode}-${e.startedAt.replace(/[:.]/g, '-')}-${maskId(e.plate).replace(/\*/g, 'x')}.json`);
  writeFileSync(file, text + '\n');
  return file;
}
