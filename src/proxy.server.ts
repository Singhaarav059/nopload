import { NextResponse, type NextRequest } from "next/server";
import { hasLocale, matchLocale } from "@/lib/i18n/locales";
import { movedTo } from "@/lib/i18n/slugs";
import { hasPage } from "@/lib/pages";

// Pages of their own under /{lang}, beside the tools and the kit.
const ROUTES = new Set(["contact", "open", "workflows"]);

// Every page lives under a locale prefix. Requests without one are sent to
// the visitor's saved or preferred language.
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const first = pathname.split("/")[1] ?? "";
  if (hasLocale(first)) {
    // Tools' old English addresses in other languages: /es/merge-pdf → /es/unir-pdf.
    const moved = movedTo(pathname.split("/")[2] ?? "", first);
    if (moved && pathname.split("/").length === 3) {
      const url = request.nextUrl.clone();
      url.pathname = moved;
      return NextResponse.redirect(url, 301);
    }
    // An address with no page: 404 now, in its language. Left to the page,
    // the fallback shell would already have streamed with 200 by the time it
    // found out; and nothing lives deeper than /{lang}/{slug}, where Next
    // would show its bare English 404.
    const [, , slug, ...rest] = pathname.split("/");
    if (slug && (rest.some(Boolean) || (!ROUTES.has(slug) && !hasPage(first, slug)))) {
      const url = request.nextUrl.clone();
      url.pathname = `/${first}/404`;
      // The page calls notFound(), built ahead, so the status is 404 (a status
      // given here would be lost).
      return NextResponse.rewrite(url);
    }
    // Remember the language in use, so a bare "/" later returns to it.
    if (request.cookies.get("locale")?.value === first) return;
    const res = NextResponse.next();
    res.cookies.set("locale", first, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
    return res;
  }
  const saved = request.cookies.get("locale")?.value;
  const locale = saved && hasLocale(saved) ? saved : matchLocale(request.headers.get("accept-language"));
  const url = request.nextUrl.clone();
  url.pathname = `/${locale}${pathname === "/" ? "" : pathname}`;
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!api|_next|vendor|sw\\.js|manifest\\.webmanifest|icon|apple-icon|favicon|robots\\.txt|sitemap\\.xml|.*\\..*).*)"],
};
