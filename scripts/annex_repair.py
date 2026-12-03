"""
Checks and repairs for the official annex tables (OIJ and MSP), each one tested
against the population behind the rates.

Every rate in these tables is: cases x 10 000 / population of the district.
So inside one row, all the rates are whole-number multiples of one step
(10 000 / population). From that one fact we can:

  * work out the population behind a row and compare it with the district's
    real population (from tables whose rates are known to be right);
  * find rows whose numbers belong to another district, and put them back;
  * find columns whose numbers cannot be rates of that district;
  * get the case counts back from a table that used one step for every row,
    then compute each rate again with the district's own population.

Nothing is guessed. A row is kept only when its population matches the
district, or when it sits between rows that match with the same shift.
"""

from __future__ import annotations

import math
import re
import unicodedata
from collections import defaultdict
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Optional

from annex_reader import AnnexTable, read_annex
from cr_geo import PROVINCES, canonical_place_name, detect_crime_type, detect_period, detect_year, normalise

MAX_POP = 140_000  # the largest district (Pavas) has about 91 000 people
POP_TOL = 0.05  # one district's population in nearby years agrees within 5%
FACTORS = (2, 3, 4)  # a row whose counts share a factor shows the population divided by it

OIJ_TYPES = ("robo", "hurto", "homicidio", "violacion")
MSP_TYPES = ("violencia_domestica", "penalizacion_violencia", "narcotrafico", "armas")

# The half-year 2025 table computes every rate with the district's own population,
# and the 2023 table (once its rows are put back in place) agrees with it. These
# two give the populations every other table is checked against.
POPULATION_SOURCE = "ATLAS I-2025_y_anexo.pdf"
POPULATION_CHECK = "Anexo OIJ 2023.pdf"

CRIME_NAMES_ES = {
    "robo": "robos y asaltos",
    "hurto": "hurtos",
    "homicidio": "homicidios",
    "violacion": "violaciones",
    "violencia_domestica": "violencia doméstica",
    "penalizacion_violencia": "violencia contra las mujeres",
    "narcotrafico": "drogas",
    "armas": "armas",
}


# ── Small helpers ─────────────────────────────────────────────────────────────

_STOP = {"de", "la", "el", "los", "las", "del", "y"}


def _key(text: str) -> str:
    s = unicodedata.normalize("NFD", text or "")
    s = "".join(c for c in s if not unicodedata.combining(c)).lower()
    s = re.sub(r"\bfco\b\.?", "francisco", s)
    return "".join(w for w in re.sub(r"[^a-z0-9]+", " ", s).split() if w not in _STOP)


# Districts that became cantons of their own (Monteverde in 2021, Puerto Jiménez
# in 2022). Same place, same people; some tables still list them under the old canton.
_SAME_PLACE = [
    {("monteverde", "monteverde"), ("puntarenas", "monteverde")},
    {("puerto jimenez", "puertojimenez"), ("golfito", "puertojimenez"), ("golfito", "jimenez")},
]
_SAME = {k: group for group in _SAME_PLACE for k in group}


def name_keys(canton: str, district: str) -> list[tuple[str, str]]:
    """Keys for one district: the full name, each half of 'X o Y' names, then the same place under its old canton."""
    keys = [(canton, _key(district))]
    parts = re.split(r"\s+o\s+|/", normalise(district))
    if len(parts) > 1:
        keys += [(canton, _key(p)) for p in parts if _key(p)]
    for k in list(keys):
        keys += [alt for alt in sorted(_SAME.get(k, ())) if alt not in keys]
    return keys


