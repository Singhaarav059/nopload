import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import { GlyphText } from "@/components/Glyph";
import { notFound } from "next/navigation";
import localFont from "next/font/local";
import "../globals.css";
import "../app.css";
import "../tools.css";
import "../studio.css";
import "../sketch.css";
import "../home2.css";
import "../bench.css";
import "../hue.css";
import "../mech.css";
import "../motion.css";
import "../intro.css";
import { I18nProvider } from "@/components/I18n";
import { clientDict } from "@/lib/i18n/meta";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { STATIC } from "@/lib/mode";
import { ServiceWorker } from "@/components/ServiceWorker";
import { Stats } from "@/components/Stats";
import { ExtensionHandoff } from "@/components/ExtensionHandoff";
import { AppShell } from "@/components/AppShell";
import { ZoomLinks } from "@/components/tactile/ZoomLinks";
import { EGRESS_SCRIPT } from "@/lib/egress";
import { Welcome } from "@/components/Welcome";
import { PageTransition } from "@/components/PageTransition";
import { CommandBar } from "@/components/CommandBar";
import { format, getDictionary } from "@/lib/i18n/dictionary";
import { snippet } from "@/lib/seo";
import { TOOLS } from "@/lib/tools";
import { KIT_LISTED as KIT } from "@/lib/kit";
import { hasLocale, isRtl, LOCALE_CODES } from "@/lib/i18n/locales";
import { BRAND, SITE_URL } from "@/lib/brand";
import { THEME_SCRIPT } from "@/lib/theme";
import { DEVICE_SCRIPT } from "@/lib/device";
import { INTRO_ON, introScript } from "@/lib/intro";
import { kitId, kitStrings, kt } from "@/lib/kit/i18n";

// Committed in src/app/fonts, so builds never reach out to a font CDN.
// Bench (12-08): one family. Geist for the UI and the titles (display sizes tighten their tracking, bench.css),
// Geist Mono only for keys and codes.
const sans = localFont({ src: "../fonts/Geist-Variable.woff2", variable: "--font-geist-sans", weight: "100 900" });
const mono = localFont({ src: "../fonts/GeistMono-Variable.woff2", variable: "--font-geist-mono", weight: "100 900", preload: false });

export function generateStaticParams() {
  return LOCALE_CODES.map((lang) => ({ lang }));
}

export async function generateMetadata({ params }: LayoutProps<"/[lang]">): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) return {};
  const t = await getDictionary(lang);
  // Canonical and language links are per page (src/lib/seo.ts).
  return {
    metadataBase: new URL(SITE_URL),
    title: { default: `${BRAND.name}: ${t["home.allTitle"]}`, template: `%s · ${BRAND.name}` },
    description: snippet(format(t["home.allSubtitle"], { n: TOOLS.length + KIT.length })),
    applicationName: BRAND.name,
    icons: {
      icon: [{ url: "/favicon.ico", sizes: "48x48" }, { url: "/icon.svg", type: "image/svg+xml" }],
      apple: "/apple-touch-icon.png",
    },
    manifest: "/manifest.webmanifest",
    // Opened from an iPhone's or iPad's home screen: full screen, the page
    // under a see-through status bar (app.css keeps clear of it).
    appleWebApp: { capable: true, title: BRAND.name, statusBarStyle: "black-translucent" },
  };
}

export const viewport: Viewport = {
  // Edge to edge on phones with rounded corners and notches; the app's bars
  // pad themselves with the safe-area insets.
  viewportFit: "cover",
  themeColor: [
    // The desk's colour in each theme (src/lib/theme.ts THEME_COLOR; the theme script sets the chosen one).
    { media: "(prefers-color-scheme: light)", color: "#F5F5F7" },
    { media: "(prefers-color-scheme: dark)", color: "#0B0B0D" },
  ],
};

export default async function RootLayout({ children, params }: LayoutProps<"/[lang]">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const dict = await getDictionary(lang);
  // The launch intro's words (src/lib/intro.ts): the Compress tool's name typed like a search, and the chips.
  const intro = INTRO_ON && introScript({
    query: dict["tool.compress.name"].toLocaleLowerCase(lang),
    chips: [kt(await kitStrings(lang, "meta"), kitId.name("ai-background-remover"), "AI Background Remover"), dict["tool.merge.name"], dict["tool.compress.name"]],
  }, lang);
  return (
    // Dark as built; THEME_SCRIPT sets the chosen theme before the first paint
    // (suppressHydrationWarning: so data-theme can differ from what React built).
    <html lang={lang} dir={isRtl(lang) ? "rtl" : "ltr"} data-theme="light" className={`${sans.variable} ${mono.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: DEVICE_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: EGRESS_SCRIPT }} />
      </head>
      <body className="flex min-h-dvh flex-col">
        {/* first in <body>, so the layer is up from the first paint (it adds itself; React never sees it) */}
        {intro && <script dangerouslySetInnerHTML={{ __html: intro }} />}
        <GlyphText />
        <I18nProvider locale={lang} dict={clientDict(dict)}>
          <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[60] focus:rounded-lg focus:bg-surface focus:px-3 focus:py-2">
            {dict["nav.skip"]}
          </a>
          <div className="shell">
            <div className="shell-col">
              <Streamed><Header /></Streamed>
              {/* Decoration hangs past the edges; clip it without making a scroll container (sticky still works). */}
              <main id="main" className="flex-1 overflow-x-clip">
                <Streamed><ExtensionHandoff /></Streamed>
                <Streamed><PageTransition>{children}</PageTransition></Streamed>
              </main>
              <Footer />
            </div>
          </div>
          <ServiceWorker />
          <ZoomLinks />
          {STATIC && <Stats />}
          <Streamed><AppShell /></Streamed>
          <Welcome />
          <Streamed><CommandBar /></Streamed>
        </I18nProvider>
      </body>
    </html>
  );
}

// Parts that read the address. The server build doesn't know it for its
// catch-all 404, so there they stream in; the static build knows it for every
// page and keeps them in the HTML as they are (a boundary would park them in a
// hidden block until React's script reveals it: no first frame without JS).
function Streamed({ children }: { children: React.ReactNode }) {
  return STATIC ? children : <Suspense fallback={null}>{children}</Suspense>;
}
