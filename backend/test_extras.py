"""Offline tests for map data and elevator outages (standard library only).

Run with:  python -m unittest test_extras
"""

import csv
import tempfile
import unittest
from pathlib import Path

import outages
from routing import Index, load_or_build_index


def write_csv(path, header, rows):
    with open(path, "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(header)
        w.writerows(rows)


def make_gtfs(folder: Path):
    # Two stations joined by a walking transfer (one complex), one far away.
    stops = [
        ["A1", "Hub Square", 1, "", 40.75, -73.99],
        ["A1N", "Hub Square", 0, "A1", 40.75, -73.99],
        ["B1", "Hub Square Annex", 1, "", 40.7502, -73.9902],
        ["B1N", "Hub Square Annex", 0, "B1", 40.7502, -73.9902],
        ["C1", "Far Park", 1, "", 40.60, -73.95],
        ["C1N", "Far Park", 0, "C1", 40.60, -73.95],
    ]
    write_csv(folder / "stops.txt",
              ["stop_id", "stop_name", "location_type", "parent_station", "stop_lat", "stop_lon"], stops)
    write_csv(folder / "trips.txt", ["route_id", "trip_id"], [["X", "x1"], ["Y", "y1"]])
    write_csv(folder / "stop_times.txt", ["trip_id", "stop_id", "stop_sequence"],
              [["x1", "A1N", 0], ["x1", "C1N", 1], ["y1", "B1N", 0]])
    write_csv(folder / "transfers.txt", ["from_stop_id", "to_stop_id", "transfer_type"],
              [["A1", "B1", 2], ["B1", "A1", 2]])


class MapTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name)
        make_gtfs(self.dir)
        self.index = Index.from_gtfs(self.dir)

    def tearDown(self):
        self.tmp.cleanup()

    def test_coordinates_are_read(self):
        self.assertEqual(self.index.coords["C1"], (40.60, -73.95))

    def test_describe_includes_location(self):
        d = self.index._describe("C1")
        self.assertEqual((d["lat"], d["lon"]), (40.60, -73.95))

    def test_map_has_one_marker_per_complex_with_all_lines(self):
        stations = self.index.map_stations()
        self.assertEqual(len(stations), 2)  # Hub Square + Annex are one complex
        hub = next(s for s in stations if s["name"].startswith("Hub Square"))
        self.assertEqual(hub["lines"], ["X", "Y"])

    def test_coordinates_survive_save_and_load(self):
        cache = self.dir / "index.json"
        self.index.save(cache)
        loaded = Index.load(cache)
        self.assertEqual(loaded.coords["C1"], (40.60, -73.95))
        self.assertEqual(len(loaded.map_stations()), 2)

    def test_old_cache_version_is_rebuilt(self):
        cache = self.dir / "index.json"
        cache.write_text('{"version": 2, "stations": {}, "line_stations": {}}')
        index = load_or_build_index(self.dir, cache)
        self.assertEqual(index.coords["C1"], (40.60, -73.95))


SAMPLE = [
    {"station": "Times Sq-42 St", "borough": "MN", "trainno": "1/2/3", "equipmenttype": "EL",
     "serving": "Street to mezzanine", "ADA": "Y", "outagedate": "11/28/2026 08:00AM",
     "estimatedreturntoservice": "12/02/2026 05:00PM", "reason": "Repair", "isupcomingoutage": "N"},
    {"station": "Union Sq-14 St", "borough": "MN", "trainno": "4/5/6/L/N/Q/R/W", "equipmenttype": "ES",
     "serving": "Mezzanine to platform", "ADA": "N", "isupcomingoutage": "N"},
    {"station": "Fulton St", "trainno": "A/C", "equipmenttype": "EL", "ADA": "Y", "isupcomingoutage": "Y"},
    "not a dict",
]


class OutageTests(unittest.TestCase):
    def test_skips_upcoming_and_bad_entries(self):
        result = outages.parse_outages(SAMPLE)
        self.assertEqual([o["station"] for o in result], ["Times Sq-42 St", "Union Sq-14 St"])

    def test_can_include_upcoming(self):
        self.assertEqual(len(outages.parse_outages(SAMPLE, include_upcoming=True)), 3)

    def test_fields_are_clean(self):
        o = outages.parse_outages(SAMPLE)[0]
        self.assertEqual(o["lines"], ["1", "2", "3"])
        self.assertEqual(o["type"], "Elevator")
        self.assertTrue(o["ada"])
        self.assertEqual(o["return_estimate"], "12/02/2026 05:00PM")

    def test_missing_fields_do_not_crash(self):
        o = outages.normalize_outage({})
        self.assertEqual(o["station"], "")
        self.assertEqual(o["lines"], [])
        self.assertEqual(o["type"], "Equipment")

    def test_filters(self):
        result = outages.parse_outages(SAMPLE)
        self.assertEqual(len(outages.filter_outages(result, station="times")), 1)
        self.assertEqual(len(outages.filter_outages(result, line="l")), 1)
        self.assertEqual(len(outages.filter_outages(result, elevators_only=True)), 1)
        self.assertEqual(len(outages.filter_outages(result)), 2)


if __name__ == "__main__":
    unittest.main()
