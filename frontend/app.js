// NYC Transit Hub frontend. Plain JavaScript, no build step.
// Talks to the FastAPI backend on the same server:
//   /status /stations /route /map /arrivals/{id} /outages

const I18N = window.I18N;
const LINE_COLORS = {
  "1": "#d82233", "2": "#d82233", "3": "#d82233",
  "4": "#009952", "5": "#009952", "6": "#009952",
  "7": "#9a38a1",
  "A": "#0062cf", "C": "#0062cf", "E": "#0062cf",
  "B": "#eb6800", "D": "#eb6800", "F": "#eb6800", "M": "#eb6800",
  "G": "#799534", "J": "#8e5c33", "Z": "#8e5c33",
  "L": "#7c858c", "S": "#7c858c",
  "N": "#f6bc26", "Q": "#f6bc26", "R": "#f6bc26", "W": "#f6bc26"
};
const DARK_TEXT = new Set(["N", "Q", "R", "W"]);
const FAV_KEY = "nth.favs.v1";
const LANG_KEY = "nth.lang";
const TABS = ["status", "route", "map", "access", "favs"];

const state = {
  lang: "en",
  status: null,           // array from /status, null until loaded
  statusError: false,
  updatedAt: null,
  favs: { lines: [], stations: [] },   // stations: [{id, name}]
  user: null,
  stationIds: {},         // station name -> id, from search results
  route: null,            // {result, index}
  outages: null,
  outagesError: false,
  map: { loading: false, ready: false, stations: [], selected: null }
};

// ------------------------------------------------------------- helpers
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, c =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function t(key, vars = {}) {
  const dict = I18N[state.lang] || I18N.en;
  let s = dict[key] ?? I18N.en[key] ?? key;
  for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, v);
  return s;
}

function store(op, key, value) {
  try {
    if (op === "get") return localStorage.getItem(key);
    localStorage.setItem(key, value);
  } catch (e) { /* storage can be blocked; the app still works */ }
  return null;
}

async function getJSON(path) {
  const res = await fetch(path);
  if (!res.ok) {
    let detail = "";
    try { detail = (await res.json()).detail || ""; } catch (e) { /* not JSON */ }
    const err = new Error(detail || ("HTTP " + res.status));
    err.status = res.status;
    throw err;
  }
  return res.json();
}

function badge(line, small = false) {
  const color = LINE_COLORS[line] || "#6b7280";
  const dark = DARK_TEXT.has(line) ? " dark" : "";
  return `<span class="badge${small ? " sm" : ""}${dark}" style="background:${color}" aria-label="${esc(line)}">${esc(line)}</span>`;
}

function statusText(status) {
  return status === "Good Service" ? t("status_good") : t("status_alert");
}

// ---------------------------------------------------------------- i18n
function applyI18n() {
  document.documentElement.lang = state.lang;
  $$("[data-i18n]").forEach(el => { el.textContent = t(el.dataset.i18n); });
  $$("[data-i18n-placeholder]").forEach(el => { el.placeholder = t(el.dataset.i18nPlaceholder); });
  $("#lang").value = state.lang;
  $("#zoom-in").setAttribute("aria-label", t("zoom_in"));
  $("#zoom-out").setAttribute("aria-label", t("zoom_out"));
  $("#zoom-reset").setAttribute("aria-label", t("zoom_reset"));
}

function setLang(lang) {
  if (!I18N[lang]) lang = "en";
  state.lang = lang;
  store("set", LANG_KEY, lang);
  applyI18n();
  renderAll();
  if (state.user && Cloud.ready) Cloud.saveLanguage();
}

// ------------------------------------------------------------ favorites
function loadFavs() {
  try {
    const saved = JSON.parse(store("get", FAV_KEY) || "null");
    if (saved && Array.isArray(saved.lines) && Array.isArray(saved.stations)) state.favs = saved;
  } catch (e) { /* ignore a damaged value */ }
}

function saveFavs() { store("set", FAV_KEY, JSON.stringify(state.favs)); }

function isFavLine(line) { return state.favs.lines.includes(line); }
function isFavStation(id) { return state.favs.stations.some(s => s.id === id); }

function toggleFavLine(line) {
  if (isFavLine(line)) {
    state.favs.lines = state.favs.lines.filter(l => l !== line);
    if (Cloud.ready && state.user) Cloud.remove("line", line);
  } else {
    state.favs.lines.push(line);
    if (Cloud.ready && state.user) Cloud.add("line", line, line);
  }
  saveFavs();
  renderAll();
}

