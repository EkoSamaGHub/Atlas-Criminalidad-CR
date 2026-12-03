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
}

interface Audit {
  generatedAt?: string;
  rawExtracted: number;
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
}

function readJson<T>(...parts: string[]): T | null {
  try {
    return JSON.parse(fs.readFileSync(path.join(process.cwd(), "public", "data", ...parts), "utf-8")) as T;
  } catch {
    return null;
  }
}

let _records: RawRecord[] | null = null;
function records(): RawRecord[] {
  if (!_records) _records = readJson<{ records: RawRecord[] }>("crimes.json")?.records ?? [];
  return _records;
}

export interface Pipeline {
  checkedAt: string | null;
  excel: { files: number; rows: number; kept: number };
  pdf: { files: number; withTables: number; rows: number; kept: number };
  extracted: number;
  duplicates: number;
  unique: number;
  usage: PipelineUsage & { districts: number; cantons: number };
}

export function getPipeline(): Pipeline | null {
  const a = readJson<Audit>("audit_report.json");
  if (!a?.files?.length) return null;
  const pdf = a.files.filter((f) => f.type === "pdf");
  const excel = a.files.filter((f) => f.type !== "pdf");
  const sum = (xs: AuditFile[]) => xs.reduce((s, f) => s + (f.records || 0), 0);
  // District rows that survived the import, by kind of file (Excel sources end in .json).
  let keptExcel = 0;
  let keptPdf = 0;
  for (const r of records()) {
    if (!r.district) continue;
    if (r.source?.endsWith(".json")) keptExcel++;
    else keptPdf++;
  }
  return {
    checkedAt: a.generatedAt ?? null,
    excel: { files: excel.length, rows: sum(excel), kept: keptExcel },
    // A table set aside after its checks (notes say why) still had a district table.
    pdf: { files: pdf.length, withTables: pdf.filter((f) => f.records > 0 || f.checks).length, rows: sum(pdf), kept: keptPdf },
    extracted: a.rawExtracted,
    duplicates: a.rawExtracted - a.afterDeduplication,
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
 * The district's row in an official Excel annex, and how its columns become the
 * site's crimes. Returns null unless the sums match crimes.json exactly, so the
 * page never shows an example that is not true.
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
  for (const crime of ["robo", "hurto"] as const) {
    const parts = PARTS[crime].map((p) => cells.find((c) => p.match(plain(c.label)))).filter((c): c is { label: string; value: number } => !!c);
    if (parts.length !== PARTS[crime].length) return null;
    const total = Math.round(parts.reduce((s, p) => s + p.value, 0) * 1000) / 1000;
    const site = records().find(
      (r) => r.year === year && r.period === "Anual" && plain(r.district) === plain(district) && r.crimeType === crime && r.source === file,
    );
    if (!site || Math.abs(site.count - total) > 0.005) return null;
    sums.push({ crime, parts, total });
  }
  return { district: String(row[distCol]).trim(), canton, year, file, cells, sums };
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
