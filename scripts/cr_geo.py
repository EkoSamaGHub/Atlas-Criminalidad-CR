#!/usr/bin/env python3
"""
Canonical Costa Rica geography, crime taxonomy, Spanish number parser,
and period/unit detection helpers for Atlas Criminalidad CR.
"""

import re
import unicodedata
from typing import Optional


def normalise(text: str) -> str:
    """Lowercase, strip accents, collapse whitespace."""
    s = unicodedata.normalize("NFD", str(text).lower())
    s = "".join(ch for ch in s if unicodedata.category(ch) != "Mn")
    return re.sub(r"\s+", " ", s).strip()


# ── Canonical 7 Provinces ─────────────────────────────────────────────────────

PROVINCES: dict[str, str] = {
    "san jose": "San José",
    "sanjose": "San José",
    "alajuela": "Alajuela",
    "cartago": "Cartago",
    "heredia": "Heredia",
    "guanacaste": "Guanacaste",
    "puntarenas": "Puntarenas",
    "limon": "Limón",
}

KNOWN_PROVINCES = set(PROVINCES.values())


# ── Canonical 84 Cantons -> Province mapping ──────────────────────────────────
# Used to resolve province whenever a table omits the province column or
# when a central canton shares its name with its province.

CANTON_TO_PROVINCE: dict[str, str] = {
    # San José (20)
    "san jose": "San José",
    "escazu": "San José",
    "desamparados": "San José",
    "puriscal": "San José",
    "tarrazu": "San José",
    "aserri": "San José",
    "mora": "San José",
    "goicoechea": "San José",
    "santa ana": "San José",
    "alajuelita": "San José",
    "vazquez de coronado": "San José",
    "vasquez de coronado": "San José",
    "vasquez de coronad": "San José",
    "vasquez de coron": "San José",
    "coronado": "San José",
    "acosta": "San José",
    "tibas": "San José",
    "moravia": "San José",
    "montes de oca": "San José",
    "turrubares": "San José",
    "dota": "San José",
    "curridabat": "San José",
    "perez zeledon": "San José",
    "leon cortes": "San José",
    "leon cortes castro": "San José",
    # Alajuela (16)
    "alajuela": "Alajuela",
    "san ramon": "Alajuela",
    "grecia": "Alajuela",
    "san mateo": "Alajuela",
    "atenas": "Alajuela",
    "naranjo": "Alajuela",
    "palmares": "Alajuela",
    "poas": "Alajuela",
    "orotina": "Alajuela",
    "san carlos": "Alajuela",
    "zarcero": "Alajuela",
    "alfaro ruiz": "Alajuela",
    "sarchi": "Alajuela",
    "valverde vega": "Alajuela",
    "upala": "Alajuela",
    "los chiles": "Alajuela",
    "guatuso": "Alajuela",
    "rio cuarto": "Alajuela",
    # Cartago (8)
    "cartago": "Cartago",
    "paraiso": "Cartago",
    "la union": "Cartago",
    "jimenez": "Cartago",
    "turrialba": "Cartago",
    "alvarado": "Cartago",
    "oreamuno": "Cartago",
    "el guarco": "Cartago",
    # Heredia (10)
    "heredia": "Heredia",
    "barva": "Heredia",
    "santo domingo": "Heredia",
    "santa barbara": "Heredia",
    "san rafael": "Heredia",
    "san isidro": "Heredia",
    "belen": "Heredia",
    "flores": "Heredia",
    "san pablo": "Heredia",
    "sarapiqui": "Heredia",
    # Guanacaste (11)
    "liberia": "Guanacaste",
    "nicoya": "Guanacaste",
    "santa cruz": "Guanacaste",
    "bagaces": "Guanacaste",
    "carrillo": "Guanacaste",
    "canas": "Guanacaste",
    "abangares": "Guanacaste",
    "tilaran": "Guanacaste",
    "nandayure": "Guanacaste",
    "la cruz": "Guanacaste",
    "hojancha": "Guanacaste",
    # Puntarenas (13)
    "puntarenas": "Puntarenas",
    "esparza": "Puntarenas",
    "buenos aires": "Puntarenas",
    "montes de oro": "Puntarenas",
    "osa": "Puntarenas",
    "quepos": "Puntarenas",
    "aguirre": "Puntarenas",
    "golfito": "Puntarenas",
    "coto brus": "Puntarenas",
    "parrita": "Puntarenas",
    "corredores": "Puntarenas",
    "garabito": "Puntarenas",
    "monteverde": "Puntarenas",
    "monte verde": "Puntarenas",
    "puerto jimenez": "Puntarenas",
    # Limón (6)
    "limon": "Limón",
    "pococi": "Limón",
    "siquirres": "Limón",
    "talamanca": "Limón",
    "matina": "Limón",
    "guacimo": "Limón",
}