def infer_unit(values, decimals: int, slack: float = 1.15) -> Optional[tuple[float, list[int]]]:
    """The largest step that makes every value a whole number of cases (within rounding)."""
    vs = sorted(v for v in values if v is not None and v > 0)
    if not vs:
        return None
    tol = 0.5 * 10 ** -decimals * slack
    vmin = vs[0]
    k = 1
    while vmin / k >= 10000 / MAX_POP:
        u = vmin / k
        cs: list[int] = []
        ok = True
        num = den = 0.0
        for v in vs:  # build up from the smallest value, refining the step
            c = round(v / u)
            if c < 1:
                ok = False
                break
            cs.append(c)
            num += c * v
            den += c * c
            u = num / den
        if ok and all(abs(v - c * u) <= tol for v, c in zip(vs, cs)):
            return u, cs
        k += 1
    return None


def row_population(values, decimals: int) -> Optional[float]:
    """Population behind one row, or None when the row has too little to tell."""
    got = infer_unit(values, decimals)
    if not got or max(got[1]) < 2:
        return None
    return 10000 / got[0]


def table_decimals(table: AnnexTable) -> int:
    vals = [v for r in table.rows for v in r.values if v]
    for d in range(4):
        if all(abs(v * 10**d - round(v * 10**d)) < 1e-6 for v in vals):
            return d
    return 4


def column_crimes(table: AnnexTable) -> list[Optional[str]]:
    return [detect_crime_type(c.label) for c in table.columns]


def same_pop(a: Optional[float], b: Optional[float], tol: float = POP_TOL) -> Optional[int]:
    """1 when two populations match, f when one is f times the other (f = 2, 3, 4), else 0."""
    if not a or not b:
        return None
    r = abs(math.log(b / a))
    if r <= tol:
        return 1
    for f in FACTORS:
        if abs(math.log(b * f / a)) <= tol or abs(math.log(a * f / b)) <= tol:
            return f
    return 0


# ── Table-wide tests ──────────────────────────────────────────────────────────

def is_rescaled(table: AnnexTable, cols: list[int]) -> bool:
    """Every column tops out at exactly 1: an index from 0 to 1, not a rate."""
    if not cols:
        return False
    for j in cols:
        vals = [r.values[j] for r in table.rows if r.values[j] is not None]
        if not vals or abs(max(vals) - 1.0) > 1e-9:
            return False
    return True


def common_step(table: AnnexTable, decimals: int) -> Optional[float]:
    """If every rate is a multiple of one single step, the table used one population for all."""
    vals = [v for r in table.rows for v in r.values if v and v > 0]
    if len(vals) < 50:
        return None
    got = infer_unit(vals, decimals)
    if not got or max(got[1]) < 10 or got[0] < 50 * 10**-decimals:
        return None
    return got[0]


# ── Putting rows back in place ────────────────────────────────────────────────

def align(name_pops: list[Optional[float]], value_pops: list[Optional[float]], gap: float = 2.0) -> list[Optional[int]]:
    """
    Pair each district name with the row of numbers whose population matches it,
    keeping the table's order (numbers may have slid up or down by a few rows).
    Returns, for each name, the index of its row of numbers (or None).
    """
    n, m = len(name_pops), len(value_pops)

    def score(i: int, j: int) -> float:
        f = same_pop(name_pops[i], value_pops[j])
        return 0.0 if f is None or f > 1 else (1.0 if f == 1 else -1.0)

    neg = float("-inf")
    best = [[neg] * (m + 1) for _ in range(n + 1)]
    step = [[0] * (m + 1) for _ in range(n + 1)]
    best[0][0] = 0.0
    for i in range(n + 1):
        row, prev = best[i], best[i - 1] if i else None
        for j in range(m + 1):
            if i == 0 and j == 0:
                continue
            b, s = neg, 0
            if i and j and prev[j - 1] > neg:
                b, s = prev[j - 1] + score(i - 1, j - 1), 1
            if i and prev[j] - gap > b:
                b, s = prev[j] - gap, 2
            if j and row[j - 1] - gap > b:
                b, s = row[j - 1] - gap, 3
            row[j], step[i][j] = b, s
    out: list[Optional[int]] = [None] * n
    i, j = n, m
    while i or j:
        s = step[i][j]
        if s == 1:
            out[i - 1] = j - 1
            i, j = i - 1, j - 1
        elif s == 2:
            i -= 1
        else:
            j -= 1
    return out


