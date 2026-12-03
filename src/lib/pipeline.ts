// Server-only numbers for the "viaje de los datos" page: how many files and rows
// pass each step, read from the files the import writes (audit_report.json and
// crimes.json) and from the checks in facts.ts. Nothing here is typed by hand,
// so the page stays true after the weekly data refresh.

import fs from "fs";
import path from "path";
import { getPipelineUsage, type PipelineUsage } from "./facts";

interface AuditFile {
  file: string;
  type: string;
  records: number;
  years?: number[];
  /** Only for the official annex tables, which the import tests row by row. */
  checks?: { caseTotals?: Record<string, number> } & Record<string, unknown>;
  notes?: string[];
  /** Only for the OIJ case records: the official rows they replace, by kind of file. */
  replacedOfficialRows?: { pdf: number; excel: number };
  /** Only for the OIJ case records: cases per year, and how many had no known district. */
  perYear?: Record<string, { cases: number; withoutDistrict: number }>;
}

interface Audit {
  generatedAt?: string;
  /** Rows read from the official tables. */
  rawExtracted: number;
  /** Of those, the robbery, theft and homicide rows the OIJ case records replace. */
  replacedByCaseRecords?: number;
  /** District rates counted from the OIJ case records. */
  caseRecordRows?: number;
  afterDeduplication: number;
  finalRecords: number;
  files: AuditFile[];
}

interface RawRecord {
  year: number;
  period: string;
  canton: string | null;
  district: string | null;
  crimeType: string;
  count: number;
  source?: string;
  /** Only on rows counted from the OIJ case records. */
  cases?: number;
  population?: number;
}

/** The source of every row counted from the OIJ case records. */
const CASE_SOURCE = "oij_casos_por_distrito.json";

function readJson<T>(...parts: string[]): T | null {
  try {
    return JSON.parse(fs.readFileSync(path.join(process.cwd(), "public", "data", ...parts), "utf-8")) as T;
  } catch {
    return null;
  }
}

interface CrimesJson {
  records: RawRecord[];
  /** The official robbery and theft rows the case records replaced (not shown on the site). */
  replacedOfficialRows?: {
    records?: RawRecord[];
    /** Those tables the import found broken (columns that do not belong to their districts). */
    sourceFlags?: { year: number; period: string; crimeType: string }[];
  } | null;
}
let _crimes: CrimesJson | null = null;
function crimesJson(): CrimesJson {
  if (!_crimes) _crimes = readJson<CrimesJson>("crimes.json") ?? { records: [] };
  return _crimes;
}
function records(): RawRecord[] {
  return crimesJson().records ?? [];
}

/** Files whose rows the site keeps only to check the official tables (none of their figures is shown). */
export function getCheckOnlySources(): string[] {
  const shown = new Set(records().map((r) => r.source ?? ""));
  return [...new Set((crimesJson().replacedOfficialRows?.records ?? []).map((r) => r.source ?? ""))].filter((s) => s && !shown.has(s));
}

export interface Pipeline {
  checkedAt: string | null;
  /** rows: read from the files; replaced: of those, the ones the case records replace; kept: district rows left. */
  excel: { files: number; rows: number; replaced: number; kept: number };
  pdf: { files: number; withTables: number; rows: number; replaced: number; kept: number };
  /** The OIJ case records, or null if the import did not use them. */
  cases: { years: number[]; cases: number; withoutDistrict: number; rows: number; kept: number } | null;
  /** Rows read from the official tables. */
  extracted: number;
  /** Robbery, theft and homicide rows of the official tables that the case records replace. */
  replaced: number;
  duplicates: number;
  unique: number;
  usage: PipelineUsage & { districts: number; cantons: number };
}