function toggleFavStation(id, name) {
  if (isFavStation(id)) {
    state.favs.stations = state.favs.stations.filter(s => s.id !== id);
    if (Cloud.ready && state.user) Cloud.remove("station", id);
  } else {
    state.favs.stations.push({ id, name });
    if (Cloud.ready && state.user) Cloud.add("station", id, name);
  }
  saveFavs();
  renderAll();
}

function starButton(pressed, attr) {
  return `<button class="star" ${attr} aria-pressed="${pressed}" title="${esc(t(pressed ? "remove_fav" : "add_fav"))}" aria-label="${esc(t(pressed ? "remove_fav" : "add_fav"))}">${pressed ? "★" : "☆"}</button>`;
}

// --------------------------------------------------------------- status
async function loadStatus() {
  try {
    state.status = await getJSON("/status");
    state.statusError = false;
    state.updatedAt = new Date();
  } catch (e) {
    state.statusError = true;
  }
  renderStatus();
  renderBanner();
}

function renderStatus() {
  const err = $("#status-error");
  err.hidden = !state.statusError;
  err.textContent = state.statusError ? t("load_error") : "";
  const list = $("#lines");
  if (!state.status) {
    $("#summary").textContent = state.statusError ? "" : t("loading");
    list.innerHTML = "";
    return;
  }
  const alerts = state.status.filter(l => l.status !== "Good Service").length;
  $("#summary").textContent = t("summary", { good: state.status.length - alerts, alerts });
  $("#updated").textContent = state.updatedAt
    ? t("updated", { time: state.updatedAt.toLocaleTimeString(state.lang) }) : "";
  const only = $("#only-alerts").checked;
  list.innerHTML = state.status
    .filter(l => !only || l.status !== "Good Service")
    .map(l => {
      const bad = l.status !== "Good Service";
      return `<div class="card${bad ? " alert" : ""}">
        ${badge(l.line)}
        <div class="info">
          <div class="status ${bad ? "warn" : "ok"}">${esc(statusText(l.status))}</div>
          ${l.message ? `<div class="msg">${esc(l.message)}</div>` : ""}
        </div>
        ${starButton(isFavLine(l.line), `data-fav-line="${esc(l.line)}"`)}
      </div>`;
    }).join("");
}

function renderBanner() {
  const banner = $("#banner");
  const hits = (state.status || []).filter(l => l.status !== "Good Service" && isFavLine(l.line));
  banner.hidden = hits.length === 0;
  banner.innerHTML = hits.length
    ? `<strong>${esc(t("banner_title"))}</strong>` + hits.map(l =>
        `<div class="row">${badge(l.line, true)}<span>${esc(l.message || statusText(l.status))}</span></div>`).join("")
    : "";
}

// ---------------------------------------------------------------- route
let searchTimer = null;
function onStationInput(e) {
  clearTimeout(searchTimer);
  const q = e.target.value.trim();
  if (q.length < 2) return;
  searchTimer = setTimeout(async () => {
    try {
      const found = await getJSON("/stations?q=" + encodeURIComponent(q));
      const dl = $("#station-options");
      dl.innerHTML = found.map(s => {
        if (!(s.name in state.stationIds)) state.stationIds[s.name] = s.id;
        return `<option value="${esc(s.name)}" label="${esc(s.lines.join(" "))}"></option>`;
      }).join("");
    } catch (err) { /* suggestions are optional */ }
  }, 200);
}

async function onRouteSubmit(e) {
  e.preventDefault();
  const out = $("#route-result");
  const o = $("#origin").value.trim(), d = $("#destination").value.trim();
  out.innerHTML = `<p class="muted">${esc(t("loading"))}</p>`;
  try {
    const url = "/route?origin=" + encodeURIComponent(state.stationIds[o] || o) +
                "&destination=" + encodeURIComponent(state.stationIds[d] || d);
    const result = await getJSON(url);
    state.route = { result, index: 0 };
    renderRoute();
  } catch (err) {
    state.route = null;
    out.innerHTML = `<p class="error">${esc(err.status === 404 ? t("route_error") : err.message)}</p>`;
  }
}

