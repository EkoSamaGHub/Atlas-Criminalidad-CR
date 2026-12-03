// Shared, client-safe helpers: crime names in plain Spanish, number formatting,
// comparisons ("verdicts") and text normalization. No Node APIs in this file.

export type CrimeKey =
  | "robo"
  | "hurto"
  | "homicidio"
  | "violacion"
  | "narcotrafico"
  | "armas"
  | "violencia_domestica"
  | "penalizacion_violencia";

export interface CrimeInfo {
  key: CrimeKey;
  /** Heading label, e.g. "Robos". */
  name: string;
  /** Lowercase plural for sentences, e.g. "robos". */
  plural: string;
  /** One or two plain sentences that explain what is counted. */
  what: string;
  source: "OIJ" | "MSP";
  /** Rare events: one case moves a small district's rate a lot. */
  rare: boolean;
}

export const CRIMES: Record<CrimeKey, CrimeInfo> = {
  robo: {
    key: "robo",
    name: "Robos",
    plural: "robos",
    what: "Cuando le quitan algo con fuerza, armas o amenazas. Por ejemplo, un asalto en la calle o que se metan a una casa.",
    source: "OIJ",
    rare: false,
  },
  hurto: {
    key: "hurto",
    name: "Hurtos",
    plural: "hurtos",
    what: "Cuando le quitan algo sin violencia ni amenazas, muchas veces sin que usted se dé cuenta. Por ejemplo, un carterista.",
    source: "OIJ",
    rare: false,
  },
  homicidio: {
    key: "homicidio",
    name: "Homicidios",
    plural: "homicidios",
    what: "Muertes de personas causadas intencionalmente por otras personas.",
    source: "OIJ",
    rare: true,
  },
  violacion: {
    key: "violacion",
    name: "Violaciones",
    plural: "violaciones",
    what: "Denuncias por violación (un delito sexual) recibidas por el OIJ.",
    source: "OIJ",
    rare: true,
  },
  violencia_domestica: {
    key: "violencia_domestica",
    name: "Violencia doméstica",
    plural: "casos de violencia doméstica",
    what: "Casos atendidos por la Fuerza Pública bajo la Ley contra la Violencia Doméstica.",
    source: "MSP",
    rare: false,
  },
  penalizacion_violencia: {
    key: "penalizacion_violencia",
    name: "Violencia contra las mujeres",
    plural: "casos de violencia contra las mujeres",
    what: "Casos bajo la Ley de Penalización de la Violencia contra las Mujeres.",
    source: "MSP",
    rare: false,
  },
  narcotrafico: {
    key: "narcotrafico",
    name: "Drogas",
    plural: "casos por drogas",
    what: "Casos de la Fuerza Pública por vender, transportar o tener drogas. Miden el trabajo de la policía, no cuánta droga hay en la zona.",
    source: "MSP",
    rare: false,
  },
  armas: {
    key: "armas",
    name: "Armas",
    plural: "casos por armas",
    what: "Casos de la Fuerza Pública por portar o usar armas sin permiso.",
    source: "MSP",
    rare: false,
  },
};

/** The four crimes reported by the OIJ (Organismo de Investigación Judicial). */
export const OIJ_CRIMES: CrimeKey[] = ["robo", "hurto", "homicidio", "violacion"];
/** Police interventions reported by the MSP (Ministerio de Seguridad Pública). */
export const MSP_CRIMES: CrimeKey[] = ["violencia_domestica", "penalizacion_violencia", "narcotrafico", "armas"];
export const ALL_CRIMES: CrimeKey[] = [...OIJ_CRIMES, ...MSP_CRIMES];

export function isCrimeKey(v: string): v is CrimeKey {
  return v in CRIMES;
}

// ── Numbers ───────────────────────────────────────────────────────────────────

const NBSP = " ";
export const PER_10K = `por cada 10${NBSP}000 habitantes`;

const nfCache = new Map<number, Intl.NumberFormat>();
function nf(digits: number): Intl.NumberFormat {
  let f = nfCache.get(digits);
  if (!f) {
    f = new Intl.NumberFormat("es-CR", { minimumFractionDigits: digits, maximumFractionDigits: digits });
    nfCache.set(digits, f);
  }
  return f;
}

/** A rate per 10 000 people, rounded so it stays easy to read. */
export function fmtRate(v: number): string {
  const a = Math.abs(v);
  if (a === 0) return "0";
  if (a >= 10) return nf(0).format(v);
  if (a >= 1) return nf(1).format(v);
  return nf(2).format(v);
}

export function fmtNumber(v: number, digits = 0): string {
  return nf(digits).format(v);
}

/** Identifies one row of crimes.json: the same crime, year, period and place spelled the same way. */
export function recordKey(r: {
  crimeType: string;
  year: number;
  period: string;
  province: string;
  canton: string | null;
  district: string | null;
}): string {
  return [r.crimeType, r.year, r.period, r.province, r.canton ?? "", r.district ?? ""].join("|");
}

/** 0.234 → "23%" */
export function fmtPct(fraction: number): string {
  return `${nf(0).format(Math.round(Math.abs(fraction) * 100))}%`;
}

/** 2.345 → "2,3" */
export function fmtTimes(r: number): string {
  return nf(r >= 10 ? 0 : 1).format(r);
}

// ── Comparisons ───────────────────────────────────────────────────────────────

export type VerdictKey = "none" | "much-lower" | "lower" | "similar" | "higher" | "much-higher";
export type Tone = "below" | "near" | "above";

