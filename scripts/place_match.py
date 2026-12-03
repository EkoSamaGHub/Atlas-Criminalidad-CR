"""
Match place names from any source to the official district list (src/lib/dta.json,
from the Instituto Geográfico Nacional). Same rules as officialFor() in
src/lib/facts.ts, plus the spellings the OIJ case records use.
"""
from __future__ import annotations

import json
import re
import unicodedata
from pathlib import Path

DTA_PATH = Path(__file__).resolve().parent.parent / "src" / "lib" / "dta.json"

STOPWORDS = {"de", "la", "el", "los", "las", "del", "y"}


def name_key(s: str) -> str:
    """Matching key that ignores accents, articles, punctuation and spacing (nameKey in facts.ts)."""
    s = unicodedata.normalize("NFD", s)
    s = "".join(ch for ch in s if unicodedata.category(ch) != "Mn").lower()
    s = re.sub(r"\bfco\b\.?", "francisco", s)
    s = re.sub(r"[^a-z0-9]+", " ", s).strip()
    return "".join(w for w in s.split(" ") if w and w not in STOPWORDS)


# Same pairs as PLACE_ALIASES in src/lib/facts.ts ("canton|district" matching keys).
PLACE_ALIASES = {
    "corredores|jaco": "garabito|jaco",
    "corredores|tarcoles": "garabito|tarcoles",
    "belen|rivera": "belen|ribera",
    "corredores|corredores": "corredores|corredor",
    "jimenez|pejibaye": "jimenez|pejivalle",
    "osa|drake": "osa|bahiadrake",
    "puriscal|candelaria": "puriscal|candelarita",
    "zarcero|tapezco": "zarcero|tapesco",
    "golfito|puertojimenez": "puertojimenez|puertojimenez",
    "puntarenas|monteverde": "monteverde|monteverde",
    "grecia|riocuarto": "riocuarto|riocuarto",
}

# Old canton names still used by the OIJ case records.
CANTON_ALIASES = {
    "vasquezcoronado": "vazquezcoronado",
    "leoncortes": "leoncortescastro",
    "valverdevega": "sarchi",
    "aguirre": "quepos",
}

# District spellings in the OIJ case records, each checked by hand against the official list.
OIJ_ALIASES = {
    "osa|cortes": "osa|puertocortes",
    "esparza|macacoma": "esparza|macacona",
    "upala|sanjosepizote": "upala|pizote",
    "guacimo|merecedes": "guacimo|mercedes",
    "aserri|monterry": "aserri|monterrey",
}


class Places:
    """The official district list, with a lookup by (canton, district) names."""

    def __init__(self, path: Path = DTA_PATH) -> None:
        data = json.loads(path.read_text(encoding="utf-8"))
        self.by_code: dict[int, dict] = {}
        self._by_key: dict[str, int] = {}
        for code, ccode, pcode, province, canton, district in data["districts"]:
            self.by_code[code] = {
                "code": code, "province": province, "canton": canton, "district": district,
            }
            self._by_key[f"{name_key(canton)}|{name_key(district)}"] = code
        # "Aguacaliente o San Francisco": sources use either name.
        for code, _c, _p, _province, canton, district in data["districts"]:
            halves = re.split(r"\s+o\s+", district)
            if len(halves) == 2:
                for h in halves:
                    self._by_key.setdefault(f"{name_key(canton)}|{name_key(h)}", code)

    def find(self, canton: str, district: str) -> int | None:
        """Official district code for a (canton, district) pair, or None."""
        # The OIJ export loses some "Ñ" letters and prints "?" instead.
        ck = name_key(canton.replace("?", "N"))
        ck = CANTON_ALIASES.get(ck, ck)
        k = f"{ck}|{name_key(district.replace('?', 'N'))}"
        k = OIJ_ALIASES.get(k, k)
        return self._by_key.get(PLACE_ALIASES.get(k, k))