function renderRoute() {
  const out = $("#route-result");
  if (!state.route) { out.innerHTML = ""; return; }
  const { result } = state.route;
  if (!result.options.length) {
    out.innerHTML = `<p class="muted">${esc(t("no_route"))}</p>`;
    return;
  }
  out.innerHTML = `<p><strong>${esc(result.origin.name)}</strong> → <strong>${esc(result.destination.name)}</strong></p>` +
    result.options.map((opt, i) => `
      <div class="option">
        <h3>${esc(opt.transfers === 0 ? t("direct") : t("transfers_n", { n: opt.transfers }))}</h3>
        ${opt.legs.map(leg => `
          <div class="leg">${badge(leg.line)}
            <span class="where"><strong>${esc(t("take_line", { line: leg.line }))}</strong>:
            ${esc(leg.from.name)} → ${esc(leg.to.name)}</span></div>`).join("")}
        <button class="secondary" data-show-route="${i}">${esc(t("show_on_map"))}</button>
      </div>`).join("");
}

// ------------------------------------------------------------------ map
const MAP = { svg: null, stations: [], bounds: null, view: null, byId: {} };
const SVG_NS = "http://www.w3.org/2000/svg";

function project(lat, lon) {
  const b = MAP.bounds;
  return { x: (lon - b.minLon) * b.k * 1000, y: (b.maxLat - lat) * 1000 };
}

function svgEl(name, attrs = {}) {
  const el = document.createElementNS(SVG_NS, name);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
}

function unitsPerPx() {
  const r = MAP.svg.getBoundingClientRect();
  return MAP.view.w / Math.max(1, r.width);
}

function applyView() {
  const r = MAP.svg.getBoundingClientRect();
  const aspect = Math.max(1, r.height) / Math.max(1, r.width);
  const v = MAP.view;
  const h = v.w * aspect;
  MAP.svg.setAttribute("viewBox", `${v.cx - v.w / 2} ${v.cy - h / 2} ${v.w} ${h}`);
  const u = unitsPerPx();
  for (const c of $$("#dots circle", MAP.svg)) {
    c.setAttribute("r", c.dataset.id === state.map.selected ? 6 * u : 3.2 * u);
    c.setAttribute("stroke-width", 0.9 * u);
  }
  updateTiles();
  drawRoute();
}

// ---- Basemap tiles (CARTO dark, OpenStreetMap data). Drawn in the same SVG space as the stations.
const TILE_URL = (z, x, y) => `https://${"abcd"[(x + y) % 4]}.basemaps.cartocdn.com/dark_all/${z}/${x}/${y}.png`;
const tileCache = new Map();
let curTiles = { z: 0, need: new Set() };
function tileLon(x, z) { return x / 2 ** z * 360 - 180; }
function tileLat(y, z) { return Math.atan(Math.sinh(Math.PI * (1 - 2 * y / 2 ** z))) * 180 / Math.PI; }
function lonToTileX(lon, z) { return Math.floor((lon + 180) / 360 * 2 ** z); }
function latToTileY(lat, z) {
  const r = lat * Math.PI / 180;
  return Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** z);
}

function updateTiles() {
  try {
    const g = $("#tiles", MAP.svg), b = MAP.bounds, v = MAP.view;
    const r = MAP.svg.getBoundingClientRect();
    if (!g || !b || !v || r.width < 20) return;
    const h = v.w * (r.height / r.width);
    const kx = b.k * 1000;
    const lonA = b.minLon + (v.cx - v.w / 2) / kx, lonB = b.minLon + (v.cx + v.w / 2) / kx;
    const latTop = b.maxLat - (v.cy - h / 2) / 1000, latBot = b.maxLat - (v.cy + h / 2) / 1000;
    const degPerPx = (lonB - lonA) / r.width;
    let z = Math.min(16, Math.max(9, Math.ceil(Math.log2(360 / (256 * degPerPx)))));
    let x0, x1, y0, y1;
    for (;;) {
      x0 = lonToTileX(lonA, z); x1 = lonToTileX(lonB, z);
      y0 = latToTileY(Math.min(latTop, 85), z); y1 = latToTileY(Math.max(latBot, -85), z);
      if ((x1 - x0 + 1) * (y1 - y0 + 1) <= 48 || z <= 9) break;
      z -= 1;
    }
    const need = new Set();
    curTiles = { z, need };
    for (let x = x0; x <= x1; x++) {
      for (let y = y0; y <= y1; y++) {
        const key = `${z}/${x}/${y}`;
        need.add(key);
        if (tileCache.has(key)) continue;
        const px = (tileLon(x, z) - b.minLon) * kx, py = (b.maxLat - tileLat(y, z)) * 1000;
        const px2 = (tileLon(x + 1, z) - b.minLon) * kx, py2 = (b.maxLat - tileLat(y + 1, z)) * 1000;
        const img = svgEl("image", {
          x: px, y: py, width: px2 - px + 0.02, height: py2 - py + 0.02,
          preserveAspectRatio: "none", href: TILE_URL(z, x, y)
        });
        img.dataset.key = key; img.dataset.z = z;
        const done = () => { img.dataset.done = "1"; pruneTiles(curTiles.z, curTiles.need); };
        img.addEventListener("load", done);
        img.addEventListener("error", () => { img.remove(); tileCache.delete(key); });
        tileCache.set(key, img);
        g.appendChild(img);
      }
    }
    pruneTiles(z, need);
  } catch (e) { /* the basemap is decoration; never break the map */ }
}