export interface Verdict {
  key: VerdictKey;
  tone: Tone;
  /** value / reference */
  ratio: number;
  /** "Más alto que el promedio del país" */
  label: string;
  /** Compact label for tables: "Mayor" */
  short: string;
  /** "2,3 veces el promedio", "35% menos que el promedio" */
  detail: string;
  /** The difference alone, for a sentence that already named the reference: "1,7 veces esa cifra", "35% menos" */
  diff: string;
}

/**
 * What a place is compared with: provinces with the country average (both are
 * averages of their districts), single districts with a typical district.
 */
export type Reference = "country" | "typical";

const REF_WORDS: Record<Reference, { the: string; to: string; times: string }> = {
  country: { the: "el promedio del país", to: "al promedio del país", times: "el promedio" },
  typical: { the: "un distrito típico", to: "a un distrito típico", times: "la cifra de un distrito típico" },
};

export function verdictFor(value: number, reference: number, against: Reference = "country"): Verdict {
  if (value <= 0) {
    return { key: "none", tone: "below", ratio: 0, label: "Sin casos registrados", short: "Sin casos", detail: "no registra casos", diff: "ningún caso" };
  }
  const w = REF_WORDS[against];
  // "que el promedio" reads fine without "del país"; the typical district keeps its noun.
  const than = against === "country" ? "el promedio" : w.the;
  const r = reference > 0 ? value / reference : 1;
  const more = r >= 1.5 ? `${fmtTimes(r)} veces ${w.times}` : `${fmtPct(r - 1)} más que ${than}`;
  const less = `${fmtPct(1 - r)} menos que ${than}`;
  const moreDiff = r >= 1.5 ? `${fmtTimes(r)} veces esa cifra` : `${fmtPct(r - 1)} más`;
  const lessDiff = `${fmtPct(1 - r)} menos`;
  if (r < 0.5) return { key: "much-lower", tone: "below", ratio: r, label: `Mucho más bajo que ${w.the}`, short: "Mucho menor", detail: less, diff: lessDiff };
  if (r < 0.8) return { key: "lower", tone: "below", ratio: r, label: `Más bajo que ${w.the}`, short: "Menor", detail: less, diff: lessDiff };
  if (r <= 1.25) {
    const same = Math.abs(r - 1) < 0.05;
    const detail = same ? `casi igual ${against === "country" ? "al promedio" : w.to}` : r > 1 ? more : less;
    const diff = same ? "casi lo mismo" : r > 1 ? moreDiff : lessDiff;
    return { key: "similar", tone: "near", ratio: r, label: `Parecido ${w.to}`, short: "Parecido", detail, diff };
  }
  if (r <= 2) return { key: "higher", tone: "above", ratio: r, label: `Más alto que ${w.the}`, short: "Mayor", detail: more, diff: moreDiff };
  return { key: "much-higher", tone: "above", ratio: r, label: `Mucho más alto que ${w.the}`, short: "Mucho mayor", detail: more, diff: moreDiff };
}

/** "subió 12%" / "bajó 8%" / "se mantuvo casi igual" */
export function changeWords(fraction: number): { dir: "up" | "down" | "flat"; text: string } {
  if (Math.abs(fraction) < 0.03) return { dir: "flat", text: "se mantuvo casi igual" };
  return fraction > 0 ? { dir: "up", text: `subió ${fmtPct(fraction)}` } : { dir: "down", text: `bajó ${fmtPct(fraction)}` };
}

/** "robos, hurtos y homicidios" */
export function joinList(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} y ${items[items.length - 1]}`;
}

/**
 * Years without district figures, to follow "No hay datos por distrito": "de
 * violaciones de 2017 y 2024, ni del Ministerio de Seguridad Pública de 2017,
 * 2019, 2020 y 2025".
 */
export function missingYearsText(groups: { crimes: CrimeKey[]; years: number[] }[]): string {
  const msp = (Object.keys(CRIMES) as CrimeKey[]).filter((c) => CRIMES[c].source === "MSP");
  return groups
    .map((g) => {
      const allMsp = msp.length > 1 && msp.every((c) => g.crimes.includes(c)) && g.crimes.every((c) => msp.includes(c));
      const what = allMsp ? "del Ministerio de Seguridad Pública" : `de ${joinList(g.crimes.map((c) => CRIMES[c].plural))}`;
      return `${what} de ${joinList(g.years.map(String))}`;
    })
    .join(", ni ");
}

/**
 * [2022] → "2022"; [2020, 2021, 2022] → "2020 a 2022";
 * [2022, 2023, 2025] → "2022 a 2025, sin contar 2024" (never hides a gap).
 */
export function yearsLabel(years: number[]): string {
  if (!years.length) return "";
  const ys = [...years].sort((a, b) => a - b);
  if (ys.length === 1) return `${ys[0]}`;
  const first = ys[0];
  const last = ys[ys.length - 1];
  const missing: string[] = [];
  for (let y = first + 1; y < last; y++) if (!ys.includes(y)) missing.push(String(y));
  return `${first} a ${last}${missing.length ? `, sin contar ${joinList(missing)}` : ""}`;
}

// ── Text ──────────────────────────────────────────────────────────────────────

export function stripAccents(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

export function slugify(s: string): string {
  return stripAccents(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

/** Lowercase, no accents, single spaces: used for accent-insensitive search. */
export function searchKey(s: string): string {
  return stripAccents(s).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}
