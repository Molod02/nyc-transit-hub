"""Elevator and escalator outages from the MTA's accessibility feed.

The MTA publishes a JSON list of equipment that is out of service. We turn each
entry into a small clean record so the frontend (and tests) don't depend on the
MTA's field names. Plain standard library, so it is easy to test offline.

Fields we read from each MTA entry (all optional, we never crash on a missing one):
    station, borough, trainno, equipmenttype ("EL" or "ES"), serving, ADA,
    outagedate, estimatedreturntoservice, reason, isupcomingoutage
"""

import re
from typing import Iterable, List, Optional


def _flag(value) -> bool:
    return str(value).strip().upper() in ("Y", "YES", "TRUE", "1")


def _lines(trainno) -> List[str]:
    """'A/C/E' or 'A C E' or 'A,C,E' -> ['A', 'C', 'E']."""
    if not trainno:
        return []
    return [p for p in re.split(r"[\s/,]+", str(trainno).strip()) if p]


def normalize_outage(entry: dict) -> dict:
    kind = str(entry.get("equipmenttype", "")).strip().upper()
    return {
        "station": (entry.get("station") or "").strip(),
        "borough": (entry.get("borough") or "").strip(),
        "lines": _lines(entry.get("trainno")),
        "type": "Elevator" if kind == "EL" else "Escalator" if kind == "ES" else "Equipment",
        "serving": (entry.get("serving") or "").strip(),
        "ada": _flag(entry.get("ADA")),
        "reason": (entry.get("reason") or "").strip(),
        "out_since": (entry.get("outagedate") or "").strip(),
        "return_estimate": (entry.get("estimatedreturntoservice") or "").strip(),
        "upcoming": _flag(entry.get("isupcomingoutage")),
    }


def parse_outages(data: Iterable[dict], include_upcoming: bool = False) -> List[dict]:
    """Normalize the feed; by default only equipment that is out right now."""
    out = []
    for entry in data or []:
        if not isinstance(entry, dict):
            continue
        item = normalize_outage(entry)
        if item["upcoming"] and not include_upcoming:
            continue
        out.append(item)
    out.sort(key=lambda o: (o["station"], o["type"], o["serving"]))
    return out


def filter_outages(outages: List[dict], station: Optional[str] = None,
                   line: Optional[str] = None, elevators_only: bool = False) -> List[dict]:
    """Keep outages whose station name contains `station`, that serve `line`,
    and (optionally) are elevators."""
    result = []
    q = (station or "").strip().lower()
    for o in outages:
        if q and q not in o["station"].lower():
            continue
        if line and line.upper() not in [l.upper() for l in o["lines"]]:
            continue
        if elevators_only and o["type"] != "Elevator":
            continue
        result.append(o)
    return result
