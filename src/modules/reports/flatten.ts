/** Convierte un JSON en filas "ruta → valor" para revisarlo campo por campo. */
export interface FlatRow {
  path: string;
  value: string;
}

export function flatten(value: unknown, prefix = '', out: FlatRow[] = [], depth = 0): FlatRow[] {
  if (depth > 20) {
    out.push({ path: prefix || '(raíz)', value: '…' });
    return out;
  }
  if (Array.isArray(value)) {
    if (value.length === 0) out.push({ path: prefix || '(raíz)', value: '[] (vacío)' });
    value.forEach((v, i) => flatten(v, `${prefix}[${i}]`, out, depth + 1));
  } else if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length === 0) out.push({ path: prefix || '(raíz)', value: '{} (vacío)' });
    for (const [k, v] of entries) flatten(v, prefix ? `${prefix}.${k}` : k, out, depth + 1);
  } else {
    out.push({ path: prefix || '(raíz)', value: value === null ? 'null' : value === '' ? '"" (vacío)' : String(value) });
  }
  return out;
}
