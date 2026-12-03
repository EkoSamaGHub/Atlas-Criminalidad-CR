// Server-only data layer for the public pages.
//
// Reads public/data/crimes.json once, cleans district names, and runs automatic
// quality checks so every number can say whether it is trustworthy.
//
// The official tables give a rate for each district, never the number of
// residents behind it. So a province's value, and the country's, is the plain
// average of their districts. Robbery, theft and homicide come from the OIJ case
// records instead (scripts/case_records.py): a rate for every district, counted
// the same way every year. For a rare crime read from the official tables
// (rape), a district that appears in that year's table (it has a robbery or
// theft row there) but has no row for the crime had no cases, and counts as
// zero; leaving those districts out made the averages about twice the official
// national rate. The province rows in crimes.json were computed by the import
// without those zeros, so they are not used here.
//
// Checks:
//   0. Source flags: tables the import (scripts/annex_repair.py) checked against
//      district populations and found broken in the official file. They come
//      with an exact reason and are left out when other years are compared.
//   1. Level check: a year whose country average is far from the usual level
//      (outside 0.4x to 2.5x the median of all years) is marked doubtful.
//   2. District checks: the same level test on the district values; then a
//      year with CELL_TABLE_MIN or more single values marked by check 4 (a
//      normal year has at most 3); then an order check: if the ranking of
//      districts in one year looks nothing like the other years (Spearman
//      below RANK_MIN), the table was probably scrambled. Any of these makes
//      that year's district values doubtful.
//   Each reason says whether the table was checked row by row on import (then
//   the problem is in the official table) or not (then it may be our reading).
//   3. Province check: the level test for each province's own history. A
//      province also inherits any doubt about the country or district table,
//      since its average is made from those rows.
//   4. Single values: a robbery or theft value that is more than CELL_FACTOR
//      times above or below the same district's other years (their median,
//      at least three of them) is doubtful on its own; one counted from the
//      case records only when that many cases more or fewer would almost never
//      happen by chance. It runs first, so these values stay out of every
//      average, ranking and comparison. A rare crime can jump with a few cases,
//      so it is not checked this way; but when a district's robbery or theft
//      value in an official table is marked (and that table is not doubtful as
//      a whole), the district's rare-crime values from the same file and year
//      are set aside too, since one error in a district's row of a table can
//      affect all its figures. Where the case records replaced the official
//      robbery and theft values, those are kept for this (not shown), and a
//      row is set aside only if the case records do not bear its value out.
// Doubtful values stay visible (marked) but never feed headline sentences.
// The checks run on every build, so the weekly data refresh is covered too.

import fs from "fs";
import path from "path";
import { PROVINCE_META } from "./data";
import DTA from "./dta.json";
import {
  ALL_CRIMES,
  CRIMES,
  OIJ_CRIMES,
  type CrimeKey,
  type Verdict,
  isCrimeKey,
  joinList,
  searchKey,
  slugify,
  fmtPct,
  fmtRate,
  fmtTimes,
  recordKey,
  verdictFor,
} from "./crimes";

const LEVEL_LOW = 0.4;
const LEVEL_HIGH = 2.5;
const RANK_MIN = 0.4;
const MIN_DISTRICT_RECORDS = 6;
const MIN_DISTRICT_YEARS = 2;
/** A province average needs at least this many districts. */
const MIN_PROVINCE_DISTRICTS = 3;
/**
 * Check 2 by province: a province's typical district is compared with the rest
 * of the country's when it has at least this many districts with a usual level.
 */
const BLOCK_MIN_DISTRICTS = 5;
const PANDEMIC = " 2020 fue el año de la pandemia, así que parte de esta baja puede ser real.";
const PANDEMIC_2021 = " En 2021 seguían restricciones por la pandemia, así que parte de esta baja puede ser real.";
const pandemicNote = (year: number) => (year === 2020 ? PANDEMIC : year === 2021 ? PANDEMIC_2021 : "");
/** Rare crimes are compared over the latest trusted years together. */
const RARE_WINDOW = 3;
/** Check 4: crimes whose single district values are checked, and how far off a value may be. */
const CELL_CHECKED: CrimeKey[] = ["robo", "hurto"];
const CELL_FACTOR = 8;
/**
 * A normal year has at most 3 such values. When a year has this many, the
 * whole district table is doubtful (check 2), not only those values.
 */
const CELL_TABLE_MIN = 10;

// ── Public types ──────────────────────────────────────────────────────────────

export interface ProvinceRef {
  name: string;
  slug: string;
  population: number;
}

export interface DistrictRef {
  id: string;
  name: string;
  slug: string;
  canton: string;
  cantonSlug: string;
  province: string;
  provinceSlug: string;
  /** Official district code (IGN), or null when the name is not on the official list. */
  code: number | null;
  /** Something a reader needs to know about this place's figures. */
  note?: string;
}

export interface CantonRef {
  name: string;
  slug: string;
  province: string;
  provinceSlug: string;
  /** Official canton code (IGN), or null when the name is not on the official list. */
  code: number | null;
  districts: DistrictRef[];
}

export interface SeriesPoint {
  year: number;
  value: number | null;
  doubtful: boolean;
  reason?: string;
  national: number | null;
  nationalDoubtful: boolean;
  /** District series only: the value of a typical district that year (half of all districts are above it). */
  typical?: number | null;
  typicalDoubtful?: boolean;
}

export interface Comparison {
  crime: CrimeKey;
  /** Years the comparison is based on (one year, or several for rare crimes). */
  years: number[];
  /** The years this place's value is made of: all of `years`, or 2 of 3 for a rare crime. */
  used: number[];
  value: number;
  /** A typical district over the same years: half of all districts are above it, half below. */
  typical: number;
  verdict: Verdict;
  /** Share of districts with a lower value, 0..1 (districts only). */
  share: number | null;
  /** How many districts were compared. */
  of: number;
}

export interface QualityFlag {
  crime: CrimeKey;
  year: number;
  level: "país" | "provincia" | "distritos";
  place?: string;
  reason: string;
}

export const PROVINCES: ProvinceRef[] = Object.entries(PROVINCE_META).map(([name, m]) => ({
  name,
  slug: slugify(name),
  population: m.population,
}));

// ── Small math helpers ────────────────────────────────────────────────────────

function median(xs: number[]): number {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** How far a value is from its usual level, for the province check: "79% más bajo", "2,6 veces más alto". */
export function moveWords(r: number): string {
  if (r < 0.95) return `${fmtPct(1 - r)} más bajo`;
  if (r <= 1.05) return "casi igual";
  return r >= 2 ? `${fmtTimes(r)} veces más alto` : `${fmtPct(r - 1)} más alto`;
}

function mean(xs: number[]): number {
  return xs.reduce((a, b) => a + b, 0) / xs.length;
}

/** Chance below which a count is "almost never by chance" (check 4 on counted values). */
const CHANCE_MAX = 0.001;

/**
 * Would a count this far from the expected one happen by chance less than
 * CHANCE_MAX of the time? Cases that come one by one and independently follow
 * a Poisson distribution. With 50 or more expected cases, a count 8 times off
 * (check 4 only asks about those) is never chance.
 */
function unlikelyCount(n: number, expected: number): boolean {
  if (expected >= 50) return true;
  if (!(expected > 0)) return n > 0;
  // P(X <= k) for X ~ Poisson(expected).
  const cdf = (k: number) => {
    let term = Math.exp(-expected);
    let sum = term;
    for (let i = 1; i <= k; i++) {
      term *= expected / i;
      sum += term;
    }
    return Math.min(1, sum);
  };
  return n < expected ? cdf(n) < CHANCE_MAX : 1 - cdf(n - 1) < CHANCE_MAX;
}

function ranks(xs: number[]): number[] {
  const order = xs.map((v, i) => [v, i] as const).sort((a, b) => a[0] - b[0]);
  const r = new Array<number>(xs.length);
  for (let i = 0; i < order.length; ) {
    let j = i;
    while (j + 1 < order.length && order[j + 1][0] === order[i][0]) j++;
    const avg = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) r[order[k][1]] = avg;
    i = j + 1;
  }
  return r;
}

function spearman(pairs: [number, number][]): number {
  const a = ranks(pairs.map((p) => p[0]));
  const b = ranks(pairs.map((p) => p[1]));
  const ma = mean(a);
  const mb = mean(b);
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < a.length; i++) {
    num += (a[i] - ma) * (b[i] - mb);
    da += (a[i] - ma) ** 2;
    db += (b[i] - mb) ** 2;
  }
  return da && db ? num / Math.sqrt(da * db) : 0;
}

/** Number of values in a sorted array that are strictly lower than v. */
function countBelow(sorted: number[], v: number): number {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] < v) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function inc(m: Map<string, number>, k: string) {
  m.set(k, (m.get(k) ?? 0) + 1);
}

function top(m: Map<string, number>): string {
  return [...m.entries()].sort((a, b) => b[1] - a[1])[0][0];
}

// ── Name cleaning ─────────────────────────────────────────────────────────────

const STOPWORDS = new Set(["de", "la", "el", "los", "las", "del", "y"]);

/** Matching key that ignores accents, articles, punctuation and spacing. */
function nameKey(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\bfco\b\.?/g, "francisco")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter((w) => w && !STOPWORDS.has(w))
    .join("");
}

