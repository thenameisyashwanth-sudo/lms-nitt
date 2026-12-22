import { NextResponse, type NextRequest } from "next/server";

/** Quick redirect for signed-out visitors. The real check is requireViewer() on every page and action. */
export function proxy(request: NextRequest) {
  const signedIn = request.cookies.getAll().some((c) => /authjs\.session-token/.test(c.name));
  if (signedIn) return NextResponse.next();
  const url = new URL("/login", request.url);
  if (request.nextUrl.pathname !== "/") url.searchParams.set("next", request.nextUrl.pathname);
  return NextResponse.redirect(url);
}

export const config = { matcher: ["/((?!api|login|_next|brand|favicon.ico|icon.png|robots.txt).*)"] };
