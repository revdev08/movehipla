/**
 * Registro local de créditos gastados en PlacApi en modo real.
 *
 * - Se guarda en mvehipla/.data/credit-ledger.json (ignorado por Git), así el
 *   presupuesto sobrevive a reinicios del servidor.
 * - Solo guarda placa enmascarada, fecha, endpoints y créditos: ningún dato del vehículo.
 * - Antes de cada consulta se reserva el máximo posible; al terminar se ajusta
 *   al cobro real. Si el proceso muere a mitad, la reserva queda contada
 *   (preferimos subestimar el saldo a gastar de más).
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { maskId } from '../../../../poc/src/redact.ts';

export interface LedgerEntry {
  id: string;
  at: string;
  plate: string; // enmascarada
  plateHash: string; // para detectar repeticiones sin guardar la placa
  reserved: number;
  charged: number | null; // null mientras la consulta está en curso
  endpoints: string[];
  outcome?: string;
}

export interface LedgerState {
  entries: LedgerEntry[];
}

export class CreditLedger {
  private readonly file: string;
  constructor(file = path.join(process.cwd(), '.data', 'credit-ledger.json')) {
    this.file = file;
  }

  read(): LedgerState {
    try {
      const s = JSON.parse(readFileSync(this.file, 'utf8')) as LedgerState;
      return Array.isArray(s.entries) ? s : { entries: [] };
    } catch {
      return { entries: [] };
    }
  }

  private write(s: LedgerState): void {
    mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify(s, null, 2));
    renameSync(tmp, this.file);
  }

  /** Créditos comprometidos: cobrados o reservados por consultas sin cerrar. */
  spent(): number {
    return this.read().entries.reduce((n, e) => n + (e.charged ?? e.reserved), 0);
  }

  static hash(plate: string): string {
    return createHash('sha256').update(`placa:${plate}`).digest('hex').slice(0, 16);
  }

  /** Última consulta exitosa de la placa en las últimas `hours` horas. */
  recent(plate: string, hours: number, now = Date.now()): LedgerEntry | null {
    const h = CreditLedger.hash(plate);
    const since = now - hours * 3_600_000;
    return this.read().entries.filter((e) => e.plateHash === h && Date.parse(e.at) >= since && e.outcome === 'ok').at(-1) ?? null;
  }

  reserve(id: string, plate: string, units: number, endpoints: string[], now = new Date()): void {
    const s = this.read();
    s.entries.push({ id, at: now.toISOString(), plate: maskId(plate), plateHash: CreditLedger.hash(plate), reserved: units, charged: null, endpoints });
    this.write(s);
  }

  settle(id: string, charged: number | 'unknown', outcome: string): void {
    const s = this.read();
    const e = s.entries.find((x) => x.id === id);
    if (!e) return;
    // Si el cobro es desconocido, se deja la reserva completa como gastada.
    e.charged = charged === 'unknown' ? e.reserved : charged;
    e.outcome = outcome;
    this.write(s);
  }
}
