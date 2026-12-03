#!/usr/bin/env python3
"""
Unified Document Scanner & Normalizer for Atlas Criminalidad CR.

Scans:
  1. Local documents in public/data/sources/ (.pdf, .xlsx, .xls, .docx)
  2. Cached/downloaded statistical annex PDFs in public/data/pdfs/
  3. Existing raw Excel JSONs in public/data/raw/ (excluding _pdf.json and known bad duplicates)
  4. OIJ case records in public/data/casos/ (robbery, theft and homicide; see case_records.py)

Produces:
  - public/data/crimes.json (clean, deduplicated, unit-segregated dataset)
  - public/data/manifest.json (updated file inventory)
  - public/data/audit_report.json (per-file extraction diagnostics)
  - public/data/raw/<name>_pdf.json (clean per-PDF extracted records)

Usage:
  python scripts/scan_documents.py
  python scripts/scan_documents.py --download-all    (every PDF in the manifest; npm run extract-pdfs)
  python scripts/scan_documents.py --download-pdfs   (only PRIORITY_ANNEX_PDFS)

Every PDF in public/data/pdfs/ is read, and that folder is not in the repository:
a fresh copy needs --download-all to build the published data (the 2016 OIJ
tables, for one, are not in PRIORITY_ANNEX_PDFS).
"""

import argparse
import datetime
import json
import re
import sys
from collections import defaultdict
from pathlib import Path
from typing import Any, Optional

import pdfplumber
import requests

from cr_geo import (
    CANTON_TO_PROVINCE,
    KNOWN_PROVINCES,
    PROVINCES,
    canonical_place_name,
    detect_crime_type,
    detect_period,
    detect_province,
    detect_unit,
    detect_year,
    infer_province_from_canton,
    is_junk_label,
    normalise,
    parse_number,
)
from annex_repair import build_annex
import case_records

# Ensure unbuffered output on Windows
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)

ROOT_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT_DIR / "public" / "data"
RAW_DIR = DATA_DIR / "raw"
PDF_DIR = DATA_DIR / "pdfs"
SOURCES_DIR = DATA_DIR / "sources"
MANIFEST_PATH = DATA_DIR / "manifest.json"
CRIMES_PATH = DATA_DIR / "crimes.json"
AUDIT_PATH = DATA_DIR / "audit_report.json"

HEADERS = {"User-Agent": "OIJ-Atlas-Scanner/2.0"}

# Known superseded / erroneous files in Observatorio that must be excluded:
# - anexo_estadistico_oij_21_0.json: early 2021 upload with rates 10x inflated (per 100k mislabeled as 10k),
#   superseded by anexo_estadistico_oij_2021.json.
EXCLUDED_FILENAMES = {
    "anexo_estadistico_oij_21_0.json",
    "anexo_estadistico_oij_21_0.xls",
    "anexo_estadistico_oij_21_0.xlsx",
    # Thematic / subset reports (not full provincial/canton crime totals)
    "algunos_datos_y_acercamiento_a_la_violencia_en_el_sector_de_juventudes_2016_0.pdf",
    "analisis_homicidios_dolosos_y_delincuencia_organizada_0.pdf",
    "12-compendio_comesco_0.pdf",
    "20-informe1_0.pdf",
    "Violencia_contra_las_mujeres_2020_2022_1.pdf",
    "violencia_contra_mujeres_2015-2017_1.pdf",
}

# Primary statistical annex PDFs from Observatorio (2023-2026) that contain
# structured province/canton/district tables.
PRIORITY_ANNEX_PDFS = [
    "ATLAS 2025_total_1.pdf",
    "ATLAS MSP 2025_1.pdf",
    "ATLAS I-2025_y_anexo.pdf",
    "ATLAS 2024_Y_ANEXO_0.pdf",
    "ATLAS Y ANEXO MSP 2024.pdf",
    "ANEXO_ESTADISTICO_I_SEMESTRE_2024.pdf",
    "Anexo OIJ 2023.pdf",
    "ANEXO ESTADÍSTICO ATLAS DE APREHENSIONES MSP 2023.pdf",
]


# ── Generic Table Extractor (shared by Excel, PDF, and Word) ──────────────────