function pruneTiles(z, need) {
  const ready = [...need].every(k => !tileCache.has(k) || tileCache.get(k).dataset.done);
  for (const [key, img] of [...tileCache]) {
    const sameZ = Number(img.dataset.z) === z;
    if ((sameZ && !need.has(key)) || (!sameZ && ready)) { img.remove(); tileCache.delete(key); }
  }
}

function fitTo(points, pad = 1.5) {
  const r = MAP.svg.getBoundingClientRect();
  const aspect = Math.max(1, r.height) / Math.max(1, r.width);
  const xs = points.map(p => p.x), ys = points.map(p => p.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const w = Math.max((maxX - minX) * pad, ((maxY - minY) * pad) / aspect, 12);
  MAP.view = { cx: (minX + maxX) / 2, cy: (minY + maxY) / 2, w };
  applyView();
}

function resetView() {
  const pts = MAP.stations.map(s => s.p);
  fitTo(pts, 1.08);
}

function zoomBy(factor, at) {
  const v = MAP.view;
  const w = Math.min(Math.max(v.w * factor, 6), MAP.fullW * 1.5);
  if (at) {  // keep the point under the cursor fixed
    v.cx = at.x - (at.x - v.cx) * (w / v.w);
    v.cy = at.y - (at.y - v.cy) * (w / v.w);
  }
  v.w = w;
  applyView();
}

function clientToUnits(clientX, clientY) {
  const r = MAP.svg.getBoundingClientRect();
  const u = unitsPerPx();
  const aspect = r.height / r.width;
  const h = MAP.view.w * aspect;
  return {
    x: MAP.view.cx - MAP.view.w / 2 + (clientX - r.left) * u,
    y: MAP.view.cy - h / 2 + (clientY - r.top) * u
  };
}

function initMapEvents() {
  const svg = MAP.svg;
  let drag = null;
  svg.addEventListener("pointerdown", e => {
    drag = { x: e.clientX, y: e.clientY, moved: false, target: e.target };
    svg.classList.add("dragging");
  });
  window.addEventListener("pointermove", e => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    drag.moved = true;
    const u = unitsPerPx();
    MAP.view.cx -= dx * u;
    MAP.view.cy -= dy * u;
    drag.x = e.clientX; drag.y = e.clientY;
    applyView();
  });
  window.addEventListener("pointerup", () => {
    if (!drag) return;
    const wasClick = !drag.moved;
    const target = drag.target;
    drag = null;
    svg.classList.remove("dragging");
    if (wasClick && target && target.dataset && target.dataset.id) selectStation(target.dataset.id);
  });
  svg.addEventListener("wheel", e => {
    e.preventDefault();
    zoomBy(e.deltaY < 0 ? 0.8 : 1.25, clientToUnits(e.clientX, e.clientY));
  }, { passive: false });
  $("#zoom-in").addEventListener("click", () => zoomBy(0.7));
  $("#zoom-out").addEventListener("click", () => zoomBy(1.4));
  $("#zoom-reset").addEventListener("click", resetView);
  window.addEventListener("resize", () => { if (state.map.ready && !$("#tab-map").hidden) applyView(); });
}

let mapPromise = null;
function ensureMap() {
  if (state.map.ready) { applyView(); return Promise.resolve(); }
  if (!mapPromise) mapPromise = buildMap().finally(() => { mapPromise = null; });
  return mapPromise;
}