JUNK_ROW_LABELS = {
    "total", "totales", "subtotal", "grand total", "suma", "porcentaje",
    "porcentajes", "nivel", "categorias", "muy alto", "alto", "medio",
    "bajo", "muy bajo", "desconocido", "desconocida", "nacional",
    "costa rica", "sin dato", "no aplica", "n/a", "fuente", "nota",
}


def is_junk_label(label: str) -> bool:
    n = normalise(label)
    if not n or len(n) <= 1:
        return True
    if n in JUNK_ROW_LABELS:
        return True
    if n.startswith("fuente:") or n.startswith("nota:") or n.startswith("elaboracion"):
        return True
    if re.fullmatch(r"[\d.,\s%\-]+", n):
        return True
    return False


def detect_province(cell: Optional[str]) -> Optional[str]:
    if not cell:
        return None
    n = normalise(cell)
    return PROVINCES.get(n)


def infer_province_from_canton(canton: Optional[str]) -> Optional[str]:
    if not canton:
        return None
    n = normalise(canton)
    if n in CANTON_TO_PROVINCE:
        return CANTON_TO_PROVINCE[n]
    # Handle "Cantón Central de X" or minor suffixes
    for k, prov in CANTON_TO_PROVINCE.items():
        if n == k or n.startswith(k + " "):
            return prov
    return None


CANONICAL_CANTON_NAMES: dict[str, str] = {
    "san jose": "San José",
    "escazu": "Escazú",
    "tarrazu": "Tarrazú",
    "aserri": "Aserrí",
    "vazquez de coronado": "Vázquez de Coronado",
    "vasquez de coronado": "Vázquez de Coronado",
    "vasquez de coronad": "Vázquez de Coronado",
    "vasquez de coron": "Vázquez de Coronado",
    "coronado": "Vázquez de Coronado",
    "tibas": "Tibás",
    "perez zeledon": "Pérez Zeledón",
    "leon cortes": "León Cortés Castro",
    "leon cortes castro": "León Cortés Castro",
    "san ramon": "San Ramón",
    "poas": "Poás",
    "zarcero": "Zarcero",
    "alfaro ruiz": "Zarcero",
    "sarchi": "Sarchí",
    "valverde vega": "Sarchí",
    "rio cuarto": "Río Cuarto",
    "paraiso": "Paraíso",
    "la union": "La Unión",
    "jimenez": "Jiménez",
    "santa barbara": "Santa Bárbara",
    "belen": "Belén",
    "sarapiqui": "Sarapiquí",
    "canas": "Cañas",
    "tilaran": "Tilarán",
    "quepos": "Quepos",
    "aguirre": "Quepos",
    "monte verde": "Monteverde",
    "puerto jimenez": "Puerto Jiménez",
    "limon": "Limón",
    "pococi": "Pococí",
    "guacimo": "Guácimo",
}


def canonical_place_name(name: str, is_canton: bool = False) -> str:
    """Normalize casing/spacing and restore standard Spanish accents for cantons."""
    cleaned = re.sub(r"\s+", " ", name).strip()
    n = normalise(cleaned)
    if is_canton and n in CANONICAL_CANTON_NAMES:
        return CANONICAL_CANTON_NAMES[n]
    # Title-case while keeping Spanish prepositions lowercase (except first word)
    minor = {"de", "del", "la", "las", "el", "los", "y"}
    words = cleaned.lower().split(" ")
    titled = [
        w if (i > 0 and w in minor) else w.capitalize()
        for i, w in enumerate(words)
    ]
    return " ".join(titled)


# ── Crime Type Mapping ────────────────────────────────────────────────────────
# Ordered longest/most-specific first so e.g. "penalizacion" matches before "violencia".

