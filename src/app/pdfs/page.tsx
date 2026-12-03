import type { Metadata } from "next";
import Link from "next/link";
import { ChevronDown, TriangleAlert } from "lucide-react";
import { getPdfRawRecords, getDataHealth } from "@/lib/data";
import { joinList } from "@/lib/crimes";
import PdfsClient from "./PdfsClient";

export const metadata: Metadata = {
  title: "Datos leídos de los PDF",
  description:
    "Las filas que nuestro programa sacó de los informes en PDF del Observatorio de la Violencia, tal como salieron y antes de cualquier revisión.",
};

const nf = new Intl.NumberFormat("es-CR");

export default function PdfsPage() {
  const { records, files } = getPdfRawRecords();
  const health = getDataHealth();

  // The manifest names some PDFs "X.pdf" while their extracted file is "X_pdf.json":
  // count a PDF as pending only when neither name was read.
  const read = new Set(files.map((f) => f.filename));
  const pending = health.pdf.notExtracted.filter((e) => !read.has(e.filename.replace(/\.pdf$/i, "") + "_pdf.json"));

  const withRows = files.filter((f) => f.records > 0).sort((a, b) => b.records - a.records);
  const empty = files.filter((f) => f.records === 0).sort((a, b) => a.filename.localeCompare(b.filename, "es"));
  const years = [...new Set(records.map((r) => r.year))].sort((a, b) => a - b);

  return (
    <div className="wrap py-8 md:py-12">
      <Link
        href="/expertos"
        className="inline-flex min-h-11 items-center gap-1.5 text-sm font-bold text-brand-700 hover:underline"
      >
        <span aria-hidden>←</span> Para expertos
      </Link>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
        <h1 className="text-3xl font-bold text-ink md:text-4xl">Datos leídos de los PDF</h1>
        <span className="rounded-full bg-warn-bg px-3 py-1 text-sm font-bold text-warn-ink">En prueba</span>
      </div>
      <p className="mt-3 max-w-[65ch] text-ink-2">
        {years.length > 0 ? (
          <>
            Algunos años solo se publican en PDF: {joinList(years.map(String))}. Aquí están las filas que nuestro
            programa sacó de esos archivos, tal como salieron, antes de cualquier revisión.
          </>
        ) : (
          <>
            Algunos años solo se publican en PDF. Aquí aparecen las filas que nuestro programa saca de esos archivos, tal
            como salen, antes de cualquier revisión.
          </>
        )}
      </p>

      <div className="mt-8 flex max-w-3xl gap-3 rounded-xl bg-warn-bg p-4 md:p-5">
        <TriangleAlert aria-hidden className="mt-0.5 size-5 shrink-0 text-warn-ink" strokeWidth={2.25} />
        <div className="space-y-2 text-ink">
          <p className="font-bold text-warn-ink">Use estas filas con cuidado</p>
          <p>
            Leer una tabla de un PDF puede fallar: columnas corridas, filas mezcladas o una unidad distinta a la
            esperada. De estas filas salen las cifras de esos años en el resto del sitio, pero allá pasan antes por
            revisiones automáticas y lo que no cuadra se marca como «Dato dudoso». Aquí no hay marcas.
          </p>
          <p>
            <Link href="/metodologia#datos-dudosos" className="link font-bold">
              Cómo marcamos los datos dudosos
            </Link>
          </p>
        </div>
      </div>

      <section aria-labelledby="archivos" className="mt-12">
        <h2 id="archivos" className="text-2xl font-bold text-ink">
          Los archivos
        </h2>
        <p className="mt-2 max-w-[65ch] text-ink-2">
          Leímos <span className="num">{nf.format(files.length)}</span> archivos PDF.{" "}
          {withRows.length > 0 ? (
            <>
              <span className="num">{nf.format(withRows.length)}</span> traían tablas con datos, con{" "}
              <span className="num">{nf.format(records.length)}</span> filas en total.
            </>
          ) : (
            <>Ninguno traía tablas con datos.</>
          )}{" "}
          {pending.length > 0 ? (
            <>
              Faltan <span className="num">{nf.format(pending.length)}</span> por leer.
            </>
          ) : (
            <>No hay archivos pendientes.</>
          )}
        </p>

        {withRows.length > 0 && (
          <ul className="mt-5 max-w-3xl divide-y divide-line rounded-xl border border-line bg-surface">
            {withRows.map((f) => (
              <li key={f.filename} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 px-4 py-3">
                <span className="min-w-0 break-words font-mono text-sm text-ink">{f.filename}</span>
                <span className="num shrink-0 text-sm text-ink-2">
                  {f.years.join(", ")} · <strong className="font-bold text-ink">{nf.format(f.records)}</strong> filas
                </span>
              </li>
            ))}
          </ul>
        )}

        {(empty.length > 0 || pending.length > 0) && (
          <div className="mt-4 max-w-3xl space-y-3">
            {empty.length > 0 && (
              <details className="group rounded-xl border border-line bg-surface">
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 py-2 font-bold text-brand-700 [&::-webkit-details-marker]:hidden">
                  <span className="hover:underline">
                    Ver los <span className="num">{nf.format(empty.length)}</span> archivos sin tablas de datos
                  </span>
                  <ChevronDown aria-hidden className="size-5 shrink-0 transition-transform group-open:rotate-180" />
                </summary>
                <ul className="divide-y divide-line border-t border-line">
                  {empty.map((f) => (
                    <li key={f.filename} className="break-words px-4 py-2 font-mono text-sm text-ink-2">
                      {f.filename}
                    </li>
                  ))}
                </ul>
              </details>
            )}
            {pending.length > 0 && (
              <details className="group rounded-xl border border-line bg-surface">
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 py-2 font-bold text-brand-700 [&::-webkit-details-marker]:hidden">
                  <span className="hover:underline">
                    Ver los <span className="num">{nf.format(pending.length)}</span> PDF que faltan por leer
                  </span>
                  <ChevronDown aria-hidden className="size-5 shrink-0 transition-transform group-open:rotate-180" />
                </summary>
                <ul className="divide-y divide-line border-t border-line">
                  {pending.map((e) => (
                    <li key={e.filename} className="px-4 py-2 text-sm text-ink-2">
                      <span className="text-ink">{e.title}</span>
                      {e.year ? <span className="num text-ink-3"> · {e.year}</span> : null}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}
      </section>

      <section aria-labelledby="filas" className="mt-12">
        <h2 id="filas" className="text-2xl font-bold text-ink">
          Las filas
        </h2>
        {records.length === 0 ? (
          <div className="mt-4 max-w-3xl rounded-xl border border-line bg-surface px-6 py-10 text-center">
            <p className="font-bold text-ink">Todavía no hay filas leídas de los PDF.</p>
            <p className="mt-1 text-ink-2">
              Mientras tanto, puede ver los demás datos en el{" "}
              <Link href="/datos" className="link">
                explorador de datos
              </Link>
              .
            </p>
          </div>
        ) : (
          <PdfsClient records={records} />
        )}
      </section>
    </div>
  );
}
