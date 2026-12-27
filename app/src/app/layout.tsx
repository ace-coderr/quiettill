import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";
import { Providers } from "@/components/Providers";
import { Nav } from "@/components/Nav";
import { Footer } from "@/components/Footer";
import { ScrollFx } from "@/components/ScrollFx";
import { WalletPicker } from "@/components/WalletPicker";
import { RouteNotice } from "@/components/RouteNotice";
import { LOCK_SCRIPT } from "@/lib/lock";

// Self-hosted, open-licence (SIL OFL) fonts served from this site, preloaded.
const body = localFont({
  src: "../../node_modules/@fontsource-variable/space-grotesk/files/space-grotesk-latin-wght-normal.woff2",
  variable: "--f-body",
  weight: "300 700",
  display: "swap",
});
const display = localFont({
  src: [
    { path: "../../node_modules/@fontsource/tektur/files/tektur-latin-800-normal.woff2", weight: "800" },
    { path: "../../node_modules/@fontsource/tektur/files/tektur-latin-900-normal.woff2", weight: "900" },
  ],
  variable: "--f-display",
  display: "swap",
});
const mono = localFont({
  src: [
    { path: "../../node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff2", weight: "400" },
    { path: "../../node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-500-normal.woff2", weight: "500" },
    { path: "../../node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-700-normal.woff2", weight: "700" },
  ],
  variable: "--f-mono",
  display: "swap",
});

const siteUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3000";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: { default: "QuietTill: get paid and borrow without exposing your numbers", template: "%s · QuietTill" },
  description: "A private till for merchants. Customers pay with encrypted dollars, you borrow against your sales, and nobody reads your books but you.",
  openGraph: { title: "QuietTill", description: "Get paid and borrow against your sales without anyone seeing your numbers.", type: "website" },
  twitter: { card: "summary_large_image" },
};

export const viewport: Viewport = { themeColor: "#000000", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning className={`${body.variable} ${mono.variable} ${display.variable}`}>
      <head>
        {/* first of all: with Quiet Route on, the page locks itself before anything else can make a request */}
        <script dangerouslySetInnerHTML={{ __html: LOCK_SCRIPT }} />
        {/* motion states only apply once script is running, so a reader without script still sees every heading */}
        <script dangerouslySetInnerHTML={{ __html: "document.documentElement.classList.add('fx')" }} />
      </head>
      <body>
        <Providers>
          <Nav />
          <main>
            <RouteNotice />
            {children}
          </main>
          <Footer />
          <WalletPicker />
          <ScrollFx />
        </Providers>
      </body>
    </html>
  );
}
