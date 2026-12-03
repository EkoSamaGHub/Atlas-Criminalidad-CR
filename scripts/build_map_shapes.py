"""Build the map shapes for /mapa from the official district boundaries.

Source: Instituto Geográfico Nacional (IGN), SNIT map service, layer
"DTA (Límite Distrital)" (IGN_5_CO:limitedistrital_5k), scale 1:5 000.
No fees or access constraints are listed for the service.

    python scripts/build_map_shapes.py --download <empty folder>
    python scripts/build_map_shapes.py --raw <folder>/distritos.json

Writes:
  public/data/map/provincias.json        7 provinces   (simplified to ~150 m)
  public/data/map/cantones.json          84 cantons    (~60 m)
  public/data/map/distritos-<1..7>.json  districts per province (~20 m)
  src/lib/dta.json                       the official list of districts, used by
                                         src/lib/facts.ts to name and group places

Cantons and provinces are merged from the district shapes, so all three levels
share the same borders. Isla del Coco (no residents, 500 km offshore) is left
out. Needs Node (the shapes are simplified with mapshaper, run through npx).
"""

from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
import tempfile
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "public" / "data" / "map"
DTA_FILE = ROOT / "src" / "lib" / "dta.json"
WFS_URL = (
    "https://geos.snitcr.go.cr/be/IGN_5_CO/wfs?service=WFS&version=2.0.0&request=GetFeature"
    "&typeNames=IGN_5_CO:limitedistrital_5k&outputFormat=application/json&srsName=EPSG:4326"
)
MAPSHAPER = ["npx", "-y", "mapshaper@0.8.17"]
# Label point and bounding box of every shape, rounded to about 10 m.
EACH = (
    "lx=+this.innerX.toFixed(4), ly=+this.innerY.toFixed(4), "
    "x0=+this.bounds[0].toFixed(4), y0=+this.bounds[1].toFixed(4), "
    "x1=+this.bounds[2].toFixed(4), y1=+this.bounds[3].toFixed(4)"
)


def clean_name(s: str) -> str:
    """'La  Amistad' -> 'La Amistad', 'San José O Pizote' -> 'San José o Pizote'."""
    s = re.sub(r"\s+", " ", s).strip()
    return re.sub(r" O ", " o ", s)


def to_plain(raw: Path, work: Path) -> tuple[list[list], int]:
    """Copy the layer with short property names; return the official list."""
    with raw.open(encoding="utf-8") as f:
        fc = json.load(f)
    feats, rows, version = [], [], 0
    for ft in fc["features"]:
        p = ft["properties"]
        if p["DISTRITO"] == "Isla del Coco":
            continue
        version = max(version, int(p.get("VERSIÓN") or 0))
        prov, canton, dist = clean_name(p["PROVINCIA"]), clean_name(p["CANTÓN"]), clean_name(p["DISTRITO"])
        props = {
            "code": p["CÓDIGO_DTA"],
            "ccode": p["CÓDIGO_CANTÓN"],
            "pcode": p["CÓDIGO_PROVINCIA"],
            "prov": prov,
            "canton": canton,
            "name": dist,
        }
        feats.append({"type": "Feature", "properties": props, "geometry": ft["geometry"]})
        rows.append([props["code"], props["ccode"], props["pcode"], prov, canton, dist])
    if len(feats) < 480:
        sys.exit(f"Only {len(feats)} districts in {raw}; expected about 493.")
    with work.open("w", encoding="utf-8") as f:
        json.dump({"type": "FeatureCollection", "features": feats}, f, ensure_ascii=False)
    rows.sort()
    return rows, version


def mapshaper(*args: str) -> None:
    cmd = MAPSHAPER + list(args)
    print(" ".join(cmd[3:]))
    subprocess.run(cmd, check=True, shell=sys.platform == "win32")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--raw", type=Path, help="the IGN district layer, already downloaded (GeoJSON)")
    g.add_argument("--download", type=Path, help="empty folder to download the IGN layer into")
    args = ap.parse_args()

    raw = args.raw
    if args.download:
        args.download.mkdir(parents=True, exist_ok=True)
        raw = args.download / "distritos.json"
        print("Downloading", WFS_URL)
        urllib.request.urlretrieve(WFS_URL, raw)

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp) / "distritos.json"
        rows, version = to_plain(raw, work)
        src = str(work)
        common = ["format=geojson", "extension=.json"]

        mapshaper("-i", src, "snap", "-clean",
                  "-dissolve", "pcode", "copy-fields=prov",
                  "-rename-fields", "name=prov",
                  "-simplify", "interval=150", "keep-shapes", "-clean",
                  "-each", EACH,
                  "-o", str(OUT_DIR / "provincias.json"), "precision=0.0001", *common)
        mapshaper("-i", src, "snap", "-clean",
                  "-dissolve", "ccode", "copy-fields=pcode,canton",
                  "-rename-fields", "name=canton",
                  "-simplify", "interval=60", "keep-shapes", "-clean",
                  "-each", EACH,
                  "-o", str(OUT_DIR / "cantones.json"), "precision=0.0001", *common)
        split_dir = Path(tmp) / "split"
        split_dir.mkdir()
        mapshaper("-i", src, "snap", "-clean",
                  "-simplify", "interval=20", "keep-shapes", "-clean",
                  "-each", EACH,
                  "-filter-fields", "code,ccode,pcode,name,lx,ly,x0,y0,x1,y1",
                  "-split", "pcode",
                  "-o", str(split_dir) + "/", "precision=0.00001", *common)
        for f in sorted(split_dir.glob("*.json")):
            target = OUT_DIR / f"distritos-{f.stem}.json"
            target.write_bytes(f.read_bytes())
            print("wrote", target.relative_to(ROOT))

    DTA_FILE.write_text(
        json.dumps(
            {
                "source": "Instituto Geográfico Nacional (IGN), SNIT: DTA (Límite Distrital) 1:5 000",
                "version": version,
                "fields": ["code", "ccode", "pcode", "province", "canton", "district"],
                "districts": rows,
            },
            ensure_ascii=False,
            separators=(",", ":"),
        )
        + "\n",
        encoding="utf-8",
    )
    print(f"wrote {DTA_FILE.relative_to(ROOT)}: {len(rows)} districts, version {version}")


if __name__ == "__main__":
    main()
