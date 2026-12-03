"""
Safety check for the weekly data update (.github/workflows/update-data.yml).

Compares the freshly built public/data/crimes.json with the published one (the
last commit) and stops the update when something was lost:

  - a source (an official table or the OIJ case records) that the published
    data has and the new data does not,
  - more than 2% of the rows of any source, or
  - a crime and year that the published data has and the new data does not.

That almost always means a download failed (the Observatorio or OIJ site was
down, or a file moved), not that the official data changed, and publishing it
would quietly remove numbers from the site. Changed values and new rows pass.

Usage: python scripts/check_update.py   (exit code 1 when something was lost)
"""
from __future__ import annotations

import json
import subprocess
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CRIMES = ROOT / "public" / "data" / "crimes.json"
MAX_DROP = 0.02


def published() -> dict | None:
    out = subprocess.run(["git", "show", "HEAD:public/data/crimes.json"], cwd=ROOT, capture_output=True)
    return json.loads(out.stdout.decode("utf-8")) if out.returncode == 0 else None


def summary(data: dict) -> tuple[Counter, set]:
    records = data.get("records") or []
    sources = Counter(str(r.get("source")) for r in records)
    crime_years = {(str(r.get("crimeType")), r.get("year")) for r in records}
    return sources, crime_years


def main() -> int:
    old = published()
    if old is None:
        print("No published crimes.json to compare with: nothing to check.")
        return 0
    old_sources, old_years = summary(old)
    new_sources, new_years = summary(json.loads(CRIMES.read_text(encoding="utf-8")))

    problems = []
    for source, n in sorted(old_sources.items()):
        m = new_sources.get(source, 0)
        if m == 0:
            problems.append(f"source lost: {source} ({n} rows)")
        elif m < n * (1 - MAX_DROP):
            problems.append(f"source shrank: {source} ({n} -> {m} rows)")
    for crime, year in sorted(old_years - new_years, key=str):
        problems.append(f"crime and year lost: {crime} {year}")

    print(
        f"Published: {sum(old_sources.values())} rows from {len(old_sources)} sources. "
        f"New: {sum(new_sources.values())} rows from {len(new_sources)} sources."
    )
    if problems:
        print("Stopping the update: the new data lost numbers the site publishes.")
        for p in problems:
            print("  - " + p)
        return 1
    print("Nothing was lost.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
