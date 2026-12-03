"""
District population by year, from INEC's subnational estimates and projections.

Source: Instituto Nacional de Estadística y Censos (INEC), "Estimaciones y proyecciones
de población subnacionales 2000-2050" (2025, based on the 2022 census), kit de cuadros:
https://inec.cr/estadisticas-fuentes/estadisticas-demograficas
(file: https://stinecdtiprod01.blob.core.windows.net/inec/admin.inec.cr/2026-09/repoblaceppsubnaciokitcuadros2000-2050%20%2817%29_0.xlsx)

Table C5 gives the total population of each district on 30 June of every year:
estimates up to 2022, projections from 2023. District codes are the same as in
src/lib/dta.json.

  python scripts/inec_poblacion.py <kit.xlsx>

Output: public/data/casos/inec_poblacion_distritos.json (only the years the site uses).
Needs openpyxl (pip install openpyxl). The weekly job does not run this: the
numbers only change when INEC publishes a new edition.
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

import openpyxl

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "data" / "casos" / "inec_poblacion_distritos.json"
YEARS = list(range(2015, 2031))


def main() -> None:
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    wb = openpyxl.load_workbook(sys.argv[1], read_only=True, data_only=True)
    ws = wb["C5"]
    districts: dict[str, dict] = {}
    year_cols: dict[int, int] = {}
    for row in ws.iter_rows(values_only=True):
        first = row[0]
        # Each block of years starts with a row of years; the "Total" columns come first.
        if first is None and isinstance(row[1], (int, float)) and 1990 < row[1] < 2100:
            year_cols = {}
            for j in range(1, len(row)):
                if row[j] is None:
                    break
                year_cols[j] = int(row[j])
            continue
        if isinstance(first, str) and re.match(r"^\d{5}_", first.strip()):
            code, name = first.strip().split("_", 1)
            d = districts.setdefault(code, {"name": name.strip(), "pop": {}})
            for j, y in year_cols.items():
                v = row[j]
                if isinstance(v, (int, float)) and y in YEARS:
                    d["pop"][y] = round(float(v))
    missing = [c for c, d in districts.items() if len(d["pop"]) != len(YEARS)]
    if missing:
        sys.exit(f"Some districts lack years: {missing[:10]}")
    total = {y: sum(d["pop"][y] for d in districts.values()) for y in (YEARS[0], 2022, YEARS[-1])}
    print(f"{len(districts)} districts; country total {total}")
    out = {
        "source": "Instituto Nacional de Estadística y Censos (INEC), Estimaciones y proyecciones de "
                  "población subnacionales 2000-2050 (2025), cuadro C5",
        "url": "https://inec.cr/estadisticas-fuentes/estadisticas-demograficas",
        "note": "Total population of each district on 30 June: estimates up to 2022, projections from 2023. "
                "'pop' follows the order of 'years'.",
        "years": YEARS,
        "districts": {c: {"name": d["name"], "pop": [d["pop"][y] for y in YEARS]} for c, d in sorted(districts.items())},
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"Wrote {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
