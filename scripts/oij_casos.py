"""
OIJ police case records -> yearly case counts per district.

Source: Organismo de Investigación Judicial (OIJ), Estadísticas Policiales
https://pjenlinea3.poder-judicial.go.cr/estadisticasoij/ (open data, CC BY 4.0).

The OIJ publishes every reported case of six crimes (asalto, hurto, robo, robo de
vehículo, tacha de vehículo and homicidio) with its date and district. This script
asks the OIJ system for one month at a time (the whole country, all six crimes) as
an HTML table with one row per case, and counts the rows by district and crime.
The official annual tables of the Observatorio de la Violencia are built from these
same records, but they group the crimes differently from year to year; the counts
here let every year use one definition (see scan_documents.py).

  python scripts/oij_casos.py 2016-2025              download what is missing, then count
  python scripts/oij_casos.py --refresh 2024 2025    download those years again
  python scripts/oij_casos.py --auto                 weekly job: add finished years, refresh the last one

Downloads are kept in .cache/oij/<year>/<year>-<month>.html (not in git).
Output: public/data/casos/oij_casos_por_distrito.json
"""
from __future__ import annotations

import argparse
import calendar
import datetime as dt
import html
import json
import re
import sys
import time
import urllib.request
from collections import Counter
from pathlib import Path

from place_match import Places

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / ".cache" / "oij"
OUT = ROOT / "public" / "data" / "casos" / "oij_casos_por_distrito.json"

URL = "https://pjenlinea3.poder-judicial.go.cr/estadisticasoij/Home/obtenerDatosDescargas"
PAGE = "https://pjenlinea3.poder-judicial.go.cr/estadisticasoij/"
FIRST_YEAR = 2016
# Order of the numbers stored for each district.
CRIMES = ["ASALTO", "ROBO", "ROBO DE VEHICULO", "TACHA DE VEHICULO", "HURTO", "HOMICIDIO"]
# The last finished year is downloaded again when its copy is older than this.
REFRESH_DAYS = 30

ROW_RE = re.compile(r"<tr>(.*?)</tr>", re.S)
CELL_RE = re.compile(r"<t[dh][^>]*>(.*?)</t[dh]>", re.S)


def month_file(year: int, month: int) -> Path:
    return CACHE / str(year) / f"{year}-{month:02d}.html"


def complete(path: Path) -> bool:
    if not path.exists() or path.stat().st_size < 100:
        return False
    with path.open("rb") as f:
        f.seek(max(0, path.stat().st_size - 300))
        return b"</table>" in f.read()


def download_month(year: int, month: int) -> None:
    """Ask the OIJ system for one month of cases (whole country, all six crimes)."""
    last = calendar.monthrange(year, month)[1]
    query = json.dumps({
        "TN_FechaInicio": int(f"{year}{month:02d}01"),
        "TN_FechaFinal": int(f"{year}{month:02d}{last:02d}"),
        "TC_Provincias": "0",
        "TC_Cantones": "0",
        "TC_Distritos": "0",
        "TC_Delito": "1,2,3,4,5,6",
        "TC_Victima": "1,2,3,4,5",
        "TC_Modalidades": "0",
    }, separators=(",", ":"))
    # The page sends this body exactly like this (single quotes included).
    body = ("{ 'pJson': '" + query + "', 'pExtension': 'html' }").encode("utf-8")
    req = urllib.request.Request(URL, data=body, method="POST", headers={
        "Content-Type": "application/json; charset=utf-8",
        "X-Requested-With": "XMLHttpRequest",
        "Referer": PAGE,
        "User-Agent": "Mozilla/5.0 (compatible; atlas-criminalidad-cr data import)",
    })
    path = month_file(year, month)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".part")
    for attempt in range(1, 4):
        try:
            with urllib.request.urlopen(req, timeout=600) as res:
                tmp.write_bytes(res.read())
            if complete(tmp):
                tmp.replace(path)
                return
            print(f"   {year}-{month:02d}: incomplete answer, trying again ({attempt}/3)")
        except Exception as e:  # network errors: try again
            print(f"   {year}-{month:02d}: {e} ({attempt}/3)")
        time.sleep(5 * attempt)
    tmp.unlink(missing_ok=True)
    raise RuntimeError(f"could not download {year}-{month:02d}")