def find_header_and_geo_cols(rows: list[list[Any]]) -> tuple[int, dict[int, str], Optional[int], Optional[int], Optional[int]]:
    """
    Scan the first 15 rows to locate:
      - header_idx: row with the most distinct crime columns
      - crime_cols: {col_idx: canonical_crime_type} (keeps ALL crime columns;
        caller aggregates sub-types per row)
      - prov_col, canton_col, district_col
    """
    best_idx = -1
    best_cols: dict[int, str] = {}
    best_score = 0

    for i, row in enumerate(rows[:15]):
        if not row:
            continue
        col_map: dict[int, str] = {}
        for j, cell in enumerate(row):
            if cell is None:
                continue
            ct = detect_crime_type(str(cell))
            if ct:
                col_map[j] = ct
        unique_types = len(set(col_map.values()))
        # Prefer rows with at least 2 crime columns (or 1 if it also has geo headers)
        has_geo = any(
            normalise(str(c)) in {"provincia", "canton", "distrito", "provincia y canton"}
            for c in row if c is not None
        )
        score = unique_types * 10 + (5 if has_geo else 0)
        if unique_types >= 1 and score > best_score:
            best_score = score
            best_idx = i
            best_cols = col_map

    if best_idx == -1 or not best_cols:
        return -1, {}, None, None, None

    header_row = rows[best_idx]
    prov_col: Optional[int] = None
    canton_col: Optional[int] = None
    district_col: Optional[int] = None

    for j, cell in enumerate(header_row):
        if cell is None:
            continue
        h = normalise(str(cell))
        if h == "provincia" and prov_col is None:
            prov_col = j
        elif ("canton" in h or h == "provincia y canton") and canton_col is None:
            canton_col = j
        elif "distrit" in h and district_col is None:
            district_col = j

    # Fallback if no explicit geo headers found: first non-numeric text column
    if prov_col is None and canton_col is None and district_col is None:
        first_crime_col = min(best_cols.keys())
        if first_crime_col >= 3:
            prov_col, canton_col, district_col = 0, 1, 2
        elif first_crime_col == 2:
            canton_col, district_col = 0, 1
        elif first_crime_col == 1:
            canton_col = 0

    return best_idx, best_cols, prov_col, canton_col, district_col


def extract_records_from_table(
    rows: list[list[Any]],
    source: str,
    year: int,
    period: str,
    unit: str,
    context_text: str = "",
    inherited_schema: Optional[tuple[dict[int, str], Optional[int], Optional[int], Optional[int]]] = None,
) -> tuple[list[dict[str, Any]], Optional[tuple[dict[int, str], Optional[int], Optional[int], Optional[int]]]]:
    """
    Extract normalized, sub-type-aggregated crime records from a 2D table.
    Returns (records, detected_schema) so multi-page PDF tables can carry
    header schemas onto continuation pages that omit the header row.
    """
    header_idx, crime_cols, prov_col, canton_col, district_col = find_header_and_geo_cols(rows)
    if header_idx == -1 or not crime_cols:
        if inherited_schema is not None:
            crime_cols, prov_col, canton_col, district_col = inherited_schema
            header_idx = -1  # all rows are data rows
        else:
            return [], None

    active_schema = (crime_cols, prov_col, canton_col, district_col)

    # Check if table title/rows override unit or period
    pre_header_text = " ".join(
        str(c) for r in rows[: max(0, header_idx + 1)] for c in (r or []) if c is not None
    )
    full_ctx = f"{context_text} {pre_header_text}"
    effective_unit = detect_unit(full_ctx, default=unit)
    effective_period = detect_period(full_ctx) if period == "Anual" else period
    effective_year = detect_year(pre_header_text) or year

    records: list[dict[str, Any]] = []
    current_province: Optional[str] = None
    current_canton: Optional[str] = None

    for row in rows[header_idx + 1 :]:
        if not row or all(c is None or str(c).strip() == "" for c in row):
            continue

        # Read geo columns
        raw_prov = str(row[prov_col]).strip() if prov_col is not None and prov_col < len(row) and row[prov_col] is not None else ""
        raw_canton = str(row[canton_col]).strip() if canton_col is not None and canton_col < len(row) and row[canton_col] is not None else ""
        raw_dist = str(row[district_col]).strip() if district_col is not None and district_col < len(row) and row[district_col] is not None else ""

        # Clean linebreaks in PDF cells
        raw_prov = re.sub(r"\s+", " ", raw_prov).strip()
        raw_canton = re.sub(r"\s+", " ", raw_canton).strip()
        raw_dist = re.sub(r"\s+", " ", raw_dist).strip()

        # Check if row has any numeric crime values
        row_values: dict[str, float] = {}
        for col_idx, crime_type in crime_cols.items():
            if col_idx >= len(row):
                continue
            val = parse_number(row[col_idx])
            if val is not None:
                # Aggregate sub-types (e.g. Asalto + Robo + Robo de Vehiculo -> robo)
                row_values[crime_type] = round(row_values.get(crime_type, 0.0) + val, 4)

        # Case 1: Explicit 3-column layout (Provincia, Canton, Distrito)
        if prov_col is not None:
            if is_junk_label(raw_prov) and not raw_canton and not raw_dist:
                continue
            prov = detect_province(raw_prov) or current_province
            if not prov:
                prov = infer_province_from_canton(raw_canton)
            if not prov:
                continue
            current_province = prov

            canton = raw_canton if raw_canton and not is_junk_label(raw_canton) else None
            if canton:
                current_canton = canton
                # Verify province against canton dictionary when possible
                inferred = infer_province_from_canton(canton)
                if inferred:
                    prov = inferred
                    current_province = inferred
            elif raw_dist:
                canton = current_canton

            district = raw_dist if raw_dist and not is_junk_label(raw_dist) else None

        # Case 2: 2-column layout (Canton, Distrito) — standard OIJ/MSP Excel layout
        elif canton_col is not None and district_col is not None:
            if raw_canton and is_junk_label(raw_canton):
                continue
            if raw_dist and is_junk_label(raw_dist) and not row_values:
                # e.g. ["San José", "Nivel"] header row
                prov_check = detect_province(raw_canton)
                if prov_check:
                    current_province = prov_check
                    current_canton = None
                continue

            if raw_canton:
                prov_check = detect_province(raw_canton)
                # Province header row ONLY when district is empty AND no numeric values on row
                if prov_check and not raw_dist and not row_values:
                    current_province = prov_check
                    current_canton = None
                    continue

                # Canton + first district row (including central cantons like San José / Carmen)
                inferred = infer_province_from_canton(raw_canton)
                if inferred:
                    current_province = inferred
                elif prov_check:
                    current_province = prov_check

                current_canton = raw_canton
                canton = current_canton
                district = raw_dist if raw_dist and not is_junk_label(raw_dist) else None
            else:
                # Subsequent district row with empty canton cell
                if not current_canton or not raw_dist or is_junk_label(raw_dist):
                    continue
                canton = current_canton
                district = raw_dist

            prov = current_province
            if not prov:
                continue

        # Case 3: Single geo column (province-level or canton-level summary)
        else:
            label = raw_canton or raw_dist or raw_prov
            if not label or is_junk_label(label):
                continue
            prov_check = detect_province(label)
            if prov_check and not row_values:
                current_province = prov_check
                continue
            if prov_check and row_values:
                prov = prov_check
                canton = None
                district = None
            else:
                inferred = infer_province_from_canton(label)
                prov = inferred or current_province
                if not prov:
                    continue
                canton = label
                district = None

        if not row_values or prov not in KNOWN_PROVINCES:
            continue

        # Emit one aggregated record per crimeType for this geographic row
        norm_canton = canonical_place_name(canton, is_canton=True) if canton else None
        norm_district = canonical_place_name(district, is_canton=False) if district else None
        for crime_type, total_val in row_values.items():
            if total_val <= 0:
                continue
            records.append(
                {
                    "year": effective_year,
                    "period": effective_period,
                    "province": prov,
                    "canton": norm_canton,
                    "district": norm_district,
                    "crimeType": crime_type,
                    "count": total_val,
                    "unit": effective_unit,
                    "source": source,
                }
            )

    return records, active_schema


