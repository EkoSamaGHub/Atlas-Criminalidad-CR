#!/usr/bin/env python3
"""
Generate Open Knowledge Format (OKF) bundle from crimes.json.

Creates a knowledge graph of Costa Rican crime statistics as markdown files
with YAML frontmatter. Output is git-committable and agent-consumable.

Usage:
  python scripts/generate_okf.py
    --input public/data/crimes.json
    --output knowledge/costa-rica-oij
"""

import json
import argparse
from pathlib import Path
from datetime import datetime
from typing import Dict, Any
import re


def slugify(text: str) -> str:
    """Convert text to URL-safe slug."""
    text = text.lower().replace("á", "a").replace("é", "e").replace("í", "i")
    text = text.replace("ó", "o").replace("ú", "u")
    return re.sub(r"[^a-z0-9]+", "-", text).strip("-")


def write_markdown(path: Path, title: str, frontmatter: Dict[str, Any], body: str):
    """Write markdown file with YAML frontmatter."""
    path.parent.mkdir(parents=True, exist_ok=True)

    yaml_lines = ["---"]
    for key, value in frontmatter.items():
        if isinstance(value, str):
            yaml_lines.append(f'{key}: {value}')
        elif isinstance(value, list):
            yaml_lines.append(f'{key}: {json.dumps(value)}')
        else:
            yaml_lines.append(f'{key}: {value}')
    yaml_lines.append("---")

    content = "\n".join(yaml_lines) + "\n\n" + body
    path.write_text(content, encoding="utf-8")
    print(f"[+] {path}")


def calculate_percent_of_total(value: int, total: int) -> float:
    """Calculate percentage, handle division by zero."""
    return (value / total * 100) if total > 0 else 0


def generate_index(data: Dict, output_dir: Path):
    """Generate main index page."""
    generated_at = data.get("generatedAt", "")
    source_files = data.get("sourceFiles", 0)
    total_records = data.get("totalRecords", 0)

    provinces = list(data.get("provinces", {}).keys())
    crime_types = list(data.get("provinces", {}).get(provinces[0] if provinces else "", {}).keys())

    trend_years = sorted(int(y) for y in data.get("yearTrend", {}))
    years_label = f"{trend_years[0]}–{trend_years[-1]}" if trend_years else "n/a"

    body = f"""# Costa Rican Crime Statistics (OIJ & MSP)

Crime and police-apprehension incidence rates (per 10,000 inhabitants) for Costa Rica, across all seven provinces. Robbery, theft and homicide are counted from the OIJ open-data case records (CC BY 4.0) and divided by INEC district populations, the same way every year; rape and the Ministerio de Seguridad Pública (MSP) figures come from the official OIJ and MSP statistical annexes.

## Data Coverage
- **Time period**: {years_label}
- **Metric**: Incidence rate per 10,000 inhabitants (`rate_per_10k`)
- **Geographic scope**: {len(provinces)} provinces
- **Crime categories**: {len(crime_types)} major types
- **Sources**: {source_files} files: the OIJ case records and official OIJ/MSP statistical annexes
- **Total records**: {total_records:,}
- **Generated**: {generated_at}

## Crime Categories
{chr(10).join(f"- [[{slugify(ct)}]]: {ct}" for ct in sorted(crime_types))}

## Provinces
{chr(10).join(f"- [[{slugify(prov)}]]: {prov}" for prov in sorted(provinces))}

## Key Datasets
- [[dataset-overview]]: Aggregated provincial/temporal breakdown
- [[methodology-notes]]: Unit & source coverage notes ({years_label})
"""

    write_markdown(
        output_dir / "index.md",
        "Costa Rican Crime Statistics (OIJ & MSP)",
        {
            "type": "dataset",
            "title": "Costa Rican Crime Statistics (OIJ & MSP)",
            "description": "Costa Rican crime incidence rates (per 10k inhabitants) by province and crime type, from OIJ case records and OIJ/MSP annexes",
            "source_org": "OIJ (open-data case records and annexes), MSP (Observatorio de la Violencia, MJP Costa Rica), INEC (population)",
            "coverage": f"{years_label} (rate_per_10k)",
            "total_records": total_records,
            "last_updated": generated_at,
            "tags": "costa-rica, crime, public-safety, c0003, oij-atlas",
        },
        body
    )


