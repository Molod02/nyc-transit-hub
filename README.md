# NYC Transit Hub

**Live demo:** https://nyc-transit-hub-tl1g.onrender.com

A web app for riding the NYC subway: live service status, route planning, an interactive station map, elevator/escalator outages, favorites, and four languages (English, Español, Français, 中文). Built on the MTA's real-time feeds.

Team **The Shortest Path** (NYU LeetCode Bootcamp, Fall 2026).

## Features

| Tab | What it does |
|---|---|
| Status | Live status for every line, alert text, "only alerts" filter, refreshes every 30 s |
| Plan a route | Search stations, see direct and transfer options |
| Map | Zoom/pan map of every station; click for next trains and elevator status; routes are drawn on it |
| Accessibility | Elevators and escalators currently out of service, filter by station, line, or elevators only |
| Favorites | Star lines and stations. Alerts on your favorite lines show as a banner |

Favorites are saved on the device. With Firebase turned on, users sign in with Google and favorites follow them across devices.

## Run it

```bash
cd backend
python -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements.txt
uvicorn main:app --reload
```

Open http://localhost:8000. Status and arrivals need internet only (no key). If MTA ever requires a key: `export MTA_API_KEY=...`.

### Route and map data (one time)

1. Download the MTA static subway GTFS zip and unzip it into `backend/data/gtfs/` (needs `stops.txt`, `trips.txt`, `stop_times.txt`, `transfers.txt`).
2. `cd backend && python build_index.py` creates `backend/data/index.json`.
3. Commit `backend/data/index.json` (small). The big `gtfs/` folder stays out of git.

## API

| Endpoint | Returns |
|---|---|
| `GET /status` | Status per line |
| `GET /alerts` | Active alerts and affected lines |
| `GET /arrivals/{station_id}` | Next trains at a station |
| `GET /stations?q=times` | Station search |
| `GET /route?origin=&destination=` | Lines connecting two stations, up to 2 transfers |
| `GET /map` | All station complexes with coordinates and lines |
| `GET /outages?station=&line=&elevators_only=` | Elevator/escalator outages |
| `GET /feeds`, `GET /health` | Diagnostics |

## Turn on login and cloud favorites (Firebase)

1. https://console.firebase.google.com → Add project.
2. Build → Authentication → Get started → Sign-in method → enable **Google**.
3. Build → Firestore Database → Create database. Then Rules tab → paste `firestore.rules` → Publish.
4. Project settings → Your apps → Web app (`</>`) → copy the config object.
5. Paste it into `frontend/firebase-config.js` (replace `null`). These web keys are safe to commit.
6. Authentication → Settings → Authorized domains → add your deployed domain (e.g. `nyc-transit-hub.onrender.com`).

Data layout: `users/{uid}` (profile, language), `users/{uid}/favorites/{type_refId}`, `users/{uid}/alertPreferences/{line}`. See `docs/schema.md`.

## Deploy (Render, free)

1. https://render.com → New → Blueprint → select this repo (it reads `render.yaml`).
2. Open the URL once before any demo: the free plan sleeps when idle and takes ~1 min to wake.

## Tests

```bash
cd backend
pytest                                   # API + parsing tests
python -m unittest test_extras test_routing   # no packages needed
```

## Limits and next steps

- Route planning finds connecting lines and transfers, not travel times or exact stop order.
- Map is a plain station map (no street tiles) so it works offline and loads fast.
- Next: travel-time estimates, push/email alerts for favorite lines, street basemap.

## Layout

```
backend/    FastAPI app, route index, outages parser, tests
frontend/   Vanilla JS app (app.js, i18n.js, style.css), served at /
docs/       Database schema
render.yaml, firestore.rules
```