CRIME_RULES: list[tuple[str, str]] = [
    ("homicidio", "homicidio"),
    ("hom.", "homicidio"),
    ("penalizacion", "penalizacion_violencia"),
    ("penaliz", "penalizacion_violencia"),
    ("lpvcm", "penalizacion_violencia"),
    ("lvcm", "penalizacion_violencia"),
    ("violencia domestica", "violencia_domestica"),
    ("violencia dom", "violencia_domestica"),
    ("violacion", "violacion"),
    ("viol.", "violacion"),
    ("estupro", "violacion"),
    ("armas", "armas"),
    ("psicotrop", "narcotrafico"),
    ("tenencia y consumo", "narcotrafico"),
    ("narcotraf", "narcotrafico"),
    ("droga", "narcotrafico"),
    ("tacha de veh", "hurto"),
    ("tacha", "hurto"),  # the 2025 annex heads this column just "Tacha"
    ("hurto", "hurto"),
    ("asalto", "robo"),
    ("aalto", "robo"),  # misspelt "asalto" in the 2025 annex ("aalto edificación")
    ("robo de veh", "robo"),
    ("robo", "robo"),
    ("lesiones", "agresion"),
    ("agresion", "agresion"),
    ("extorsion", "extorsion"),
]


def detect_crime_type(header: Optional[str]) -> Optional[str]:
    if not header:
        return None
    n = normalise(header)
    if not n or n in {"provincia", "canton", "distrito", "categorias", "nivel", "provincia y canton"}:
        return None
    for kw, canonical in CRIME_RULES:
        if kw in n:
            return canonical
    return None


# ── Number Parser ─────────────────────────────────────────────────────────────

def parse_number(val) -> Optional[float]:
    """Parse Spanish/English numeric strings or numbers to float without rounding."""
    if val is None or isinstance(val, bool):
        return None
    if isinstance(val, (int, float)):
        if val != val:  # NaN
            return None
        return float(val) if val >= 0 else None

    s = str(val).strip()
    if not s or s in {"-", "—", "N/A", "n/a", "ND", "S/D", "*"}:
        return None

    # Remove spaces and percent signs
    s = s.replace(" ", "").replace("\u00a0", "").replace("%", "")

    # Must contain at least one digit and only valid numeric punctuation
    if not re.fullmatch(r"-?[\d.,]+", s):
        return None

    if "," in s and "." in s:
        # Both present: whichever appears last is the decimal separator
        if s.rfind(",") > s.rfind("."):
            # Spanish format: 1.234,56
            s = s.replace(".", "").replace(",", ".")
        else:
            # English format: 1,234.56
            s = s.replace(",", "")
    elif "," in s:
        # Only comma: in CR/Spanish docs, e.g. "1262,14", "59,9", "0,4" -> decimal comma
        # If multiple commas (e.g. "1,234,567"), it's thousands separators
        if s.count(",") > 1:
            s = s.replace(",", "")
        else:
            s = s.replace(",", ".")
    elif s.count(".") > 1:
        # Multiple dots -> thousands separators (1.234.567)
        s = s.replace(".", "")

    try:
        v = float(s)
        return round(v, 4) if v >= 0 else None
    except ValueError:
        return None


# ── Period & Unit Detection ───────────────────────────────────────────────────

def detect_period(text: str) -> str:
    n = normalise(text).replace("_", " ").replace("-", " ")
    if re.search(r"\b(i|1|primer)\s*semestre\b|\bi\s*sem\b", n):
        return "I Semestre"
    if re.search(r"\b(ii|2|segundo)\s*semestre\b|\bii\s*sem\b", n):
        return "II Semestre"
    if re.search(r"\b(i|1|primer)\s*cuatrim", n):
        return "I Cuatrimestre"
    if re.search(r"\b(ii|2|segundo)\s*cuatrim", n):
        return "II Cuatrimestre"
    if re.search(r"\b(iii|3|tercer)\s*cuatrim", n):
        return "III Cuatrimestre"
    if "enero junio" in n or "enero a junio" in n:
        return "I Semestre"
    return "Anual"


def detect_unit(text: str, default: str = "rate_per_10k") -> str:
    n = normalise(text)
    if "10 mil" in n or "10.000" in n or "10000" in n or "tasas de incidencia" in n or "tasa por" in n:
        return "rate_per_10k"
    if "numeros absolutos" in n or "casos absolutos" in n or "cantidad de delitos" in n or "total de homicidios" in n:
        return "count"
    return default


def detect_year(text: str) -> Optional[int]:
    matches = re.findall(r"\b(20[0-2]\d)\b", text)
    if not matches:
        return None
    # Prefer the most recent year mentioned in title/filename
    return max(int(y) for y in matches)
