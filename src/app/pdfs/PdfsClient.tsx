"use client";

import { useId, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { PdfRawRecord } from "@/lib/data";
import { CRIME_COLORS } from "@/lib/categories";
import { CRIMES, isCrimeKey } from "@/lib/crimes";

interface Props {
  records: PdfRawRecord[];
}

const PROVINCES = ["Todas", "San José", "Alajuela", "Cartago", "Heredia", "Guanacaste", "Puntarenas", "Limón"];
const PER_PAGE = 50;

const nf = new Intl.NumberFormat("es-CR");
const nfValue = new Intl.NumberFormat("es-CR", { maximumFractionDigits: 2 });

function crimeLabel(key: string): string {
  if (isCrimeKey(key)) return CRIMES[key].name;
  const s = key.replace(/_/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

const PERIOD_LABELS: Record<string, string> = { Anual: "Año completo", "I Semestre": "Primer semestre" };

export default function PdfsClient({ records }: Props) {
  const [province, setProvince] = useState("Todas");
  const [crimeType, setCrimeType] = useState("todos");
  const [yearStr, setYearStr] = useState("todos");
  const [page, setPage] = useState(1);
  const topRef = useRef<HTMLDivElement>(null);
  const uid = useId();
  const captionId = `${uid}-tabla`;

  const years = useMemo(
    () => ["todos", ...Array.from(new Set(records.map((r) => String(r.year)))).sort().reverse()],
    [records],
  );
  const crimeTypes = useMemo(
    () => [
      "todos",
      ...Array.from(new Set(records.map((r) => r.crimeType))).sort((a, b) =>
        crimeLabel(a).localeCompare(crimeLabel(b), "es"),
      ),
    ],
    [records],
  );

  const filtered = useMemo(() => {
    return records.filter((r) => {
      if (province !== "Todas" && r.province !== province) return false;
      if (crimeType !== "todos" && r.crimeType !== crimeType) return false;
      if (yearStr !== "todos" && String(r.year) !== yearStr) return false;
      return true;
    });
  }, [records, province, crimeType, yearStr]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PER_PAGE));
  const current = Math.min(page, totalPages);
  const pageRecords = filtered.slice((current - 1) * PER_PAGE, current * PER_PAGE);

  const reset = () => setPage(1);
  const goTo = (p: number) => {
    setPage(p);
    topRef.current?.scrollIntoView({ block: "start" });
  };

  return (
    <div ref={topRef} className="mt-4 scroll-mt-4">
      <div className="grid max-w-3xl gap-4 sm:grid-cols-3">
        <SelectField
          label="Provincia"
          value={province}
          onChange={(v) => {
            setProvince(v);
            reset();
          }}
          options={PROVINCES.map((p) => ({ value: p, label: p }))}
        />
        <SelectField
          label="Delito"
          value={crimeType}
          onChange={(v) => {
            setCrimeType(v);
            reset();
          }}
          options={crimeTypes.map((ct) => ({ value: ct, label: ct === "todos" ? "Todos" : crimeLabel(ct) }))}
        />
        <SelectField
          label="Año"
          value={yearStr}
          onChange={(v) => {
            setYearStr(v);
            reset();
          }}
          options={years.map((y) => ({ value: y, label: y === "todos" ? "Todos" : y }))}
        />
      </div>

      <p role="status" className="mt-5 text-ink-2">
        <strong className="num font-bold text-ink">{nf.format(filtered.length)}</strong>{" "}
        {filtered.length === 1 ? "fila" : "filas"}
      </p>

      <p className="mt-2 text-sm text-ink-3 md:hidden">Deslice la tabla hacia los lados para ver todas las columnas.</p>

      <div
        className="mt-3 overflow-x-auto rounded-xl border border-line bg-surface"
        role="region"
        aria-labelledby={captionId}
        tabIndex={0}
      >
        <table className="w-full min-w-[52rem] border-collapse text-sm">
          <caption id={captionId} className="sr-only">
            Filas leídas de los PDF
          </caption>
          <thead className="bg-sunk text-left">
            <tr className="text-ink-2">
              <th scope="col" className="px-3 py-3 font-bold">
                Año
              </th>
              <th scope="col" className="px-3 py-3 font-bold">
                Período
              </th>
              <th scope="col" className="px-3 py-3 font-bold">
                Provincia
              </th>
              <th scope="col" className="px-3 py-3 font-bold">
                Cantón
              </th>
              <th scope="col" className="px-3 py-3 font-bold">
                Distrito
              </th>
              <th scope="col" className="px-3 py-3 font-bold">
                Delito
              </th>
              <th scope="col" className="px-3 py-3 text-right font-bold">
                Valor
              </th>
              <th scope="col" className="px-3 py-3 font-bold">
                Archivo
              </th>
            </tr>
          </thead>
          <tbody>
            {pageRecords.map((r, i) => (
              <tr key={`${current}-${i}`} className="border-t border-line hover:bg-sunk/50">
                <td className="num px-3 py-2.5 text-ink">{r.year}</td>
                <td className="whitespace-nowrap px-3 py-2.5 text-ink-2">{PERIOD_LABELS[r.period] ?? r.period}</td>
                <td className="whitespace-nowrap px-3 py-2.5 font-bold text-ink">{r.province}</td>
                <td className="px-3 py-2.5 text-ink-2">{r.canton ?? <Missing />}</td>
                <td className="px-3 py-2.5 text-ink-2">{r.district ?? <Missing />}</td>
                <td className="px-3 py-2.5">
                  <span className="inline-flex items-center gap-2 whitespace-nowrap text-ink">
                    <span
                      aria-hidden
                      className="size-2.5 shrink-0 rounded-full"
                      style={{ background: CRIME_COLORS[r.crimeType] ?? "#5d6c72" }}
                    />
                    {crimeLabel(r.crimeType)}
                  </span>
                </td>
                <td className="num whitespace-nowrap px-3 py-2.5 text-right font-bold text-ink">
                  {nfValue.format(r.count)}
                </td>
                <td className="max-w-[15rem] truncate px-3 py-2.5 font-mono text-xs text-ink-3" title={r.sourceFile}>
                  {r.sourceFile}
                </td>
              </tr>
            ))}
            {pageRecords.length === 0 && (
              <tr>
                <td colSpan={8} className="px-4 py-10 text-center text-ink-2">
                  No hay filas con estos filtros.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {totalPages > 1 && (
        <nav aria-label="Páginas de la tabla" className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-ink-2">
            Página <span className="num">{current}</span> de <span className="num">{nf.format(totalPages)}</span>
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => goTo(Math.max(1, current - 1))}
              disabled={current === 1}
              className="btn-outline disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ChevronLeft aria-hidden className="size-4" />
              Anterior
            </button>
            <button
              type="button"
              onClick={() => goTo(Math.min(totalPages, current + 1))}
              disabled={current === totalPages}
              className="btn-outline disabled:cursor-not-allowed disabled:opacity-40"
            >
              Siguiente
              <ChevronRight aria-hidden className="size-4" />
            </button>
          </div>
        </nav>
      )}
    </div>
  );
}

function Missing() {
  return (
    <>
      <span aria-hidden className="text-ink-3">
        –
      </span>
      <span className="sr-only">Sin dato</span>
    </>
  );
}

function SelectField({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
}) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="block font-bold text-ink">
        {label}
      </label>
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1.5 min-h-12 w-full rounded-lg border border-ink-3/80 bg-surface px-3 text-base text-ink"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}
