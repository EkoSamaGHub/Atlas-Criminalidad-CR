"use client";

import { useMemo, useState } from "react";
import { CircleCheck, ExternalLink } from "lucide-react";
import type { ManifestEntry } from "@/lib/data";

const nf = new Intl.NumberFormat("es-CR");

/** Base name shared by a file and its extracted copy: "X.pdf" and "X_pdf.json" are both "X". */
function baseName(filename: string): string {
  return filename.replace(/_pdf\.json$/i, "").replace(/\.pdf$/i, "");
}

function isExcel(f: ManifestEntry): boolean {
  return /\.xlsx?$/i.test(f.originalUrl ?? "") || (f.filename.endsWith(".json") && !f.filename.includes("_pdf"));
}

export default function FuentesClient({
  sources,
  used,
  checkOnly = [],
}: {
  sources: ManifestEntry[];
  used: string[];
  /** Files the site reads only to check the official tables. */
  checkOnly?: string[];
}) {
  const [showRef, setShowRef] = useState(false);

  const usedSet = useMemo(() => new Set(used), [used]);
  const checkSet = useMemo(() => new Set(checkOnly), [checkOnly]);
  const isUsed = (f: ManifestEntry) => usedSet.has(f.filename) || usedSet.has(baseName(f.filename));
  const isChecked = (f: ManifestEntry) => !isUsed(f) && (checkSet.has(f.filename) || checkSet.has(baseName(f.filename)));

  const dataSources = sources.filter((s) => !s.reference_only);
  const refSources = sources.filter((s) => s.reference_only);
  const displayed = showRef ? sources : dataSources;
  const usedCount = sources.filter(isUsed).length;
  const checkedCount = sources.filter(isChecked).length;

  const byYear: Record<number, ManifestEntry[]> = {};
  displayed.forEach((s) => {
    const y = s.year ?? 0;
    if (!byYear[y]) byYear[y] = [];
    byYear[y].push(s);
  });
  // Within a year, the files we use come first.
  for (const list of Object.values(byYear)) {
    const rank = (f: ManifestEntry) => (isUsed(f) ? 2 : isChecked(f) ? 1 : 0);
    list.sort((a, b) => rank(b) - rank(a) || a.title.localeCompare(b.title, "es"));
  }

  return (
    <section aria-labelledby="publicaciones" className="mt-12">
      <h2 id="publicaciones" className="text-2xl font-bold text-ink">
        Publicaciones
      </h2>
      <p className="mt-2 max-w-[65ch] text-ink-2">
        Encontramos <span className="num">{nf.format(sources.length)}</span> publicaciones. Usamos las cifras de{" "}
        <span className="num">{nf.format(usedCount)}</span>: los anexos estadísticos con tablas por distrito.
        {checkedCount > 0 && (
          <>
            {" "}
            {checkedCount === 1 ? (
              "De una más"
            ) : (
              <>
                De <span className="num">{nf.format(checkedCount)}</span> más
              </>
            )}{" "}
            solo usamos sus tablas de robos y hurtos para revisar, porque esos delitos los contamos con la lista de casos
            del OIJ.
          </>
        )}{" "}
        Las demás son informes que listamos solo para consulta.
      </p>
      {refSources.length > 0 && (
        <button
          type="button"
          onClick={() => setShowRef((v) => !v)}
          aria-pressed={showRef}
          className="btn-outline mt-4"
        >
          {showRef
            ? `Ocultar ${nf.format(refSources.length)} documentos de referencia`
            : `Mostrar también ${nf.format(refSources.length)} documentos de referencia`}
        </button>
      )}

      <div className="mt-8 space-y-8">
        {Object.entries(byYear)
          .sort(([a], [b]) => Number(b) - Number(a))
          .map(([year, files]) => (
            <div key={year}>
              <h3 className="num text-lg font-bold text-ink">{year === "0" ? "Sin año" : year}</h3>
              <ul className="mt-3 divide-y divide-line rounded-xl border border-line bg-surface">
                {files.map((f) => {
                  const usedFile = isUsed(f);
                  const checkedFile = isChecked(f);
                  return (
                    <li
                      key={f.filename}
                      className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3"
                    >
                      <div className="min-w-0 flex-1 basis-64">
                        <p className="font-bold text-ink">{f.title}</p>
                        <p className="text-sm text-ink-3">{isExcel(f) ? "Excel" : "PDF"}</p>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                        {usedFile ? (
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-100 py-1 pl-2 pr-3 text-sm font-bold text-brand-900">
                            <CircleCheck aria-hidden className="size-4" strokeWidth={2.5} />
                            Usamos sus cifras
                          </span>
                        ) : checkedFile ? (
                          <span className="rounded-full bg-near-bg px-3 py-1 text-sm font-bold text-ink">Solo para revisar</span>
                        ) : (
                          <span className="rounded-full bg-near-bg px-3 py-1 text-sm text-ink-2">Solo consulta</span>
                        )}
                        {f.originalUrl && (
                          <a
                            href={f.originalUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex min-h-11 items-center gap-1 text-sm font-bold text-brand-700 hover:underline"
                          >
                            Ver original
                            <ExternalLink aria-hidden className="size-4" />
                            <span className="sr-only">: {f.title} (abre en otra pestaña)</span>
                          </a>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
      </div>
    </section>
  );
}