def generate_provinces(data: Dict, output_dir: Path):
    """Generate provincial profile pages."""
    provinces = data.get("provinces", {})
    crime_types = list(list(provinces.values())[0].keys()) if provinces else []

    # Calculate totals for percentage
    all_totals = {ct: sum(prov.get(ct, 0) for prov in provinces.values())
                  for ct in crime_types}

    for province, crimes in provinces.items():
        slug = slugify(province)

        # Build crime table
        crime_rows = []
        total_crimes = sum(crimes.values())
        for crime_type in sorted(crime_types):
            count = crimes.get(crime_type, 0)
            pct = calculate_percent_of_total(count, total_crimes)
            national_pct = calculate_percent_of_total(count, all_totals.get(crime_type, 0))
            crime_rows.append(f"| {crime_type} | {count:,} | {pct:.1f}% | {national_pct:.1f}% |")

        body = f"""# {province} Province

## Crime Snapshot (Latest Available Year)

| Crime Type | Count | % of Province | % of National |
|---|---|---|---|
{chr(10).join(crime_rows)}

**Total**: {total_crimes:,} crimes

## Top 3 Crime Types
{chr(10).join(
    f"- **{crime_type}**: {crimes[crime_type]:,} ({calculate_percent_of_total(crimes[crime_type], total_crimes):.1f}%)"
    for crime_type in sorted(crime_types, key=lambda ct: crimes.get(ct, 0), reverse=True)[:3]
)}

## Geographic/Contextual Notes
See parent dataset [[index]] for national context and trend analysis.
"""

        write_markdown(
            output_dir / "provinces" / f"{slug}.md",
            province,
            {
                "type": "province-profile",
                "title": f"{province} Province",
                "parent": "[[index]]",
                "tags": f"province, {slug}, costa-rica",
            },
            body
        )


def generate_crime_types(data: Dict, output_dir: Path):
    """Generate crime category pages with trends."""
    year_trend = data.get("yearTrend", {})
    provinces = data.get("provinces", {})
    crime_types = list(list(provinces.values())[0].keys()) if provinces else []

    for crime_type in crime_types:
        slug = slugify(crime_type)

        # Build trend table
        trend_rows = []
        for year in sorted(year_trend.keys()):
            year_data = year_trend[year]
            if crime_type in year_data:
                count = year_data[crime_type]
                trend_rows.append(f"| {year} | {count:,} |")

        body = f"""# {crime_type.replace("_", " ").title()}

Crime category incidence rate tracking (`rate_per_10k`, sum of provincial annual rates).

## National Trend

| Year | Sum of Provincial Rates (/10k) |
|---|---|
{chr(10).join(trend_rows)}

## Provincial Distribution (Sum of Annual Rates /10k)

| Province | Total Rate (/10k) |
|---|---|
{chr(10).join(
    f"| {prov} | {provinces[prov].get(crime_type, 0):,.2f} |"
    for prov in sorted(provinces.keys())
)}

## Analysis Notes

- Values represent incidence rates per 10,000 inhabitants (`rate_per_10k`): robbery, theft and homicide counted from the OIJ case records with INEC populations; the other crimes from the OIJ and MSP statistical annexes.
- See [[methodology-notes]] for source coverage by year.
"""

        write_markdown(
            output_dir / "crime-types" / f"{slug}.md",
            crime_type.replace("_", " ").title(),
            {
                "type": "crime-category",
                "title": crime_type.replace("_", " ").title(),
                "description": f"Crime category: {crime_type}",
                "aliases": json.dumps([crime_type, crime_type.replace("_", " ")]),
                "tags": "crime-type, costa-rica",
            },
            body
        )