# ── Format-Specific Scanners ──────────────────────────────────────────────────

# Official spreadsheets whose column titles sit over the wrong columns. Each
# column was matched to its crime by comparing it with the same districts in
# other years (level and order). Keys are the printed titles, values the titles
# of what the column really holds.
HEADER_FIXES: dict[str, dict[str, str]] = {
    # MSP 2021: the "Armas" column holds drug cases (median 78 per 10 000, like
    # every other year's drugs; order agreement 0.70 to 0.83 with 2018 and 2022),
    # and the "Violencia Domestica" column holds weapons (median 3.9, like the
    # usual 4 to 5). The other two are domestic violence and violence against
    # women, but those two follow each other too closely to be sure which is
    # which, so they stay marked doubtful (SOURCE_FLAGS below).
    "anexo_msp_2021_0.json": {
        "violencia domestica": "Armas y Explosivos",
        "armas y explosivos": "Psicotrópicos",
        "penalizacion violencia": "Violencia Doméstica",
        "psicotropicos": "Penalización Violencia",
    },
}

SOURCE_FLAGS: list[dict[str, Any]] = [
    {
        "year": 2021,
        "period": "Anual",
        "crimeType": crime,
        "source": "anexo_msp_2021_0.json",
        "reason": (
            "En la hoja oficial del MSP de 2021 los títulos de las columnas están en otro orden. "
            "Reordenamos drogas y armas con seguridad, pero violencia doméstica y violencia contra "
            "las mujeres se parecen tanto que no podemos asegurar cuál es cuál."
        ),
    }
    for crime in ("violencia_domestica", "penalizacion_violencia")
]


def _fix_headers(name: str, rows: list[Any]) -> list[Any]:
    fixes = HEADER_FIXES.get(name)
    if not fixes:
        return rows
    out = []
    for row in rows:
        if isinstance(row, list) and sum(1 for c in row if isinstance(c, str) and normalise(c) in fixes) >= 3:
            row = [fixes.get(normalise(c), c) if isinstance(c, str) else c for c in row]
        out.append(row)
    return out


def scan_excel_json(path: Path, meta: dict[str, Any]) -> list[dict[str, Any]]:
    data = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        return []
    year = meta.get("year") or detect_year(path.name) or 2022
    title = meta.get("title", path.name)
    records: list[dict[str, Any]] = []
    for sheet_name, rows in data.items():
        if not isinstance(rows, list):
            continue
        period = detect_period(f"{path.name} {sheet_name} {title}")
        recs, _ = extract_records_from_table(
            _fix_headers(path.name, rows),
            source=path.name,
            year=year,
            period=period,
            unit="rate_per_10k",
            context_text=f"{title} {sheet_name}",
        )
        records.extend(recs)
    return records


