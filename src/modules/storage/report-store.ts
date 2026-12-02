/**
 * Informes reales guardados en disco para no volver a pagar por la misma placa.
 *
 * - Se guarda el vehículo normalizado (sin datos del propietario: no hay nombres,
 *   documentos, VIN, chasis ni motor) y las advertencias del orquestador. Al
 *   abrirlo se vuelve a armar el informe con el código actual, así los cambios
 *   de diseño o de reglas se ven sin gastar créditos.
 * - Cifrado AES-256-GCM. La clave se deriva de la llave de PlacApi (que solo
 *   vive en la consola), así que sin la llave el archivo no se puede leer.
 * - El nombre del archivo es un HMAC de la placa: no revela cuál es.
 * - Carpeta .data/informes (ignorada por Git). Para forzar una consulta nueva,
 *   borra el archivo de esa placa o toda la carpeta.
 * - Modo validación (SAVE_FULL_RESPONSE=si): además guarda la respuesta completa
 *   de PlacApi en .data/respuestas, con el mismo cifrado. Esa respuesta SÍ puede
 *   tener datos del propietario y del vehículo (VIN, chasis, motor, trámites):
 *   solo para validar con el dueño del vehículo, nunca para compartir.
 */
import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { NormalizedVehicle } from '../../../../poc/src/types.ts';

export interface SavedReport {
  plate: string;
  savedAt: string;
  vehicle: NormalizedVehicle;
  warnings: string[];
}

interface Envelope {
  v: 1;
  salt: string;
  iv: string;
  tag: string;
  data: string;
}

export const DEFAULT_STORE_DIR = path.join(process.cwd(), '.data', 'informes');
/** Respuestas completas de PlacApi (modo validación, SAVE_FULL_RESPONSE=si). */
export const DEFAULT_RAW_DIR = path.join(process.cwd(), '.data', 'respuestas');

export interface RawResponse {
  endpoint: string;
  httpStatus: number | null;
  body: unknown;
}

export interface SavedRaw {
  plate: string;
  savedAt: string;
  mode: 'sandbox' | 'real';
  /** ok, not_found, timeout… */
  outcome: string;
  responses: RawResponse[];
}

function fileFor(dir: string, plate: string, apiKey: string): string {
  const id = createHmac('sha256', `mvehipla-nombre|${apiKey}`).update(plate).digest('hex').slice(0, 32);
  return path.join(dir, `${id}.json.enc`);
}

function keyFor(apiKey: string, salt: Buffer): Buffer {
  return Buffer.from(hkdfSync('sha256', apiKey, salt, 'mvehipla-informes-v1', 32));
}

function writeEncrypted(obj: { plate: string }, apiKey: string, dir: string): string {
  mkdirSync(dir, { recursive: true });
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keyFor(apiKey, salt), iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(obj), 'utf8'), cipher.final()]);
  const env: Envelope = { v: 1, salt: salt.toString('base64'), iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: data.toString('base64') };
  const file = fileFor(dir, obj.plate, apiKey);
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, JSON.stringify(env));
  renameSync(tmp, file);
  return file;
}

export function saveReport(r: SavedReport, apiKey: string, dir = DEFAULT_STORE_DIR): string {
  return writeEncrypted(r, apiKey, dir);
}

/** null si no existe, si la llave cambió o si el archivo fue alterado. */
export function loadReport(plate: string, apiKey: string, dir = DEFAULT_STORE_DIR): SavedReport | null {
  return readEncrypted<SavedReport>(plate, apiKey, dir);
}

export function saveRaw(r: SavedRaw, apiKey: string, dir = DEFAULT_RAW_DIR): string {
  return writeEncrypted(r, apiKey, dir);
}

export function loadRaw(plate: string, apiKey: string, dir = DEFAULT_RAW_DIR): SavedRaw | null {
  return readEncrypted<SavedRaw>(plate, apiKey, dir);
}

function readEncrypted<T extends { plate: string }>(plate: string, apiKey: string, dir: string): T | null {
  let env: Envelope;
  try {
    env = JSON.parse(readFileSync(fileFor(dir, plate, apiKey), 'utf8')) as Envelope;
  } catch {
    return null;
  }
  try {
    const decipher = createDecipheriv('aes-256-gcm', keyFor(apiKey, Buffer.from(env.salt, 'base64')), Buffer.from(env.iv, 'base64'));
    decipher.setAuthTag(Buffer.from(env.tag, 'base64'));
    const json = Buffer.concat([decipher.update(Buffer.from(env.data, 'base64')), decipher.final()]).toString('utf8');
    const r = JSON.parse(json) as T;
    return r.plate === plate ? r : null;
  } catch {
    return null;
  }
}

export function countSaved(dir = DEFAULT_STORE_DIR): number {
  try {
    return readdirSync(dir).filter((f) => f.endsWith('.json.enc')).length;
  } catch {
    return 0;
  }
}