async function buildMap() {
  const msg = $("#map-message");
  state.map.loading = true;
  msg.hidden = false;
  msg.textContent = t("loading");
  try {
    const stations = (await getJSON("/map")).filter(s => typeof s.lat === "number" && typeof s.lon === "number");
    if (!stations.length) throw new Error("no stations");
    MAP.svg = $("#map");
    const lats = stations.map(s => s.lat), lons = stations.map(s => s.lon);
    const meanLat = lats.reduce((a, b) => a + b, 0) / lats.length;
    MAP.bounds = {
      minLat: Math.min(...lats), maxLat: Math.max(...lats),
      minLon: Math.min(...lons), maxLon: Math.max(...lons),
      k: Math.cos(meanLat * Math.PI / 180)
    };
    MAP.stations = stations.map(s => ({ ...s, p: project(s.lat, s.lon) }));
    MAP.byId = Object.fromEntries(MAP.stations.map(s => [s.id, s]));
    MAP.fullW = (MAP.bounds.maxLon - MAP.bounds.minLon) * MAP.bounds.k * 1000;
    MAP.svg.innerHTML = "";
    tileCache.clear();
    MAP.svg.appendChild(svgEl("g", { id: "tiles" }));
    const box = $("#map-box");
    if (box && !$(".attrib", box)) {
      const a = document.createElement("div");
      a.className = "attrib";
      a.textContent = "© OpenStreetMap contributors © CARTO";
      box.appendChild(a);
    }
    const dots = svgEl("g", { id: "dots" });
    for (const s of MAP.stations) {
      const c = svgEl("circle", {
        cx: s.p.x, cy: s.p.y, r: 3, "data-id": s.id,
        fill: LINE_COLORS[s.lines[0]] || "#8f9bad", stroke: "#f4f1ea"
      });
      const title = svgEl("title");
      title.textContent = `${s.name} (${s.lines.join(" ")})`;
      c.appendChild(title);
      dots.appendChild(c);
    }
    MAP.svg.appendChild(dots);
    MAP.svg.appendChild(svgEl("g", { id: "route" }));
    initMapEvents();
    state.map.ready = true;
    msg.hidden = true;
    resetView();
    if (state.route) { drawRoute(); fitRoute(); }
  } catch (e) {
    msg.hidden = false;
    msg.textContent = t("map_unavailable");
  } finally {
    state.map.loading = false;
  }
}

function routePoints() {
  if (!state.route || !MAP.bounds) return [];
  const opt = state.route.result.options[state.route.index];
  if (!opt) return [];
  const pts = [];
  for (const leg of opt.legs) {
    for (const end of [leg.from, leg.to]) {
      if (typeof end.lat === "number") pts.push({ end, p: project(end.lat, end.lon) });
    }
  }
  return pts;
}

function drawRoute() {
  if (!state.map.ready) return;
  const g = $("#route", MAP.svg);
  g.innerHTML = "";
  if (!state.route) return;
  const opt = state.route.result.options[state.route.index];
  if (!opt) return;
  const u = unitsPerPx();
  for (const leg of opt.legs) {
    if (typeof leg.from.lat !== "number" || typeof leg.to.lat !== "number") continue;
    const a = project(leg.from.lat, leg.from.lon), b = project(leg.to.lat, leg.to.lon);
    g.appendChild(svgEl("line", {
      x1: a.x, y1: a.y, x2: b.x, y2: b.y, stroke: LINE_COLORS[leg.line] || "#fff",
      "stroke-width": 5 * u, "stroke-linecap": "round", opacity: 0.95
    }));
  }
  const stops = [];
  opt.legs.forEach((leg, i) => {
    if (i === 0) stops.push(leg.from);
    stops.push(leg.to);
  });
  stops.forEach((s, i) => {
    if (typeof s.lat !== "number") return;
    const p = project(s.lat, s.lon);
    const end = i === 0 || i === stops.length - 1;
    g.appendChild(svgEl("circle", {
      cx: p.x, cy: p.y, r: (end ? 7 : 5) * u, fill: end ? "#f2b134" : "#ffffff",
      stroke: "#101828", "stroke-width": 1.5 * u
    }));
    const label = svgEl("text", {
      x: p.x + 10 * u, y: p.y - 8 * u, fill: "#f4f1ea", "font-size": 13 * u,
      "font-weight": 700, stroke: "#0b1220", "stroke-width": 3 * u, "paint-order": "stroke"
    });
    label.textContent = s.name;
    g.appendChild(label);
  });
}