def scan_excel_binary(path: Path) -> list[dict[str, Any]]:
    year = detect_year(path.name) or datetime.datetime.now().year
    records: list[dict[str, Any]] = []
    ext = path.suffix.lower()

    if ext == ".xlsx":
        import openpyxl
        wb = openpyxl.load_workbook(path, data_only=True, read_only=True)
        for sheet_name in wb.sheetnames:
            ws = wb[sheet_name]
            rows = [list(r) for r in ws.iter_rows(values_only=True)]
            period = detect_period(f"{path.name} {sheet_name}")
            recs, _ = extract_records_from_table(
                rows, source=path.name, year=year, period=period,
                unit="rate_per_10k", context_text=sheet_name,
            )
            records.extend(recs)
        wb.close()
    elif ext == ".xls":
        import xlrd
        wb = xlrd.open_workbook(str(path))
        for sheet_name in wb.sheet_names():
            ws = wb.sheet_by_name(sheet_name)
            rows = [ws.row_values(r) for r in range(ws.nrows)]
            period = detect_period(f"{path.name} {sheet_name}")
            recs, _ = extract_records_from_table(
                rows, source=path.name, year=year, period=period,
                unit="rate_per_10k", context_text=sheet_name,
            )
            records.extend(recs)
    return records


def scan_docx_file(path: Path) -> list[dict[str, Any]]:
    import docx
    doc = docx.Document(str(path))
    full_text = "\n".join(p.text for p in doc.paragraphs[:30] if p.text.strip())
    year = detect_year(f"{path.name} {full_text}") or datetime.datetime.now().year
    period = detect_period(f"{path.name} {full_text}")
    unit = detect_unit(full_text, default="count")

    records: list[dict[str, Any]] = []
    for tbl in doc.tables:
        rows = [[cell.text.strip() for cell in row.cells] for row in tbl.rows]
        if len(rows) < 3:
            continue
        recs, _ = extract_records_from_table(
            rows, source=path.name, year=year, period=period,
            unit=unit, context_text=full_text,
        )
        records.extend(recs)
    return records


def parse_text_annex_lines(
    page_text: str,
    col_types: list[str],
    has_code: bool,
    source: str,
    year: int,
    period: str,
    unit: str,
) -> list[dict[str, Any]]:
    """
    Fallback parser for borderless 3-column PDF annexes where pdfplumber
    extract_tables() misses gridlines. Uses canonical PROVINCES + CANTON_TO_PROVINCE
    to split multi-word province/canton/district names cleanly.
    """
    records: list[dict[str, Any]] = []
    # Sort province & canton keys longest-first for greedy prefix matching
    prov_keys = sorted(PROVINCES.keys(), key=len, reverse=True)
    canton_keys = sorted(CANTON_TO_PROVINCE.keys(), key=len, reverse=True)
    num_re = re.compile(r"^\d[\d.,]*$")
    code_re = re.compile(r"^\d{5}$")
    cat_words = {"muy", "alto", "medio", "bajo"}

    for raw_line in page_text.splitlines():
        line = re.sub(r"\s+", " ", raw_line).strip()
        if not line:
            continue
        tokens = line.split(" ")
        # Strip trailing category words (MUY ALTO, BAJO, etc.)
        while tokens and normalise(tokens[-1]) in cat_words:
            tokens.pop()

        # Collect trailing numeric tokens
        nums: list[float] = []
        while tokens and num_re.match(tokens[-1]) and len(nums) < len(col_types):
            val = parse_number(tokens.pop())
            if val is not None:
                nums.append(val)
            else:
                break
        if len(nums) != len(col_types):
            continue
        nums.reverse()

        # Optional 5-digit district code before numeric columns
        if has_code:
            if tokens and code_re.match(tokens[-1]):
                tokens.pop()
            else:
                continue

        geo_str = " ".join(tokens)
        norm_geo = normalise(geo_str)

        # Match province prefix
        matched_prov = None
        rest = ""
        for pk in prov_keys:
            if norm_geo.startswith(pk + " "):
                matched_prov = PROVINCES[pk]
                rest = norm_geo[len(pk) + 1 :].strip()
                break
        if not matched_prov or not rest:
            continue

        # Match canton prefix
        matched_canton = None
        dist_str = ""
        for ck in canton_keys:
            if rest.startswith(ck + " "):
                matched_canton = canonical_place_name(ck, is_canton=True)
                dist_str = rest[len(ck) + 1 :].strip()
                break
        if not matched_canton or not dist_str or is_junk_label(dist_str):
            continue

        norm_dist = canonical_place_name(dist_str, is_canton=False)
        row_values: dict[str, float] = {}
        for ct, val in zip(col_types, nums):
            row_values[ct] = round(row_values.get(ct, 0.0) + val, 4)

        for ct, total_val in row_values.items():
            if total_val <= 0:
                continue
            records.append(
                {
                    "year": year,
                    "period": period,
                    "province": matched_prov,
                    "canton": matched_canton,
                    "district": norm_dist,
                    "crimeType": ct,
                    "count": total_val,
                    "unit": unit,
                    "source": source,
                }
            )
    return records


