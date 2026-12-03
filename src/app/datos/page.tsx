import type { Metadata } from "next";
import Link from "next/link";
import { TriangleAlert } from "lucide-react";
import { getAllRecords, getStats } from "@/lib/data";
import { getOddRecordKeys, getQualityFlags } from "@/lib/facts";
import DataExplorer, { type DoubtKeys } from "./DataExplorer";

export const metadata: Metadata = {
  title: "Explorador de datos",
  description:
    "Todas las cifras que usa el sitio, fila por fila, con el archivo del que sale cada una. Filtre, busque y descargue los datos en CSV.",
};

function fmtDate(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString("es-CR", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "America/Costa_Rica",
  });
}

export default function DatosPage() {
  // Rows without a district are province averages the import computed itself
  // (and without the districts that had no cases), not figures from the reports.
  const all = getAllRecords();
  const records = all.filter((r) => r.district);
  const computedRows = all.length - records.length;
  const stats = getStats();
  const updated = fmtDate(stats.generatedAt);

  // The same automatic checks the rest of the site uses, passed down as plain
  // keys so the table can mark each doubtful row where it appears.
  const doubt: DoubtKeys = { nat: [], dist: [], rows: getOddRecordKeys() };
  for (const f of getQualityFlags()) {
    const k = `${f.crime}|${f.year}`;
    if (f.level === "país") doubt.nat.push(k);
    else if (f.level === "distritos") doubt.dist.push(k);
  }

  return (
    <div className="wrap py-8 md:py-12">
      <Link
        href="/expertos"
        className="inline-flex min-h-11 items-center gap-1.5 text-sm font-bold text-brand-700 hover:underline"
      >
        <span aria-hidden>←</span> Para expertos
      </Link>
      <h1 className="mt-2 text-3xl font-bold text-ink md:text-4xl">Explorador de datos</h1>
      <p className="mt-3 max-w-[65ch] text-ink-2">
        Todas las cifras que usa el sitio, fila por fila: las de las tablas oficiales, tal como vienen, y las que contamos
        con la lista de casos del OIJ. Puede filtrarlas, buscar un lugar y descargar lo que ve en un archivo CSV, que se
        abre en hojas de cálculo como Excel o Google Sheets.
      </p>
      <p className="mt-4 flex max-w-[65ch] items-start gap-2.5 rounded-xl bg-warn-bg px-4 py-3 text-warn-ink">
        <TriangleAlert aria-hidden className="mt-0.5 size-5 shrink-0" />
        <span>
          Algunas cifras parecen tener errores, casi siempre en la tabla oficial de ese año. Las marcamos con este
          triángulo en la tabla; en el archivo CSV, la columna «doubtful» dice cuáles son.{" "}
          <Link href="/expertos#calidad" className="font-bold underline underline-offset-4">
            Ver la lista de datos dudosos
          </Link>
        </span>
      </p>

      <DataExplorer records={records} doubt={doubt} />

      <div className="mt-12 max-w-[65ch] space-y-3 border-t border-line pt-6 text-sm text-ink-2">
        <p>
          Los robos, hurtos y homicidios los contamos con la lista de casos del OIJ y la población del INEC: su archivo de
          origen es «oij_casos_por_distrito.json», y en el CSV las columnas «cases» y «population» dicen cuántos casos y
          cuántas personas hay detrás de cada tasa. Las demás cifras son del OIJ y del Ministerio de Seguridad Pública,
          publicadas por el Observatorio de la Violencia del Ministerio de Justicia y Paz. La columna «Unidad» dice si cada
          cifra es una tasa por cada 10&nbsp;000 habitantes o un conteo de casos.{" "}
          <Link href="/metodologia#tasa" className="link">
            Qué es una tasa
          </Link>
          .
        </p>
        {computedRows > 0 && (
          <p>
            No mostramos {computedRows.toLocaleString("es-CR")} filas de provincia que trae el archivo de datos: no vienen de
            los informes, las calculó el programa que importa los datos y dejaban fuera los distritos sin casos. En el sitio,
            la cifra de una provincia es el promedio de sus distritos.{" "}
            <Link href="/metodologia#tasa" className="link">
              Cómo lo calculamos
            </Link>
            .
          </p>
        )}
        {updated && <p className="text-ink-3">Datos actualizados el {updated}.</p>}
      </div>
    </div>
  );
}