def generate_trend_analysis(data: Dict, output_dir: Path):
    """Generate methodology and trend notes from clean yearTrend."""
    year_trend = data.get("yearTrend", {})
    rows = []
    for y in sorted(year_trend.keys()):
        yd = year_trend[y]
        rows.append(
            f"| {y} | {yd.get('homicidio', 0):,.2f} | {yd.get('robo', 0):,.2f} | {yd.get('hurto', 0):,.2f} | {yd.get('violacion', 0):,.2f} |"
        )

    body = f"""# Methodology & Multi-Year Coverage Notes (2016–2025)

All records in the rebuilt dataset are normalized to **incidence rates per 10,000 inhabitants** (`rate_per_10k`). Robbery, theft and homicide are counted case by case from the OIJ open-data case records (Estadísticas Policiales, CC BY 4.0) and divided by INEC district populations (estimates and projections, 2025 edition), the same way every year; the official tables changed what they count from year to year and miss some years. Rape and the MSP figures are extracted from the official OIJ and MSP statistical annexes published by the Observatorio de la Violencia (MJP Costa Rica).

## Clean Multi-Year Summary (Sum of Provincial Annual Rates /10k)

| Year | Homicidio | Robo | Hurto | Violación |
|---|---|---|---|---|
{chr(10).join(rows)}

## Key Data Quality Fixes Applied

1. **Removed erroneous 2021 duplicate (`anexo_estadistico_oij_21_0`)**: The earlier 10x spike in 2021 was caused by an unnormalized duplicate file; `anexo_estadistico_oij_2021.json` is the canonical 2021 OIJ dataset.
2. **Central canton disambiguation**: Central cantons sharing names with provinces (`San José`, `Alajuela`, `Cartago`, `Heredia`, `Puntarenas`, `Limón`) are preserved at canton/district level rather than collapsed into province totals.
3. **Spanish decimal precision**: PDF comma-decimal rates (e.g. `1262,14`, `0,4`) are preserved as floats instead of rounded or stripped into integers.
4. **2016 & 2023–2025 PDF annexes**: Extracted directly from official OIJ and MSP Atlas PDFs with 7/7 province coverage.
5. **Robbery, theft and homicide from the OIJ case records**: these replace the annex figures for those crimes (`source` = `oij_casos_por_distrito.json`; each row carries `cases` and `population`). Districts the OIJ lists on their own only from a given year are counted together with the district their cases were filed under before it.
"""

    write_markdown(
        output_dir / "trends" / "methodology-notes.md",
        "Methodology & Multi-Year Coverage Notes",
        {
            "type": "analysis",
            "title": "Methodology & Multi-Year Coverage Notes (2016–2025)",
            "parent": "[[index]]",
            "tags": "methodology, data-quality, 2016-2025, analysis",
        },
        body
    )


def main():
    parser = argparse.ArgumentParser(description="Generate OKF bundle from crimes.json")
    parser.add_argument("--input", default="public/data/crimes.json")
    parser.add_argument("--output", default="knowledge/costa-rica-oij")
    args = parser.parse_args()

    input_file = Path(args.input).resolve()
    output_dir = Path(args.output).resolve()

    if not input_file.exists():
        print(f"Error: {input_file} not found")
        return 1

    print(f"Loading {input_file}...")
    data = json.loads(input_file.read_text(encoding="utf-8"))

    print(f"Generating OKF bundle in {output_dir}...\n")

    generate_index(data, output_dir)
    generate_provinces(data, output_dir)
    generate_crime_types(data, output_dir)
    generate_trend_analysis(data, output_dir)

    print(f"\n[OK] OKF bundle generated at {output_dir}")
    return 0


if __name__ == "__main__":
    exit(main())
