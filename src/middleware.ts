import { NextResponse, type NextRequest } from "next/server";

// Filtro rápido: sin cookie de sesión → /login. La validación real se hace en cada página y endpoint.
export function middleware(req: NextRequest) {
  if (!req.cookies.has("tt_session")) {
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  // todas las páginas excepto login, setup, API y archivos estáticos
  matcher: ["/((?!login|setup|olvide-clave|restablecer|api|_next/static|_next/image|favicon.ico|manifest.webmanifest|sw.js|offline.html|icons/).*)"],
};