export function getPipeline(): Pipeline | null {
  const a = readJson<Audit>("audit_report.json");
  if (!a?.files?.length) return null;
  const pdf = a.files.filter((f) => f.type === "pdf");
  const caseFile = a.files.find((f) => f.type === "oij_case_records") ?? null;
  const excel = a.files.filter((f) => f.type !== "pdf" && f !== caseFile);
  const sum = (xs: AuditFile[]) => xs.reduce((s, f) => s + (f.records || 0), 0);
  // District rows that survived the import, by kind of file (Excel sources end in .json).
  let keptExcel = 0;
  let keptPdf = 0;
  let keptCases = 0;
  for (const r of records()) {
    if (!r.district) continue;
    if (r.source === CASE_SOURCE) keptCases++;
    else if (r.source?.endsWith(".json")) keptExcel++;
    else keptPdf++;
  }
  const rep = caseFile?.replacedOfficialRows ?? { pdf: 0, excel: 0 };
  const replaced = a.replacedByCaseRecords ?? 0;
  const caseRows = a.caseRecordRows ?? 0;
  const perYear = Object.values(caseFile?.perYear ?? {});
  return {
    checkedAt: a.generatedAt ?? null,
    excel: { files: excel.length, rows: sum(excel), replaced: rep.excel, kept: keptExcel },
    // A table set aside after its checks (notes say why) still had a district table.
    pdf: {
      files: pdf.length,
      withTables: pdf.filter((f) => f.records > 0 || f.checks).length,
      rows: sum(pdf),
      replaced: rep.pdf,
      kept: keptPdf,
    },
    cases: caseFile
      ? {
          years: caseFile.years ?? [],
          cases: perYear.reduce((s, y) => s + y.cases, 0),
          withoutDistrict: perYear.reduce((s, y) => s + y.withoutDistrict, 0),
          rows: caseRows,
          kept: keptCases,
        }
      : null,
    extracted: a.rawExtracted,
    replaced,
    duplicates: a.rawExtracted - replaced + caseRows - a.afterDeduplication,
    unique: a.afterDeduplication,
    usage: getPipelineUsage(),
  };
}

// ── One row, followed from the official table to the site ────────────────────

