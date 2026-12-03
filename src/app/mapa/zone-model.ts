// Values, periods and color classes for the zone map. Plain functions, used by
// the map on the client and by the page on the server.
//
// The rules mirror src/lib/facts.ts:
// - Robbery and theft: one year at a time.
// - Homicide and rape are rare, so a district's single year is mostly luck:
//   they are shown as the average of 3 trusted years (the latest 3 are the
//   window the district pages compare on). A doubtful year of one place is left
//   out of its average, and a place needs 2 of the 3 years.
// - A doubtful single-year value is shown, marked, and never compared.

import { CRIMES, type CrimeKey, yearsLabel } from "@/lib/crimes";
import type { ZoneMapData } from "@/lib/facts";

/** Mirrors RARE_WINDOW in src/lib/facts.ts. */
const RARE_WINDOW = 3;

export type Level = "pais" | "provincia" | "canton" | "distrito";

export interface Selection {
  /** Official codes (IGN): province 1–7, canton 101–706, district 10101–70606. */
  p: number | null;
  c: number | null;
  d: number | null;
}

export const NO_SELECTION: Selection = { p: null, c: null, d: null };

export function levelOf(sel: Selection): Level {
  return sel.d !== null ? "distrito" : sel.c !== null ? "canton" : sel.p !== null ? "provincia" : "pais";
}

/** The level whose places are colored on the map for a selection. */
export function shownLevel(sel: Selection): "provincia" | "canton" | "distrito" {
  return sel.c !== null ? "distrito" : sel.p !== null ? "canton" : "provincia";
}

/** "205" → { p: 2, c: 205, d: null } (the length of the code says its level). */
export function selectionFromCode(code: string | null, data: ZoneMapData): Selection {
  if (!code || !/^\d{1,5}$/.test(code)) return NO_SELECTION;
  const n = Number(code);
  if (code.length === 1 && data.provinces[code]) return { p: n, c: null, d: null };
  if (code.length === 3 && data.cantons[code]) return { p: Math.floor(n / 100), c: n, d: null };
  if (code.length === 5 && data.districts[code]) return { p: Math.floor(n / 10000), c: Math.floor(n / 100), d: n };
  return NO_SELECTION;
}

export function codeOf(sel: Selection): string | null {
  const c = sel.d ?? sel.c ?? sel.p;
  return c === null ? null : String(c);
}

// ── Periods ───────────────────────────────────────────────────────────────────

export interface Period {
  /** The last year; also the value of the year picker. */
  end: number;
  years: number[];
  label: string;
  /** Why the whole table of this year is doubtful (single years only). */
  doubt: string | null;
}

function yearIndex(data: ZoneMapData, crime: CrimeKey, year: number): number {
  return (data.years[crime] ?? []).indexOf(year);
}

export function periodOptions(data: ZoneMapData, crime: CrimeKey): Period[] {
  const years = data.years[crime] ?? [];
  const doubt = data.doubt[crime] ?? [];
  if (!CRIMES[crime].rare) {
    return years.map((y, i) => ({ end: y, years: [y], label: String(y), doubt: doubt[i] ?? null }));
  }
  // The same years the district pages compare on: not doubtful, and with a
  // country average (every province has figures).
  const national = data.national[crime] ?? [];
  const trusted = years.filter((_, i) => !doubt[i] && national[i] != null);
  const out: Period[] = [];
  trusted.forEach((y, i) => {
    if (i + 1 < RARE_WINDOW) return;
    const w = trusted.slice(i + 1 - RARE_WINDOW, i + 1);
    out.push({ end: y, years: w, label: yearsLabel(w), doubt: null });
  });
  return out;
}

export function periodFor(data: ZoneMapData, crime: CrimeKey, end: number | null): Period | null {
  const opts = periodOptions(data, crime);
  return opts.find((o) => o.end === end) ?? opts.find((o) => o.end === data.defaultYear[crime]) ?? opts[opts.length - 1] ?? null;
}

// ── Values ────────────────────────────────────────────────────────────────────

export interface Cell {
  value: number | null;
  /** Why this value is doubtful, or null. */
  doubt: string | null;
  /** Cantons: how many districts the average is made from. */
  n?: number;
  /** Periods of several years: the years this value is made of (at least 2). */
  years?: number[];
}

const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;

export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Combines one place's yearly values over a period. */
function over(
  data: ZoneMapData,
  crime: CrimeKey,
  period: Period,
  pick: (i: number, year: number) => { value: number | null; doubt: string | null; n?: number },
): Cell {
  if (period.years.length === 1) {
    const y = period.years[0];
    const i = yearIndex(data, crime, y);
    return i < 0 ? { value: null, doubt: null } : pick(i, y);
  }
  // Same rule as the district pages: a doubtful year is left out, and the place
  // needs at least 2 of the 3 years.
  const got = period.years
    .map((y) => ({ y, ...pick(yearIndex(data, crime, y), y) }))
    .filter((c) => c.value !== null && !c.doubt);
  if (got.length < Math.min(2, period.years.length)) return { value: null, doubt: null };
  const ns = got.map((c) => c.n).filter((n): n is number => n !== undefined);
  return {
    value: mean(got.map((c) => c.value!)),
    doubt: null,
    years: got.map((c) => c.y),
    ...(ns.length ? { n: Math.min(...ns) } : {}),
  };
}