def count_year(year: int, places: Places) -> dict:
    """Count one year's cases by district (whole year, then January to June)."""
    idx = {c: i for i, c in enumerate(CRIMES)}
    districts: dict[int, list[int]] = {}
    by_crime = [0] * len(CRIMES)
    unplaced = [0] * len(CRIMES)
    unplaced_places: Counter = Counter()
    other_crimes: Counter = Counter()
    cases = outside = 0
    for month in range(1, 13):
        text = month_file(year, month).read_text(encoding="utf-8")
        rows = ROW_RE.findall(text)
        head = [html.unescape(c).strip() for c in CELL_RE.findall(rows[0])]
        col = {h: i for i, h in enumerate(head)}
        for row in rows[1:]:
            c = [html.unescape(x).strip() for x in CELL_RE.findall(row)]
            if len(c) != len(head):
                raise ValueError(f"{year}-{month:02d}: a row with {len(c)} cells instead of {len(head)}")
            date = c[col["Fecha"]]
            if not date.startswith(str(year)):
                outside += 1  # a handful per year carry a date outside the month asked for
                continue
            crime = c[col["Delito"]]
            if crime not in idx:
                other_crimes[crime] += 1
                continue
            cases += 1
            k = idx[crime]
            by_crime[k] += 1
            code = places.find(c[col["Canton"]], c[col["Distrito"]])
            if code is None:
                unplaced[k] += 1
                unplaced_places["|".join(c[col[x]] for x in ("Provincia", "Canton", "Distrito"))] += 1
                continue
            counts = districts.setdefault(code, [0] * (2 * len(CRIMES)))
            counts[k] += 1
            if int(date[5:7]) <= 6:
                counts[len(CRIMES) + k] += 1
    if other_crimes:
        raise ValueError(f"{year}: crimes this script does not know: {dict(other_crimes)}")
    first = min(month_file(year, m).stat().st_mtime for m in range(1, 13))
    return {
        "downloaded": dt.date.fromtimestamp(first).isoformat(),
        "cases": cases,
        "outsideYear": outside,
        "byCrime": by_crime,
        "unplaced": unplaced,
        "unplacedPlaces": dict(unplaced_places.most_common(25)),
        "districts": {str(k): v for k, v in sorted(districts.items())},
    }


def parse_years(items: list[str]) -> list[int]:
    years: list[int] = []
    for item in items:
        if "-" in item:
            a, b = item.split("-")
            years.extend(range(int(a), int(b) + 1))
        else:
            years.append(int(item))
    return sorted(set(years))


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("years", nargs="*", help="years or ranges, e.g. 2016-2025")
    ap.add_argument("--refresh", action="store_true", help="download the given years again")
    ap.add_argument("--auto", action="store_true", help="add finished years, refresh the last one")
    args = ap.parse_args()

    out = json.loads(OUT.read_text(encoding="utf-8")) if OUT.exists() else {}
    have = out.get("years", {})
    last_done = dt.date.today().year - 1
    refresh: set[int] = set()
    if args.auto:
        years = [y for y in range(FIRST_YEAR, last_done + 1) if str(y) not in have]
        last = have.get(str(last_done))
        if last and (dt.date.today() - dt.date.fromisoformat(last["downloaded"])).days > REFRESH_DAYS:
            years.append(last_done)
            refresh.add(last_done)
    else:
        years = parse_years(args.years)
        if args.refresh:
            refresh = set(years)
    years = [y for y in sorted(set(years)) if y <= last_done]
    if not years:
        print("Nothing to do.")
        return

    places = Places()
    for y in years:
        for m in range(1, 13):
            if y in refresh or not complete(month_file(y, m)):
                print(f"   downloading {y}-{m:02d}")
                download_month(y, m)
                time.sleep(1)
        have[str(y)] = count_year(y, places)
        r = have[str(y)]
        share = 100 * sum(r["unplaced"]) / max(r["cases"], 1)
        print(f"{y}: {r['cases']} cases, {len(r['districts'])} districts, "
              f"{sum(r['unplaced'])} ({share:.1f}%) without a known district")

    OUT.parent.mkdir(parents=True, exist_ok=True)
    out = {
        "source": "Organismo de Investigación Judicial (OIJ), Estadísticas Policiales (datos abiertos)",
        "url": PAGE,
        "license": "CC BY 4.0",
        "note": "Cases reported to the OIJ, counted by the date of the case and the district where it happened. "
                "For each district code (src/lib/dta.json): the counts for the whole year in the order of "
                "'crimes', then the same counts for January to June.",
        "crimes": CRIMES,
        "years": {k: have[k] for k in sorted(have)},
    }
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"Wrote {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        print(f"ERROR: {e}", file=sys.stderr)
        sys.exit(1)
