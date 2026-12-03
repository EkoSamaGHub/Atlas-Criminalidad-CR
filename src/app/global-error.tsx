"use client";

import { useEffect } from "react";
import { RefreshCw, TriangleAlert } from "lucide-react";

// This page replaces the root layout, so it cannot rely on globals.css:
// colors are the design tokens written out in hex, and styles are inline.
const C = {
  page: "#f7fbfb",
  ink: "#102127",
  ink2: "#3f5057",
  ink3: "#5d6c72",
  warnBg: "#fff2d2",
  warnInk: "#79480c",
};

const CSS = `
.ge-btn{display:inline-flex;align-items:center;justify-content:center;gap:.5rem;min-height:2.75rem;padding:.5rem 1.1rem;border-radius:.625rem;font:inherit;font-size:.9375rem;font-weight:700;line-height:1.2;text-decoration:none;cursor:pointer;transition:background-color 160ms,border-color 160ms}
.ge-primary{background:#00626c;color:#fff;border:1px solid #00626c}
.ge-primary:hover{background:#004c55;border-color:#004c55}
.ge-outline{background:#fff;color:#102127;border:1px solid #b3c1c3}
.ge-outline:hover{border-color:#5d6c72}
.ge-btn:focus-visible{outline:3px solid #007b84;outline-offset:2px}
@media (prefers-reduced-motion: reduce){.ge-btn{transition:none}}
`;

export default function GlobalError({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <html lang="es-CR">
      <head>
        <title>Algo salió mal | Atlas Criminalidad CR</title>
        <style>{CSS}</style>
      </head>
      <body
        style={{
          margin: 0,
          minHeight: "100dvh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "4rem 1.25rem",
          boxSizing: "border-box",
          background: C.page,
          color: C.ink,
          fontFamily: '"Atkinson Hyperlegible Next", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
          fontSize: "1.0625rem",
          lineHeight: 1.6,
          WebkitFontSmoothing: "antialiased",
        }}
      >
        <main style={{ maxWidth: "28rem", textAlign: "center" }}>
          <div
            style={{
              width: "4rem",
              height: "4rem",
              margin: "0 auto",
              borderRadius: "9999px",
              background: C.warnBg,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <TriangleAlert aria-hidden size={32} color={C.warnInk} strokeWidth={1.75} />
          </div>
          <h1
            style={{
              margin: "1.5rem 0 0",
              fontSize: "1.875rem",
              lineHeight: 1.2,
              fontWeight: 700,
              letterSpacing: "-0.015em",
              textWrap: "balance",
            }}
          >
            El sitio tuvo un problema
          </h1>
          <p style={{ margin: "0.75rem 0 0", color: C.ink2 }}>
            Algo falló al cargar el sitio. Intente de nuevo en un momento. Si el problema sigue, vuelva al inicio.
          </p>
          {error.digest && (
            <p style={{ margin: "0.5rem 0 0", fontSize: "0.9375rem", color: C.ink3 }}>
              Código del error:{" "}
              <span style={{ fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" }}>
                {error.digest}
              </span>
            </p>
          )}
          <div
            style={{ marginTop: "2rem", display: "flex", flexWrap: "wrap", justifyContent: "center", gap: "0.75rem" }}
          >
            <button type="button" onClick={() => unstable_retry()} className="ge-btn ge-primary">
              <RefreshCw aria-hidden size={16} />
              Intentar de nuevo
            </button>
            {/* A full page load (not client navigation) is the safest way out of a crashed root layout. */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a href="/" className="ge-btn ge-outline">
              Ir al inicio
            </a>
          </div>
        </main>
      </body>
    </html>
  );
}
