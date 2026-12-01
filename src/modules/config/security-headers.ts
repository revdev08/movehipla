/**
 * Cabeceras de seguridad para todas las rutas.
 * La CSP permite 'unsafe-inline' en scripts porque Next.js inyecta scripts
 * de arranque en línea; pasar a CSP con nonce queda para la Fase 1 con despliegue.
 * En desarrollo se añade 'unsafe-eval', que necesita la recarga en caliente.
 * HSTS se activa al desplegar con HTTPS (no aplica en localhost).
 */
export function securityHeaders(dev: boolean): Array<{ key: string; value: string }> {
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    `connect-src 'self'${dev ? ' ws: wss:' : ''}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
  return [
    { key: 'Content-Security-Policy', value: csp },
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'Referrer-Policy', value: 'no-referrer' },
    { key: 'X-Frame-Options', value: 'DENY' },
    { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()' },
    { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
    // Demo con datos simulados: no indexar.
    { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
  ];
}