function fitRoute() {
  const pts = routePoints().map(x => x.p);
  if (pts.length) fitTo(pts, 1.6);
}

function selectStation(id) {
  state.map.selected = id;
  applyView();
  renderPanel();
}

function renderPanel() {
  const panel = $("#station-panel");
  const s = MAP.byId[state.map.selected];
  if (!s) { panel.hidden = true; return; }
  panel.hidden = false;
  panel.innerHTML = `
    <h3>${esc(s.name)} ${starButton(isFavStation(s.id), `data-fav-station="${esc(s.id)}" data-name="${esc(s.name)}"`)}</h3>
    <div class="badges">${s.lines.map(l => badge(l, true)).join("")}</div>
    <div class="actions">
      <button class="secondary" data-trains="${esc(s.id)}">${esc(t("next_trains"))}</button>
      <button class="secondary" data-station-access="${esc(s.name)}">${esc(t("elevators_here"))}</button>
    </div>
    <div id="panel-result" aria-live="polite"></div>`;
}

async function showTrains(id) {
  const box = $("#panel-result");
  box.innerHTML = `<p class="muted">${esc(t("loading"))}</p>`;
  try {
    const list = await getJSON("/arrivals/" + encodeURIComponent(id));
    box.innerHTML = list.length
      ? "<ul>" + list.map(a => `<li>${badge(a.line, true)} ${esc(a.direction)} · <strong>${a.minutes} ${esc(t("min"))}</strong></li>`).join("") + "</ul>"
      : `<p class="muted">${esc(t("no_trains"))}</p>`;
  } catch (e) {
    box.innerHTML = `<p class="error">${esc(t("trains_error"))}</p>`;
  }
}

async function showStationAccess(name) {
  const box = $("#panel-result");
  box.innerHTML = `<p class="muted">${esc(t("loading"))}</p>`;
  try {
    const list = await getJSON("/outages?station=" + encodeURIComponent(name));
    box.innerHTML = list.length
      ? "<ul>" + list.map(o => `<li><strong>${esc(typeName(o.type))}</strong>: ${esc(o.serving)}</li>`).join("") + "</ul>"
      : `<p class="muted">${esc(t("none_reported"))}</p>`;
  } catch (e) {
    box.innerHTML = `<p class="error">${esc(t("access_error"))}</p>`;
  }
}

// ---------------------------------------------------------- accessibility
function typeName(type) {
  return t(type === "Elevator" ? "elevator" : type === "Escalator" ? "escalator" : "equipment");
}

async function loadOutages() {
  if (state.outages) { renderOutages(); return; }
  try {
    state.outages = await getJSON("/outages");
    state.outagesError = false;
  } catch (e) {
    state.outagesError = true;
  }
  renderOutages();
}

function renderOutages() {
  const err = $("#access-error");
  err.hidden = !state.outagesError;
  err.textContent = state.outagesError ? t("access_error") : "";
  if (!state.outages) { $("#access-list").innerHTML = ""; $("#access-count").textContent = state.outagesError ? "" : t("loading"); return; }
  const q = $("#access-filter").value.trim().toLowerCase();
  const only = $("#elevators-only").checked;
  const rows = state.outages.filter(o =>
    (!only || o.type === "Elevator") &&
    (!q || o.station.toLowerCase().includes(q) || o.lines.some(l => l.toLowerCase() === q)));
  $("#access-count").textContent = t("outage_count", { n: rows.length });
  $("#access-list").innerHTML = rows.length ? rows.slice(0, 300).map(o => `
    <div class="card">
      <div class="info">
        <div class="name">${esc(o.station)}</div>
        <div style="margin:4px 0">${o.lines.map(l => badge(l, true)).join(" ")}</div>
        <div><strong>${esc(typeName(o.type))}</strong>${o.serving ? ": " + esc(o.serving) : ""}</div>
        ${o.reason ? `<div class="msg">${esc(o.reason)}</div>` : ""}
        ${o.out_since ? `<div class="msg">${esc(t("out_since"))}: ${esc(o.out_since)}</div>` : ""}
        ${o.return_estimate ? `<div class="msg">${esc(t("back_by"))}: ${esc(o.return_estimate)}</div>` : ""}
        ${o.ada ? `<div class="msg">♿ ${esc(t("ada"))}</div>` : ""}
      </div>
    </div>`).join("") : (state.outagesError ? "" : `<p class="muted">${esc(t("no_outages"))}</p>`);
}