def accept(pairing: list[Optional[int]], name_pops, value_pops) -> list[Optional[str]]:
    """
    'match' when the row's population matches the district; 'between' when it
    cannot be tested but the nearest tested rows above and below match with the
    same shift and nothing between them moved; None otherwise (dropped).
    """
    n = len(pairing)
    status: list[Optional[str]] = [None] * n
    test = [None] * n
    for i, j in enumerate(pairing):
        if j is not None:
            test[i] = same_pop(name_pops[i], value_pops[j])
            if test[i] == 1:
                status[i] = "match"
    checked = [i for i in range(n) if status[i] == "match"]
    for i, j in enumerate(pairing):
        if j is None or status[i] or test[i] == 0:
            continue
        above = next((a for a in reversed(checked) if a < i), None)
        below = next((b for b in checked if b > i), None)
        if above is None or below is None:
            continue
        shift = j - i
        if all(pairing[k] is not None and pairing[k] - k == shift for k in range(above, below + 1)):
            status[i] = "between"
    return status


# ── Populations ───────────────────────────────────────────────────────────────

def lookup(pops: dict[tuple[str, str], float], canton: str, district: str) -> Optional[float]:
    for k in name_keys(canton, district):
        if k in pops:
            return pops[k]
    return None


def raw_populations(table: AnnexTable) -> dict[tuple[str, str], float]:
    d = table_decimals(table)
    out: dict[tuple[str, str], float] = {}
    for r in table.rows:
        p = row_population(r.values, d)
        if p:
            for k in name_keys(r.canton, r.district):
                out.setdefault(k, p)
    return out


@dataclass
class Populations:
    """
    District populations on a 2025 basis. Each one is seen in at least two
    tables (different crimes, so a shared factor in one row cannot fool both).
    """

    by_key: dict[tuple[str, str], float] = field(default_factory=dict)
    confirmed: int = 0
    unconfirmed: int = 0

    def get(self, canton: str, district: str) -> Optional[float]:
        return lookup(self.by_key, canton, district)


def combine_populations(estimates: dict[tuple[str, str], list[tuple[str, int, float]]]) -> Populations:
    """Keep, for each district, the largest population that two different tables agree on."""
    # Growth between years, from districts seen in the 2025 table and an older one.
    def growth(year: int) -> float:
        rs = []
        for ests in estimates.values():
            new = [p for _, y, p in ests if y == 2025]
            old = [p for _, y, p in ests if y == year]
            if new and old and same_pop(new[0], old[0]) == 1:
                rs.append(new[0] / old[0])
        rs.sort()
        g = rs[len(rs) // 2] if rs else 1.0
        return g if abs(g - 1) < 0.05 else 1.0

    g = {y: growth(y) for y in (2023, 2024)}
    g[2025] = 1.0
    pops = Populations()
    for k, ests in estimates.items():
        chosen = None
        for _, _, p in sorted(ests, key=lambda e: -e[2]):
            group = [e for e in ests if same_pop(p, e[2]) == 1]
            if len({src for src, _, _ in group}) >= 2:
                chosen = group
                break
        if not chosen:
            pops.unconfirmed += 1
            continue
        newest = max(chosen, key=lambda e: e[1])
        pops.by_key[k] = newest[2] * g.get(newest[1], 1.0)
        pops.confirmed += 1
    return pops


# ── Records ───────────────────────────────────────────────────────────────────

@dataclass
class TableResult:
    file: str
    year: int
    period: str
    kind: str  # "oij" or "msp"
    records: list[dict[str, Any]] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)
    checks: dict[str, Any] = field(default_factory=dict)
    flags: list[dict[str, Any]] = field(default_factory=list)


