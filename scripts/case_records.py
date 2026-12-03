"""
Robbery, theft and homicide rates per district from the OIJ case records.

The official annual tables group these crimes differently from year to year (see
the notes below), so a trend line built from them mixes definitions. The OIJ
publishes every case, so here each year is counted the same way:

  robo      = asalto + robo + robo de vehículo
  hurto     = hurto + tacha de vehículo
  homicidio = homicidio

and divided by the district's population that year (INEC, 30 June), per 10,000.
Inputs, both written by their own scripts:
  public/data/casos/oij_casos_por_distrito.json   (scripts/oij_casos.py)
  public/data/casos/inec_poblacion_distritos.json (scripts/inec_poblacion.py)
"""
from __future__ import annotations

import json
from collections import defaultdict
from pathlib import Path
from typing import Any

from place_match import Places

DATA_DIR = Path(__file__).resolve().parent.parent / "public" / "data" / "casos"
CASES_PATH = DATA_DIR / "oij_casos_por_distrito.json"
POP_PATH = DATA_DIR / "inec_poblacion_distritos.json"
SOURCE = "oij_casos_por_distrito.json"

# Site crime -> OIJ crime labels that make it up.
GROUPS = {
    "robo": ["ASALTO", "ROBO", "ROBO DE VEHICULO"],
    "hurto": ["HURTO", "TACHA DE VEHICULO"],
    "homicidio": ["HOMICIDIO"],
}
CASE_CRIMES = set(GROUPS)
PERIODS = {"Anual": 0, "I Semestre": 1}

# Districts the OIJ records list on their own only from a given year, though INEC
# gives them their own population for every year. Before that year their cases
# are in a neighbouring district, so for those years the two are counted together
# (cases and population) under that district, and the other one has no figure.
# Most were created after the 2011 census: the district each came from is where
# INEC's older projections (old borders) had the people the 2025 series gives the
# new district, and the case counts move the same way when the split starts.
#   district: (district its cases were in, first year the OIJ lists it on its own)
SPLITS = {
    21602: (21601, 2019),  # Santa Rita <- Río Cuarto
    21603: (21601, 2019),  # Santa Isabel <- Río Cuarto
    21308: (21301, 2019),  # Canalete <- Upala
    60506: (60503, 2019),  # Bahía Drake <- Sierpe
    60206: (60201, 2019),  # Caldera <- Espíritu Santo (Esparza)
    70307: (70301, 2019),  # Reventazón <- Siquirres
    20214: (20208, 2019),  # San Lorenzo <- Ángeles (San Ramón)
    # Listed from mid-2017 but with few cases (29 in 2017, 10 in 2018, while
    # Guápiles peaks at 672); from 2019 it has its full share (47).
    70207: (70201, 2019),  # La Colonia <- Guápiles (Pococí)
    # An older district, but the records put almost none of its cases there until
    # 2019 (2, 0 and 5 in 2016-2018): Sabanilla falls from 78 to 43 the year
    # Sarapiquí starts at 30, and the two together stay level.
    20114: (20107, 2019),  # Sarapiquí <- Sabanilla (Alajuela)
    # Created by Ley 10055 (2021); the records list few cases there until 2024.
    61103: (61102, 2024),  # Lagunillas <- Tárcoles (Garabito)
}

# What the official atlases say they count, in their own words ("Fuentes de
# información" page). The definitions move from year to year, which is why the
# official trend lines jump; officialComparison in the audit measures it.
OFFICIAL_DEFINITIONS = {
    "2018": "Asalto, Hurto y Robo (víctima: edificación, persona, vehículo, vivienda y otros); Robo de vehículo; "
            "sin columna de tacha de vehículo.",
    "2023": "Asalto y Hurto (víctima: edificación, persona, vehículo, vivienda y otros); Robo (víctima: edificación, "
            "persona, vivienda y otros); Robo de vehículo; Tacha de vehículo aparte.",
    "2025": "Asalto (víctima: edificación, persona, vivienda); Hurto (víctima: persona); Robo (víctima: edificación, "
            "vivienda y otros); Robo de vehículo; Tacha de vehículo.",
}


class CaseRecords:
    def __init__(self) -> None:
        self.records: list[dict[str, Any]] = []
        self.audit: dict[str, Any] = {}
        self.years: list[int] = []


def available() -> bool:
    return CASES_PATH.exists() and POP_PATH.exists()


