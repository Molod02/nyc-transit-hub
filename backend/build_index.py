"""Rebuild backend/data/index.json from the static GTFS folder.

Run this on your laptop whenever you refresh the GTFS download, then commit
the small index.json so the deployed server does not need the big GTFS files.

    cd backend
    python build_index.py
"""
from pathlib import Path

from routing import Index

DATA = Path(__file__).resolve().parent / "data"
GTFS = DATA / "gtfs"
OUT = DATA / "index.json"

if __name__ == "__main__":
    if not (GTFS / "stops.txt").exists():
        raise SystemExit(f"Put the unzipped static GTFS files in {GTFS} first (see README).")
    index = Index.from_gtfs(GTFS)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    index.save(OUT)
    print(f"Saved {OUT} ({OUT.stat().st_size // 1024} KB, {len(index.map_stations())} stations)")