// ------------------------------------------------------------- favorites
function renderFavs() {
  const body = $("#favs-body");
  $("#favs-note").textContent = state.user && Cloud.ready ? t("saved_cloud") : t("saved_local");
  const lineRow = line => {
    const s = (state.status || []).find(x => x.line === line);
    return `<div class="fav-row">${badge(line)}<div class="grow">${s ? esc(statusText(s.status)) : ""}</div>${starButton(true, `data-fav-line="${esc(line)}"`)}</div>`;
  };
  const stationRow = s => `<div class="fav-row"><div class="grow"><strong>${esc(s.name)}</strong></div>${starButton(true, `data-fav-station="${esc(s.id)}" data-name="${esc(s.name)}"`)}</div>`;
  if (!state.favs.lines.length && !state.favs.stations.length) {
    body.innerHTML = `<p class="muted">${esc(t("none_yet"))}</p>`;
    return;
  }
  body.innerHTML =
    `<div class="fav-group"><h3>${esc(t("fav_lines"))}</h3>${state.favs.lines.map(lineRow).join("") || `<p class="muted">–</p>`}</div>` +
    `<div class="fav-group"><h3>${esc(t("fav_stations"))}</h3>${state.favs.stations.map(stationRow).join("") || `<p class="muted">–</p>`}</div>`;
}

// ------------------------------------------------------------------ auth
const Cloud = {
  enabled: !!window.FIREBASE_CONFIG,
  ready: false,
  fb: null,

  async init() {
    if (!this.enabled) return;
    try {
      const base = "https://www.gstatic.com/firebasejs/10.12.2/";
      const [app, auth, fs] = await Promise.all([
        import(base + "firebase-app.js"),
        import(base + "firebase-auth.js"),
        import(base + "firebase-firestore.js")
      ]);
      const a = app.initializeApp(window.FIREBASE_CONFIG);
      this.fb = { auth: auth.getAuth(a), db: fs.getFirestore(a), authMod: auth, fs };
      this.ready = true;
      auth.onAuthStateChanged(this.fb.auth, async user => {
        state.user = user;
        renderAuth();
        if (user) await this.syncFromCloud();
        renderAll();
      });
    } catch (e) {
      console.warn("Firebase could not start:", e);
      this.ready = false;
    }
    renderAuth();
  },

  signIn() {
    const { auth, authMod } = this.fb;
    return authMod.signInWithPopup(auth, new authMod.GoogleAuthProvider()).catch(e => console.warn("Sign-in failed:", e));
  },
  signOut() { return this.fb.authMod.signOut(this.fb.auth); },

  docId(type, refId) { return `${type}_${String(refId).replace(/[^A-Za-z0-9_-]/g, "_")}`; },

  // users/{uid}/favorites/{type_refId}  and  users/{uid}/alertPreferences/{line}
  async add(type, refId, name) {
    const { db, fs } = this.fb, uid = state.user.uid;
    try {
      await fs.setDoc(fs.doc(db, "users", uid, "favorites", this.docId(type, refId)),
        { type, refId, name, createdAt: fs.serverTimestamp() });
      if (type === "line") {
        await fs.setDoc(fs.doc(db, "users", uid, "alertPreferences", String(refId)),
          { line: refId, channel: "inapp", enabled: true, createdAt: fs.serverTimestamp() });
      }
    } catch (e) { console.warn("Could not save favorite:", e); }
  },

  async remove(type, refId) {
    const { db, fs } = this.fb, uid = state.user.uid;
    try {
      await fs.deleteDoc(fs.doc(db, "users", uid, "favorites", this.docId(type, refId)));
      if (type === "line") await fs.deleteDoc(fs.doc(db, "users", uid, "alertPreferences", String(refId)));
    } catch (e) { console.warn("Could not remove favorite:", e); }
  },

  async saveLanguage() {
    const { db, fs } = this.fb;
    try {
      await fs.setDoc(fs.doc(db, "users", state.user.uid), { language: state.lang }, { merge: true });
    } catch (e) { console.warn("Could not save language:", e); }
  },

  async syncFromCloud() {
    const { db, fs } = this.fb, u = state.user;
    try {
      const userRef = fs.doc(db, "users", u.uid);
      const snap = await fs.getDoc(userRef);
      await fs.setDoc(userRef, {
        displayName: u.displayName || "", email: u.email || "", language: state.lang,
        ...(snap.exists() ? {} : { createdAt: fs.serverTimestamp() })
      }, { merge: true });
      const docs = await fs.getDocs(fs.collection(db, "users", u.uid, "favorites"));
      const cloud = docs.docs.map(d => d.data());
      // Merge: keep everything from the cloud and from this device, then upload local-only items.
      for (const f of cloud) {
        if (f.type === "line" && !isFavLine(f.refId)) state.favs.lines.push(f.refId);
        if (f.type === "station" && !isFavStation(f.refId)) state.favs.stations.push({ id: f.refId, name: f.name });
      }
      const inCloud = new Set(cloud.map(f => this.docId(f.type, f.refId)));
      for (const line of state.favs.lines) if (!inCloud.has(this.docId("line", line))) await this.add("line", line, line);
      for (const s of state.favs.stations) if (!inCloud.has(this.docId("station", s.id))) await this.add("station", s.id, s.name);
      saveFavs();
    } catch (e) { console.warn("Could not sync favorites:", e); }
  }
};

