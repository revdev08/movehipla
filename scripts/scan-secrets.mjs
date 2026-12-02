#!/usr/bin/env node
/**
 * Escaneo de secretos sin dependencias (TC-092, RNF-008).
 * Recorre la carpeta del proyecto (por defecto, la carpeta padre de mvehipla:
 * docs, poc y mvehipla) y falla si encuentra llaves, tokens o archivos .env.
 * Nunca imprime el valor encontrado: solo archivo, línea y regla.
 *
 * Uso: node scripts/scan-secrets.mjs [carpeta]
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(process.argv[2] ?? path.join(here, '..', '..'));

const SKIP_DIRS = new Set(['node_modules', '.next', '.git', '.turbo', 'coverage']);
const SKIP_EXT = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.pdf', '.zip', '.woff', '.woff2', '.ttf']);
const MAX_BYTES = 2_000_000;

export const RULES = [
  { id: 'llave-privada', re: /-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----/ },
  { id: 'aws-access-key', re: /\bAKIA[0-9A-Z]{16}\b/ },
  { id: 'github-token', re: /\bgh[pousr]_[A-Za-z0-9]{30,}\b/ },
  { id: 'stripe-clerk-secret', re: /\bsk_(?:live|test)_[A-Za-z0-9]{16,}\b/ },
  { id: 'mercadopago-token', re: /\b(?:APP_USR|TEST)-\d{6,}-\d{6}-[a-f0-9]{20,}/ },
  { id: 'jwt', re: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/ },
  // Asignación literal a un nombre que parece credencial: API_KEY="...", "x-api-key": "...", token: '...'
  {
    id: 'credencial-literal',
    re: /([A-Za-z0-9_.-]*(?:api[_-]?key|_key|secret|token|password|passwd|clave)["']?)\s*[:=]\s*["']([^"'\s]{16,})["']/i,
    allow: (m) => /^(?:process\.env|import\.meta|<|\$\{|x{6,}|\*{3,}|\.{3})/i.test(m[2]),
  },
];

export function scanText(text, rules = RULES) {
  const findings = [];
  const lines = text.split(/\r?\n/);
  lines.forEach((line, i) => {
    for (const r of rules) {
      const m = r.re.exec(line);
      if (m && !(r.allow && r.allow(m))) findings.push({ line: i + 1, rule: r.id });
    }
  });
  return findings;
}

function gitignored(dir, name) {
  try {
    const lines = readFileSync(path.join(dir, '.gitignore'), 'utf8').split(/\r?\n/).map((l) => l.trim());
    return lines.includes(name) || lines.includes('.env.*') || lines.includes('.env*');
  } catch {
    return false;
  }
}

export function scanDir(dir) {
  const out = [];
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      const p = path.join(d, name);
      const st = statSync(p);
      if (st.isDirectory()) {
        if (!SKIP_DIRS.has(name)) walk(p);
        continue;
      }
      const rel = path.relative(dir, p);
      // .env.local es el archivo local de Next.js para secretos: se permite solo si
      // el .gitignore de su carpeta lo excluye (así nunca llega al repositorio).
      if (name === '.env.local' && gitignored(d, name)) continue;
      if (/^\.env(\..+)?$/.test(name) && name !== '.env.example') {
        out.push({ file: rel, line: 0, rule: 'archivo-env' });
        continue;
      }
      if (SKIP_EXT.has(path.extname(name).toLowerCase()) || st.size > MAX_BYTES) continue;
      for (const f of scanText(readFileSync(p, 'utf8'))) out.push({ file: rel, ...f });
    }
  };
  walk(dir);
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const findings = scanDir(root);
  if (findings.length === 0) {
    console.log(`Escaneo de secretos: sin hallazgos en ${root}`);
  } else {
    console.error(`Escaneo de secretos: ${findings.length} hallazgo(s). Valores omitidos.`);
    for (const f of findings) console.error(`  ${f.file}:${f.line}  [${f.rule}]`);
    process.exit(1);
  }
}
