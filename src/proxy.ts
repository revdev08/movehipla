/**
 * Primera capa de protección en los modos PlacApi: toda ruta, salvo la
 * pantalla de acceso y los archivos estáticos, exige una sesión válida y que
 * la solicitud llegue por localhost. Las páginas y acciones que gastan
 * créditos vuelven a verificar la sesión (src/modules/security/guard.ts).
 */
import { NextResponse, type NextRequest } from 'next/server';
import { loadConfig } from './modules/config/env.ts';
import { isGated, isLocalHost, SESSION_COOKIE, sessionSecret, verifySessionToken } from './modules/security/session.ts';

export function proxy(request: NextRequest) {
  const cfg = loadConfig();
  if (!isGated(cfg)) return NextResponse.next();

  if (!isLocalHost(request.headers.get('host'))) {
    return new NextResponse('Solo disponible en este equipo (localhost).', { status: 403 });
  }
  const { pathname } = request.nextUrl;
  if (pathname === '/acceso') return NextResponse.next();

  if (verifySessionToken(request.cookies.get(SESSION_COOKIE)?.value, sessionSecret(cfg))) return NextResponse.next();

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new NextResponse('Sesión requerida.', { status: 401 });
  }
  const url = request.nextUrl.clone();
  url.pathname = '/acceso';
  url.search = `?next=${encodeURIComponent(pathname)}`;
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