function plain(s: unknown): string {
  return String(s ?? "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .trim();
}

/** Columns of the OIJ table that the import adds together into one crime. */
const PARTS: Record<"robo" | "hurto", { match: (h: string) => boolean }[]> = {
  robo: [{ match: (h) => h === "asalto" }, { match: (h) => h === "robo" }, { match: (h) => h.startsWith("robo de veh") }],
  hurto: [{ match: (h) => h === "hurto" }, { match: (h) => h.startsWith("tacha de veh") }],
};

export interface RowExample {
  district: string;
  canton: string;
  year: number;
  file: string;
  /** Every column of the district's row, as printed in the official table. */
  cells: { label: string; value: number }[];
  sums: { crime: "robo" | "hurto"; parts: { label: string; value: number }[]; total: number }[];
}

/**
 * The district's row in an official Excel annex, and how its columns add up to
 * robberies and thefts. Returns null unless the sums match the import's rows
 * exactly, so the page never shows an example that is not true. Once the case
 * records replace those crimes, the import keeps the official rows apart (to
 * check the tables), and the sums are checked against those.
 */
export function getRowExample(file = "anexo_estadistico_oij_2022.json", district = "Pavas", year = 2022): RowExample | null {
  const book = readJson<Record<string, unknown[][]>>("raw", file);
  const rows = book ? Object.values(book)[0] : null;
  if (!rows) return null;
  const headerAt = rows.findIndex((r) => r.some((c) => plain(c) === "distrito"));
  if (headerAt < 0) return null;
  const header = rows[headerAt].map((c) => String(c ?? "").trim());
  const distCol = header.findIndex((h) => plain(h) === "distrito");
  const matches = rows.filter((r, i) => i > headerAt && plain(r[distCol]) === plain(district));
  if (matches.length !== 1) return null;
  const row = matches[0];

  // The canton name only appears on the first row of each canton: walk back to it.
  let canton = "";
  for (let i = rows.indexOf(row); i > headerAt && !canton; i--) {
    if (rows[i][0] && rows[i][distCol]) canton = String(rows[i][0]).trim();
  }

  const cells: RowExample["cells"] = [];
  header.forEach((label, i) => {
    if (i <= distCol || !label || plain(label) === "categorias") return;
    const v = Number(row[i]);
    if (Number.isFinite(v)) cells.push({ label, value: v });
  });

  const sums: RowExample["sums"] = [];
  const rowsRead = crimesJson().replacedOfficialRows?.records ?? records();
  for (const crime of ["robo", "hurto"] as const) {
    const parts = PARTS[crime].map((p) => cells.find((c) => p.match(plain(c.label)))).filter((c): c is { label: string; value: number } => !!c);
    if (parts.length !== PARTS[crime].length) return null;
    const total = Math.round(parts.reduce((s, p) => s + p.value, 0) * 1000) / 1000;
    const site = rowsRead.find(
      (r) => r.year === year && r.period === "Anual" && plain(r.district) === plain(district) && r.crimeType === crime && r.source === file,
    );
    if (!site || Math.abs(site.count - total) > 0.005) return null;
    sums.push({ crime, parts, total });
  }
  return { district: String(row[distCol]).trim(), canton, year, file, cells, sums };
}

// ── One district, counted from the OIJ case records ─────────────────────────

interface CaseFile {
  source: string;
  url: string;
  license: string;
  /** OIJ crime labels, in the order of each district's counts. */
  crimes: string[];
  years: Record<
    string,
    {
      downloaded?: string;
      cases: number;
      byCrime: number[];
      unplaced: number[];
      /** Whole-year counts in the order of `crimes`, then the same for January to June. */
      districts: Record<string, number[]>;
    }
  >;
}

interface PopFile {
  source: string;
  url: string;
  years: number[];
  districts: Record<string, { name: string; pop: number[] }>;
}

let _cases: CaseFile | null | undefined;
function caseFile(): CaseFile | null {
  if (_cases === undefined) _cases = readJson<CaseFile>("casos", CASE_SOURCE);
  return _cases;
}

/** The OIJ crimes each site crime is made of (scripts/case_records.py, GROUPS), with a plain name. */
const CASE_PARTS: Record<"robo" | "hurto" | "homicidio", [string, string][]> = {
  robo: [
    ["ASALTO", "Asaltos"],
    ["ROBO", "Robos"],
    ["ROBO DE VEHICULO", "Robos de vehículo"],
  ],
  hurto: [
    ["HURTO", "Hurtos"],
    ["TACHA DE VEHICULO", "Tachas de vehículo"],
  ],
  homicidio: [["HOMICIDIO", "Homicidios"]],
};

export interface CaseExample {
  district: string;
  canton: string;
  year: number;
  population: number;
  sums: { crime: "robo" | "hurto"; parts: { label: string; value: number }[]; total: number; rate: number }[];
}

/**
 * One district's cases in the OIJ records, added into robberies and thefts, and
 * the rate the site shows for them (cases × 10 000 ÷ INEC population). Returns
 * null unless crimes.json holds exactly these cases, population and rate.
 * Defaults to Pavas (San José) in the latest year of the records.
 */
export function getCaseExample(code = 10109, year?: number): CaseExample | null {
  const cases = caseFile();
  const pop = readJson<PopFile>("casos", "inec_poblacion_distritos.json");
  if (!cases || !pop) return null;
  const y = year ?? Math.max(...Object.keys(cases.years).map(Number));
  const counts = cases.years[String(y)]?.districts[String(code)];
  const place = pop.districts[String(code)];
  const pi = pop.years.indexOf(y);
  if (!counts || !place || pi < 0) return null;
  const population = place.pop[pi];
  const sums: CaseExample["sums"] = [];
  let canton = "";
  for (const crime of ["robo", "hurto"] as const) {
    const parts = CASE_PARTS[crime].map(([key, label]) => ({ label, value: counts[cases.crimes.indexOf(key)] }));
    if (parts.some((p) => !Number.isInteger(p.value))) return null;
    const total = parts.reduce((s, p) => s + p.value, 0);
    const site = records().find(
      (r) =>
        r.source === CASE_SOURCE &&
        r.year === y &&
        r.period === "Anual" &&
        r.crimeType === crime &&
        plain(r.district) === plain(place.name),
    );
    // The import rounds the rate to 4 decimals.
    if (!site || site.cases !== total || site.population !== population || Math.abs(site.count - (total * 10000) / population) > 0.00006) return null;
    sums.push({ crime, parts, total, rate: site.count });
    canton = site.canton ?? "";
  }
  return { district: place.name, canton, year: y, population, sums };
}

type CaseCrime = "robo" | "hurto" | "homicidio";

/**
 * Cases in the OIJ records by site crime and year (null: no records): byYear,
 * all of them; inDistricts, the ones in the district rates (cases with a known
 * district that has an INEC population), from crimes.json.
 */
export function getCaseTotals(): {
  years: number[];
  url: string;
  license: string;
  byYear: Record<number, Record<CaseCrime, number>>;
  inDistricts: Record<number, Record<CaseCrime, number>>;
} | null {
  const cases = caseFile();
  if (!cases) return null;
  const byYear: Record<number, Record<CaseCrime, number>> = {};
  const inDistricts: Record<number, Record<CaseCrime, number>> = {};
  for (const [ys, y] of Object.entries(cases.years)) {
    const sum = (crime: CaseCrime) => CASE_PARTS[crime].reduce((s, [key]) => s + (y.byCrime[cases.crimes.indexOf(key)] ?? 0), 0);
    byYear[Number(ys)] = { robo: sum("robo"), hurto: sum("hurto"), homicidio: sum("homicidio") };
    inDistricts[Number(ys)] = { robo: 0, hurto: 0, homicidio: 0 };
  }
  for (const r of records()) {
    if (r.source !== CASE_SOURCE || r.period !== "Anual" || !inDistricts[r.year] || !(r.crimeType in CASE_PARTS)) continue;
    inDistricts[r.year][r.crimeType as CaseCrime] += r.cases ?? 0;
  }
  const years = Object.keys(byYear).map(Number).sort((a, b) => a - b);
  return { years, url: cases.url, license: cases.license, byYear, inDistricts };
}

/**
 * For each year with an official table, the cases its district rates add up to
 * (rate × district population) next to the cases in the OIJ records: how far
 * each year's table is from one fixed way of counting. Whole years only. A table
 * the import found broken (its numbers are not in their districts' rows) is
 * marked: its total means nothing.
 */
export function getOfficialComparison(): { crime: CaseCrime; year: number; official: number; records: number; broken: boolean }[] {
  const a = readJson<Audit>("audit_report.json");
  const cmp = (a?.files.find((f) => f.type === "oij_case_records") as { officialComparison?: Record<string, Record<string, Record<string, { official: number; records: number }>>> } | undefined)
    ?.officialComparison;
  if (!cmp) return [];
  const broken = new Set(
    (crimesJson().replacedOfficialRows?.sourceFlags ?? []).filter((f) => f.period === "Anual").map((f) => `${f.crimeType}|${f.year}`),
  );
  const out: { crime: CaseCrime; year: number; official: number; records: number; broken: boolean }[] = [];
  for (const crime of ["robo", "hurto", "homicidio"] as const) {
    for (const [ys, v] of Object.entries(cmp[crime]?.Anual ?? {}))
      out.push({ crime, year: Number(ys), official: v.official, records: v.records, broken: broken.has(`${crime}|${ys}`) });
  }
  return out.sort((x, y) => x.year - y.year);
}

/** What the import found in one official annex table, in its own plain words. */
export interface TableCheck {
  file: string;
  year: number | null;
  rows: number;
  notes: string[];
  /** Cases recovered from a table that used one population for every district. */
  homicides: number | null;
}

/** The import's findings for each official annex table, newest year first. */
export function getTableChecks(): TableCheck[] {
  const a = readJson<Audit>("audit_report.json");
  if (!a?.files) return [];
  return a.files
    .filter((f) => f.checks)
    .map((f) => {
      const m = f.file.match(/(?<!\d)(20[0-3]\d)(?!\d)/);
      return {
        file: f.file.replace(/\.pdf$/i, ""),
        year: f.years?.[0] ?? (m ? Number(m[1]) : null),
        rows: f.records,
        notes: f.notes ?? [],
        homicides: f.checks?.caseTotals?.homicidio ?? null,
      };
    })
    .sort((x, y) => (y.year ?? 0) - (x.year ?? 0) || x.file.localeCompare(y.file));
}
