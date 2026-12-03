import type { Metadata, Viewport } from "next";
import { Atkinson_Hyperlegible_Next } from "next/font/google";
import "./globals.css";
import SiteHeader from "@/components/SiteHeader";
import SiteFooter from "@/components/SiteFooter";

const atkinson = Atkinson_Hyperlegible_Next({
  subsets: ["latin"],
  variable: "--font-atkinson",
  display: "swap",
  // Next has no size metrics for this newer family yet, so name the fallback ourselves.
  adjustFontFallback: false,
  fallback: ["system-ui", "Segoe UI", "Roboto", "Arial", "sans-serif"],
});

export const metadata: Metadata = {
  title: {
    default: "Atlas Criminalidad CR: la seguridad de su zona, en palabras simples",
    template: "%s | Atlas Criminalidad CR",
  },
  description:
    "Busque su cantón o distrito y vea cómo se compara con el resto de Costa Rica. Datos oficiales del OIJ y del Ministerio de Seguridad, explicados en palabras simples.",
  keywords: [
    "crimen Costa Rica",
    "seguridad por distrito",
    "OIJ",
    "delitos Costa Rica",
    "robos por cantón",
    "homicidios Costa Rica",
    "estadísticas criminales",
  ],
  openGraph: {
    title: "Atlas Criminalidad CR",
    description: "¿Cómo está la seguridad donde usted vive? Datos oficiales del OIJ en palabras simples.",
    type: "website",
    locale: "es_CR",
    siteName: "Atlas Criminalidad CR",
  },
  robots: { index: true, follow: true },
};

export const viewport: Viewport = {
  themeColor: "#002930",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es-CR" className={atkinson.variable}>
      <body className="flex min-h-dvh flex-col bg-page font-sans text-base text-ink antialiased">
        <a href="#contenido" className="skip-link">
          Saltar al contenido
        </a>
        <SiteHeader />
        <main id="contenido" className="flex flex-1 flex-col">
          {children}
        </main>
        <SiteFooter />
      </body>
    </html>
  );
}