def detect_text_annex_schema(page_text: str) -> Optional[tuple[list[str], bool]]:
    """Detect column crime types for known borderless OIJ/MSP annex layouts."""
    n = normalise(page_text)
    if "provincia" not in n or "distrit" not in n:
        return None
    if "homicidio" in n and "asalto" in n and "tacha" in n:
        # OIJ 2025 total annex: 10 columns
        return (
            ["homicidio", "violacion", "robo", "robo", "robo", "robo", "hurto", "hurto", "robo", "robo"],
            False,
        )
    if "psicotrop" in n and "armas" in n and "violencia" in n and "domestica" in n and ("lpvcm" in n or "lvcm" in n):
        has_code = "codigo" in n
        # Order differs between 2024 (VD, Armas, Psicotropicos, LVcM) and 2025 (Psicotropicos, Armas, VD, LPVCM)
        if n.find("psicotrop") < n.find("armas"):
            return (["narcotrafico", "armas", "violencia_domestica", "penalizacion_violencia"], has_code)
        return (["violencia_domestica", "armas", "narcotrafico", "penalizacion_violencia"], has_code)
    return None


def scan_pdf_file(path: Path, meta: Optional[dict[str, Any]] = None) -> list[dict[str, Any]]:
    meta = meta or {}
    title = meta.get("title", path.name)
    base_year = meta.get("year") or detect_year(f"{path.name} {title}") or 2024
    base_period = detect_period(f"{path.name} {title}")
    source = path.stem

    records: list[dict[str, Any]] = []
    last_schema = None
    last_text_schema: Optional[tuple[list[str], bool]] = None
    try:
        with pdfplumber.open(path) as pdf:
            for page in pdf.pages:
                page_text = page.extract_text() or ""
                norm_txt = normalise(page_text)

                detected_ts = detect_text_annex_schema(page_text)
                if detected_ts is not None:
                    last_text_schema = detected_ts

                if not any(kw in norm_txt for kw in ("homicidio", "asalto", "hurto", "robo", "violacion", "psicotrop", "armas", "violencia")) and last_schema is None and last_text_schema is None:
                    continue

                page_unit = detect_unit(page_text, default="rate_per_10k" if "anexo" in normalise(path.name) or "atlas" in normalise(path.name) else "count")
                page_year = detect_year(page_text[:300]) or base_year
                page_period = detect_period(page_text[:300]) if base_period == "Anual" else base_period

                page_recs: list[dict[str, Any]] = []
                tables = page.extract_tables()
                if tables:
                    for tbl in tables:
                        if not tbl or len(tbl) < 2:
                            continue
                        recs, schema = extract_records_from_table(
                            tbl,
                            source=source,
                            year=page_year,
                            period=page_period,
                            unit=page_unit,
                            context_text=f"{title} {page_text[:400]}",
                            inherited_schema=last_schema,
                        )
                        if schema is not None:
                            last_schema = schema
                        page_recs.extend(recs)

                # Fallback for borderless text-aligned annex pages
                if not page_recs and last_text_schema is not None:
                    col_types, has_code = last_text_schema
                    page_recs = parse_text_annex_lines(
                        page_text, col_types, has_code, source, page_year, page_period, page_unit
                    )

                records.extend(page_recs)
    except Exception as e:
        print(f"  WARN {path.name}: failed to parse PDF ({e})")
    return records


# ── Download Helper ───────────────────────────────────────────────────────────

def _download_one_pdf(url: str, dest: Path) -> str:
    if dest.exists() and dest.stat().st_size > 1024:
        return "cached"
    try:
        r = requests.get(url, headers=HEADERS, timeout=(10, 25), stream=True)
        r.raise_for_status()
        tmp = dest.with_suffix(".tmp")
        with open(tmp, "wb") as f:
            for chunk in r.iter_content(65536):
                f.write(chunk)
        tmp.replace(dest)
        return f"OK ({dest.stat().st_size // 1024} KB)"
    except Exception as e:
        return f"ERR: {e}"