function renderAuth() {
  const box = $("#auth");
  if (!Cloud.enabled || !Cloud.ready) {
    box.innerHTML = `<button disabled title="${esc(t("sign_in_unavailable"))}">${esc(t("sign_in"))}</button>`;
    return;
  }
  box.innerHTML = state.user
    ? `<span class="who">${esc(t("signed_in_as", { name: state.user.displayName || state.user.email || "" }))}</span> <button id="sign-out">${esc(t("sign_out"))}</button>`
    : `<button id="sign-in">${esc(t("sign_in"))}</button>`;
}

// --------------------------------------------------------------- tabs, boot
function showTab(name) {
  if (!TABS.includes(name)) name = "status";
  for (const tab of TABS) $("#tab-" + tab).hidden = tab !== name;
  $$("#tabs button").forEach(b => {
    if (b.dataset.tab === name) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
  });
  try { history.replaceState(null, "", "#" + name); } catch (e) { /* ignore */ }
  if (name === "map") ensureMap();
  if (name === "access") loadOutages();
  if (name === "favs") renderFavs();
}

function renderAll() {
  renderStatus();
  renderBanner();
  renderRoute();
  renderOutages();
  renderFavs();
  renderAuth();
  renderPanel();
}

function boot() {
  const saved = store("get", LANG_KEY);
  const guess = (navigator.language || "en").slice(0, 2);
  state.lang = I18N[saved] ? saved : I18N[guess] ? guess : "en";
  loadFavs();
  applyI18n();

  $("#lang").addEventListener("change", e => setLang(e.target.value));
  $("#tabs").addEventListener("click", e => {
    const b = e.target.closest("button[data-tab]");
    if (b) showTab(b.dataset.tab);
  });
  $("#only-alerts").addEventListener("change", renderStatus);
  $("#origin").addEventListener("input", onStationInput);
  $("#destination").addEventListener("input", onStationInput);
  $("#route-form").addEventListener("submit", onRouteSubmit);
  $("#access-filter").addEventListener("input", renderOutages);
  $("#elevators-only").addEventListener("change", renderOutages);

  document.addEventListener("click", e => {
    const star = e.target.closest("[data-fav-line]");
    if (star) return toggleFavLine(star.dataset.favLine);
    const sst = e.target.closest("[data-fav-station]");
    if (sst) return toggleFavStation(sst.dataset.favStation, sst.dataset.name);
    const show = e.target.closest("[data-show-route]");
    if (show) {
      state.route.index = Number(show.dataset.showRoute);
      showTab("map");
      ensureMap().then(() => { drawRoute(); fitRoute(); });
      return;
    }
    const tr = e.target.closest("[data-trains]");
    if (tr) return showTrains(tr.dataset.trains);
    const ac = e.target.closest("[data-station-access]");
    if (ac) return showStationAccess(ac.dataset.stationAccess);
    if (e.target.closest("#sign-in")) return Cloud.signIn();
    if (e.target.closest("#sign-out")) return Cloud.signOut();
  });

  renderAll();
  showTab(location.hash.replace("#", "") || "status");
  loadStatus();
  setInterval(loadStatus, 30000);
  Cloud.init();
}

boot();
