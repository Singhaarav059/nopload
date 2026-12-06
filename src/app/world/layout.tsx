import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./base.css";
import "./world.css";

const sans = localFont({ src: "../fonts/Geist-Variable.woff2", variable: "--font-geist-sans", weight: "100 900" });
const mono = localFont({ src: "../fonts/GeistMono-Variable.woff2", variable: "--font-geist-mono", weight: "100 900" });

export const metadata: Metadata = { title: "AllKit: every tool you need, inside your browser", robots: { index: false } };
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#dfe3f6" };

// The home world, built on its own first (Aarav 12-06): no site chrome, so the scene is the page.
export default function WorldLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable}`}>
      <body>{children}</body>
    </html>
  );
}