export function nationalCell(data: ZoneMapData, crime: CrimeKey, period: Period): Cell {
  return over(data, crime, period, (i) => ({
    value: data.national[crime]?.[i] ?? null,
    doubt: data.doubt[crime]?.[i] ?? data.nationalDoubt?.[crime]?.[i] ?? null,
  }));
}

export function provinceCell(data: ZoneMapData, crime: CrimeKey, period: Period, pcode: number | string): Cell {
  const p = data.provinces[pcode];
  if (!p) return { value: null, doubt: null };
  return over(data, crime, period, (i) => ({ value: p.values[crime]?.[i] ?? null, doubt: p.doubt[crime]?.[i] ?? null }));
}

const membersCache = new WeakMap<ZoneMapData, Map<number, string[]>>();

/** The codes of a canton's districts that have figures. */
function districtCodesOf(data: ZoneMapData, ccode: number): string[] {
  let m = membersCache.get(data);
  if (!m) {
    m = new Map();
    for (const code of Object.keys(data.districts)) {
      const c = Math.floor(Number(code) / 100);
      m.set(c, [...(m.get(c) ?? []), code]);
    }
    membersCache.set(data, m);
  }
  return m.get(ccode) ?? [];
}

export function cantonCell(data: ZoneMapData, crime: CrimeKey, period: Period, ccode: number | string): Cell {
  const c = data.cantons[ccode];
  if (!c) return { value: null, doubt: null };
  if (period.years.length > 1) {
    // Over several years, a canton is the average of its districts' values for
    // the period: the same numbers its district list shows, so the two agree.
    const vals = districtCodesOf(data, Number(ccode))
      .map((code) => districtCell(data, crime, period, code))
      .filter((x) => x.value !== null && !x.doubt)
      .map((x) => x.value!);
    return vals.length ? { value: mean(vals), doubt: null, n: vals.length } : { value: null, doubt: null };
  }
  return over(data, crime, period, (i) => {
    const v = c.values[crime]?.[i] ?? null;
    return { value: v ? v[0] : null, doubt: data.doubt[crime]?.[i] ?? null, ...(v ? { n: v[1] } : {}) };
  });
}

export function districtCell(data: ZoneMapData, crime: CrimeKey, period: Period, code: number | string): Cell {
  const x = data.districts[code];
  if (!x) return { value: null, doubt: null };
  return over(data, crime, period, (i, y) => ({
    value: x.values[crime]?.[i] ?? null,
    doubt: data.doubt[crime]?.[i] ?? x.doubt?.[crime]?.[y] ?? null,
  }));
}

export function cellFor(data: ZoneMapData, crime: CrimeKey, period: Period, level: Level, code: number | null): Cell {
  if (level === "pais" || code === null) return nationalCell(data, crime, period);
  if (level === "provincia") return provinceCell(data, crime, period, code);
  if (level === "canton") return cantonCell(data, crime, period, code);
  return districtCell(data, crime, period, code);
}

/** A typical district for the period: half of all districts are above it. */
export function typicalDistrict(data: ZoneMapData, crime: CrimeKey, period: Period): number | null {
  const vals: number[] = [];
  for (const code of Object.keys(data.districts)) {
    const c = districtCell(data, crime, period, code);
    if (c.value !== null && !c.doubt) vals.push(c.value);
  }
  return median(vals);
}

// ── Color classes ─────────────────────────────────────────────────────────────

/** Class -1: no data; 0: no cases; 1–5: light to dark. */
export function classOf(value: number | null, breaks: number[]): number {
  if (value === null) return -1;
  if (value <= 0) return 0;
  let k = 1;
  for (const b of breaks) if (value >= b) k++;
  return k;
}

/** Rounds to 2 significant digits: 23.4 → 23, 0.456 → 0.46, 146 → 150. */
function nice(x: number): number {
  if (x <= 0) return 0;
  const p = Math.pow(10, Math.floor(Math.log10(x)) - 1);
  return Math.round(Math.round(x / p) * p * 1e6) / 1e6;
}

function quantile(sorted: number[], q: number): number {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/**
 * Four class breaks for one level and crime, from every trusted value of every
 * period: the same color means the same level in every year, so a change
 * between years shows as a change of color.
 */
export function breaksFor(data: ZoneMapData, crime: CrimeKey, level: "provincia" | "canton" | "distrito"): number[] {
  const vals: number[] = [];
  const codes = Object.keys(level === "provincia" ? data.provinces : level === "canton" ? data.cantons : data.districts);
  const cell = level === "provincia" ? provinceCell : level === "canton" ? cantonCell : districtCell;
  for (const period of periodOptions(data, crime)) {
    if (period.doubt) continue;
    for (const code of codes) {
      const c = cell(data, crime, period, code);
      if (c.value !== null && c.value > 0 && !c.doubt) vals.push(c.value);
    }
  }
  if (vals.length < 5) return [];
  vals.sort((a, b) => a - b);
  const out: number[] = [];
  for (const q of [0.2, 0.4, 0.6, 0.8]) {
    const b = nice(quantile(vals, q));
    if (b > 0 && (!out.length || b > out[out.length - 1])) out.push(b);
  }
  return out;
}
