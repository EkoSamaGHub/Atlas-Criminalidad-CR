"use client";

import { useEffect } from "react";
import Link from "next/link";
import { House, RefreshCw, TriangleAlert } from "lucide-react";

export default function ErrorPage({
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
    <div className="wrap flex flex-1 items-center justify-center py-16 md:py-24">
      <div className="max-w-md text-center">
        <div className="mx-auto flex size-16 items-center justify-center rounded-full bg-warn-bg">
          <TriangleAlert aria-hidden className="size-8 text-warn-ink" strokeWidth={1.75} />
        </div>
        <h1 className="mt-6 text-3xl font-bold text-ink md:text-4xl">Algo salió mal</h1>
        <p className="mt-3 text-ink-2">
          No pudimos cargar esta página. Casi siempre basta con intentarlo de nuevo. Si el problema sigue, vuelva al
          inicio.
        </p>
        {error.digest && (
          <p className="mt-2 text-sm text-ink-3">
            Código del error: <span className="font-mono">{error.digest}</span>
          </p>
        )}
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <button type="button" onClick={() => unstable_retry()} className="btn-primary">
            <RefreshCw aria-hidden className="size-4" />
            Intentar de nuevo
          </button>
          <Link href="/" className="btn-outline">
            <House aria-hidden className="size-4" />
            Ir al inicio
          </Link>
        </div>
      </div>
    </div>
  );
}
