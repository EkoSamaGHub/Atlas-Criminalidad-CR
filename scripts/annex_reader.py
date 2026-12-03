#!/usr/bin/env python3
"""
Position-based reader for the district tables ("anexos estadísticos") in the
Observatorio's PDF reports.

Older code read these tables by guessing: it took the column titles in the
order the PDF stores them and assumed a fixed column order per report. Both
guesses broke on the 2024 and 2025 reports (titles stored out of order, a new
column layout every year), which is why whole years came out wrong.

This reader works the way a person reads the page:

  1. Each line with several numbers is a table row. The numbers of all rows
     line up into columns, so the columns are found from the numbers.
  2. Each column's title is the header text printed above that column.
  3. The place names left of the numbers are split into province, canton and
     district, and the province and canton are checked against the official
     lists in cr_geo.py.

It never guesses silently. Every row it cannot read and every column without
a title is reported in `problems`, and the caller decides whether the table is
good enough to use.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from pathlib import Path
from statistics import median, pstdev
from typing import Optional

import pdfplumber

from cr_geo import CANTON_TO_PROVINCE, PROVINCES, detect_crime_type, normalise, parse_number

NUM_RE = re.compile(r"^-?\d+(?:[.,]\d+)*$")
ERR_RE = re.compile(r"^#(?:VALOR|VALUE|DIV/0|REF|N/A|NUM)!?$", re.IGNORECASE)
CODE_RE = re.compile(r"^\d{5}$")
STOP_LINE = ("tasa por", "tasas por", "costa rica", "fuente", "elaboracion", "observatorio")
GEO_LABELS = {"provincia": "province", "canton": "canton", "distrito": "district", "codigo": "code"}


@dataclass
class Column:
    center: float
    label: str = ""


@dataclass
class Row:
    province: str
    canton: str  # key in CANTON_TO_PROVINCE (no accents, lower case)
    district: str  # as printed
    code: Optional[str]
    values: list[Optional[float]]  # one per column; None for an error cell such as "#VALOR!"
    page: int
    raw: str = ""
    words: list[dict] = field(default_factory=list, repr=False)


@dataclass
class AnnexTable:
    file: str
    columns: list[Column]
    rows: list[Row]
    pages: list[int]
    problems: list[str]
    skipped: int = 0

    @property
    def read_share(self) -> float:
        total = len(self.rows) + self.skipped
        return len(self.rows) / total if total else 0.0


# ── Geometry helpers ──────────────────────────────────────────────────────────

def _center(w: dict) -> float:
    return (w["x0"] + w["x1"]) / 2


def _mid(w: dict) -> float:
    return (w["top"] + w["bottom"]) / 2


def _lines(words: list[dict], tol: float = 2.5) -> list[tuple[float, list[dict]]]:
    """Group words into text lines by vertical centre. Returns (centre, words)."""
    out: list[list] = []
    for w in sorted(words, key=_mid):
        if out and abs(out[-1][0] - _mid(w)) <= tol:
            out[-1][1].append(w)
        else:
            out.append([_mid(w), [w]])
    return [(median(_mid(w) for w in ws), sorted(ws, key=lambda w: w["x0"])) for _, ws in out]


def _is_value(text: str) -> bool:
    return bool(NUM_RE.match(text) or ERR_RE.match(text))


def _cluster(xs: list[float], gap: float) -> list[list[float]]:
    groups: list[list[float]] = []
    for x in sorted(xs):
        if groups and x - groups[-1][-1] <= gap:
            groups[-1].append(x)
        else:
            groups.append([x])
    return groups


def _cuts(cols: list[list[dict]]) -> list[float]:
    """
    Borders between value columns. Numbers in a column are right-aligned,
    left-aligned or centred; the border follows the alignment, so a header
    cell that is wider than its numbers still lands in the right column.
    """
    info = []
    for ws in cols:
        def sd(xs: list[float]) -> float:
            return pstdev(xs) if len(xs) > 1 else 0.0

        s_right, s_center, s_left = sd([w["x1"] for w in ws]), sd([_center(w) for w in ws]), sd([w["x0"] for w in ws])
        # Ties (all numbers the same width) count as right-aligned, the spreadsheet default.
        align = "right" if s_right <= min(s_center, s_left) + 0.3 else ("center" if s_center <= s_left else "left")
        info.append((align, median(w["x0"] for w in ws), median(w["x1"] for w in ws), median(_center(w) for w in ws)))
    cuts = []
    for a, b in zip(info, info[1:]):
        if a[0] == "right":
            cuts.append(a[2] + 1.5)
        elif b[0] == "left":
            cuts.append(b[1] - 1.5)
        else:
            cuts.append((a[3] + b[3]) / 2)
    return cuts


def _column_of(x: float, cuts: list[float]) -> int:
    for i, c in enumerate(cuts):
        if x < c:
            return i
    return len(cuts)


# ── Places ────────────────────────────────────────────────────────────────────

# Old or shortened canton names used in the reports, mapped to cr_geo keys.
_CANTON_ALIASES = {
    "valverde vega": "sarchi",
    "alfaro ruiz": "zarcero",
    "aguirre": "quepos",
    "vasquez de coronado": "vazquez de coronado",
    "vazquez de coronado": "vazquez de coronado",
    "leon cortes castro": "leon cortes",
    "monte verde": "monteverde",
}


def _canton_key(n: str) -> Optional[str]:
    n = _CANTON_ALIASES.get(n, n)
    return n if n in CANTON_TO_PROVINCE else None


_SQUASHED = {k.replace(" ", ""): k for k in list(CANTON_TO_PROVINCE) + list(_CANTON_ALIASES)}


def _plain(text: str) -> str:
    return normalise(re.sub(r"[^\w\s]", " ", text))


def resolve_canton(text: str) -> Optional[str]:
    """The cr_geo key for a printed canton name, also when a line break split a word ("Desamparad os")."""
    n = _plain(text)
    key = _canton_key(n)
    if key:
        return key
    squashed = _SQUASHED.get(n.replace(" ", ""))
    return _canton_key(squashed) if squashed else None


def resolve_province(text: str) -> Optional[str]:
    n = _plain(text)
    return PROVINCES.get(n) or PROVINCES.get(n.replace(" ", ""))


def split_place_line(text: str) -> tuple[Optional[str], Optional[str], str]:
    """
    Split "PROVINCE CANTON DISTRICT" using the official province and canton
    lists. Also works when two names were printed with no space between them
    ("GUANACASTEABANGARES COLORADO").
    """
    n = _plain(text)
    for pk in sorted(PROVINCES, key=len, reverse=True):
        if not n.startswith(pk):
            continue
        prov = PROVINCES[pk]
        rest = n[len(pk) :].strip()
        names = sorted(
            (k for k in list(CANTON_TO_PROVINCE) + list(_CANTON_ALIASES) if CANTON_TO_PROVINCE.get(_CANTON_ALIASES.get(k, k)) == prov),
            key=len,
            reverse=True,
        )
        for strict in (True, False):
            for ck in names:
                if rest.startswith(ck + " " if strict else ck) and len(rest) > len(ck):
                    return prov, _CANTON_ALIASES.get(ck, ck), rest[len(ck) :].strip()
        return prov, None, ""
    return None, None, ""


def _place_cuts(ws: list[dict], geo: dict[str, tuple[float, float]]) -> Optional[tuple[float, float]]:
    """
    Where the province column ends and where the district column starts:
    the widest empty vertical strip between each pair of column titles, or,
    when a long name leaves no strip, where the next column's title starts.
    """
    if not ws or not all(k in geo for k in ("province", "canton", "district")):
        return None
    lo = int(min(w["x0"] for w in ws))
    hi = int(max(w["x1"] for w in ws)) + 2
    covered = [False] * (hi - lo + 1)
    for w in ws:
        for x in range(int(w["x0"]) - lo, int(w["x1"]) - lo + 1):
            covered[x] = True
    gaps: list[tuple[float, float]] = []
    start = None
    for i, c in enumerate(covered):
        if not c and start is None:
            start = i
        elif c and start is not None:
            gaps.append((lo + start, lo + i))
            start = None
    cuts = []
    for a, b in (("province", "canton"), ("canton", "district")):
        inside = [g for g in gaps if geo[a][1] - 15 <= (g[0] + g[1]) / 2 <= geo[b][1] + 15 and g[1] - g[0] >= 1]
        if inside:
            g = max(inside, key=lambda g: g[1] - g[0])
            cuts.append((g[0] + g[1]) / 2)
        else:
            cuts.append(geo[b][0] - 1.5)
    return (cuts[0], cuts[1]) if cuts[0] < cuts[1] else None


def _name_text(ws: list[dict]) -> str:
    # Inside a cell, a wrapped name reads top line first, then left to right.
    lines = _lines(ws, tol=2)
    return re.sub(r"\s+", " ", " ".join(w["text"] for _, line in lines for w in line)).strip()


def _assign_places(rows: list[Row], geo: dict[str, tuple[float, float]]) -> tuple[list[Row], list[str]]:
    good: list[Row] = []
    problems: list[str] = []
    by_page: dict[int, list[Row]] = {}
    for r in rows:
        by_page.setdefault(r.page, []).append(r)
    for page_rows in by_page.values():
        cuts = _place_cuts([w for r in page_rows for w in r.words], geo)
        for r in page_rows:
            prov = canton = None
            district = ""
            if cuts and r.words:
                cells: list[list[dict]] = [[], [], []]
                for w in r.words:
                    x = _center(w)
                    cells[0 if x < cuts[0] else 1 if x < cuts[1] else 2].append(w)
                texts = [_name_text(c) for c in cells]
                prov, canton, district = resolve_province(texts[0]), resolve_canton(texts[1]), texts[2]
            if not (prov and canton and district):
                prov, canton, district = split_place_line(r.raw)
            if not (prov and canton and district):
                # Wrapped names: read the cells left to right, each top to bottom.
                prov, canton, district = split_place_line(" ".join(w["text"] for w in sorted(r.words, key=lambda w: (round(w["x0"] / 8), w["top"]))))
            if not (prov and canton and district):
                problems.append(f"page {r.page}: cannot read the place «{r.raw}»")
                continue
            if CANTON_TO_PROVINCE[canton] != prov:
                problems.append(f"page {r.page}: canton «{canton}» is not in {prov} («{r.raw}»)")
                continue
            r.province, r.canton, r.district = prov, canton, district
            good.append(r)
    return good, problems


# ── Pages ─────────────────────────────────────────────────────────────────────

def _header_lines(lines: list[tuple[float, list[dict]]], first_row: float) -> list[tuple[float, list[dict]]]:
    """The lines just above the first row, stopping at the table title or a wide gap."""
    picked: list[tuple[float, list[dict]]] = []
    prev = first_row
    for y, ws in reversed([(y, ws) for y, ws in lines if y < first_row - 3]):
        text = normalise(" ".join(w["text"] for w in ws))
        if any(s in text for s in STOP_LINE):
            break
        if picked and prev - y > 16:
            break
        picked.append((y, ws))
        prev = y
    return list(reversed(picked))


TITLE_WORDS = ("tasa", "ley", "asalto", "aalto", "tacha", "sexual", "infraccion", "delito")


def _looks_like_titles(cols: list[Column]) -> bool:
    """True when the text above the columns is a real table header, not a stray line."""
    labelled = [c.label for c in cols if c.label]
    if len(labelled) * 2 < len(cols):
        return False
    return any(detect_crime_type(l) or any(k in normalise(l) for k in TITLE_WORDS) for l in labelled)


def _row_borders(page, ys: list[float], left_edge: float, right_edge: float, top: float, step: float) -> list[float]:
    """
    Where each row starts and ends. Tables with ruled cells give the borders
    directly: between two rows, the border is the horizontal rule with the
    most total length (cell fills inside a cell are shorter than the grid).
    Without rules, rows meet halfway between their lines of numbers.
    """
    weight: dict[float, float] = {}
    for e in page.horizontal_edges:
        x0, x1 = max(e["x0"], left_edge - 200), min(e["x1"], right_edge)
        if x1 - x0 < 10:
            continue
        y = round((e["top"] + e["bottom"]) / 2)
        weight[y] = weight.get(y, 0.0) + (x1 - x0)

    def best(lo: float, hi: float) -> Optional[float]:
        inside = [(w, y) for y, w in weight.items() if lo + 1 < y < hi - 1]
        return max(inside)[1] if inside else None

    first = best(max(top, ys[0] - 3 * step), ys[0])
    out = [first if first is not None else max(top, ys[0] - step * 0.75)]
    for a, b in zip(ys, ys[1:]):
        y = best(a, b)
        out.append(y if y is not None else (a + b) / 2)
    last = best(ys[-1], ys[-1] + 3 * step)
    out.append(last if last is not None else ys[-1] + step * 0.75)
    return out


def _read_page(page, table_cols: Optional[list[Column]]):
    """
    Read one page. Returns (columns, rows, problems, geo_titles); columns have
    titles only when this page prints the table header.
    """
    problems: list[str] = []
    words = page.extract_words(x_tolerance=1.5, y_tolerance=2, keep_blank_chars=False, use_text_flow=True)
    lines = _lines(words)
    data = [(y, ws) for y, ws in lines if sum(_is_value(w["text"]) and not CODE_RE.match(w["text"]) for w in ws) >= 3]
    if not data:
        return None, [], [], {}

    value_words = [w for _, ws in data for w in ws if _is_value(w["text"]) and not CODE_RE.match(w["text"])]
    groups = _cluster([_center(w) for w in value_words], gap=12)
    min_hits = max(2, int(0.4 * len(data)))
    centers = [median(g) for g in groups if len(g) >= min_hits]
    if not centers:
        return None, [], [f"page {page.page_number}: no value columns"], {}
    by_col: list[list[dict]] = [[] for _ in centers]
    for w in value_words:
        i = min(range(len(centers)), key=lambda i: abs(centers[i] - _center(w)))
        if abs(centers[i] - _center(w)) <= 20:
            by_col[i].append(w)
    cuts = _cuts(by_col)
    spacing = median([b - a for a, b in zip(centers, centers[1:])]) if len(centers) > 1 else 40.0
    left_edge = min(w["x0"] for w in by_col[0]) - 4
    right_edge = max(w["x1"] for w in by_col[-1]) + spacing * 0.5

    # Titles printed above the columns on this page, if any.
    header = _header_lines(lines, data[0][0])
    labels: list[list[dict]] = [[] for _ in centers]
    geo: dict[str, tuple[float, float]] = {}
    used: list[dict] = []
    for _, ws in header:
        for w in ws:
            n = normalise(w["text"])
            if n in GEO_LABELS or (n.startswith("cant") and len(n) <= 7):
                geo[GEO_LABELS.get(n, "canton")] = (w["x0"], _center(w))
                used.append(w)
                continue
            x = _center(w)
            if x < left_edge - spacing * 0.6 or x > right_edge:
                continue
            labels[_column_of(x, cuts)].append(w)
            used.append(w)
    cols = [Column(c, re.sub(r"\s+", " ", " ".join(w["text"] for _, line in _lines(ws, tol=2) for w in line)).strip()) for c, ws in zip(centers, labels)]
    has_titles = _looks_like_titles(cols)
    if not has_titles:
        geo, used = {}, []
        if table_cols is None:
            return None, [], [], {}
        # A continuation page: same layout as the first page of the table.
        if len(table_cols) != len(cols) or any(abs(a.center - b.center) > 15 for a, b in zip(table_cols, cols)):
            return None, [], [f"page {page.page_number}: columns do not match the first page of the table"], {}

    # Rows: values by column, names from the band of each row.
    ys = [y for y, _ in data]
    step = median([b - a for a, b in zip(ys, ys[1:])]) if len(ys) > 1 else 14.0
    top_limit = max((w["bottom"] for w in used), default=0.0)
    edges = _row_borders(page, ys, left_edge, right_edge, top_limit, step)
    names: list[list[dict]] = [[] for _ in data]
    for w in words:
        if w["x1"] > left_edge or _is_value(w["text"]) and not CODE_RE.match(w["text"]):
            continue
        m = _mid(w)
        for i in range(len(data)):
            if edges[i] <= m < edges[i + 1]:
                names[i].append(w)
                break

    rows: list[Row] = []
    for (y, ws), nws in zip(data, names):
        vals: list[Optional[float]] = [None] * len(centers)
        seen = [0] * len(centers)
        for w in ws:
            if not _is_value(w["text"]) or CODE_RE.match(w["text"]) or w["x0"] < left_edge or _center(w) > right_edge:
                continue
            i = _column_of(_center(w), cuts)
            seen[i] += 1
            vals[i] = None if ERR_RE.match(w["text"]) else parse_number(w["text"])
        if any(s != 1 for s in seen):
            problems.append(f"page {page.page_number} y={y:.0f}: values per column {seen} «{' '.join(w['text'] for w in ws)}»")
            continue
        code = next((w["text"] for w in nws if CODE_RE.match(w["text"])), None)
        name_words = [w for w in nws if not CODE_RE.match(w["text"])]
        raw = " ".join(w["text"] for _, line in _lines(name_words, tol=2) for w in line)
        rows.append(Row("", "", "", code, vals, page.page_number, raw=raw, words=name_words))
    return (cols if has_titles else None), rows, problems, geo


# ── Public entry point ────────────────────────────────────────────────────────

def is_district_table_page(text: str) -> bool:
    n = normalise(text)
    return "provincia" in n and "distrito" in n and "cant" in n


def read_annex(path: Path) -> Optional[AnnexTable]:
    """Read the district table of a report (all its pages). None if the report has none."""
    table_cols: Optional[list[Column]] = None
    rows: list[Row] = []
    pages: list[int] = []
    problems: list[str] = []
    geo: dict[str, tuple[float, float]] = {}
    with pdfplumber.open(path) as pdf:
        for page in pdf.pages:
            if table_cols is None and not is_district_table_page(page.extract_text() or ""):
                continue
            cols, page_rows, page_problems, page_geo = _read_page(page, table_cols)
            if table_cols is None:
                if cols is None or not page_rows:
                    continue
                table_cols = cols
            elif cols is not None and [c.label for c in cols] != [c.label for c in table_cols]:
                problems.append(f"page {page.page_number}: a second table with other columns starts here; stopped")
                break
            if page_geo:
                geo = page_geo
            if page_rows:
                pages.append(page.page_number)
            rows.extend(page_rows)
            problems.extend(page_problems)
    if table_cols is None:
        return None
    good, place_problems = _assign_places(rows, geo)
    problems.extend(place_problems)
    unlabeled = [i + 1 for i, c in enumerate(table_cols) if not c.label]
    if unlabeled:
        problems.append(f"columns without a title: {unlabeled}")
    skipped = len(rows) - len(good) + sum(1 for p in problems if "values per column" in p)
    return AnnexTable(path.name, table_cols, good, pages, problems, skipped)


if __name__ == "__main__":
    import sys

    for arg in sys.argv[1:]:
        t = read_annex(Path(arg))
        if t is None:
            print(f"{arg}: no district table")
            continue
        print(f"\n{t.file}: pages {t.pages[0]}-{t.pages[-1]}, {len(t.rows)} rows read, {t.skipped} skipped ({t.read_share:.1%} read)")
        for c in t.columns:
            print(f"   column @{c.center:5.0f}: {c.label}")
        for p in t.problems[:10]:
            print("   PROBLEM", p)
        for r in t.rows[:2]:
            print("   ", r.province, "|", r.canton, "|", r.district, "|", r.code, r.values)