def _record(r, year: int, period: str, crime: str, value: float, source: str) -> dict[str, Any]:
    prov = PROVINCES.get(normalise(r.province), r.province)
    return {
        "year": year,
        "period": period,
        "province": prov,
        "canton": canonical_place_name(r.canton, is_canton=True),
        "district": canonical_place_name(r.district, is_canton=False),
        "crimeType": crime,
        "count": round(value, 2),
        "unit": "rate_per_10k",
        "source": source,
    }


def column_fit(table: AnnexTable, pairing, pops_of_name, decimals: int) -> list[Optional[float]]:
    """
    For each column: the share of small values that are a whole number of cases
    for the district's population. Real rate columns score near 1; numbers that
    belong elsewhere score near 0.5 (chance).
    """
    out: list[Optional[float]] = []
    rounding = 0.5 * 10 ** -decimals
    for j in range(len(table.columns)):
        hit = tried = 0
        for i, vj in enumerate(pairing):
            p = pops_of_name[i]
            if vj is None or not p:
                continue
            v = table.rows[vj].values[j]
            if not v or v <= 0:
                continue
            c = v * p / 10000
            if c > 8 or rounding * p / 10000 > 0.2:
                continue
            tried += 1
            if round(c) >= 1 and abs(c - round(c)) <= 0.25:
                hit += 1
        out.append(hit / tried if tried >= 20 else None)
    return out


def file_year(name: str) -> int:
    ys = re.findall(r"(?<!\d)(20[0-3]\d)(?!\d)", name)
    return max(int(y) for y in ys) if ys else 0


def file_period(name: str) -> str:
    p = detect_period(name)
    if p == "Anual" and re.search(r"(?<![a-z])i[\s_-]+20\d\d", name, re.I):
        return "I Semestre"  # "ATLAS I-2025": first half of 2025
    return p


def _shape(t: AnnexTable) -> tuple[int, list[Optional[str]], list[int]]:
    crimes = column_crimes(t)
    return table_decimals(t), crimes, [j for j, c in enumerate(crimes) if c]


def _place_rows(t: AnnexTable, npops, d: int, cols: list[int]):
    """Line the rows up with the names, then test each column; again with the good columns only."""
    vpops = [row_population([r.values[j] for j in cols], d) for r in t.rows]
    pairing = align(npops, vpops)
    fit = column_fit(t, pairing, npops, d)
    good = [j for j in cols if fit[j] is None or fit[j] >= 0.8]
    broken = [j for j in cols if j not in good]
    if broken and good:
        vpops = [row_population([r.values[j] for j in good], d) for r in t.rows]
        pairing = align(npops, vpops)
    return pairing, vpops, fit, good, broken


def _tested(pairing, npops, vpops) -> list[Optional[int]]:
    return [same_pop(npops[i], vpops[j]) for i, j in enumerate(pairing) if j is not None and npops[i] and vpops[j]]