def download_pdfs(manifest_files: list[dict[str, Any]], all_manifest: bool = False) -> None:
    from concurrent.futures import ThreadPoolExecutor, as_completed
    from urllib.parse import unquote

    PDF_DIR.mkdir(parents=True, exist_ok=True)
    targets: list[tuple[str, str, Path]] = []
    seen: set[str] = set()

    for entry in manifest_files:
        url = entry.get("originalUrl") or ""
        if not url.lower().endswith(".pdf"):
            continue
        if not all_manifest and entry.get("reference_only"):
            continue
        pdf_name = unquote(url.split("/")[-1].split("?")[0])
        if not all_manifest and pdf_name not in PRIORITY_ANNEX_PDFS:
            continue
        if pdf_name in seen:
            continue
        seen.add(pdf_name)
        targets.append((pdf_name, url, PDF_DIR / pdf_name))

    to_fetch = [(n, u, d) for (n, u, d) in targets if not (d.exists() and d.stat().st_size > 1024)]
    print(f"  {len(targets)} target PDFs ({len(targets) - len(to_fetch)} cached, {len(to_fetch)} to download)...", flush=True)
    if not to_fetch:
        return

    with ThreadPoolExecutor(max_workers=6) as pool:
        futs = {pool.submit(_download_one_pdf, u, d): n for (n, u, d) in to_fetch}
        for fut in as_completed(futs):
            name = futs[fut]
            print(f"  [DL] {name}: {fut.result()}", flush=True)


def fix_manifest_mojibake(manifest: dict[str, Any]) -> bool:
    """Fix UTF-8 strings that were double-encoded as Latin-1 in manifest titles."""
    changed = False
    for entry in manifest.get("files", []):
        title = entry.get("title", "")
        if "Ã" in title or "Â" in title:
            try:
                fixed = title.encode("latin1").decode("utf-8")
                if fixed != title:
                    entry["title"] = fixed
                    changed = True
            except Exception:
                pass
    return changed


# ── Aggregation & Output ──────────────────────────────────────────────────────

