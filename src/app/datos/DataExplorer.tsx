"use client";

import { useCallback, useId, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Download,
  Search,
  SlidersHorizontal,
  TriangleAlert,
} from "lucide-react";
import type { CrimeRecord } from "@/lib/data";
import { CRIME_COLORS } from "@/lib/categories";
import { CRIMES, isCrimeKey, recordKey, searchKey } from "@/lib/crimes";

const PAGE_SIZE = 100;

type SortKey = "year" | "period" | "province" | "canton" | "district" | "crimeType" | "count" | "source";
type Unit = "count" | "rate_per_10k";

const nf = new Intl.NumberFormat("es-CR");
const nfValue = new Intl.NumberFormat("es-CR", { maximumFractionDigits: 2 });
const collator = new Intl.Collator("es", { sensitivity: "base", numeric: true });

const fmt = (n: number) => nf.format(n);

function crimeLabel(key: string): string {
  if (isCrimeKey(key)) return CRIMES[key].name;
  const s = key.replace(/_/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

const PERIOD_LABELS: Record<string, string> = { Anual: "Año completo", "I Semestre": "Primer semestre" };
const periodLabel = (p: string) => PERIOD_LABELS[p] ?? p;

const unitOf = (r: CrimeRecord): Unit => r.unit ?? "count";
const UNIT_LABELS: Record<Unit, string> = {
  rate_per_10k: "Tasa por 10 000 hab.",
  count: "Conteo de casos",
};
const UNIT_SHORT: Record<Unit, string> = { rate_per_10k: "tasa", count: "casos" };

const SORT_LABELS: Record<SortKey, string> = {
  year: "año",
  period: "período",
  province: "provincia",
  canton: "cantón",
  district: "distrito",
  crimeType: "delito",
  count: "valor",
  source: "archivo de origen",
};

function compareRecords(a: CrimeRecord, b: CrimeRecord, key: SortKey, asc: boolean): number {
  const av = key === "crimeType" ? crimeLabel(a.crimeType) : a[key];
  const bv = key === "crimeType" ? crimeLabel(b.crimeType) : b[key];
  // Empty values always go last, whatever the direction.
  if (av === null || av === undefined) return bv === null || bv === undefined ? 0 : 1;
  if (bv === null || bv === undefined) return -1;
  const cmp =
    typeof av === "number" && typeof bv === "number" ? av - bv : collator.compare(String(av), String(bv));
  return asc ? cmp : -cmp;
}

function toggle<T>(arr: T[], val: T): T[] {
  return arr.includes(val) ? arr.filter((x) => x !== val) : [...arr, val];
}

/**
 * Results of the site's automatic data checks, as "crime|year" keys: the same
 * values the rest of the site marks. nat: the whole country is off that year;
 * dist: the district tables of that year failed a check; rows: single rows
 * (recordKey) whose value is far off the district's other years, or that are
 * part of a province's values that do not fit with the rest of the country.
 * A province whose average alone looks off is not here: its districts' values
 * are not doubtful because of it.
 */
export interface DoubtKeys {
  nat: string[];
  dist: string[];
  rows?: string[];
}

export default function DataExplorer({ records, doubt }: { records: CrimeRecord[]; doubt?: DoubtKeys }) {
  const [yearFilter, setYearFilter] = useState<number[]>([]);
  const [provFilter, setProvFilter] = useState<string[]>([]);
  const [crimeFilter, setCrimeFilter] = useState<string[]>([]);
  const [periodFilter, setPeriodFilter] = useState<string[]>([]);
  const [unitFilter, setUnitFilter] = useState<Unit[]>([]);
  const [search, setSearch] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("year");
  const [sortAsc, setSortAsc] = useState(false);
  const [page, setPage] = useState(1);
  const [showFilters, setShowFilters] = useState(false);
  const resultsRef = useRef<HTMLDivElement>(null);

  const uid = useId();
  const searchId = `${uid}-buscar`;
  const searchHintId = `${uid}-buscar-ayuda`;
  const filtersId = `${uid}-filtros`;
  const captionId = `${uid}-tabla`;

  const allYears = useMemo(() => [...new Set(records.map((r) => r.year))].sort((a, b) => b - a), [records]);
  const allProvs = useMemo(() => [...new Set(records.map((r) => r.province))].sort(collator.compare), [records]);
  const allCrimes = useMemo(
    () => [...new Set(records.map((r) => r.crimeType))].sort((a, b) => collator.compare(crimeLabel(a), crimeLabel(b))),
    [records],
  );
  const allPeriods = useMemo(() => [...new Set(records.map((r) => r.period))].sort(collator.compare), [records]);
  const allUnits = useMemo(() => [...new Set(records.map(unitOf))].sort(), [records]);

  const isDoubtful = useMemo(() => {
    const nat = new Set(doubt?.nat);
    const dist = new Set(doubt?.dist);
    const rows = new Set(doubt?.rows);
    return (r: CrimeRecord) => {
      const k = `${r.crimeType}|${r.year}`;
      return (
        nat.has(k) ||
        (!!(r.canton || r.district) && dist.has(k)) ||
        rows.has(recordKey(r))
      );
    };
  }, [doubt]);

  // One accent-free search string per row, built once.
  const haystacks = useMemo(
    () =>
      records.map((r) =>
        searchKey(
          [r.province, r.canton ?? "", r.district ?? "", r.crimeType, crimeLabel(r.crimeType), r.source].join(" "),
        ),
      ),
    [records],
  );

  const filtered = useMemo(() => {
    const terms = searchKey(search).split(" ").filter(Boolean);
    const out: CrimeRecord[] = [];
    for (let i = 0; i < records.length; i++) {
      const r = records[i];
      if (yearFilter.length && !yearFilter.includes(r.year)) continue;
      if (provFilter.length && !provFilter.includes(r.province)) continue;
      if (crimeFilter.length && !crimeFilter.includes(r.crimeType)) continue;
      if (periodFilter.length && !periodFilter.includes(r.period)) continue;
      if (unitFilter.length && !unitFilter.includes(unitOf(r))) continue;
      if (terms.length && !terms.every((t) => haystacks[i].includes(t))) continue;
      out.push(r);
    }
    return out.sort((a, b) => compareRecords(a, b, sortKey, sortAsc));
  }, [records, haystacks, yearFilter, provFilter, crimeFilter, periodFilter, unitFilter, search, sortKey, sortAsc]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const current = Math.min(page, totalPages);
  const start = (current - 1) * PAGE_SIZE;
  const visible = filtered.slice(start, start + PAGE_SIZE);

  const countOnlyTotal = useMemo(
    () => filtered.reduce((s, r) => (unitOf(r) === "count" ? s + r.count : s), 0),
    [filtered],
  );
  const hasRateRecords = useMemo(() => filtered.some((r) => unitOf(r) === "rate_per_10k"), [filtered]);
  const doubtfulCount = useMemo(() => filtered.reduce((n, r) => n + (isDoubtful(r) ? 1 : 0), 0), [filtered, isDoubtful]);

  const chipCount =
    yearFilter.length + provFilter.length + crimeFilter.length + periodFilter.length + unitFilter.length;
  const anyActive = chipCount > 0 || search.trim() !== "";

  const sort = (key: SortKey) => {
    if (key === sortKey) setSortAsc((v) => !v);
    else {
      setSortKey(key);
      setSortAsc(false);
    }
    setPage(1);
  };

  const clearAll = () => {
    setYearFilter([]);
    setProvFilter([]);
    setCrimeFilter([]);
    setPeriodFilter([]);
    setUnitFilter([]);
    setSearch("");
    setPage(1);
  };

  const goTo = (p: number) => {
    setPage(p);
    resultsRef.current?.scrollIntoView({ block: "start" });
  };

  const exportCSV = useCallback(() => {
    const q = (s: string) => `"${s.replace(/"/g, '""')}"`;
    const header = ["year", "period", "province", "canton", "district", "crimeType", "count", "unit", "doubtful", "source", "cases", "population"];
    const rows = filtered.map((r) =>
      [
        r.year,
        q(r.period),
        q(r.province),
        q(r.canton ?? ""),
        q(r.district ?? ""),
        r.crimeType,
        r.count,
        unitOf(r),
        isDoubtful(r) ? "true" : "false",
        q(r.source),
        r.cases ?? "",
        r.population ?? "",
      ].join(","),
    );
    // The BOM lets Excel read accents (San José) correctly.
    const blob = new Blob(["﻿" + header.join(",") + "\n" + rows.join("\n")], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "atlas_criminalidad_cr_datos.csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, [filtered, isDoubtful]);

  return (
    <>
      {/* Search */}
      <div className="mt-8 max-w-2xl">
        <label htmlFor={searchId} className="block font-bold text-ink">
          Buscar
        </label>
        <p id={searchHintId} className="text-sm text-ink-3">
          Un lugar, un delito o un archivo. Por ejemplo: «Carmen robos» o «Limón 2022».
        </p>
        <div className="relative mt-2">
          <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-5 -translate-y-1/2 text-ink-3" />
          <input
            id={searchId}
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            aria-describedby={searchHintId}
            autoComplete="off"
            className="min-h-12 w-full rounded-lg border border-ink-3/80 bg-surface pl-10 pr-3 text-base text-ink placeholder:text-ink-3"
          />
        </div>
      </div>

      {/* Filters */}
      <button
        type="button"
        onClick={() => setShowFilters((v) => !v)}
        aria-expanded={showFilters}
        aria-controls={filtersId}
        className="btn-outline mt-4 md:hidden"
      >
        <SlidersHorizontal aria-hidden className="size-4" />
        {showFilters ? "Ocultar filtros" : "Mostrar filtros"}
        {chipCount > 0 && <span className="num font-normal">({chipCount})</span>}
      </button>

      <div
        id={filtersId}
        className={`${showFilters ? "block" : "hidden"} mt-4 divide-y divide-line rounded-xl border border-line bg-surface md:mt-6 md:block`}
      >
        <FilterRow
          label="Año"
          items={allYears}
          active={yearFilter}
          onToggle={(v) => {
            setYearFilter((a) => toggle(a, v));
            setPage(1);
          }}
          onClear={() => {
            setYearFilter([]);
            setPage(1);
          }}
        />
        <FilterRow
          label="Provincia"
          items={allProvs}
          active={provFilter}
          onToggle={(v) => {
            setProvFilter((a) => toggle(a, v));
            setPage(1);
          }}
          onClear={() => {
            setProvFilter([]);
            setPage(1);
          }}
        />
        <FilterRow
          label="Delito"
          items={allCrimes}
          active={crimeFilter}
          getLabel={crimeLabel}
          swatch={(v) => CRIME_COLORS[v]}
          onToggle={(v) => {
            setCrimeFilter((a) => toggle(a, v));
            setPage(1);
          }}
          onClear={() => {
            setCrimeFilter([]);
            setPage(1);
          }}
        />
        {allPeriods.length > 1 && (
          <FilterRow
            label="Período"
            items={allPeriods}
            active={periodFilter}
            getLabel={periodLabel}
            onToggle={(v) => {
              setPeriodFilter((a) => toggle(a, v));
              setPage(1);
            }}
            onClear={() => {
              setPeriodFilter([]);
              setPage(1);
            }}
          />
        )}
        {allUnits.length > 1 && (
          <FilterRow
            label="Unidad"
            items={allUnits}
            active={unitFilter}
            getLabel={(u) => UNIT_LABELS[u]}
            onToggle={(v) => {
              setUnitFilter((a) => toggle(a, v));
              setPage(1);
            }}
            onClear={() => {
              setUnitFilter([]);
              setPage(1);
            }}
          />
        )}
      </div>

      {/* Results */}
      <div
        ref={resultsRef}
        className="mt-8 flex scroll-mt-4 flex-wrap items-center justify-between gap-x-6 gap-y-3"
      >
        <div>
          <h2 className="sr-only">Resultados</h2>
          <p role="status" className="text-ink-2">
            {anyActive ? (
              <>
                <strong className="num font-bold text-ink">{fmt(filtered.length)}</strong> de{" "}
                <span className="num">{fmt(records.length)}</span> filas
              </>
            ) : (
              <>
                <strong className="num font-bold text-ink">{fmt(records.length)}</strong> filas
              </>
            )}
            {countOnlyTotal > 0 && (
              <>
                {" "}
                · <span className="num">{fmt(countOnlyTotal)}</span> casos contados
                {hasRateRecords ? " (sin sumar las tasas)" : ""}
              </>
            )}
            {doubtfulCount > 0 && (
              <>
                {" "}
                · <span className="num">{fmt(doubtfulCount)}</span> dudosas
              </>
            )}
          </p>
          {anyActive && (
            <button
              type="button"
              onClick={clearAll}
              className="inline-flex min-h-11 items-center text-sm font-bold text-brand-700 hover:underline"
            >
              Quitar todos los filtros
            </button>
          )}
        </div>
        <button
          type="button"
          onClick={exportCSV}
          disabled={filtered.length === 0}
          className="btn-primary disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Download aria-hidden className="size-4" />
          Descargar CSV
          <span className="num font-normal">({fmt(filtered.length)} filas)</span>
        </button>
      </div>

      <p className="mt-3 text-sm text-ink-3 md:hidden">Deslice la tabla hacia los lados para ver todas las columnas.</p>

      <div
        className="relative mt-3 overflow-x-auto rounded-xl border border-line bg-surface md:mt-4"
        role="region"
        aria-labelledby={captionId}
        tabIndex={0}
      >
        <table className="w-full min-w-[60rem] border-collapse text-sm">
          <caption id={captionId} className="sr-only">
            Filas de datos, ordenadas por {SORT_LABELS[sortKey]} ({sortAsc ? "de menor a mayor" : "de mayor a menor"})
          </caption>
          <thead className="bg-sunk text-left">
            <tr>
              <SortHeader label="Año" k="year" sortKey={sortKey} sortAsc={sortAsc} onSort={sort} />
              <SortHeader label="Período" k="period" sortKey={sortKey} sortAsc={sortAsc} onSort={sort} />
              <SortHeader label="Provincia" k="province" sortKey={sortKey} sortAsc={sortAsc} onSort={sort} />
              <SortHeader label="Cantón" k="canton" sortKey={sortKey} sortAsc={sortAsc} onSort={sort} />
              <SortHeader label="Distrito" k="district" sortKey={sortKey} sortAsc={sortAsc} onSort={sort} />
              <SortHeader label="Delito" k="crimeType" sortKey={sortKey} sortAsc={sortAsc} onSort={sort} />
              <SortHeader label="Valor" k="count" sortKey={sortKey} sortAsc={sortAsc} onSort={sort} align="right" />
              <th scope="col" className="whitespace-nowrap px-3 font-bold text-ink-2">
                Unidad
              </th>
              <SortHeader label="Archivo de origen" k="source" sortKey={sortKey} sortAsc={sortAsc} onSort={sort} />
            </tr>
          </thead>
          <tbody>
            {visible.map((r, i) => (
              <tr key={start + i} className="border-t border-line hover:bg-sunk/50">
                <td className="num px-3 py-2.5 text-ink">{r.year}</td>
                <td className="whitespace-nowrap px-3 py-2.5 text-ink-2">{periodLabel(r.period)}</td>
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
                  {isDoubtful(r) ? (
                    <span className="inline-flex items-center gap-1.5 text-warn-ink" title="Dato dudoso">
                      <TriangleAlert aria-hidden className="size-3.5 shrink-0" />
                      {nfValue.format(r.count)}
                      <span className="sr-only"> (dato dudoso)</span>
                    </span>
                  ) : (
                    nfValue.format(r.count)
                  )}
                </td>
                <td className="whitespace-nowrap px-3 py-2.5 text-ink-2">{UNIT_SHORT[unitOf(r)]}</td>
                <td className="max-w-[16rem] truncate px-3 py-2.5 font-mono text-xs text-ink-3" title={r.source}>
                  {r.source}
                </td>
              </tr>
            ))}
            {visible.length === 0 && (
              <tr>
                <td colSpan={9} className="px-4 py-10 text-center text-ink-2">
                  No hay filas con estos filtros.{" "}
                  <button type="button" onClick={clearAll} className="link font-bold">
                    Quitar todos los filtros
                  </button>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {totalPages > 1 && (
        <nav aria-label="Páginas de la tabla" className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-ink-2">
            Página <span className="num">{current}</span> de <span className="num">{fmt(totalPages)}</span>
            <span className="text-ink-3">
              {" "}
              · filas <span className="num">{fmt(start + 1)}</span> a{" "}
              <span className="num">{fmt(start + visible.length)}</span>
            </span>
          </p>
          <div className="flex gap-2">
            <PageButton label="Primera página" onClick={() => goTo(1)} disabled={current === 1}>
              <ChevronsLeft aria-hidden className="size-5" />
            </PageButton>
            <PageButton label="Página anterior" onClick={() => goTo(current - 1)} disabled={current === 1}>
              <ChevronLeft aria-hidden className="size-5" />
            </PageButton>
            <PageButton label="Página siguiente" onClick={() => goTo(current + 1)} disabled={current === totalPages}>
              <ChevronRight aria-hidden className="size-5" />
            </PageButton>
            <PageButton label="Última página" onClick={() => goTo(totalPages)} disabled={current === totalPages}>
              <ChevronsRight aria-hidden className="size-5" />
            </PageButton>
          </div>
        </nav>
      )}
    </>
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

function PageButton({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className="btn-outline w-11 px-0 disabled:cursor-not-allowed disabled:opacity-40"
    >
      {children}
    </button>
  );
}

function SortHeader({
  label,
  k,
  sortKey,
  sortAsc,
  onSort,
  align = "left",
}: {
  label: string;
  k: SortKey;
  sortKey: SortKey;
  sortAsc: boolean;
  onSort: (k: SortKey) => void;
  align?: "left" | "right";
}) {
  const active = sortKey === k;
  const Icon = active ? (sortAsc ? ArrowUp : ArrowDown) : ArrowUpDown;
  return (
    <th
      scope="col"
      aria-sort={active ? (sortAsc ? "ascending" : "descending") : undefined}
      className={`px-1.5 ${align === "right" ? "text-right" : "text-left"}`}
    >
      <button
        type="button"
        onClick={() => onSort(k)}
        className={`inline-flex min-h-11 items-center gap-1 whitespace-nowrap rounded-md px-1.5 font-bold ${
          active ? "text-ink" : "text-ink-2 hover:text-ink"
        }`}
      >
        {label}
        <Icon
          aria-hidden
          className={`size-4 shrink-0 ${active ? "text-brand-700" : "text-ink-3"}`}
          strokeWidth={2.25}
        />
      </button>
    </th>
  );
}

function FilterRow<T extends string | number>({
  label,
  items,
  active,
  onToggle,
  onClear,
  getLabel,
  swatch,
}: {
  label: string;
  items: T[];
  active: T[];
  onToggle: (v: T) => void;
  onClear: () => void;
  getLabel?: (v: T) => string;
  swatch?: (v: T) => string | undefined;
}) {
  const id = useId();
  return (
    <div role="group" aria-labelledby={id} className="px-4 py-3 md:flex md:gap-6">
      <div className="flex items-center justify-between gap-3 md:w-28 md:shrink-0 md:flex-col md:items-start md:justify-start">
        <p id={id} className="font-bold text-ink md:pt-2.5">
          {label}
        </p>
        {active.length > 0 && (
          <button
            type="button"
            onClick={onClear}
            className="inline-flex min-h-11 items-center text-sm font-bold text-brand-700 hover:underline"
          >
            Quitar<span className="sr-only"> los filtros de {label.toLowerCase()}</span>
          </button>
        )}
      </div>
      <ul className="mt-1 flex flex-wrap gap-2 md:mt-0">
        {items.map((item) => {
          const on = active.includes(item);
          const color = swatch?.(item);
          return (
            <li key={String(item)}>
              <button
                type="button"
                aria-pressed={on}
                onClick={() => onToggle(item)}
                className={`inline-flex min-h-11 items-center gap-2 rounded-full border px-3.5 text-sm transition-colors duration-150 ${
                  on
                    ? "border-brand-700 bg-brand-100 font-bold text-brand-900"
                    : "border-line-strong bg-surface text-ink-2 hover:border-ink-3 hover:text-ink"
                }`}
              >
                {on && <Check aria-hidden className="-ml-1 size-4 shrink-0" strokeWidth={2.75} />}
                {color && <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: color }} />}
                <span className="num">{getLabel ? getLabel(item) : String(item)}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
