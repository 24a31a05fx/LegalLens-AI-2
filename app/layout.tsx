import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import { LocaleProvider } from "@/components/locale-provider";
import { OfflineIndicator } from "@/components/offline-indicator";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { SkipLink } from "@/components/skip-link";

export const metadata: Metadata = {
  title: { default: "LegalLens AI", template: "%s · LegalLens AI" },
  description:
    "Intelligent legal document analysis and clause intelligence platform. Plain-language explanations with clause citations, obligations and deadlines, statutory risks checked against Indian law, and questions for legal professionals.",
  metadataBase: new URL("https://legallens.ai"),
  manifest: "/manifest.webmanifest",
};

/** Every page renders per request so the CSP nonce from `proxy.ts` applies. */
export const dynamic = "force-dynamic";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f8fafc" },
    { media: "(prefers-color-scheme: dark)", color: "#0b0f17" },
  ],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en-IN">
      <body className="flex min-h-screen flex-col">
        <LocaleProvider>
          <SkipLink />
          <SiteHeader />
          <OfflineIndicator />
          <main
            id="main-content"
            tabIndex={-1}
            className="mx-auto w-full max-w-6xl flex-1 px-4 py-10"
          >
            {children}
          </main>
          <SiteFooter />
        </LocaleProvider>
      </body>
    </html>
  );
}