def deduplicate_records(records: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """
    1. Deduplicate within same source by (year, period, province, canton, district, crimeType, unit, source).
    2. Deduplicate across sources for the exact same (year, period, province, canton, district, crimeType, unit),
       keeping the record from the newest/richest source.
    """
    dedup: dict[tuple, dict[str, Any]] = {}
    for r in records:
        key = (
            r["year"],
            r["period"],
            r["province"],
            r.get("canton") or "",
            r.get("district") or "",
            r["crimeType"],
            r["unit"],
        )
        # Keep the first (or higher precision / non-zero) if identical key appears across sources
        if key not in dedup:
            dedup[key] = r
    return list(dedup.values())


def synthesize_province_rates(records: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """
    District-level rate_per_10k files do not always include a province summary row.
    Synthesize clean province-level mean rates per (year, period, province, crimeType, source)
    only if no explicit province-level row exists for that key.
    """
    existing_prov_keys = {
        (r["year"], r["period"], r["province"], r["crimeType"], r["unit"])
        for r in records
        if r.get("canton") is None
    }

    groups: dict[tuple, list[float]] = defaultdict(list)
    sources: dict[tuple, str] = {}
    for r in records:
        if r["unit"] == "rate_per_10k" and r.get("canton"):
            k = (r["year"], r["period"], r["province"], r["crimeType"], "rate_per_10k")
            if k not in existing_prov_keys:
                groups[k].append(r["count"])
                sources[k] = r["source"]

    synthesized: list[dict[str, Any]] = []
    for (year, period, prov, ct, unit), vals in groups.items():
        mean_val = round(sum(vals) / len(vals), 2)
        if mean_val <= 0:
            continue
        synthesized.append(
            {
                "year": year,
                "period": period,
                "province": prov,
                "canton": None,
                "district": None,
                "crimeType": ct,
                "count": mean_val,
                "unit": unit,
                "source": sources[(year, period, prov, ct, unit)],
            }
        )
    return records + synthesized


def build_summaries(records: list[dict[str, Any]]) -> tuple[dict, dict]:
    by_province: dict[str, dict[str, float]] = {}
    by_year: dict[str, dict[str, float]] = {}

    # Prefer count records for province/year summaries if available; otherwise rate_per_10k
    prov_recs = [r for r in records if r.get("canton") is None and r["period"] == "Anual"]
    has_counts = any(r["unit"] == "count" for r in prov_recs)
    pool = [r for r in prov_recs if r["unit"] == ("count" if has_counts else "rate_per_10k")]

    for r in pool:
        p = r["province"]
        y = str(r["year"])
        ct = r["crimeType"]
        by_province.setdefault(p, {})
        by_province[p][ct] = round(by_province[p].get(ct, 0.0) + r["count"], 2)
        by_year.setdefault(y, {})
        by_year[y][ct] = round(by_year[y].get(ct, 0.0) + r["count"], 2)

    return by_province, by_year


def main() -> None:
    parser = argparse.ArgumentParser(description="Unified Atlas Criminalidad CR document scanner")
    parser.add_argument("--download-pdfs", action="store_true", help="Download priority annex PDFs from manifest")
    parser.add_argument("--download-all", action="store_true", help="Download all non-reference PDFs from manifest")
    args = parser.parse_args()

    RAW_DIR.mkdir(parents=True, exist_ok=True)
    SOURCES_DIR.mkdir(parents=True, exist_ok=True)
    PDF_DIR.mkdir(parents=True, exist_ok=True)

    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8")) if MANIFEST_PATH.exists() else {"files": []}
    if fix_manifest_mojibake(manifest):
        MANIFEST_PATH.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    manifest_files = manifest.get("files", [])
    manifest_by_name = {f["filename"]: f for f in manifest_files}

    if args.download_all:
        print("\nDownloading all non-reference PDFs from manifest (/fuentes)...")
        download_pdfs(manifest_files, all_manifest=True)
    elif args.download_pdfs:
        print("\nDownloading priority statistical annex PDFs...")
        download_pdfs(manifest_files, all_manifest=False)

    all_records: list[dict[str, Any]] = []
    audit_files: list[dict[str, Any]] = []
    source_count = 0

    # 1. Scan raw Excel JSONs
    excel_jsons = sorted(
        f for f in RAW_DIR.glob("*.json")
        if not f.name.endswith("_pdf.json") and f.name not in EXCLUDED_FILENAMES
    )
    print(f"\n[1/4] Scanning {len(excel_jsons)} raw Excel JSON file(s)...")
    for f in excel_jsons:
        meta = manifest_by_name.get(f.name, {})
        recs = scan_excel_json(f, meta)
        all_records.extend(recs)
        if recs:
            source_count += 1
        provs = sorted({r["province"] for r in recs})
        years = sorted({r["year"] for r in recs})
        units = sorted({r["unit"] for r in recs})
        print(f"  OK {f.name}: {len(recs)} records | years={years} | units={units} | provs={len(provs)}/7")
        audit_files.append({
            "file": f.name, "type": "excel_json", "records": len(recs),
            "years": years, "units": units, "provinces": len(provs),
        })

    # 2. Scan PDFs in public/data/pdfs/
    pdf_files = sorted(
        f for f in PDF_DIR.glob("*.pdf")
        if f.name not in EXCLUDED_FILENAMES
    )
    print(f"\n[2/4] Scanning {len(pdf_files)} cached PDF file(s)...")
    # The official annex tables are read column by column and every row is
    # checked against the population behind its rates (see annex_repair.py).
    annex = build_annex(PDF_DIR, [n for n in PRIORITY_ANNEX_PDFS if n not in EXCLUDED_FILENAMES])
    source_flags = SOURCE_FLAGS + [flag for res in annex.values() for flag in res.flags]
    for f in pdf_files:
        meta = manifest_by_name.get(f.name) or manifest_by_name.get(f.stem + "_pdf.json") or {}
        res = annex.get(f.name)
        recs = res.records if res else scan_pdf_file(f, meta)
        out_raw = RAW_DIR / f"{f.stem}_pdf.json"
        out_raw.write_text(json.dumps(recs, ensure_ascii=False, indent=2), encoding="utf-8")
        all_records.extend(recs)
        if recs:
            source_count += 1
        provs = sorted({r["province"] for r in recs})
        years = sorted({r["year"] for r in recs})
        units = sorted({r["unit"] for r in recs})
        print(f"  OK {f.name}: {len(recs)} records | years={years} | units={units} | provs={len(provs)}/7")
        entry = {
            "file": f.name, "type": "pdf", "records": len(recs),
            "years": years, "units": units, "provinces": len(provs),
        }
        if res:
            entry.update(checks=res.checks, notes=res.notes)
            for note in res.notes:
                print(f"     - {note}")
        audit_files.append(entry)

    # 3. Scan local files dropped into public/data/sources/ (.pdf, .xlsx, .xls, .docx)
    local_files = sorted(
        f for f in SOURCES_DIR.rglob("*")
        if f.is_file() and f.suffix.lower() in {".pdf", ".xlsx", ".xls", ".docx"}
        and f.name not in EXCLUDED_FILENAMES
    )
    print(f"\n[3/4] Scanning {len(local_files)} local document(s) in public/data/sources/...")
    for f in local_files:
        ext = f.suffix.lower()
        if ext == ".pdf":
            recs = scan_pdf_file(f)
        elif ext in {".xlsx", ".xls"}:
            recs = scan_excel_binary(f)
        elif ext == ".docx":
            recs = scan_docx_file(f)
        else:
            recs = []
        all_records.extend(recs)
        if recs:
            source_count += 1
        provs = sorted({r["province"] for r in recs})
        years = sorted({r["year"] for r in recs})
        units = sorted({r["unit"] for r in recs})
        print(f"  OK {f.name}: {len(recs)} records | years={years} | units={units} | provs={len(provs)}/7")
        audit_files.append({
            "file": str(f.relative_to(SOURCES_DIR)), "type": ext.lstrip("."), "records": len(recs),
            "years": years, "units": units, "provinces": len(provs),
        })

    # 4. Robbery, theft and homicide from the OIJ case records, counted the same way
    # every year (see case_records.py). They replace those crimes from the official
    # tables, whose definitions change from year to year; the tables stay in the
    # audit as a cross-check, and their files stay available as published.
    checked_sources = sorted(Path(n).stem for n, res in annex.items() if res.records)
    replaced_official: dict[str, Any] | None = None
    # Rows read from the official tables, before any are replaced (for the audit).
    raw_extracted = len(all_records)
    replaced_count = case_rows = 0
    if case_records.available():
        # Deduplicated like the final records, so a table read from two files counts once.
        official_case = [r for r in deduplicate_records(all_records) if r["crimeType"] in case_records.CASE_CRIMES]
        half_years = {r["year"] for r in official_case if r["period"] == "I Semestre" and r.get("district")}
        built = case_records.build(half_years)
        entry = built.audit
        entry["officialComparison"] = case_records.compare_with_official(official_case, built)
        audit_files.append(entry)
        print(f"\n[4/4] OIJ case records: {len(built.records)} district rates, years={built.years}")
        for note in entry["notes"]:
            print(f"     - {note}")
        # The official robbery and theft district values these replace. The site does
        # not show them but still needs them: when a district's robbery or theft value
        # in a table does not fit its other years, that table row may be misread, so
        # its rape value is set aside too (check 4 in src/lib/facts.ts); and a district
        # the table lists with no rape row counts as zero cases.
        row_check = ("robo", "hurto")
        replaced_official = {
            "about": "Official robbery and theft district rates from the annual tables. The site shows these "
                     "crimes from the OIJ case records instead; these rows are kept to check each official "
                     "table row and to know which districts each year's table lists.",
            "sourceFlags": [f for f in source_flags if f["crimeType"] in row_check],
            "records": [r for r in official_case
                        if r["period"] == "Anual" and r.get("district") and r["crimeType"] in row_check],
        }
        # How many rows of each kind of file the case records replace (Excel sources
        # end in .json, as src/lib/pipeline.ts tells them apart).
        replaced = [r for r in all_records if r["crimeType"] in case_records.CASE_CRIMES]
        entry["replacedOfficialRows"] = {
            "excel": sum(1 for r in replaced if str(r.get("source") or "").endswith(".json")),
            "pdf": sum(1 for r in replaced if not str(r.get("source") or "").endswith(".json")),
        }
        replaced_count, case_rows = len(replaced), len(built.records)
        all_records = [r for r in all_records if r["crimeType"] not in case_records.CASE_CRIMES] + built.records
        source_flags = [f for f in source_flags if f["crimeType"] not in case_records.CASE_CRIMES]
        checked_sources.append(case_records.SOURCE)
        source_count += 1
    else:
        print("\n[4/4] OIJ case records not found (run scripts/oij_casos.py and scripts/inec_poblacion.py)")

    # Deduplicate + synthesize province-level rate summaries
    deduped = deduplicate_records(all_records)
    final_records = synthesize_province_rates(deduped)
    by_province, by_year = build_summaries(final_records)

    now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z")
    output = {
        "generatedAt": now_iso,
        "sourceFiles": source_count,
        "totalRecords": len(final_records),
        "provinces": by_province,
        "yearTrend": by_year,
        # Tables (year, crime) the import checked and found broken in the official file.
        "sourceFlags": source_flags,
        # Official tables whose every row was checked against district populations,
        # and the OIJ case records (counted from the cases themselves).
        "checkedSources": checked_sources,
        # New districts the OIJ case records list on their own only from a given year
        # (before it they are counted with the district they came from).
        "districtSplits": [
            {"district": child, "from": parent, "since": since}
            for child, (parent, since) in sorted(case_records.SPLITS.items())
        ] if case_records.available() else [],
        # Official robbery and theft rows replaced by the case records (not shown on the site).
        "replacedOfficialRows": replaced_official,
        "records": final_records,
    }
    CRIMES_PATH.write_text(json.dumps(output, ensure_ascii=False, indent=2), encoding="utf-8")

    audit = {
        "generatedAt": now_iso,
        # Rows read from the official tables.
        "rawExtracted": raw_extracted,
        # Of those, the robbery, theft and homicide rows the case records replace.
        "replacedByCaseRecords": replaced_count,
        # District rates counted from the OIJ case records.
        "caseRecordRows": case_rows,
        # The rows left (raw - replaced + case records) once repeated rows are dropped.
        "afterDeduplication": len(deduped),
        "finalRecords": len(final_records),
        "sourceFlags": source_flags,
        "files": audit_files,
    }
    AUDIT_PATH.write_text(json.dumps(audit, ensure_ascii=False, indent=2), encoding="utf-8")

    print(f"\nDONE -> {CRIMES_PATH.name}: {len(final_records)} records from {source_count} source(s)")
    print(f"   Years: {sorted({r['year'] for r in final_records})}")
    print(f"   Provinces: {len({r['province'] for r in final_records})}/7")
    print(f"   Cantons: {len({(r['province'], r['canton']) for r in final_records if r.get('canton')})}")
    print(f"   Districts: {len({(r['province'], r['canton'], r['district']) for r in final_records if r.get('district')})}")


if __name__ == "__main__":
    main()