def build(half_year_years: set[int]) -> CaseRecords:
    """Rates for every district with a population, every complete year; half years on request."""
    cases = json.loads(CASES_PATH.read_text(encoding="utf-8"))
    pop = json.loads(POP_PATH.read_text(encoding="utf-8"))
    places = Places()
    crimes: list[str] = cases["crimes"]
    col = {c: i for i, c in enumerate(crimes)}
    pop_years: list[int] = pop["years"]
    out = CaseRecords()
    notes: list[str] = []
    per_year: dict[str, Any] = {}
    no_pop_cases: dict[int, int] = defaultdict(int)

    for child, (parent, _first) in SPLITS.items():
        if child not in places.by_code or parent not in places.by_code:
            raise ValueError(f"SPLITS: unknown district code {child} or {parent}")
        if places.by_code[child]["canton"] != places.by_code[parent]["canton"]:
            raise ValueError(f"SPLITS: {child} and {parent} are in different cantons")

    for ys, data in sorted(cases["years"].items()):
        year = int(ys)
        if year not in pop_years:
            notes.append(f"{year}: sin población del INEC para ese año; no se usa.")
            continue
        yi = pop_years.index(year)
        out.years.append(year)
        # Counts and population per district, with the new districts folded into
        # the one they came from before the OIJ listed them on their own.
        empty = [0] * (2 * len(crimes))
        counts_by: dict[int, list[int]] = {int(k): list(v) for k, v in data["districts"].items()}
        pop_by: dict[int, int] = {int(k): v["pop"][yi] for k, v in pop["districts"].items()}
        for child, (parent, first) in SPLITS.items():
            if year < first:
                c = counts_by.pop(child, empty)
                counts_by[parent] = [a + b for a, b in zip(counts_by.get(parent, empty), c)]
                pop_by[parent] = pop_by.get(parent, 0) + pop_by.pop(child, 0)
        periods = ["Anual"] + (["I Semestre"] if year in half_year_years else [])
        for code, p in sorted(pop_by.items()):
            place = places.by_code.get(code)
            if place is None or not p:
                continue
            counts = counts_by.get(code, empty)
            for period in periods:
                off = PERIODS[period] * len(crimes)
                for crime, labels in GROUPS.items():
                    n = sum(counts[off + col[l]] for l in labels)
                    out.records.append({
                        "year": year,
                        "period": period,
                        "province": place["province"],
                        "canton": place["canton"],
                        "district": place["district"],
                        "crimeType": crime,
                        "count": round(n * 10000 / p, 4),
                        "unit": "rate_per_10k",
                        "source": SOURCE,
                        "cases": n,
                        "population": p,
                    })
        # Cases in districts INEC has no population for (created after its tables).
        for code, counts in counts_by.items():
            if not pop_by.get(code):
                no_pop_cases[year] += sum(counts[: len(crimes)])
        per_year[ys] = {
            "cases": data["cases"],
            "withoutDistrict": sum(data["unplaced"]),
            "withoutPopulation": no_pop_cases.get(year, 0),
            "downloaded": data["downloaded"],
        }

    for y, n in sorted(no_pop_cases.items()):
        if n:
            notes.append(f"{y}: {n} casos en distritos nuevos sin población del INEC; no entran en las tasas.")
    total = sum(v["cases"] for v in per_year.values())
    unplaced = sum(v["withoutDistrict"] for v in per_year.values())
    notes.insert(0, f"{total} casos de {len(per_year)} años; {unplaced} ({100 * unplaced / max(total, 1):.1f} %) "
                    "sin distrito conocido, que no entran en las tasas por distrito.")
    out.audit = {
        "file": f"casos/{SOURCE}",
        "type": "oij_case_records",
        "records": len(out.records),
        "years": out.years,
        "units": ["rate_per_10k"],
        "provinces": 7,
        "crimes": {k: v for k, v in GROUPS.items()},
        "population": f"casos/{POP_PATH.name}",
        "perYear": per_year,
        "officialDefinitions": OFFICIAL_DEFINITIONS,
        "notes": notes,
    }
    return out


def compare_with_official(official: list[dict[str, Any]], built: CaseRecords) -> dict[str, Any]:
    """
    For each crime, period and year in both: the cases the official district rates add
    up to (rate x INEC population of the district, all the districts the table lists)
    next to the cases in the records for the whole country's districts. Shows how far
    each year's official table is from one fixed definition. The official tables used
    older population figures, so a few percent of difference is expected even when the
    definitions agree.
    """
    pop = json.loads(POP_PATH.read_text(encoding="utf-8"))
    places = Places()
    idx = {y: i for i, y in enumerate(pop["years"])}
    records: dict[tuple[str, str, int], int] = defaultdict(int)
    for r in built.records:
        records[(r["crimeType"], r["period"], r["year"])] += r["cases"]
    off: dict[tuple[str, str, int], float] = defaultdict(float)
    rows: dict[tuple[str, str, int], int] = defaultdict(int)
    for r in official:
        if not r.get("district") or r["crimeType"] not in CASE_CRIMES or r["year"] not in idx:
            continue
        code = places.find(r.get("canton") or "", r["district"])
        if code is None or str(code) not in pop["districts"]:
            continue
        key = (r["crimeType"], r["period"], r["year"])
        off[key] += float(r["count"]) * pop["districts"][str(code)]["pop"][idx[r["year"]]] / 10000
        rows[key] += 1
    out: dict[str, Any] = {}
    for key in sorted(off):
        if key not in records:
            continue
        crime, period, year = key
        out.setdefault(crime, {}).setdefault(period, {})[str(year)] = {
            "official": round(off[key]),
            "records": records[key],
            "officialDistricts": rows[key],
        }
    return out