def build_annex(pdf_dir: Path, names: list[str]) -> dict[str, TableResult]:
    """Read every annex PDF present, check each against the populations, and build records."""
    tables = {n: read_annex(pdf_dir / n) for n in names if (pdf_dir / n).exists()}
    results: dict[str, TableResult] = {}
    if POPULATION_SOURCE not in tables:
        return results

    # 1. Populations: start from the half-year 2025 table, line every other
    #    table up against it, and keep a district's population once two agree.
    ref = raw_populations(tables[POPULATION_SOURCE])
    estimates: dict[tuple[str, str], list[tuple[str, int, float]]] = defaultdict(list)
    for k, p in ref.items():
        estimates[k].append((POPULATION_SOURCE, file_year(POPULATION_SOURCE), p))
    for name, t in tables.items():
        if name == POPULATION_SOURCE:
            continue
        d, _, cols = _shape(t)
        if is_rescaled(t, cols) or common_step(t, d):
            continue
        npops = [lookup(ref, r.canton, r.district) for r in t.rows]
        pairing, vpops, *_ = _place_rows(t, npops, d, cols)
        tested = _tested(pairing, npops, vpops)
        if len(tested) < 50 or tested.count(1) < 0.6 * len(tested):
            continue  # this table's populations are not the districts'
        for i, j in enumerate(pairing):
            if j is not None and vpops[j]:
                r = t.rows[i]
                for k in name_keys(r.canton, r.district):
                    estimates[k].append((name, file_year(name), vpops[j]))
    pops = combine_populations(estimates)

    # Half-year 2025 cases, to check the full-year table (a year cannot have fewer).
    half: dict[tuple[tuple[str, str], str], int] = {}
    ts = tables[POPULATION_SOURCE]
    d_s, crimes_s, cols_s = _shape(ts)
    for r in ts.rows:
        p = row_population(r.values, d_s)
        if not p:
            continue
        for j in cols_s:
            if r.values[j]:
                k = (name_keys(r.canton, r.district)[0], crimes_s[j])
                half[k] = half.get(k, 0) + round(r.values[j] * p / 10000)

    for name, t in tables.items():
        year, period = file_year(name), file_period(name)
        source = Path(name).stem
        d, crimes, cols = _shape(t)
        kind = "msp" if {c for c in crimes if c} & set(MSP_TYPES) else "oij"
        res = TableResult(file=name, year=year, period=period, kind=kind)
        results[name] = res
        res.checks.update(rows=len(t.rows), columns=[c.label for c in t.columns], decimals=d)
        res.checks["populations"] = {"confirmed": pops.confirmed, "unconfirmed": pops.unconfirmed}
        npops = [pops.get(r.canton, r.district) for r in t.rows]

        # 2. A 0-to-1 index is not a rate.
        if is_rescaled(t, cols):
            res.checks["rescaled"] = True
            res.notes.append(
                "La tabla oficial no trae tasas: cada columna está reescalada de 0 a 1 "
                "(el distrito más alto vale 1). No se puede comparar con otros años, así que no se usa."
            )
            continue

        # 3. One step for every row: get the cases back, then use each district's population.
        step = common_step(t, d)
        if step:
            res.checks.update(oneStep=round(step, 6), impliedPopulation=round(10000 / step))
            fewer = compared = 0
            rows_out: list[tuple[Any, dict[str, float]]] = []
            for i, r in enumerate(t.rows):
                cases: dict[str, float] = {}
                for j in cols:
                    v = r.values[j]
                    cases[crimes[j]] = math.nan if v is None else cases.get(crimes[j], 0.0) + round(v / step)
                for c, n in cases.items():
                    h = half.get((name_keys(r.canton, r.district)[0], c))
                    if h is not None and n == n:
                        compared += 1
                        fewer += n < h
                if npops[i]:
                    rows_out.append((r, {c: n * 10000 / npops[i] for c, n in cases.items()}))
            totals: dict[str, int] = {}
            for r in t.rows:
                for j in cols:
                    if r.values[j] is not None:
                        totals[crimes[j]] = totals.get(crimes[j], 0) + round(r.values[j] / step)
            res.checks.update(rowsKept=len(rows_out), rowsWithoutPopulation=len(t.rows) - len(rows_out),
                              halfYearCompared=compared, halfYearHigher=fewer, caseTotals=totals)
            if compared < 50 or fewer > 0.05 * compared:
                res.checks["rejected"] = True
                res.notes.append("Los casos de esta tabla no cuadran con los del primer semestre. No se usa.")
                continue
            for r, rates in rows_out:
                for crime, val in rates.items():
                    if val > 0:  # a missing cell (NaN) fails this test too
                        res.records.append(_record(r, year, period, crime, val, source))
            res.notes.append(
                f"La tabla oficial calculó todas las tasas con una sola población ({round(10000 / step)} personas) "
                "para todos los distritos. Recuperamos los casos y calculamos cada tasa con la población de su distrito."
            )
            if len(t.rows) > len(rows_out):
                n_out = len(t.rows) - len(rows_out)
                res.notes.append(
                    "1 distrito queda fuera porque no tenemos su población confirmada." if n_out == 1
                    else f"{n_out} distritos quedan fuera porque no tenemos su población confirmada."
                )
            continue

        # 4. Normal table: put rows back in place, then test each column.
        pairing, vpops, fit, good, broken = _place_rows(t, npops, d, cols)
        status = accept(pairing, npops, vpops)
        tested = _tested(pairing, npops, vpops)
        moved = sum(1 for i, j in enumerate(pairing) if j is not None and j != i and status[i])
        n_match, n_between = status.count("match"), status.count("between")
        dropped = len(t.rows) - n_match - n_between
        res.checks.update(
            columnFit={t.columns[j].label: (None if fit[j] is None else round(fit[j], 2)) for j in cols},
            brokenColumns=[t.columns[j].label for j in broken],
            rowsMoved=moved,
            rowsMatchPopulation=n_match,
            rowsBetweenMatches=n_between,
            rowsTested=len(tested),
            rowsDropped=dropped,
        )
        if len(tested) < 50 or tested.count(1) < 0.6 * len(tested):
            res.checks["rejected"] = True
            res.notes.append(
                "Las tasas de esta tabla no corresponden a la población de sus distritos "
                f"(solo {tested.count(1)} de {len(tested)} filas coinciden). No se usa."
            )
            continue
        if moved:
            res.notes.append(
                f"En la tabla oficial, los números de {moved} distritos están en la fila de otro distrito "
                "(corridos unas filas). Los devolvimos a su distrito: la población detrás de cada fila lo confirma."
            )
        if dropped:
            res.notes.append(
                "1 fila no pasa la prueba de población y queda fuera." if dropped == 1
                else f"{dropped} filas no pasan la prueba de población y quedan fuera."
            )
        if broken:
            res.notes.append(
                f"{len(broken)} de las {len(cols)} columnas no corresponden a sus distritos "
                f"({', '.join(t.columns[j].label.lower() for j in broken)}). "
                "Los delitos que las usan quedan como dudosos en este año."
            )
        for crime in sorted({crimes[j] for j in broken}):
            labels = [t.columns[j].label for j in broken if crimes[j] == crime]
            total = sum(1 for j in cols if crimes[j] == crime)
            res.flags.append({
                "year": year,
                "period": period,
                "crimeType": crime,
                "source": source,
                "columns": labels,
                "reason": (
                    f"En la tabla oficial de {year}, "
                    + (f"{len(labels)} de las {total} columnas que forman {CRIME_NAMES_ES.get(crime, crime)} no corresponden"
                       if len(labels) > 1 else
                       f"una de las {total} columnas que forman {CRIME_NAMES_ES.get(crime, crime)} no corresponde"
                       if total > 1 else
                       f"la columna de {CRIME_NAMES_ES.get(crime, crime)} no corresponde")
                    + " a sus distritos: sus números no cuadran con la población de cada distrito."
                ),
            })
        for i, r in enumerate(t.rows):
            if not status[i]:
                continue
            vr = t.rows[pairing[i]]
            sums: dict[str, float] = {}
            for j in cols:
                v = vr.values[j]
                sums[crimes[j]] = math.nan if v is None else sums.get(crimes[j], 0.0) + v
            for crime, val in sums.items():
                if val > 0:
                    res.records.append(_record(r, year, period, crime, val, source))
    return results


if __name__ == "__main__":
    import json
    import sys

    here = Path(__file__).resolve().parent
    pdf_dir = here.parent / "public" / "data" / "pdfs"
    from scan_documents import PRIORITY_ANNEX_PDFS

    names = sys.argv[1:] or PRIORITY_ANNEX_PDFS
    out = build_annex(pdf_dir, names)
    for name, res in out.items():
        print(f"\n{name}: {len(res.records)} records ({res.year} {res.period}, {res.kind})")
        print("  ", json.dumps(res.checks, ensure_ascii=False))
        for n in res.notes:
            print("   -", n)
        for f in res.flags:
            print("   FLAG", f["crimeType"], f["columns"])