function stripMarks(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

function hasMarks(s: string): boolean {
  return s.normalize("NFD") !== s;
}

/** Most common spelling, but prefer the accented spelling when it is common too. */
function pickName(variants: Map<string, number>): string {
  const sorted = [...variants.entries()].sort((a, b) => b[1] - a[1]);
  let best = sorted[0][0];
  if (!hasMarks(best)) {
    const accented = sorted.find(([n, c]) => hasMarks(n) && c >= sorted[0][1] * 0.2);
    if (accented) best = accented[0];
  }
  return best
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .map((w) => (/^(ii|iii|iv|vi|vii|viii|ix|xi|xii|xiii)$/i.test(w) ? w.toUpperCase() : w))
    .join(" ");
}

// ── Official place list ───────────────────────────────────────────────────────
//
// src/lib/dta.json is the official list of districts from the Instituto
// Geográfico Nacional, built by scripts/build_map_shapes.py together with the
// map shapes. Every district read from the reports is matched to it, so a place
// keeps one page, one name and its real canton even when a report spells it
// differently or still lists it under its old canton.

interface OfficialDistrict {
  code: number;
  ccode: number;
  pcode: number;
  province: string;
  canton: string;
  name: string;
}

const OFFICIAL: OfficialDistrict[] = (DTA.districts as [number, number, number, string, string, string][]).map(
  ([code, ccode, pcode, province, canton, name]) => ({ code, ccode, pcode, province, canton, name }),
);

/**
 * Report spellings that the official list writes differently, as "canton|district"
 * matching keys (see nameKey). Each pair was checked by hand: the two spellings
 * never have figures for the same year, so they are one place.
 */
const PLACE_ALIASES: Record<string, string> = {
  // The 2018 and 2020–2022 OIJ and MSP spreadsheets list Garabito's districts under Corredores.
  "corredores|jaco": "garabito|jaco",
  "corredores|tarcoles": "garabito|tarcoles",
  // Spellings.
  "belen|rivera": "belen|ribera",
  "corredores|corredores": "corredores|corredor",
  "jimenez|pejibaye": "jimenez|pejivalle",
  "osa|drake": "osa|bahiadrake",
  "puriscal|candelaria": "puriscal|candelarita",
  "zarcero|tapezco": "zarcero|tapesco",
  // Districts that became cantons; older reports list them under the old canton.
  "golfito|puertojimenez": "puertojimenez|puertojimenez",
  "puntarenas|monteverde": "monteverde|monteverde",
  "grecia|riocuarto": "riocuarto|riocuarto",
};

/** Notes shown with a place, by official district code (see also splitNotes). */
const PLACE_NOTES: Record<number, string> = {
  21601:
    "Río Cuarto ahora es un cantón, pero las tablas oficiales de violaciones lo siguen publicando como un solo distrito de Grecia.",
};

/**
 * Notes for districts created after 2011, which the OIJ records list on their
 * own only from a given year (scripts/case_records.py, SPLITS): before it their
 * cases, and so their figures, are in the district they came from.
 */
function splitNotes(splits: DistrictSplit[]): Map<number, string> {
  const notes = new Map<number, string>();
  const byParent = new Map<number, DistrictSplit[]>();
  const nameOf = (code: number) => OFFICIAL.find((o) => o.code === code)?.name ?? String(code);
  for (const s of splits) {
    notes.set(
      s.district,
      `El OIJ registra los casos de este distrito por separado desde ${s.since}. Antes, muchos se anotaban en ${nameOf(s.from)}, así que hasta ${s.since - 1} contamos los dos distritos juntos. Por eso sus robos, hurtos y homicidios empiezan en ${s.since}.`,
    );
    if (!byParent.has(s.from)) byParent.set(s.from, []);
    byParent.get(s.from)!.push(s);
  }
  for (const [parent, list] of byParent) {
    const since = Math.min(...list.map((s) => s.since));
    const together = list.length === 1 ? "los dos distritos" : `los ${list.length + 1} distritos`;
    notes.set(
      parent,
      `Hasta ${since - 1}, muchos casos de ${joinList(list.map((s) => nameOf(s.district)))} se anotaban en este distrito, así que en esos años sus robos, hurtos y homicidios son de ${together} juntos.`,
    );
  }
  return notes;
}

const officialByKey = new Map<string, OfficialDistrict>();
const officialCantons = new Map<number, { name: string; pcode: number; province: string; districts: number }>();
const officialCantonByKey = new Map<string, number>();
for (const o of OFFICIAL) {
  const ck = nameKey(o.canton);
  officialByKey.set(`${ck}|${nameKey(o.name)}`, o);
  const c = officialCantons.get(o.ccode);
  if (c) c.districts++;
  else officialCantons.set(o.ccode, { name: o.canton, pcode: o.pcode, province: o.province, districts: 1 });
  officialCantonByKey.set(ck, o.ccode);
}
// "Aguacaliente o San Francisco": the reports use either name.
for (const o of OFFICIAL) {
  const halves = o.name.split(/\s+o\s+/);
  if (halves.length !== 2) continue;
  for (const h of halves) {
    const k = `${nameKey(o.canton)}|${nameKey(h)}`;
    if (!officialByKey.has(k)) officialByKey.set(k, o);
  }
}

function officialFor(cantonKey: string, districtKey: string): OfficialDistrict | undefined {
  const k = `${cantonKey}|${districtKey}`;
  return officialByKey.get(PLACE_ALIASES[k] ?? k);
}

/** The official name, unless a report spells the same words with accents the list leaves out. */
function officialName(name: string, variants: Iterable<string>): string {
  if (hasMarks(name)) return name;
  const plain = stripMarks(name).toLowerCase();
  for (const v of variants) {
    const t = v.replace(/\s+/g, " ").trim();
    if (hasMarks(t) && stripMarks(t).toLowerCase() === plain) return t;
  }
  return name;
}

// ── Build ─────────────────────────────────────────────────────────────────────

interface RawRecord {
  year: number;
  period: string;
  province: string;
  canton: string | null;
  district: string | null;
  crimeType: string;
  count: number;
  unit?: string;
  /** The file the row was read from. */
  source?: string;
  /** Rows counted from the OIJ case records: the cases behind the rate, and the population used. */
  cases?: number;
  population?: number;
}

type YearMap<T> = Map<number, T>;

interface Window {
  years: number[];
  /** Median of the district values: a typical district. */
  typical: number;
  means: Map<string, number>;
  /** The years each district's value is made of (rare crimes: 2 or 3 of the window's years). */
  used: Map<string, number[]>;
  sorted: number[];
}

/** A province whose districts moved apart from the rest of the country in one year (check 2). */
export interface ProvinceBlock {
  crime: CrimeKey;
  year: number;
  province: string;
  /** The province's typical district that year, as a multiple of its usual level. */
  own: number;
  /** The same for the rest of the country. */
  rest: number;
  /** How many of the province's districts had a usual level to compare with. */
  districts: number;
}

/** What happened to every row of crimes.json on its way into the pages. */
export interface PipelineUsage {
  /** Rows in crimes.json. */
  total: number;
  /** Province rows the import computed itself (not from the reports): not used. */
  importAverages: number;
  /** Half-year rows: shown in the data explorer only. */
  halfYear: number;
  /** Rows with an unknown crime, province or unit. */
  unreadable: number;
  /** Rows whose district name never matched a real district (broken PDF rows, rare spellings). */
  unmatched: number;
  /** Rows that repeat a district already read under another spelling. */
  repeated: number;
  /** Rows the pages use. */
  used: number;
  /**
   * Of those, rows in a table that failed a check, values marked on their own,
   * or a province's values that moved apart from the rest of the country
   * (shown marked, never in sentences).
   */
  doubtful: number;
  /** Of the doubtful rows, the values marked on their own (check 4 and the values set aside with it). */
  doubtfulSingle: number;
  /** Of the doubtful rows, a province's values in a year its districts moved apart from the rest of the country. */
  doubtfulBlock: number;
}

interface Db {
  pval: Map<CrimeKey, YearMap<Map<string, number>>>;
  nat: Map<CrimeKey, YearMap<number>>;
  /** Typical district (median) per crime and year, for district charts. */
  typ: Map<CrimeKey, YearMap<number>>;
  natFlag: Map<string, string>;
  provFlag: Map<string, string>;
  dval: Map<CrimeKey, YearMap<Map<string, number>>>;
  distFlag: Map<string, string>;
  /**
   * Single district values marked doubtful, keyed "crime|year|districtId": the
   * ones check 4 marked, plus the rare-crime values set aside with them.
   */
  cellFlag: Map<string, string>;
  /**
   * A province's district values in a year its districts moved apart from the
   * rest of the country (check 2 by province), keyed like cellFlag. Unlike
   * cellFlag they stay in the province and country averages, which are marked
   * doubtful instead: without them the province would have no average.
   */
  blockFlag: Map<string, string>;
  blocks: ProvinceBlock[];
  /** Check 4's own marks only: the district's usual value for that crime. */
  cellUsual: Map<string, number>;
  /**
   * Rare-crime values set aside because the same file's robbery or theft value
   * for the district does not fit (check 4): key → that value's key in rowMarks.
   */
  asideFrom: Map<string, string>;
  /** Check 4's rule on the official tables' own robbery and theft values (shown or not). */
  rowMarks: Map<string, { y: number; v: number; usual: number }>;
  /** The case records replaced the official robbery and theft values (kept only for the checks). */
  replacedTables: boolean;
  /** recordKey() of every crimes.json row behind a value marked doubtful on its own. */
  oddRecords: string[];
  present: YearMap<Set<string>>;
  /** "crime|year" pairs where a district in `present` with no value had no cases (the zero rule). */
  fillsZero: Set<string>;
  districts: DistrictRef[];
  districtById: Map<string, DistrictRef>;
  cantons: CantonRef[];
  cantonBySlug: Map<string, CantonRef>;
  windows: Map<CrimeKey, Window | null>;
  flags: QualityFlag[];
  rankScores: Map<string, number>;
  usage: PipelineUsage;
  /** Every spelling each district was found under, with how many rows used it. */
  spellings: Map<string, Map<string, number>>;
  generatedAt: string | null;
}

/** A table the import checked and found broken in the official file itself. */
interface SourceFlag {
  year: number;
  period: string;
  crimeType: string;
  reason: string;
}

interface CrimesFile {
  records: RawRecord[];
  generatedAt: string | null;
  sourceFlags: SourceFlag[];
  /** Official tables whose rows the import checked one by one against district populations. */
  checkedSources: Set<string>;
  /**
   * The official robbery and theft district rows that the case records replaced
   * (null in files without them). Not shown: each official table row is still
   * checked with them (check 4), and they tell which districts each year's table
   * lists, as the robbery and theft rows of `records` do in older files.
   */
  replaced: { records: RawRecord[]; sourceFlags: SourceFlag[] } | null;
  /** New districts the case records list on their own only from a given year. */
  districtSplits: DistrictSplit[];
}

interface DistrictSplit {
  /** Official code of the new district. */
  district: number;
  /** Official code of the district it came from. */
  from: number;
  /** First year the OIJ records list it on its own. */
  since: number;
}

function readRecords(): CrimesFile {
  const p = path.join(process.cwd(), "public", "data", "crimes.json");
  const empty = {
    records: [],
    generatedAt: null,
    sourceFlags: [],
    checkedSources: new Set<string>(),
    replaced: null,
    districtSplits: [],
  };
  if (!fs.existsSync(p)) return empty;
  const json = JSON.parse(fs.readFileSync(p, "utf-8"));
  if (Array.isArray(json)) return { ...empty, records: json as RawRecord[] };
  const rep = json.replacedOfficialRows as { records?: RawRecord[]; sourceFlags?: SourceFlag[] } | null | undefined;
  return {
    records: (json.records ?? []) as RawRecord[],
    generatedAt: json.generatedAt ?? null,
    sourceFlags: (json.sourceFlags ?? []) as SourceFlag[],
    checkedSources: new Set<string>(json.checkedSources ?? []),
    replaced: rep ? { records: rep.records ?? [], sourceFlags: rep.sourceFlags ?? [] } : null,
    districtSplits: (json.districtSplits ?? []) as DistrictSplit[],
  };
}

function nested<T>(outer: Map<CrimeKey, YearMap<T>>, crime: CrimeKey, year: number, make: () => T): T {
  let ym = outer.get(crime);
  if (!ym) outer.set(crime, (ym = new Map()));
  let v = ym.get(year);
  if (v === undefined) ym.set(year, (v = make()));
  return v;
}

function build(): Db {
  const { records, generatedAt, sourceFlags, checkedSources, replaced, districtSplits } = readRecords();
  const notesBySplit = splitNotes(districtSplits);
  const noteFor = (code: number) =>
    [notesBySplit.get(code), PLACE_NOTES[code]].filter(Boolean).join(" ") || undefined;
  const provinceNames = new Set(PROVINCES.map((p) => p.name));

  interface Group {
    /** "#<official canton code>", or the matching key of a canton name not on the official list. */
    cantonKey: string;
    official: OfficialDistrict | null;
    n: number;
    years: Set<number>;
    names: Map<string, number>;
  }
  const groups = new Map<string, Group>();
  const cantonNames = new Map<string, Map<string, number>>();
  const cantonProvinces = new Map<string, Map<string, number>>();
  /** n and pop: only on rows counted from the OIJ case records. */
  const rows: { g: string; crime: CrimeKey; year: number; v: number; key: string; src: string; n?: number; pop?: number }[] = [];

  const usage: PipelineUsage = {
    total: records.length,
    importAverages: 0,
    halfYear: 0,
    unreadable: 0,
    unmatched: 0,
    repeated: 0,
    used: 0,
    doubtful: 0,
    doubtfulSingle: 0,
    doubtfulBlock: 0,
  };
  /** Which files each crime and year came from. */
  const seriesSources = new Map<string, Set<string>>();
  /** Files whose rows were counted from the OIJ case records (they carry cases and population). */
  const countedSources = new Set<string>();
  /** The district group and value of a crimes.json row, or why the site does not use it. */
  const place = (r: RawRecord) => {
    if (!r.district || !r.canton) return "importAverages" as const;
    if (r.period !== "Anual") return "halfYear" as const;
    const v = Number(r.count);
    const ck = nameKey(r.canton);
    const dk = nameKey(r.district);
    if (
      !isCrimeKey(r.crimeType) ||
      !provinceNames.has(r.province) ||
      (r.unit && r.unit !== "rate_per_10k") ||
      !Number.isFinite(v) ||
      v < 0 ||
      !ck ||
      !dk
    )
      return "unreadable" as const;
    // One group per official district; names not on the official list keep
    // their own group (most are garbled PDF rows and are dropped below).
    const official = officialFor(ck, dk) ?? null;
    const oc = official?.ccode ?? officialCantonByKey.get(ck);
    return {
      crime: r.crimeType,
      v,
      district: r.district.trim(),
      canton: r.canton.trim(),
      official,
      cantonKey: oc !== undefined ? `#${oc}` : ck,
      gk: official ? `#${official.code}` : `${ck}|${dk}`,
    };
  };
  for (const r of records) {
    const p = place(r);
    if (typeof p === "string") {
      usage[p]++;
      continue;
    }
    const { v, official, cantonKey, gk } = p;
    let g = groups.get(gk);
    if (!g) groups.set(gk, (g = { cantonKey, official, n: 0, years: new Set(), names: new Map() }));
    g.n++;
    g.years.add(r.year);
    inc(g.names, p.district);
    if (!cantonNames.has(cantonKey)) cantonNames.set(cantonKey, new Map());
    if (!cantonProvinces.has(cantonKey)) cantonProvinces.set(cantonKey, new Map());
    inc(cantonNames.get(cantonKey)!, p.canton);
    inc(cantonProvinces.get(cantonKey)!, r.province);
    const counted = Number.isFinite(r.cases) && Number(r.population) > 0;
    if (counted) countedSources.add(r.source ?? "");
    rows.push({
      g: gk,
      crime: p.crime,
      year: r.year,
      v,
      key: recordKey(r),
      src: r.source ?? "",
      ...(counted ? { n: r.cases, pop: r.population } : {}),
    });
    const sk = `${r.crimeType}|${r.year}`;
    if (!seriesSources.has(sk)) seriesSources.set(sk, new Set());
    seriesSources.get(sk)!.add(r.source ?? "");
  }

  // Cantons and districts (garbled names from broken PDF rows are dropped:
  // a real district shows up many times across several years).
  const cantonByKey = new Map<string, CantonRef>();
  const groupToId = new Map<string, string>();
  const spellings = new Map<string, Map<string, number>>();
  // Canton names are spelled well; reuse their accents for district words
  // like "Jimenez" → "Jiménez".
  const accentWords = new Map<string, string>();
  for (const m of cantonNames.values()) {
    for (const w of top(m).split(/\s+/)) if (hasMarks(w)) accentWords.set(stripMarks(w).toLowerCase(), w);
  }
  for (const [gk, g] of groups) {
    if (g.n < MIN_DISTRICT_RECORDS || g.years.size < MIN_DISTRICT_YEARS) continue;
    let canton = cantonByKey.get(g.cantonKey);
    if (!canton) {
      const code = g.cantonKey.startsWith("#") ? Number(g.cantonKey.slice(1)) : null;
      const oc = code !== null ? officialCantons.get(code) : undefined;
      const name = oc ? officialName(oc.name, cantonNames.get(g.cantonKey)!.keys()) : top(cantonNames.get(g.cantonKey)!);
      const province = oc
        ? (PROVINCES.find((p) => nameKey(p.name) === nameKey(oc.province))?.name ?? oc.province)
        : top(cantonProvinces.get(g.cantonKey)!);
      canton = { name, slug: slugify(name), province, provinceSlug: slugify(province), code, districts: [] };
      cantonByKey.set(g.cantonKey, canton);
    }
    const name = g.official
      ? officialName(g.official.name, g.names.keys())
      : pickName(g.names)
          .split(" ")
          .map((w) => (hasMarks(w) ? w : accentWords.get(w.toLowerCase()) ?? w))
          .join(" ");
    let slug = slugify(name);
    while (canton.districts.some((d) => d.slug === slug)) slug += "-2";
    const ref: DistrictRef = {
      id: `${canton.slug}/${slug}`,
      name,
      slug,
      canton: canton.name,
      cantonSlug: canton.slug,
      province: canton.province,
      provinceSlug: canton.provinceSlug,
      code: g.official?.code ?? null,
      note: g.official ? noteFor(g.official.code) : undefined,
    };
    canton.districts.push(ref);
    groupToId.set(gk, ref.id);
    spellings.set(ref.id, g.names);
  }
  const cantons = [...cantonByKey.values()].sort((a, b) => a.name.localeCompare(b.name, "es"));
  for (const c of cantons) c.districts.sort((a, b) => a.name.localeCompare(b.name, "es"));
  const districts = cantons.flatMap((c) => c.districts);

  const dval = new Map<CrimeKey, YearMap<Map<string, number>>>();
  /** The file each district value was read from, keyed "crime|year|districtId". */
  const cellSource = new Map<string, string>();
  /** Values counted from the OIJ case records: cases and population, keyed like cellSource. */
  const counted = new Map<string, { n: number; pop: number }>();
  for (const row of rows) {
    const id = groupToId.get(row.g);
    if (!id) {
      usage.unmatched++;
      continue;
    }
    const m = nested(dval, row.crime, row.year, () => new Map<string, number>());
    if (m.has(id)) usage.repeated++;
    else {
      m.set(id, row.v);
      cellSource.set(`${row.crime}|${row.year}|${id}`, row.src);
      if (row.n !== undefined && row.pop !== undefined) counted.set(`${row.crime}|${row.year}|${id}`, { n: row.n, pop: row.pop });
      usage.used++;
    }
  }
  /**
   * The official tables' own robbery and theft values, and the file each came
   * from: the values shown, or, where the case records replaced those, the ones
   * kept for the checks (CrimesFile.replaced).
   */
  let tableVal = dval;
  let tableSrc = cellSource;
  if (replaced) {
    tableVal = new Map();
    tableSrc = new Map();
    for (const r of replaced.records) {
      const p = place(r);
      const id = typeof p === "string" ? undefined : groupToId.get(p.gk);
      if (typeof p === "string" || !id) continue;
      const m = nested(tableVal, p.crime, r.year, () => new Map<string, number>());
      if (m.has(id)) continue;
      m.set(id, p.v);
      tableSrc.set(`${p.crime}|${r.year}|${id}`, r.source ?? "");
    }
  }
  /**
   * The districts in each year's official OIJ table: the ones with a robbery or
   * theft row in it. A rare crime with no row for a district in that table had
   * no cases (see the top of this file).
   */
  const present: YearMap<Set<string>> = new Map();
  for (const crime of ["robo", "hurto"] as const) {
    for (const [year, m] of tableVal.get(crime) ?? new Map<number, Map<string, number>>()) {
      if (!present.has(year)) present.set(year, new Set());
      for (const id of m.keys()) present.get(year)!.add(id);
    }
  }
  /**
   * Where that zero rule applies: rare crimes read from the official tables. A
   * crime counted from the case records has a value for every district it can
   * have one for; a missing one (a new district before the OIJ listed it on its
   * own, see splitNotes) is not a zero.
   */
  const countedYears = new Set([...counted.keys()].map((k) => k.slice(0, k.lastIndexOf("|"))));
  const fillsZero = new Set<string>();
  for (const [crime, ym] of dval) {
    if (!CRIMES[crime].rare) continue;
    for (const year of ym.keys()) if (!countedYears.has(`${crime}|${year}`)) fillsZero.add(`${crime}|${year}`);
  }

  // 4. Single district values (check 4 at the top of this file; it runs first
  // because the averages below leave these values out). Robbery and theft only:
  // a district's yearly level for them is steady, while a few cases more or
  // less swing the rare crimes a lot.
  const brokenOf = (flags: SourceFlag[]) =>
    new Set(flags.filter((f) => f.period === "Anual").map((f) => `${f.crimeType}|${f.year}`));
  const brokenTables = brokenOf(sourceFlags);
  /**
   * Check 4's rule on one crime's district values: every value more than
   * CELL_FACTOR times above or below the district's usual level (the median of
   * its other years, at least three), keyed "crime|year|districtId".
   */
  const oddValues = (crime: CrimeKey, ym: YearMap<Map<string, number>>, broken: Set<string>) => {
    const out = new Map<string, { y: number; v: number; usual: number }>();
    const years = [...ym.keys()].filter((y) => !broken.has(`${crime}|${y}`)).sort((a, b) => a - b);
    for (const x of districts) {
      const series = years.flatMap((y) => {
        const v = ym.get(y)!.get(x.id);
        return v === undefined ? [] : [[y, v] as const];
      });
      if (series.length < 4) continue;
      for (const [y, v] of series) {
        const usual = median(series.filter(([yy]) => yy !== y).map(([, o]) => o));
        if (!(usual > 0)) continue;
        const r = v / usual;
        if ((r > CELL_FACTOR && v - usual >= 10) || (r < 1 / CELL_FACTOR && usual >= 5))
          out.set(`${crime}|${y}|${x.id}`, { y, v, usual });
      }
    }
    return out;
  };
  const cellFlag = new Map<string, string>();
  /** For each value check 4 marked: the district's usual value (median of its other years). */
  const cellUsual = new Map<string, number>();
  /** How many values check 4 marked per "crime|year", too high and too low. */
  const cellCount = new Map<string, { high: number; low: number }>();
  for (const crime of CELL_CHECKED) {
    const ym = dval.get(crime);
    if (!ym) continue;
    for (const [key, { y, v, usual }] of oddValues(crime, ym, brokenTables)) {
      // A value counted from the case records can only be off by chance or
      // because of the records themselves. In a small district a handful of
      // cases moves the rate a lot, so it is marked only when that many cases
      // more or fewer would almost never happen by chance.
      const c = counted.get(key);
      if (c && !unlikelyCount(c.n, (usual * c.pop) / 10000)) continue;
      const r = v / usual;
      const what =
        r > 1
          ? `Este número es unas ${fmtTimes(r)} veces el de los otros años de este distrito (suele rondar ${fmtRate(usual)}).`
          : `Este número es ${fmtPct(1 - r)} más bajo que en los otros años de este distrito (suele rondar ${fmtRate(usual)}).`;
      cellUsual.set(key, usual);
      cellFlag.set(
        key,
        c
          ? `${what} Contamos estos casos uno por uno en los registros del OIJ, y una diferencia así no se explica por el azar: puede ser un cambio en cómo se anotó el lugar de los casos, o un año de verdad fuera de lo común. Por eso no lo usamos en promedios ni comparaciones.`
          : `${what} Puede ser un error de la tabla oficial o de nuestra lectura, o un año de verdad fuera de lo común; por eso no lo usamos en promedios ni comparaciones.`,
      );
      const t = cellCount.get(`${crime}|${y}`) ?? { high: 0, low: 0 };
      if (r > 1) t.high++;
      else t.low++;
      cellCount.set(`${crime}|${y}`, t);
    }
  }
  // Homicide and rape are too rare for that check: in a small district one case
  // moves the rate a lot. But a district's figures for a year come together in
  // one official table, so when its robbery or theft value there does not fit
  // (and the table as a whole is not to blame: fewer than CELL_TABLE_MIN such
  // values), its rare-crime values from the same file are set aside too. A rare
  // crime with no row counts as zero only because the district is in that table,
  // so that zero goes too. The robbery and theft values checked here are the
  // table's own (tableVal), also where the case records replaced them on the
  // site. Values counted from the case records are not a table row that could be
  // misread, so nothing is set aside because of them, and they are never set
  // aside themselves (they are not from the same file).
  /** Check 4's rule on the official tables' own robbery and theft values. */
  const rowMarks = new Map<string, { y: number; v: number; usual: number }>();
  const tableBroken = replaced ? brokenOf(replaced.sourceFlags) : brokenTables;
  for (const crime of CELL_CHECKED) {
    const ym = tableVal.get(crime);
    if (!ym) continue;
    for (const [key, mark] of oddValues(crime, ym, tableBroken)) {
      if (tableVal === dval && counted.has(key)) continue;
      rowMarks.set(key, mark);
    }
  }
  // Where the case records count the same district and year, they tell whether
  // such a value is real: when they show about the same number (as far as chance
  // and the table's own definition of the crime explain), the row was read right
  // and the jump happened, so nothing is set aside because of it.
  /** Each replaced official table's usual ratio to the case records ("crime|year"): its definition of the crime. */
  const tableRatio = new Map<string, number>();
  if (replaced) {
    for (const crime of CELL_CHECKED) {
      for (const [year, m] of tableVal.get(crime) ?? new Map<number, Map<string, number>>()) {
        const ratios: number[] = [];
        for (const [id, v] of m) {
          const w = dval.get(crime)?.get(year)?.get(id);
          if (v > 0 && w && counted.has(`${crime}|${year}|${id}`)) ratios.push(v / w);
        }
        if (ratios.length >= 20) tableRatio.set(`${crime}|${year}`, median(ratios));
      }
    }
  }
  /** The case records' value for the same district and year, when they bear out the official one. */
  const borneOut = (key: string, v: number): boolean => {
    const c = counted.get(key);
    const t = tableRatio.get(key.slice(0, key.lastIndexOf("|")));
    if (!c || t === undefined) return false;
    const n = Math.round((v * c.pop) / 10000); // the cases behind the table's value, near enough
    const expected = t * c.n;
    return (expected > 0 && n / expected >= 1 / 3 && n / expected <= 3) || !unlikelyCount(n, expected);
  };
  /**
   * How many of those marks each table ("crime|year") has. Borne out or not, they
   * all count: in a table with many, its own way of counting the crime is the
   * likelier cause (the 2020 and 2021 theft tables give about a third of what the
   * case records count, a share that varies by district), and then the case
   * records cannot single out misread rows.
   */
  const rowCount = new Map<string, number>();
  for (const key of rowMarks.keys()) {
    const table = key.slice(0, key.lastIndexOf("|"));
    rowCount.set(table, (rowCount.get(table) ?? 0) + 1);
  }
  const unexplained = [...rowMarks]
    .filter(([key, mark]) => rowCount.get(key.slice(0, key.lastIndexOf("|")))! < CELL_TABLE_MIN && !borneOut(key, mark.v))
    .map(([key]) => key);
  const why = replaced
    ? " ni con los registros de casos del OIJ, así que esa fila pudo leerse mal (los robos y hurtos que mostramos no salen de esa tabla, sino de esos registros)"
    : "";
  /** Values set aside this way: their key → the key of the mark behind them. */
  const asideFrom = new Map<string, string>();
  for (const key of unexplained) {
    const [crime, ys, id] = key.split("|") as [CrimeKey, string, string];
    const y = Number(ys);
    const src = tableSrc.get(key);
    for (const [rare, ym] of dval) {
      if (!CRIMES[rare].rare) continue;
      const rk = `${rare}|${y}|${id}`;
      if (cellFlag.has(rk) || !ym.has(y)) continue;
      const fromSameFile = ym.get(y)!.has(id) ? cellSource.get(rk) === src : !!src && !!seriesSources.get(`${rare}|${y}`)?.has(src);
      if (!fromSameFile) continue;
      asideFrom.set(rk, key);
      cellFlag.set(
        rk,
        `En la tabla oficial de ${y}, el dato de ${CRIMES[crime].plural} de este distrito no cuadra con sus otros años${why}. Si los datos del distrito en esa tabla tienen un error, este también puede tenerlo; por eso no lo usamos en promedios ni comparaciones.`,
      );
    }
  }
  // The rows of crimes.json behind those values, so the data explorer can mark them too.
  const oddRecords: string[] = [];
  for (const row of rows) {
    const id = groupToId.get(row.g);
    if (id && cellFlag.has(`${row.crime}|${row.year}|${id}`)) oddRecords.push(row.key);
  }
  /** The year's district values without the ones marked doubtful on their own. */
  const trustedCells = (crime: CrimeKey, year: number): Map<string, number> => {
    const m = new Map(dval.get(crime)?.get(year) ?? []);
    for (const id of [...m.keys()]) if (cellFlag.has(`${crime}|${year}|${id}`)) m.delete(id);
    return m;
  };

  // Province and country values: the average of their districts (see the top of
  // this file). The country needs every province, so a partial table never
  // passes for the whole country.
  const pval = new Map<CrimeKey, YearMap<Map<string, number>>>();
  const nat = new Map<CrimeKey, YearMap<number>>();
  const typ = new Map<CrimeKey, YearMap<number>>();
  const provinceOf = new Map(districts.map((x) => [x.id, x.province]));
  for (const [crime, ym] of dval) {
    const pm: YearMap<Map<string, number>> = new Map();
    const nm: YearMap<number> = new Map();
    const tm: YearMap<number> = new Map();
    for (const year of [...ym.keys()].sort((a, b) => a - b)) {
      const vals = trustedCells(crime, year);
      if (fillsZero.has(`${crime}|${year}`))
        for (const id of present.get(year) ?? []) if (!vals.has(id) && !cellFlag.has(`${crime}|${year}|${id}`)) vals.set(id, 0);
      const byProvince = new Map<string, number[]>();
      for (const [id, v] of vals) {
        const p = provinceOf.get(id)!;
        if (!byProvince.has(p)) byProvince.set(p, []);
        byProvince.get(p)!.push(v);
      }
      const out = new Map<string, number>();
      for (const p of PROVINCES) {
        const xs = byProvince.get(p.name);
        if (xs && xs.length >= MIN_PROVINCE_DISTRICTS) out.set(p.name, mean(xs));
      }
      if (out.size) pm.set(year, out);
      if (out.size === PROVINCES.length) {
        nm.set(year, mean([...vals.values()]));
        tm.set(year, median([...vals.values()]));
      }
    }
    pval.set(crime, pm);
    nat.set(crime, nm);
    typ.set(crime, tm);
  }

  const flags: QualityFlag[] = [];
  // Was this crime and year counted from the case records, or read from tables
  // the import checked row by row?
  const ending = (crime: CrimeKey, year: number) => {
    const src = seriesSources.get(`${crime}|${year}`);
    if (src && src.size > 0 && [...src].every((s) => countedSources.has(s)))
      return " Contamos estos casos uno por uno en los registros del OIJ, así que no es un error de lectura: el cambio viene de los registros mismos.";
    return src && src.size > 0 && [...src].every((s) => checkedSources.has(s))
      ? " Revisamos que la leímos tal como se publicó, así que el problema está en la tabla oficial."
      : " Puede ser un error en la tabla oficial o al leerla.";
  };

  // 0. Tables the import found broken in the official file. These come first,
  // with the exact reason, and are left out when other years are compared.
  const natFlag = new Map<string, string>();
  for (const f of sourceFlags) {
    if (f.period !== "Anual" || !isCrimeKey(f.crimeType)) continue;
    const key = `${f.crimeType}|${f.year}`;
    if (natFlag.has(key)) continue;
    natFlag.set(key, f.reason);
    flags.push({ crime: f.crimeType, year: f.year, level: "distritos", reason: f.reason });
  }

  // 1. National level check.
  for (const [crime, ym] of nat) {
    const m = median([...ym.values()]);
    for (const [year, v] of ym) {
      if (natFlag.has(`${crime}|${year}`)) continue;
      const r = m > 0 ? v / m : 1;
      if (r >= LEVEL_LOW && r <= LEVEL_HIGH) continue;
      const reason =
        r > LEVEL_HIGH
          ? `El promedio del país sale ${fmtTimes(r)} veces más alto que en los demás años.${ending(crime, year)}`
          : r < 0.01
            ? `El promedio del país sale casi en cero, muy por debajo de los demás años.${ending(crime, year)}`
            : `El promedio del país sale ${fmtPct(1 - r)} más bajo que en los demás años.${ending(crime, year)}`;
      natFlag.set(`${crime}|${year}`, reason);
      flags.push({ crime, year, level: "país", reason });
    }
  }

  // 2. District checks: level, then order.
  const distFlag = new Map<string, string>();
  const rankScores = new Map<string, number>();
  for (const crime of dval.keys()) {
    // Single values marked doubtful (check 4) take no part in these checks.
    const ym: YearMap<Map<string, number>> = new Map(
      [...dval.get(crime)!.keys()].map((y) => [y, trustedCells(crime, y)]),
    );
    const years = [...ym.keys()].sort((a, b) => a - b);
    const meds = new Map(years.map((y) => [y, median([...ym.get(y)!.values()])]));
    const M = median([...meds.values()]);
    const bad = new Set<number>();
    for (const y of years) {
      const key = `${crime}|${y}`;
      const national = natFlag.get(key);
      if (national) {
        distFlag.set(key, national);
        bad.add(y);
        continue;
      }
      const r = M > 0 ? meds.get(y)! / M : 1;
      const cells = cellCount.get(key);
      let reason: string;
      if (r > LEVEL_HIGH) reason = `Los valores por distrito salen ${fmtTimes(r)} veces más altos que en los demás años.`;
      else if (r < LEVEL_LOW) reason = `Los valores por distrito salen ${fmtPct(1 - r)} más bajos que en los demás años.${pandemicNote(y)}`;
      else if (cells && cells.high + cells.low >= CELL_TABLE_MIN) {
        // Many single values far off in the same year (check 4): the table as a
        // whole is in doubt, not only those values.
        const n = cells.high + cells.low;
        const what = !cells.high ? "menor" : !cells.low ? "mayor" : "mayor o menor";
        reason =
          `En ${n} distritos el número de este año es más de ${CELL_FACTOR} veces ${what} que en sus otros años, algo que en los demás años casi no pasa.` +
          (!cells.high && pandemicNote(y) ? pandemicNote(y) : ending(crime, y));
      } else continue;
      distFlag.set(key, reason);
      flags.push({ crime, year: y, level: "distritos", reason });
      bad.add(y);
      // The country average is made from these same rows, so it is off too.
      natFlag.set(key, reason);
    }
    for (const y of years) {
      if (bad.has(y)) continue;
      const refYears = years.filter((yy) => yy !== y && !bad.has(yy));
      const pairs: [number, number][] = [];
      for (const [id, v] of ym.get(y)!) {
        const others: number[] = [];
        for (const yy of refYears) {
          const o = ym.get(yy)!.get(id);
          if (o !== undefined) others.push(o);
        }
        if (others.length >= 2) pairs.push([v, median(others)]);
      }
      if (pairs.length < 30) continue;
      const rho = spearman(pairs);
      rankScores.set(`${crime}|${y}`, rho);
      if (rho >= RANK_MIN) continue;
      const reason = `El orden de los distritos no se parece al de los otros años, como si las filas se hubieran mezclado.${ending(crime, y)}`;
      distFlag.set(`${crime}|${y}`, reason);
      flags.push({ crime, year: y, level: "distritos", reason });
      // A scrambled table makes the country average made from it doubtful too
      // (and the province averages, below).
      if (!natFlag.has(`${crime}|${y}`)) natFlag.set(`${crime}|${y}`, reason);
    }
  }

  // 3. Province level check. A province average is made from its districts, so
  // a doubtful country value or district table makes it doubtful too.
  const provFlag = new Map<string, string>();
  for (const [crime, ym] of pval) {
    for (const p of PROVINCES) {
      const series: [number, number][] = [];
      for (const [y, m] of ym) {
        const v = m.get(p.name);
        if (v !== undefined) series.push([y, v]);
      }
      const med = median(series.map((s) => s[1]));
      for (const [y, v] of series) {
        const key = `${crime}|${y}`;
        const inherited = natFlag.get(key) ?? distFlag.get(key);
        if (inherited) {
          provFlag.set(`${key}|${p.name}`, inherited);
          continue;
        }
        const r = med > 0 ? v / med : 1;
        if (r >= LEVEL_LOW && r <= LEVEL_HIGH) continue;
        const reason =
          r > LEVEL_HIGH
            ? `El valor de ${p.name} sale ${fmtTimes(r)} veces más alto que en sus otros años.`
            : `El valor de ${p.name} sale ${fmtPct(1 - r)} más bajo que en sus otros años.${pandemicNote(y)}`;
        provFlag.set(`${key}|${p.name}`, reason);
        flags.push({ crime, year: y, level: "provincia", place: p.name, reason });
      }
    }
  }

  // 2, by province: each province's districts against the rest of the country.
  // A province's part of an official table can be off on its own (a misread
  // page, or one published wrong) while the rest is fine. The checks above see
  // the country's districts as a whole and each province's average, which a
  // few districts can move by themselves. Here each district's value is
  // compared with its usual level (the median of its other years, in tables
  // not doubtful as a whole), and a province's typical district with the rest
  // of the country's. When it moved more than LEVEL_HIGH times as much, or less
  // than LEVEL_LOW times, the province's values of that year are doubtful:
  // shown marked and never compared. They stay in the province's and the
  // country's averages, which are marked doubtful instead (without them the
  // province would have no average). Rare crimes are left out: in a small
  // district one case moves the rate a lot.
  const blockFlag = new Map<string, string>();
  const blocks: ProvinceBlock[] = [];
  for (const [crime, ym] of dval) {
    if (CRIMES[crime].rare) continue;
    const years = [...ym.keys()].filter((y) => !distFlag.has(`${crime}|${y}`));
    for (const y of years) {
      const ratios = new Map<string, number[]>();
      for (const [id, v] of ym.get(y)!) {
        if (cellFlag.has(`${crime}|${y}|${id}`)) continue;
        const others: number[] = [];
        for (const yy of years) {
          const o = ym.get(yy)!.get(id);
          if (yy !== y && o !== undefined && !cellFlag.has(`${crime}|${yy}|${id}`)) others.push(o);
        }
        if (others.length < 3) continue;
        const usual = median(others);
        if (!(usual > 0)) continue;
        const p = provinceOf.get(id)!;
        if (!ratios.has(p)) ratios.set(p, []);
        ratios.get(p)!.push(v / usual);
      }
      const found: ProvinceBlock[] = [];
      for (const [province, rs] of ratios) {
        const rest = [...ratios].filter(([q]) => q !== province).flatMap(([, xs]) => xs);
        if (rs.length < BLOCK_MIN_DISTRICTS || rest.length < BLOCK_MIN_DISTRICTS) continue;
        const own = median(rs);
        const elsewhere = median(rest);
        if (!(elsewhere > 0)) continue;
        if (own / elsewhere >= LEVEL_LOW && own / elsewhere <= LEVEL_HIGH) continue;
        found.push({ crime, year: y, province, own, rest: elsewhere, districts: rs.length });
      }
      for (const b of found) {
        const what = `el distrito típico de ${b.province} sale ${moveWords(b.own)} que en sus otros años, y en el resto del país, ${moveWords(b.rest)}.`;
        const reason = `${what.charAt(0).toUpperCase()}${what.slice(1)} Es raro que una sola provincia se aparte tanto del resto.${ending(crime, y)}`;
        for (const id of ym.get(y)!.keys()) {
          const key = `${crime}|${y}|${id}`;
          if (provinceOf.get(id) === b.province && !cellFlag.has(key))
            blockFlag.set(key, `${reason} Por eso no usamos los datos de ${b.province} de ${y} para comparar.`);
        }
        provFlag.set(`${crime}|${y}|${b.province}`, reason);
        const flag = flags.find((f) => f.crime === crime && f.year === y && f.level === "provincia" && f.place === b.province);
        if (flag) flag.reason = reason;
        else flags.push({ crime, year: y, level: "provincia", place: b.province, reason });
        blocks.push(b);
      }
      // Set after the province check, so the other provinces do not inherit it.
      if (found.length === 1) {
        const b = found[0];
        natFlag.set(
          `${crime}|${y}`,
          `Este promedio incluye los datos de ${b.province}, que no cuadran: el distrito típico de ${b.province} sale ${moveWords(b.own)} que en sus otros años, y en el resto del país, ${moveWords(b.rest)}.${ending(crime, y)}`,
        );
      } else if (found.length > 1) {
        natFlag.set(
          `${crime}|${y}`,
          `Este promedio incluye los datos de ${joinList(found.map((b) => b.province))}, que no cuadran con los del resto del país.${ending(crime, y)}`,
        );
      }
    }
  }
  // The rows of crimes.json behind them, so the data explorer marks them too.
  for (const row of rows) {
    const id = groupToId.get(row.g);
    if (id && blockFlag.has(`${row.crime}|${row.year}|${id}`)) oddRecords.push(row.key);
  }

  // Comparison windows for district verdicts.
  const windows = new Map<CrimeKey, Window | null>();
  for (const crime of ALL_CRIMES) {
    const ym = dval.get(crime);
    const ny = nat.get(crime);
    if (!ym || !ny) {
      windows.set(crime, null);
      continue;
    }
    const trusted = [...ym.keys()]
      .filter((y) => !distFlag.has(`${crime}|${y}`) && ny.has(y))
      .sort((a, b) => b - a);
    const wYears = trusted.slice(0, CRIMES[crime].rare ? RARE_WINDOW : 1).sort((a, b) => a - b);
    if (!wYears.length) {
      windows.set(crime, null);
      continue;
    }
    const means = new Map<string, number>();
    const used = new Map<string, number[]>();
    for (const d of districts) {
      const vals: number[] = [];
      const ys: number[] = [];
      for (const y of wYears) {
        if (cellFlag.has(`${crime}|${y}|${d.id}`) || blockFlag.has(`${crime}|${y}|${d.id}`)) continue;
        const v = ym.get(y)!.get(d.id);
        if (v !== undefined) vals.push(v);
        else if (fillsZero.has(`${crime}|${y}`) && present.get(y)?.has(d.id)) vals.push(0);
        else continue;
        ys.push(y);
      }
      if (vals.length && vals.length >= Math.min(2, wYears.length)) {
        means.set(d.id, mean(vals));
        used.set(d.id, ys);
      }
    }
    const sorted = [...means.values()].sort((a, b) => a - b);
    const typical = median(sorted);
    // A typical district with no cases at all gives nothing to compare against.
    windows.set(crime, typical > 0 ? { years: wYears, typical, means, used, sorted } : null);
  }

  flags.sort((a, b) => b.year - a.year || ALL_CRIMES.indexOf(a.crime) - ALL_CRIMES.indexOf(b.crime));

  for (const [crime, ym] of dval) for (const [y, m] of ym) if (distFlag.has(`${crime}|${y}`)) usage.doubtful += m.size;
  for (const key of cellFlag.keys()) {
    const [crime, y, id] = key.split("|");
    // A zero that stands for a missing row is not a row of crimes.json.
    if (!distFlag.has(`${crime}|${y}`) && dval.get(crime as CrimeKey)?.get(Number(y))?.has(id)) {
      usage.doubtful++;
      usage.doubtfulSingle++;
    }
  }
  for (const key of blockFlag.keys()) {
    const [crime, y, id] = key.split("|");
    if (dval.get(crime as CrimeKey)?.get(Number(y))?.has(id)) {
      usage.doubtful++;
      usage.doubtfulBlock++;
    }
  }

  return {
    pval,
    nat,
    typ,
    natFlag,
    provFlag,
    dval,
    distFlag,
    cellFlag,
    blockFlag,
    blocks,
    cellUsual,
    asideFrom,
    rowMarks,
    replacedTables: !!replaced,
    oddRecords,
    present,
    fillsZero,
    districts,
    districtById: new Map(districts.map((d) => [d.id, d])),
    cantons,
    cantonBySlug: new Map(cantons.map((c) => [c.slug, c])),
    windows,
    flags,
    rankScores,
    usage,
    spellings,
    generatedAt,
  };
}

let _db: Db | null = null;
function db(): Db {
  if (!_db) _db = build();
  return _db;
}

// ── Queries ───────────────────────────────────────────────────────────────────

function nationalPoint(d: Db, crime: CrimeKey, year: number) {
  const national = d.nat.get(crime)?.get(year) ?? null;
  return { national, nationalDoubtful: d.natFlag.has(`${crime}|${year}`) };
}

/** Latest year whose national value passed the checks. */
export function latestTrustedYear(crime: CrimeKey): number | null {
  const d = db();
  const years = [...(d.nat.get(crime)?.keys() ?? [])].filter((y) => !d.natFlag.has(`${crime}|${y}`));
  return years.length ? Math.max(...years) : null;
}

export interface Trend {
  crime: CrimeKey;
  series: SeriesPoint[];
  latest: { year: number; value: number; prevYear: number | null; prevValue: number | null; change: number | null } | null;
  first: { year: number; value: number } | null;
  doubtfulYears: number[];
}

function trendFrom(crime: CrimeKey, series: SeriesPoint[]): Trend {
  const trusted = series.filter((p) => !p.doubtful && p.value !== null) as (SeriesPoint & { value: number })[];
  const last = trusted[trusted.length - 1];
  const prev = trusted[trusted.length - 2];
  return {
    crime,
    series,
    latest: last
      ? {
          year: last.year,
          value: last.value,
          prevYear: prev?.year ?? null,
          prevValue: prev?.value ?? null,
          change: prev && prev.value > 0 ? (last.value - prev.value) / prev.value : null,
        }
      : null,
    first: trusted.length ? { year: trusted[0].year, value: trusted[0].value } : null,
    doubtfulYears: series.filter((p) => p.doubtful).map((p) => p.year),
  };
}

export function getNationalTrends(crimes: CrimeKey[] = OIJ_CRIMES): Trend[] {
  const d = db();
  return crimes.map((crime) => {
    const ym = d.nat.get(crime) ?? new Map<number, number>();
    const series: SeriesPoint[] = [...ym.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([year, value]) => {
        const reason = d.natFlag.get(`${crime}|${year}`);
        return { year, value, doubtful: !!reason, reason, national: value, nationalDoubtful: !!reason };
      });
    return trendFrom(crime, series);
  });
}

export interface ProvinceCrime extends Trend {
  vsNational: { year: number; value: number; national: number; verdict: Verdict } | null;
}

export interface ProvinceProfile {
  ref: ProvinceRef;
  crimes: ProvinceCrime[];
  msp: ProvinceCrime[];
  cantons: CantonRef[];
  lead: string;
}

function provinceCrime(d: Db, p: ProvinceRef, crime: CrimeKey): ProvinceCrime {
  const ym = d.pval.get(crime) ?? new Map<number, Map<string, number>>();
  const series: SeriesPoint[] = [...ym.entries()]
    .sort((a, b) => a[0] - b[0])
    .filter(([, m]) => m.has(p.name))
    .map(([year, m]) => {
      const reason = d.provFlag.get(`${crime}|${year}|${p.name}`);
      return { year, value: m.get(p.name)!, doubtful: !!reason, reason, ...nationalPoint(d, crime, year) };
    });
  const t = trendFrom(crime, series);
  let vsNational: ProvinceCrime["vsNational"] = null;
  if (t.latest) {
    const pt = series.find((s) => s.year === t.latest!.year)!;
    if (pt.national !== null && !pt.nationalDoubtful) {
      vsNational = {
        year: pt.year,
        value: t.latest.value,
        national: pt.national,
        verdict: verdictFor(t.latest.value, pt.national),
      };
    }
  }
  return { ...t, vsNational };
}

function sentenceFromTones(
  name: string,
  items: { crime: CrimeKey; verdict: Verdict }[],
  against: "country" | "typical",
): string {
  if (!items.length) return `Todavía no hay datos confiables para ${name}.`;
  const above = items.filter((i) => i.verdict.tone === "above").map((i) => CRIMES[i.crime].plural);
  const below = items.filter((i) => i.verdict.tone === "below").map((i) => CRIMES[i.crime].plural);
  const near = items.filter((i) => i.verdict.tone === "near").map((i) => CRIMES[i.crime].plural);
  const parts: string[] = [];
  if (above.length) parts.push(`más ${joinList(above)}`);
  if (below.length) parts.push(`menos ${joinList(below)}`);
  if (near.length) parts.push(`una cifra parecida en ${joinList(near)}`);
  const body = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")}, y ${parts[parts.length - 1]}`;
  const intro = against === "typical" ? "Comparado con un distrito típico del país" : "Comparado con el promedio del país";
  return `${intro}, ${name} tiene ${body}.`;
}

export function getProvinceProfile(slug: string): ProvinceProfile | null {
  const d = db();
  const ref = PROVINCES.find((p) => p.slug === slug);
  if (!ref) return null;
  const crimes = OIJ_CRIMES.map((c) => provinceCrime(d, ref, c));
  const msp = ALL_CRIMES.filter((c) => CRIMES[c].source === "MSP").map((c) => provinceCrime(d, ref, c));
  const lead = sentenceFromTones(
    ref.name,
    crimes.filter((c) => c.vsNational).map((c) => ({ crime: c.crime, verdict: c.vsNational!.verdict })),
    "country",
  );
  return { ref, crimes, msp, cantons: d.cantons.filter((c) => c.provinceSlug === slug), lead };
}

export interface ProvinceRow {
  ref: ProvinceRef;
  value: number;
  doubtful: boolean;
  verdict: Verdict | null;
}

/** All provinces for one crime and year, ordered from highest to lowest. */
export function getProvinceRanking(crime: CrimeKey, year: number): { national: number | null; nationalDoubtful: boolean; rows: ProvinceRow[] } {
  const d = db();
  const m = d.pval.get(crime)?.get(year);
  const { national, nationalDoubtful } = nationalPoint(d, crime, year);
  const rows: ProvinceRow[] = PROVINCES.filter((p) => m?.has(p.name))
    .map((ref) => {
      const value = m!.get(ref.name)!;
      const doubtful = d.provFlag.has(`${crime}|${year}|${ref.name}`);
      return {
        ref,
        value,
        doubtful,
        verdict: national !== null && !nationalDoubtful && !doubtful ? verdictFor(value, national) : null,
      };
    })
    .sort((a, b) => b.value - a.value);
  return { national, nationalDoubtful, rows };
}

export interface MapData {
  crimes: CrimeKey[];
  years: Record<string, number[]>;
  defaultYear: Record<string, number>;
  cells: Record<string, { national: number | null; nationalDoubtful: boolean; provinces: Record<string, { value: number; doubtful: boolean }> }>;
}

export function getMapData(crimes: CrimeKey[] = OIJ_CRIMES): MapData {
  const d = db();
  const out: MapData = { crimes, years: {}, defaultYear: {}, cells: {} };
  for (const crime of crimes) {
    const ym = d.pval.get(crime) ?? new Map<number, Map<string, number>>();
    const years = [...ym.keys()].sort((a, b) => a - b);
    out.years[crime] = years;
    out.defaultYear[crime] = latestTrustedYear(crime) ?? years[years.length - 1];
    for (const y of years) {
      const provinces: Record<string, { value: number; doubtful: boolean }> = {};
      for (const [name, value] of ym.get(y)!) {
        provinces[name] = { value, doubtful: d.provFlag.has(`${crime}|${y}|${name}`) };
      }
      out.cells[`${crime}|${y}`] = { ...nationalPoint(d, crime, y), provinces };
    }
  }
  return out;
}

// ── Zone map: provincia → cantón → distrito ───────────────────────────────────

export interface ZoneMapData {
  crimes: CrimeKey[];
  /** Years with district figures, per crime. Every value list below follows this order. */
  years: Record<string, number[]>;
  defaultYear: Record<string, number>;
  /** Country average (of all districts), per crime and year. */
  national: Record<string, (number | null)[]>;
  /** Why a crime's district table for a year is doubtful, or null. Applies to every place. */
  doubt: Record<string, (string | null)[]>;
  /**
   * Why the country average alone is doubtful while its district table is not
   * (a province's values in it do not fit with the rest), or null.
   */
  nationalDoubt: Record<string, (string | null)[]>;
  /** By official province code. */
  provinces: Record<string, { name: string; href: string; values: Record<string, (number | null)[]>; doubt: Record<string, (string | null)[]> }>;
  /**
   * By official canton code. Each value is [average of its districts with
   * trusted figures, how many districts that is]; values marked doubtful on
   * their own are left out.
   */
  cantons: Record<string, { name: string; href: string | null; districts: number; note?: string; values: Record<string, ([number, number] | null)[]> }>;
  /**
   * By official district code; only districts that have figures. `doubt` holds
   * the values doubtful on their own (crime → year → reason); a doubtful table
   * is in the top-level `doubt` instead.
   */
  districts: Record<
    string,
    { name: string; href: string; note?: string; values: Record<string, (number | null)[]>; doubt?: Record<string, Record<number, string>> }
  >;
}

const round2 = (v: number) => Math.round(v * 100) / 100;

/** Figures for the zone map, keyed by the official codes the map shapes carry. */
export function getZoneMapData(crimes: CrimeKey[] = OIJ_CRIMES): ZoneMapData {
  const d = db();
  const out: ZoneMapData = { crimes, years: {}, defaultYear: {}, national: {}, doubt: {}, nationalDoubt: {}, provinces: {}, cantons: {}, districts: {} };

  const provinceByCode = new Map<number, ProvinceRef>();
  for (const o of OFFICIAL) {
    const p = PROVINCES.find((x) => nameKey(x.name) === nameKey(o.province));
    if (p) provinceByCode.set(o.pcode, p);
  }
  for (const [pcode, p] of provinceByCode) out.provinces[pcode] = { name: p.name, href: `/provincias/${p.slug}`, values: {}, doubt: {} };
  const cantonByCode = new Map(d.cantons.filter((c) => c.code !== null).map((c) => [c.code!, c]));
  const cantonOfDistrict = new Map(OFFICIAL.map((o) => [o.code, o.ccode]));
  const districtsOf = new Map<number, DistrictRef[]>();
  for (const x of d.districts) {
    if (x.code === null) continue;
    const ccode = cantonOfDistrict.get(x.code)!;
    districtsOf.set(ccode, [...(districtsOf.get(ccode) ?? []), x]);
    out.districts[x.code] = { name: x.name, href: `/mi-zona/${x.id}`, ...(x.note ? { note: x.note } : {}), values: {} };
  }
  for (const [ccode, oc] of officialCantons) {
    const ref = cantonByCode.get(ccode);
    const note = (districtsOf.get(ccode) ?? []).find((x) => x.note)?.note;
    out.cantons[ccode] = {
      name: ref?.name ?? oc.name,
      href: ref ? `/mi-zona/${ref.slug}` : null,
      districts: oc.districts,
      ...(note ? { note } : {}),
      values: {},
    };
  }

  for (const crime of crimes) {
    const ym = d.dval.get(crime) ?? new Map<number, Map<string, number>>();
    const years = [...ym.keys()].sort((a, b) => a - b);
    out.years[crime] = years;
    out.defaultYear[crime] = latestTrustedYear(crime) ?? years[years.length - 1];
    out.national[crime] = years.map((y) => {
      const v = nationalPoint(d, crime, y).national;
      return v === null ? null : round2(v);
    });
    out.doubt[crime] = years.map((y) => d.distFlag.get(`${crime}|${y}`) ?? null);
    out.nationalDoubt[crime] = years.map((y) => (d.distFlag.has(`${crime}|${y}`) ? null : (d.natFlag.get(`${crime}|${y}`) ?? null)));
    for (const [pcode, p] of provinceByCode) {
      out.provinces[pcode].values[crime] = years.map((y) => {
        const v = d.pval.get(crime)?.get(y)?.get(p.name);
        return v === undefined ? null : round2(v);
      });
      out.provinces[pcode].doubt[crime] = years.map((y) => d.provFlag.get(`${crime}|${y}|${p.name}`) ?? null);
    }
    // A district with no row for a rare crime had no cases that year if it is in
    // that year's robbery tables (same rule as the district pages).
    const valueOf = (id: string, y: number): number | null => {
      const raw = ym.get(y)?.get(id);
      if (raw !== undefined) return raw;
      return d.fillsZero.has(`${crime}|${y}`) && d.present.get(y)?.has(id) ? 0 : null;
    };
    for (const x of d.districts) {
      if (x.code === null) continue;
      const entry = out.districts[x.code];
      entry.values[crime] = years.map((y) => {
        const v = valueOf(x.id, y);
        return v === null ? null : round2(v);
      });
      for (const y of years) {
        const reason = d.cellFlag.get(`${crime}|${y}|${x.id}`) ?? d.blockFlag.get(`${crime}|${y}|${x.id}`);
        if (!reason) continue;
        entry.doubt ??= {};
        (entry.doubt[crime] ??= {})[y] = reason;
      }
    }
    for (const ccode of officialCantons.keys()) {
      const members = districtsOf.get(ccode) ?? [];
      out.cantons[ccode].values[crime] = years.map((y) => {
        const vs = members
          .filter((x) => !d.cellFlag.has(`${crime}|${y}|${x.id}`) && !d.blockFlag.has(`${crime}|${y}|${x.id}`))
          .map((x) => valueOf(x.id, y))
          .filter((v): v is number => v !== null);
        return vs.length ? [round2(mean(vs)), vs.length] : null;
      });
    }
  }
  return out;
}

// ── Cantons and districts ─────────────────────────────────────────────────────

function comparisonFor(d: Db, crime: CrimeKey, id: string): Comparison | null {
  const w = d.windows.get(crime);
  const value = w?.means.get(id);
  if (!w || value === undefined) return null;
  return {
    crime,
    years: w.years,
    used: w.used.get(id) ?? w.years,
    value,
    typical: w.typical,
    verdict: verdictFor(value, w.typical, "typical"),
    share: w.sorted.length ? countBelow(w.sorted, value) / w.sorted.length : null,
    of: w.sorted.length,
  };
}

export function getCantonsByProvince(): { province: ProvinceRef; cantons: CantonRef[] }[] {
  const d = db();
  return PROVINCES.map((province) => ({
    province,
    cantons: d.cantons.filter((c) => c.province === province.name),
  }));
}

export function getAllCantons(): CantonRef[] {
  return db().cantons;
}

export function getAllDistricts(): DistrictRef[] {
  return db().districts;
}

export interface CantonProfile {
  ref: CantonRef;
  rows: { district: DistrictRef; cells: Partial<Record<CrimeKey, Comparison>> }[];
  summary: { crime: CrimeKey; years: number[]; above: number; near: number; below: number; total: number }[];
  neighbors: CantonRef[];
}

export function getCantonProfile(slug: string): CantonProfile | null {
  const d = db();
  const ref = d.cantonBySlug.get(slug);
  if (!ref) return null;
  const rows = ref.districts.map((district) => {
    const cells: Partial<Record<CrimeKey, Comparison>> = {};
    for (const crime of OIJ_CRIMES) {
      const c = comparisonFor(d, crime, district.id);
      if (c) cells[crime] = c;
    }
    return { district, cells };
  });
  const summary = OIJ_CRIMES.map((crime) => {
    const cs = rows.map((r) => r.cells[crime]).filter((c): c is Comparison => !!c);
    return {
      crime,
      years: d.windows.get(crime)?.years ?? [],
      above: cs.filter((c) => c.verdict.tone === "above").length,
      near: cs.filter((c) => c.verdict.tone === "near").length,
      below: cs.filter((c) => c.verdict.tone === "below").length,
      total: cs.length,
    };
  });
  return {
    ref,
    rows,
    summary,
    neighbors: d.cantons.filter((c) => c.province === ref.province && c.slug !== ref.slug),
  };
}

export interface DistrictCrime {
  crime: CrimeKey;
  series: SeriesPoint[];
  comparison: Comparison | null;
  /** Years whose value for this district is doubtful on its own (check 4), not because of its table. */
  oddYears: number[];
  /**
   * Rare crimes: years set aside because, in the same official table, this
   * district's robbery or theft value does not fit (`because` says which).
   */
  aside: { year: number; because: CrimeKey }[];
  /** Years whose value is doubtful because its province's values that year do not fit with the rest of the country. */
  blockYears: number[];
  /** The year(s) districts are compared on for this crime. */
  windowYears: number[];
}

export interface DistrictProfile {
  ref: DistrictRef;
  lead: string;
  crimes: DistrictCrime[];
  msp: DistrictCrime[];
  siblings: DistrictRef[];
}

function districtCrime(d: Db, crime: CrimeKey, id: string): DistrictCrime {
  const ym = d.dval.get(crime) ?? new Map<number, Map<string, number>>();
  const series: SeriesPoint[] = [...ym.keys()]
    .sort((a, b) => a - b)
    .map((year) => {
      const raw = ym.get(year)!.get(id);
      const value = raw !== undefined ? raw : d.fillsZero.has(`${crime}|${year}`) && d.present.get(year)?.has(id) ? 0 : null;
      const tableReason = d.distFlag.get(`${crime}|${year}`);
      const reason = tableReason ?? d.cellFlag.get(`${crime}|${year}|${id}`) ?? d.blockFlag.get(`${crime}|${year}|${id}`);
      return {
        year,
        value,
        doubtful: !!reason,
        reason,
        ...nationalPoint(d, crime, year),
        typical: d.typ.get(crime)?.get(year) ?? null,
        typicalDoubtful: !!tableReason,
      };
    })
    .filter((p) => p.value !== null);
  const own = series.filter((p) => !d.distFlag.has(`${crime}|${p.year}`) && d.cellFlag.has(`${crime}|${p.year}|${id}`));
  const oddYears = own.filter((p) => !d.asideFrom.has(`${crime}|${p.year}|${id}`)).map((p) => p.year);
  const aside = own.flatMap((p) => {
    const from = d.asideFrom.get(`${crime}|${p.year}|${id}`);
    return from ? [{ year: p.year, because: from.split("|")[0] as CrimeKey }] : [];
  });
  const blockYears = series
    .filter((p) => !d.distFlag.has(`${crime}|${p.year}`) && d.blockFlag.has(`${crime}|${p.year}|${id}`))
    .map((p) => p.year);
  return {
    crime,
    series,
    comparison: comparisonFor(d, crime, id),
    oddYears,
    aside,
    blockYears,
    windowYears: d.windows.get(crime)?.years ?? [],
  };
}

export function getDistrictProfile(cantonSlug: string, districtSlug: string): DistrictProfile | null {
  const d = db();
  const ref = d.districtById.get(`${cantonSlug}/${districtSlug}`);
  if (!ref) return null;
  const crimes = OIJ_CRIMES.map((c) => districtCrime(d, c, ref.id));
  const msp = ALL_CRIMES.filter((c) => CRIMES[c].source === "MSP").map((c) => districtCrime(d, c, ref.id));
  const lead = sentenceFromTones(
    ref.name,
    crimes.filter((c) => c.comparison).map((c) => ({ crime: c.crime, verdict: c.comparison!.verdict })),
    "typical",
  );
  const canton = d.cantonBySlug.get(cantonSlug)!;
  return { ref, lead, crimes, msp, siblings: canton.districts.filter((x) => x.id !== ref.id) };
}

/** The year(s) each crime's district comparison uses, e.g. robo → [2022]. */
export function getComparisonYears(): Record<string, number[]> {
  const d = db();
  const out: Record<string, number[]> = {};
  for (const crime of ALL_CRIMES) out[crime] = d.windows.get(crime)?.years ?? [];
  return out;
}

// ── Search, coverage, quality ─────────────────────────────────────────────────

export interface SearchItem {
  label: string;
  sub: string;
  href: string;
  kind: "provincia" | "cantón" | "distrito";
  key: string;
}

export function getSearchIndex(): SearchItem[] {
  const d = db();
  const items: SearchItem[] = [];
  for (const p of PROVINCES) {
    items.push({ label: p.name, sub: "Provincia", href: `/provincias/${p.slug}`, kind: "provincia", key: searchKey(p.name) });
  }
  for (const c of d.cantons) {
    items.push({ label: c.name, sub: `Cantón · ${c.province}`, href: `/mi-zona/${c.slug}`, kind: "cantón", key: searchKey(c.name) });
  }
  for (const x of d.districts) {
    items.push({
      label: x.name,
      sub: `Distrito · ${x.canton}, ${x.province}`,
      href: `/mi-zona/${x.cantonSlug}/${x.slug}`,
      kind: "distrito",
      key: searchKey(x.name),
    });
  }
  return items;
}

export function getCoverage() {
  const d = db();
  const years = new Set<number>();
  for (const ym of d.nat.values()) for (const y of ym.keys()) years.add(y);
  const sorted = [...years].sort((a, b) => a - b);
  return {
    firstYear: sorted[0] ?? null,
    lastYear: sorted[sorted.length - 1] ?? null,
    years: sorted,
    cantons: d.cantons.length,
    districts: d.districts.length,
    generatedAt: d.generatedAt,
  };
}

/**
 * The years between the site's first and last year for which a crime has no
 * district figures, grouped: crimes missing the same years come together.
 */
export function getMissingYears(): { crimes: CrimeKey[]; years: number[] }[] {
  const d = db();
  const { firstYear, lastYear } = getCoverage();
  if (firstYear === null || lastYear === null) return [];
  const groups = new Map<string, { crimes: CrimeKey[]; years: number[] }>();
  for (const crime of ALL_CRIMES) {
    const have = d.dval.get(crime);
    const years: number[] = [];
    for (let y = firstYear; y <= lastYear; y++) if (!have?.get(y)?.size) years.push(y);
    if (!years.length) continue;
    const k = years.join(",");
    if (!groups.has(k)) groups.set(k, { crimes: [], years });
    groups.get(k)!.crimes.push(crime);
  }
  return [...groups.values()];
}

export function getQualityFlags(): QualityFlag[] {
  return db().flags;
}

/** Provinces whose districts moved apart from the rest of the country (check 2 by province). */
export function getProvinceBlocks(): ProvinceBlock[] {
  return db().blocks;
}

/**
 * recordKey() of the crimes.json rows whose value is doubtful on its own (check
 * 4, and the rare values set aside with it) or with its province's (check 2 by
 * province).
 */
export function getOddRecordKeys(): string[] {
  return db().oddRecords;
}

/** True when this crime/year is doubtful at the given level. */
export function isDoubtful(crime: CrimeKey, year: number, level: "país" | "distritos"): boolean {
  const d = db();
  return level === "país" ? d.natFlag.has(`${crime}|${year}`) : d.distFlag.has(`${crime}|${year}`);
}

export function getRankScores(): { crime: CrimeKey; year: number; rho: number }[] {
  return [...db().rankScores.entries()].map(([k, rho]) => {
    const [crime, year] = k.split("|");
    return { crime: crime as CrimeKey, year: Number(year), rho };
  });
}

export interface SingleValueCheck {
  crimes: CrimeKey[];
  factor: number;
  /** From this many marked values in one year, the whole table is doubtful. */
  tableMin: number;
  /** Values marked on their own (in tables not doubtful as a whole). */
  marked: number;
  /** Tables marked as a whole because of them. */
  tables: { crime: CrimeKey; year: number; n: number; lower: boolean }[];
  /** The marked value that would move its province's average the most. */
  example: {
    crime: CrimeKey;
    year: number;
    district: string;
    canton: string;
    province: string;
    value: number;
    usual: number;
    /** The province's average without it (as published here) and with it. */
    without: number;
    withIt: number;
  } | null;
  /** Rare-crime values set aside because a robbery or theft value of the same district and file was marked. */
  aside: {
    crimes: CrimeKey[];
    n: number;
    /**
     * The robbery and theft values behind them are the official tables' own,
     * which the case records replaced on the site and were compared with.
     */
    withRecords: boolean;
    /** The largest of them. */
    example: {
      crime: CrimeKey;
      year: number;
      district: string;
      canton: string;
      value: number;
      /** The highest value of the same crime in the district's other usable years (null: none). */
      otherMax: number | null;
      /** The marked robbery or theft value behind it, as a multiple of its usual level. */
      because: CrimeKey;
      times: number;
      /** That value, its usual level, and the case records' value for the same district and year (null: none). */
      official: number;
      usual: number;
      records: number | null;
    } | null;
  };
}

/** Check 4 in numbers, for the methodology page. */
export function getSingleValueCheck(): SingleValueCheck {
  const d = db();
  const perTable = new Map<string, { n: number; lower: number }>();
  let example: SingleValueCheck["example"] = null;
  for (const key of d.cellUsual.keys()) {
    const [crime, ys, id] = key.split("|") as [CrimeKey, string, string];
    const year = Number(ys);
    const value = d.dval.get(crime)!.get(year)!.get(id)!;
    const usual = d.cellUsual.get(key)!;
    const t = perTable.get(`${crime}|${year}`) ?? { n: 0, lower: 0 };
    t.n++;
    if (value < usual) t.lower++;
    perTable.set(`${crime}|${year}`, t);
    // The example comes from a trusted table, where the average is not marked anyway.
    if (d.distFlag.has(`${crime}|${year}`)) continue;
    const x = d.districtById.get(id)!;
    const without = d.pval.get(crime)?.get(year)?.get(x.province);
    if (without === undefined) continue;
    const n = [...d.dval.get(crime)!.get(year)!.keys()].filter(
      (o) => d.districtById.get(o)!.province === x.province && !d.cellFlag.has(`${crime}|${year}|${o}`),
    ).length;
    const withIt = (without * n + value) / (n + 1);
    if (!example || Math.abs(withIt - without) / without > Math.abs(example.withIt - example.without) / example.without) {
      example = { crime, year, district: x.name, canton: x.canton, province: x.province, value, usual, without, withIt };
    }
  }
  const tables = [...perTable.entries()]
    .map(([k, t]) => {
      const [crime, year] = k.split("|");
      return { crime: crime as CrimeKey, year: Number(year), n: t.n, lower: t.lower === t.n };
    })
    .filter((t) => t.n >= CELL_TABLE_MIN && d.distFlag.has(`${t.crime}|${t.year}`))
    .sort((a, b) => a.year - b.year || ALL_CRIMES.indexOf(a.crime) - ALL_CRIMES.indexOf(b.crime));
  const marked = d.cellUsual.size - tables.reduce((s, t) => s + t.n, 0);

  let asideExample: SingleValueCheck["aside"]["example"] = null;
  for (const [key, from] of d.asideFrom) {
    const [crime, ys, id] = key.split("|") as [CrimeKey, string, string];
    const year = Number(ys);
    const ym = d.dval.get(crime)!;
    const value = ym.get(year)!.get(id) ?? 0;
    if (asideExample && value <= asideExample.value) continue;
    const others: number[] = [];
    for (const [y, m] of ym) {
      if (y === year || d.distFlag.has(`${crime}|${y}`) || d.cellFlag.has(`${crime}|${y}|${id}`)) continue;
      const v = m.get(id);
      if (v !== undefined) others.push(v);
      else if (d.fillsZero.has(`${crime}|${y}`) && d.present.get(y)?.has(id)) others.push(0);
    }
    const [bc] = from.split("|") as [CrimeKey];
    const mark = d.rowMarks.get(from)!;
    const shown = d.dval.get(bc)?.get(year)?.get(id);
    const x = d.districtById.get(id)!;
    asideExample = {
      crime,
      year,
      district: x.name,
      canton: x.canton,
      value,
      otherMax: others.length ? Math.max(...others) : null,
      because: bc,
      times: mark.v / mark.usual,
      official: mark.v,
      usual: mark.usual,
      records: d.replacedTables && shown !== undefined ? shown : null,
    };
  }
  const asideCrimes = new Set([...d.asideFrom.keys()].map((k) => k.split("|")[0]));
  const aside = {
    crimes: ALL_CRIMES.filter((c) => asideCrimes.has(c)),
    n: d.asideFrom.size,
    withRecords: d.replacedTables,
    example: asideExample,
  };
  return { crimes: CELL_CHECKED, factor: CELL_FACTOR, tableMin: CELL_TABLE_MIN, marked, tables, example, aside };
}

export function getPipelineUsage(): PipelineUsage & { districts: number; cantons: number } {
  const d = db();
  return { ...d.usage, districts: d.districts.length, cantons: d.cantons.length };
}

export interface RankPicture {
  year: number;
  /** The check's own score for this year (1 = same order as other years, 0 = no likeness). */
  rho: number | null;
  doubtful: boolean;
  /** For each sampled district: [place among the other years, place this year], both 0..1. */
  pairs: [number, number][];
}

/**
 * The district order check, drawn: the same sample of districts, ranked by their
 * usual level (median of the trusted years) and by one year's value.
 */
export function getRankPicture(crime: CrimeKey, years: number[], sample = 36): RankPicture[] {
  const d = db();
  const ym = d.dval.get(crime);
  if (!ym || !years.every((y) => ym.has(y))) return [];
  const trusted = [...ym.keys()].filter((y) => !d.distFlag.has(`${crime}|${y}`) && !years.includes(y));
  // Same values as the check itself: single values marked doubtful are left out.
  const ok = (y: number, id: string) => ym.get(y)!.has(id) && !d.cellFlag.has(`${crime}|${y}|${id}`);
  const ref = new Map<string, number>();
  for (const id of ym.get(years[0])!.keys()) {
    if (!years.every((y) => ok(y, id))) continue;
    const others = trusted.filter((y) => ok(y, id)).map((y) => ym.get(y)!.get(id)!);
    if (others.length >= 2) ref.set(id, median(others));
  }
  const ordered = [...ref.keys()].sort((a, b) => ref.get(a)! - ref.get(b)! || a.localeCompare(b));
  const n = Math.min(sample, ordered.length);
  if (n < 3) return [];
  const chosen = Array.from({ length: n }, (_, i) => ordered[Math.floor((i * ordered.length) / n)]);
  const refRanks = ranks(chosen.map((id) => ref.get(id)!));
  return years.map((year) => {
    const yRanks = ranks(chosen.map((id) => ym.get(year)!.get(id)!));
    return {
      year,
      rho: d.rankScores.get(`${crime}|${year}`) ?? null,
      doubtful: d.distFlag.has(`${crime}|${year}`),
      pairs: chosen.map((_, i) => [(refRanks[i] - 1) / (n - 1), (yRanks[i] - 1) / (n - 1)] as [number, number]),
    };
  });
}

export interface SpellingExample {
  name: string;
  canton: string;
  variants: { text: string; rows: number }[];
}

/** Districts that came in under the most different spellings, for showing how names are joined. */
export function getSpellingExamples(n = 2, maxVariants = 4): SpellingExample[] {
  const d = db();
  return [...d.spellings.entries()]
    .filter(([, m]) => m.size > 1)
    .sort((a, b) => b[1].size - a[1].size || [...b[1].values()].reduce((x, y) => x + y, 0) - [...a[1].values()].reduce((x, y) => x + y, 0))
    .slice(0, n)
    .map(([id, m]) => {
      const ref = d.districtById.get(id)!;
      return {
        name: ref.name,
        canton: ref.canton,
        variants: [...m.entries()]
          .sort((a, b) => b[1] - a[1])
          .slice(0, maxVariants)
          .map(([text, rows]) => ({ text, rows })),
      };
    });
}
