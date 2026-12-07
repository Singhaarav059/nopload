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
import "../comic.css";
import "../bench.css";
import "../desk.css";
import "../home2.css";
import "../tactile.css";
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

// Committed in src/app/fonts, so builds never reach out to a font CDN.
// Tactile (12-07, docs/design/tactile): Geist for the UI (kept on the old variable name so every rule follows),
// Bricolage Grotesque for display titles, Geist Mono for labels, Caveat for sticky-note captions on the desk.
const sans = localFont({ src: "../fonts/Geist-Variable.woff2", variable: "--font-geist-sans", weight: "100 900" });
const mono = localFont({ src: "../fonts/GeistMono-Variable.woff2", variable: "--font-geist-mono", weight: "100 900", preload: false });
const display = localFont({ src: [{ path: "../fonts/BricolageGrotesque-Bold.woff2", weight: "700", style: "normal" }], variable: "--font-display-face", display: "swap", fallback: ["Arial", "sans-serif"], adjustFontFallback: "Arial" });
const hand = localFont({ src: "../fonts/Caveat-Variable.woff2", variable: "--font-hand", weight: "400 700", preload: false });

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
    // Dark unless light was chosen (src/lib/theme.ts), whatever the device says.
    { media: "(prefers-color-scheme: light)", color: "#000000" },
    { media: "(prefers-color-scheme: dark)", color: "#000000" },
  ],
};

export default async function RootLayout({ children, params }: LayoutProps<"/[lang]">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const dict = await getDictionary(lang);
  return (
    // Dark as built; THEME_SCRIPT sets the chosen theme before the first paint
    // (suppressHydrationWarning: so data-theme can differ from what React built).
    <html lang={lang} dir={isRtl(lang) ? "rtl" : "ltr"} data-theme="light" className={`${sans.variable} ${mono.variable} ${display.variable} ${hand.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: DEVICE_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: EGRESS_SCRIPT }} />
      </head>
      <body className="flex min-h-dvh flex-col">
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
