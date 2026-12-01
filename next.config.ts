import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { NextConfig } from 'next';
import { securityHeaders } from './src/modules/config/security-headers.ts';

// El MVP reutiliza el código de la PoC (../poc/src) sin copiarlo.
// La raíz de Turbopack se sube un nivel para que pueda leer esa carpeta.
const projectRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

const nextConfig: NextConfig = {
  turbopack: { root: projectRoot },
  outputFileTracingRoot: projectRoot,
  poweredByHeader: false,
  // El generador de PDF se carga en Node tal cual (usa WASM y fuentes internas).
  serverExternalPackages: ['@react-pdf/renderer'],
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders(process.env.NODE_ENV !== 'production') }];
  },
};

export default nextConfig;
