"use strict";

// PS Preisradar: kleine App mit Seiten (Hash-Routen).
//   #/            Start
//   #/bald        Kommt bald
//   #/neu         Neu erschienen
//   #/top         Bestbewertet
//   #/deals       PS-Store-Angebote
//   #/merkliste   Merkliste (nur in diesem Browser)
//   #/spiel/<Titel> und #/store/<ID>   Spielseite

// ---------- Shops ----------
// {q} = Titel, {p} = PS5/PS4
const DIGITAL_LINKS = [
  { name: "PSPrices", hint: "Preisverlauf und Tiefstpreis im PS Store", url: "https://psprices.com/region-de/search/?q={q}&platform={p}" },
];
const DISC_SHOPS = [
  { name: "idealo", hint: "Vergleicht viele Händler auf einmal", url: "https://www.idealo.de/preisvergleich/MainSearchProductCategory.html?q={q}%20{p}" },
  { name: "Amazon", hint: "Disc, oft Vorbestellerpreis", url: "https://www.amazon.de/s?k={q}+{p}&i=videogames" },
  { name: "MediaMarkt", hint: "Disc, Abholung im Markt", url: "https://www.mediamarkt.de/de/search.html?query={q}%20{p}" },
  { name: "Saturn", hint: "Disc, Abholung im Markt", url: "https://www.saturn.de/de/search.html?query={q}%20{p}" },
  { name: "eBay", hint: "Neu und gebraucht, günstigste zuerst", url: "https://www.ebay.de/sch/i.html?_nkw={q}+{p}&_sop=15&LH_BIN=1" },
  { name: "Otto", hint: "Disc, Ratenkauf möglich", url: "https://www.otto.de/suche/{q}%20{p}/" },
];
const SHOP_HUE = { PlayStation: 225, PSPrices: 260, idealo: 25, Amazon: 35, MediaMarkt: 0, Saturn: 20, eBay: 205, Otto: 350, Wikipedia: 210, YouTube: 355 };

const IMG = "https://image.api.playstation.com/";
const REFRESH_MS = 10 * 60 * 1000;
const STORE_KEY = "ps-preisradar:watch3";
const NOTABLE_KEY = "ps-preisradar:notable";
const KIND_RANK = { "Vollversion": 0, "Premium-Edition": 1, "Bundle": 2 };
const TYPES_DE = {
  "Original": "Neues Spiel", "Port": "Portierung", "Remaster": "Remaster", "Remake": "Remake", "Compilation": "Sammlung",
  "Expansion": "Erweiterung", "Full release": "Vollversion", "Early access": "Early Access", "Episode": "Episode", "Rerelease": "Neuauflage",
};
const REVIEW_ORDER = ["IGN", "GameSpot", "Game Informer", "Eurogamer", "GamesRadar+", "Famitsu", "Destructoid", "PC Gamer", "Polygon"];

const ICONS = {
  home: '<path d="M4 11.5 12 5l8 6.5V20a1 1 0 0 1-1 1h-4.5v-5.5h-5V21H5a1 1 0 0 1-1-1z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>',
  soon: '<rect x="3.5" y="5" width="17" height="15.5" rx="3" fill="none" stroke="currentColor" stroke-width="2"/><path d="M3.5 10h17M8 3v4M16 3v4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="12" cy="15" r="1.8" fill="currentColor"/>',
  new: '<path d="M12 3l2.2 5.6L20 11l-5.8 2.4L12 19l-2.2-5.6L4 11l5.8-2.4z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>',
  top: '<path d="M7 4h10v5a5 5 0 0 1-10 0zM7 6H4v2a3 3 0 0 0 3 3M17 6h3v2a3 3 0 0 1-3 3M12 14v4M8 21h8M9.5 18h5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  deals: '<path d="M3.5 12.5V5a1.5 1.5 0 0 1 1.5-1.5h7.5l8 8a1.5 1.5 0 0 1 0 2.1l-6.4 6.4a1.5 1.5 0 0 1-2.1 0z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><circle cx="8.5" cy="8.5" r="1.7" fill="currentColor"/>',
  watch: '<path d="M12 20s-7.5-4.4-7.5-10A4.3 4.3 0 0 1 12 7.3 4.3 4.3 0 0 1 19.5 10c0 5.6-7.5 10-7.5 10z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>',
};
const PAGES = [
  { route: "", label: "Start", icon: "home" },
  { route: "bald", label: "Bald", long: "Kommt bald", icon: "soon" },
  { route: "neu", label: "Neu", long: "Neu erschienen", icon: "new" },
  { route: "top", label: "Top", long: "Bestbewertet", icon: "top" },
  { route: "deals", label: "Deals", long: "Angebote", icon: "deals" },
  { route: "merkliste", label: "Merkliste", icon: "watch" },
];
const isGameRoute = (k) => k === "spiel" || k === "store";

const $ = (id) => document.getElementById(id);
const state = {
  store: [], storeById: new Map(), storeByNorm: new Map(), catalogUpdated: null,
  releases: [], releasesUpdated: null, ebay: {}, ebayUpdated: null, ratings: {}, ratingsUpdated: null, stars: {}, starsUpdated: null, topRange: "2y",
  limit: 60, notable: true, dealSort: "off", gameTab: "preise", suggest: [], active: -1,
};
const matchCache = new Map();
const scrollMemory = new Map();

// ---------- Hilfsfunktionen ----------
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === "class") node.className = v;
    else if (k === "text") node.textContent = v;
    else if (k === "style") node.style.cssText = v;
    else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v);
  }
  for (const c of children) if (c != null && c !== false) node.append(c);
  return node;
}
function icon(name) {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("viewBox", "0 0 24 24");
  s.setAttribute("aria-hidden", "true");
  s.innerHTML = ICONS[name]; // feste Symbole aus diesem Skript
  return s;
}
const norm = (s) => String(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[™®©]/g, "").replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();
const clean = (s) => String(s).replace(/[™®©]/g, "").replace(/\s+/g, " ").trim();
const euro = (n) => (n === 0 ? "Kostenlos" : new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format(n));
const pfPref = () => document.querySelector('input[name="platform"]:checked').value;
const today = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
const parseDay = (iso) => { const [y, m, d] = iso.split("-").map(Number); return new Date(y, m - 1, d); };
const daysUntil = (iso) => Math.round((parseDay(iso) - today()) / 86400000);
const isoDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const fmtDate = (iso, opts = { weekday: "short", day: "numeric", month: "long", year: "numeric" }) => parseDay(iso).toLocaleDateString("de-DE", opts);
const shortDate = (iso) => fmtDate(iso, { day: "numeric", month: "short" });
const monthLabel = (iso) => parseDay(iso).toLocaleDateString("de-DE", { month: "long", year: "numeric" });
const safeUrl = (u) => (typeof u === "string" && u.startsWith("https://") ? u : null);
const wikiUrl = (t) => `https://en.wikipedia.org/wiki/${encodeURIComponent(t.replace(/ /g, "_"))}`;
const storeUrl = (g) => `https://store.playstation.com/de-de/product/${encodeURIComponent(g.id)}`;
const typeDe = (t) => (t ? t.split(/,\s*|\s*\+\s*/).map((x) => TYPES_DE[x] || x).join(", ") : "");
const hue = (s) => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };
const countdownText = (d) => (d === 0 ? "heute" : d === 1 ? "morgen" : `in ${d} T.`);
const priceText = (g) => (g.s && g.f === 0 ? "Im Abo" : euro(g.f));
// "ELDEN RING PS4 & PS5 – Deluxe Edition" -> "ELDEN RING" (wie scripts/storeratings.mjs)
const baseName = (n) => String(n).replace(/[™®©]/g, "")
  .replace(/\s*\((?:ps4|ps5|playstation)[^)]*\)/gi, "")
  .replace(/\s*[-–—:]\s*(standard|deluxe|digital|ultimate|gold|complete|definitive|game of the year|goty|director.?s cut|enhanced|ps4|ps5|playstation)\b.*$/i, "")
  .replace(/\s+(ps4|ps5)(\s*(&|und|and|\/)\s*(ps4|ps5))?\s*$/i, "")
  .replace(/\s+(standard|deluxe|digital|ultimate|gold|complete|definitive) edition\s*$/i, "")
  .replace(/\s+/g, " ").trim();
// Wertungen: aus den Release-Listen, sonst aus data/ratings.json (ältere Spiele)
const storeRating = (g) => (g ? state.ratings[norm(baseName(g.n))] || null : null);
const reviewsOf = (v) => v.release?.reviews || storeRating(v.store)?.r || null;
const wikiOf = (v) => v.release?.wiki || storeRating(v.store)?.w || null;
// Spielerwertung im PS Store (1 bis 5 Sterne)
const starsOf = (v) => {
  const s = (v.store && state.stars[norm(baseName(v.store.n))]) || state.stars[norm(baseName(v.title))];
  return typeof s?.s === "number" ? s.s : null;
};
const starText = (n) => `★ ${n.toLocaleString("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}`;

function approxDe(a) {
  if (!a) return "Termin offen";
  const months = { January: "Januar", February: "Februar", March: "März", April: "April", May: "Mai", June: "Juni", July: "Juli", August: "August", September: "September", October: "Oktober", November: "November", December: "Dezember" };
  let s = a;
  for (const [en, de] of Object.entries(months)) s = s.replace(en, de);
  s = s.replace(/\b(Spring|Summer|Fall|Autumn|Winter|Early|Mid|Late)\b/gi, (m) => ({ spring: "Frühjahr", summer: "Sommer", fall: "Herbst", autumn: "Herbst", winter: "Winter", early: "Anfang", mid: "Mitte", late: "Ende" })[m.toLowerCase()]);
  return /^\d{4}$/.test(s) ? `Im Laufe von ${s}` : s;
}

// Cover aus dem PS Store, sonst eine farbige Kachel mit dem Titel
function cover(g, title, size = 160, cls = "thumb") {
  const fallback = () => el("span", { class: "noimg", "aria-hidden": "true", style: `--h:${hue(title || "PS")}`, text: clean(title || "PS") });
  if (g && g.i) {
    const img = el("img", { class: cls || null, src: `${IMG}${g.i}?w=${size}`, alt: "", loading: "lazy", referrerpolicy: "no-referrer" });
    img.addEventListener("error", () => img.replaceWith(fallback()));
    return img;
  }
  return fallback();
}

function scoreClass(n) { return n >= 75 ? "is-good" : n >= 50 ? "is-mid" : "is-bad"; }
// Eine Zahl pro Spiel: Metacritic, sonst OpenCritic, sonst Durchschnitt der Magazine (auf 100 umgerechnet)
const PRESS = ["IGN", "GameSpot", "Game Informer", "Eurogamer", "GamesRadar+", "Famitsu", "Destructoid", "PC Gamer", "Polygon"];
function pressScore(v) {
  const s = String(v).replace(",", ".");
  let m = s.match(/^(\d+(?:\.\d+)?)\s*\/\s*(\d+)/);
  if (m && Number(m[2]) > 0) return (Number(m[1]) / Number(m[2])) * 100;
  m = s.match(/^(\d+(?:\.\d+)?)\s*%/);
  if (m) return Number(m[1]);
  const stars = (s.match(/★/g) || []).length;
  return stars ? stars * 20 : null;
}
function scoreOf(rev, star) {
  if (!rev) return typeof star === "number" ? { n: star * 20, label: "", text: starText(star), title: "Spielerwertung im PS Store" } : null;
  if (typeof rev.Metacritic === "number") return { n: rev.Metacritic, label: "", title: "Metacritic" };
  if (typeof rev.OpenCritic === "number") return { n: rev.OpenCritic, label: "OC ", title: "OpenCritic: so viele Kritiker empfehlen das Spiel" };
  const vals = PRESS.map((k) => (rev[k] ? pressScore(rev[k]) : null)).filter((x) => x != null && x >= 0 && x <= 100);
  if (!vals.length) return scoreOf(null, star);
  return { n: Math.round(vals.reduce((a, b) => a + b, 0) / vals.length), label: "Ø ", title: `Durchschnitt aus ${vals.length} Magazin-Wertung${vals.length > 1 ? "en" : ""}` };
}
function mcBadge(r, star) {
  const sc = scoreOf(r?.reviews, star);
  return sc ? el("span", { class: `mc ${scoreClass(sc.n)}`, title: sc.title, text: sc.text || sc.label + sc.n }) : null;
}
function scorePill(rev, star) {
  const sc = scoreOf(rev, star);
  return sc ? el("span", { class: `pill ${scoreClass(sc.n)}`, title: sc.title, text: sc.text || sc.label + sc.n }) : null;
}

// ---------- Zuordnung Release <-> PS-Store ----------
function storeFor(title, platforms) {
  const key = norm(title) + "|" + (platforms || []).join("/");
  if (matchCache.has(key)) return matchCache.get(key);
  const t = norm(title);
  let cands = state.storeByNorm.get(t) || [];
  if (!cands.length && t.length >= 4) {
    cands = state.store.filter((g) => g._n.startsWith(t + " ") && (g._n.length - t.length) < 40);
  }
  if (platforms?.length) {
    const fit = cands.filter((g) => platforms.some((p) => g.p.includes(p)));
    if (fit.length) cands = fit;
  }
  const best = cands.slice().sort((a, b) => (KIND_RANK[a.k] ?? 3) - (KIND_RANK[b.k] ?? 3) || a._n.length - b._n.length || a.f - b.f)[0] || null;
  matchCache.set(key, best);
  return best;
}

function releaseFor(storeGame) {
  const n = storeGame._n;
  let best = null;
  for (const r of state.releases) {
    if (n === r._n || n.startsWith(r._n + " ")) {
      if (!best || r._n.length > best._n.length) best = r;
    }
  }
  return best;
}

const viewOfRelease = (r) => ({ title: r.title, release: r, store: storeFor(r.title, r.platforms) });
const viewOfStore = (g) => ({ title: clean(g.n), release: releaseFor(g), store: g });
const hrefOf = (v) => (v.release || !v.store ? `#/spiel/${encodeURIComponent(v.title)}` : `#/store/${encodeURIComponent(v.store.id)}`);
const go = (v) => { location.hash = hrefOf(v); };

// ---------- Suche ----------
function search(query, limit = 8) {
  const q = norm(query);
  if (q.length < 2) return [];
  const words = q.split(" ");
  const pf = pfPref();
  const hits = [];
  const seen = new Set();
  const rank = (t) => (t === q ? 0 : t.startsWith(q) ? 1 : (" " + t).includes(" " + q) ? 2 : 3);
  for (const r of state.releases) {
    if (pf && !r.platforms.includes(pf)) continue;
    if (!words.every((w) => r._n.includes(w))) continue;
    hits.push([rank(r._n) * 10 + Math.min(r._n.length / 10, 6) - 0.5, { release: r }]);
    seen.add(r._n);
  }
  for (const g of state.store) {
    if (pf && !g.p.includes(pf)) continue;
    if (!words.every((w) => g._n.includes(w))) continue;
    if (seen.has(g._n)) continue;
    hits.push([rank(g._n) * 10 + Math.min(g._n.length / 10, 6) + (KIND_RANK[g.k] ?? 3) * 0.5, { store: g }]);
  }
  hits.sort((a, b) => a[0] - b[0]);
  return hits.slice(0, limit).map((h) => h[1]);
}
const resolve = (item) => (item.release ? viewOfRelease(item.release) : viewOfStore(item.store));

function suggestRow(item, i) {
  const v = resolve(item);
  const r = v.release, s = v.store;
  const meta = [];
  if (r) meta.push(r.platforms.join("/"));
  else if (s) meta.push(s.p);
  if (r?.date) meta.push(daysUntil(r.date) > 0 ? `erscheint ${fmtDate(r.date, { day: "numeric", month: "short", year: "numeric" })}` : fmtDate(r.date, { month: "short", year: "numeric" }));
  else if (r) meta.push(approxDe(r.approx));
  if (s && !r) meta.push(s.k);
  const right = el("span", { class: "s-right" });
  if (s) {
    right.append(priceText(s));
    if (s.d > 0) right.append(el("small", { text: `−${s.d} %` }));
  } else if (mcBadge({ reviews: reviewsOf(v) }, starsOf(v))) right.append(mcBadge({ reviews: reviewsOf(v) }, starsOf(v)));
  const li = el("li", { role: "option", id: `sg-${i}`, "aria-selected": String(i === state.active) },
    cover(s, v.title, 88),
    el("span", {}, el("span", { class: "s-name", text: v.title }), el("span", { class: "s-meta", text: meta.join(" · ") })),
    right);
  li.addEventListener("mousedown", (e) => { e.preventDefault(); pick(v); });
  return li;
}

function pick(v) {
  closeSuggest();
  $("q").value = "";
  $("q").blur();
  go(v);
}

function renderSuggest() {
  const input = $("q"), box = $("suggest");
  const focused = document.activeElement === input;
  const ready = state.store.length || state.releases.length;
  const show = focused && input.value.trim().length >= 2 && ready;
  state.suggest = show ? search(input.value) : [];
  box.hidden = !show;
  input.setAttribute("aria-expanded", String(!!show));
  if (!show) return;
  if (!state.suggest.length) {
    box.replaceChildren(el("li", { class: "s-empty", role: "option", "aria-disabled": "true", text: "Kein PS-Spiel gefunden. Mit Enter trotzdem in den Shops suchen." }));
    return;
  }
  box.replaceChildren(...state.suggest.map(suggestRow));
  input.setAttribute("aria-activedescendant", state.active >= 0 ? `sg-${state.active}` : "");
}

function closeSuggest() {
  state.active = -1;
  $("suggest").hidden = true;
  $("q").setAttribute("aria-expanded", "false");
}

// ---------- Merkliste (nur in diesem Browser) ----------
function loadWatch() {
  try { const v = JSON.parse(localStorage.getItem(STORE_KEY)); return Array.isArray(v) ? v : []; } catch { return []; }
}
function saveWatch(list) {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(list)); } catch { /* Speicher nicht verfügbar */ }
}
const sameWatch = (a, b) => norm(a.title) === norm(b.title);
const isWatched = (v) => loadWatch().some((w) => sameWatch(w, v));
function toggleWatch(v) {
  const list = loadWatch();
  saveWatch(isWatched(v) ? list.filter((w) => !sameWatch(w, v)) : [{ title: v.title, storeId: v.store?.id || null }, ...list].slice(0, 60));
  renderNav();
}
function viewFromWatch(w) {
  const store = w.storeId ? state.storeById.get(w.storeId) : null;
  const release = state.releases.find((r) => r._n === norm(w.title)) || (store ? releaseFor(store) : null);
  return { title: w.title, release, store: store || (release ? storeFor(release.title, release.platforms) : null) };
}

// ---------- Bausteine ----------
function pageHead(title, accent, sub, ...extra) {
  return el("div", { class: "page-head" },
    el("div", {}, el("h1", {}, title, accent ? el("span", { text: accent }) : null), sub ? el("p", { text: sub }) : null),
    ...extra);
}

function notableSwitch() {
  const input = el("input", { type: "checkbox" });
  input.checked = state.notable;
  input.addEventListener("change", () => {
    state.notable = input.checked;
    state.limit = 60;
    try { localStorage.setItem(NOTABLE_KEY, state.notable ? "1" : "0"); } catch { /* egal */ }
    render(false);
  });
  return el("label", { class: "switch" }, input, "Nur bekannte Spiele");
}

function tile(v, { badge, badge2, meta } = {}) {
  return el("a", { class: "tile", href: hrefOf(v), style: "text-decoration:none" },
    el("span", { class: "tile__cover" }, cover(v.store, v.title, 320, ""),
      badge ? el("span", { class: "tile__badge" }, badge) : null,
      badge2 ? el("span", { class: "tile__badge2" }, badge2) : null),
    el("span", { class: "tile__name", text: v.title }),
    meta && meta.length ? el("span", { class: "tile__meta" }, ...meta) : null);
}

function releaseTile(r, mode) {
  const v = viewOfRelease(r);
  let badge = null;
  const meta = [];
  if (mode === "soon" && r.date) {
    badge = el("span", { class: "pill pill--blue", text: countdownText(daysUntil(r.date)) });
    meta.push(shortDate(r.date));
  } else if (r.date) meta.push(shortDate(r.date));
  if (v.store && mode !== "soon") {
    meta.push(el("b", { text: priceText(v.store) }));
    if (v.store.d > 0) badge = el("span", { class: "pill pill--hot", text: `−${v.store.d} %` });
  }
  return tile(v, { badge, badge2: scorePill(reviewsOf(v), starsOf(v)), meta });
}

function dealTile(g) {
  const v = viewOfStore(g);
  return tile(v, {
    badge: el("span", { class: "pill pill--hot", text: `−${g.d} %` }),
    badge2: scorePill(reviewsOf(v), starsOf(v)),
    meta: [el("b", { text: euro(g.f) }), el("s", { text: euro(g.b) })],
  });
}

function shelf(title, href, tiles) {
  if (!tiles.length) return null;
  return el("section", { class: "shelf" },
    el("div", { class: "shelf__head" }, el("h2", { text: title }), href ? el("a", { href, text: "Alle →" }) : null),
    el("div", { class: "shelf__track" }, ...tiles));
}

function releaseRow(r, mode, rank) {
  const s = storeFor(r.title, r.platforms);
  let left;
  if (mode === "top") left = el("span", { class: `rank${rank <= 3 ? ` is-${rank}` : ""}`, text: String(rank) });
  else left = r.date
    ? el("span", { class: "day" }, el("b", { text: String(parseDay(r.date).getDate()) }), el("span", { text: parseDay(r.date).toLocaleDateString("de-DE", { month: "short" }).replace(".", "") }))
    : el("span", { class: "day is-open" }, el("b", { text: "?" }), el("span", { text: "offen" }));
  const meta = [r.platforms.join("/"), typeDe(r.type), r.genre].filter(Boolean).join(" · ");
  const right = el("span", { class: "s-right" });
  if (mode === "soon" && r.date) right.append(el("span", { class: "count", text: countdownText(daysUntil(r.date)) }));
  if (mode !== "soon") {
    const badge = mcBadge(r, starsOf({ title: r.title, store: s }));
    if (badge) right.append(badge);
    if (s) right.append(el("small", { text: priceText(s) }));
  }
  return el("li", {}, el("a", { class: "row", href: hrefOf({ title: r.title, release: r, store: s }), style: "text-decoration:none" },
    left, cover(s, r.title, 112), el("span", { style: "min-width:0" }, el("span", { class: "s-name", text: r.title }), el("span", { class: "s-meta", text: meta })), right));
}

function grouped(list, mode) {
  const frag = document.createDocumentFragment();
  let curLabel = null, ul = null;
  for (const r of list) {
    const label = r.date ? monthLabel(r.date) : "Termin noch offen";
    if (label !== curLabel) {
      curLabel = label;
      frag.append(el("h3", { class: "month", text: label }));
      ul = el("ul", { class: "rows" });
      frag.append(ul);
    }
    ul.append(releaseRow(r, mode));
  }
  return frag;
}

function moreButton(total) {
  if (total <= state.limit) return null;
  return el("button", { type: "button", class: "ghost list-more", text: `${total - state.limit} weitere anzeigen`, onclick: () => { state.limit += 60; render(false); } });
}

const empty = (title, text) => el("div", { class: "empty" }, el("b", { text: title }), text);

// ---------- Datenauswahl ----------
function byPf(r, notable = state.notable) {
  const pf = pfPref();
  return (!pf || r.platforms.includes(pf)) && (!notable || r.wiki);
}
function upcomingList(notable) {
  const t = isoDay(today());
  const dated = state.releases.filter((r) => byPf(r, notable) && r.date && r.date >= t);
  const open = state.releases.filter((r) => byPf(r, notable) && !r.date && r.approx && /\d{4}/.test(r.approx) && Number(r.approx.match(/\d{4}/)[0]) >= today().getFullYear());
  return [...dated, ...open];
}
function recentList(notable, months = 6) {
  const t = isoDay(today());
  const from = new Date(today()); from.setMonth(from.getMonth() - months);
  return state.releases.filter((r) => byPf(r, notable) && r.date && r.date < t && r.date >= isoDay(from)).sort((a, b) => b.date.localeCompare(a.date));
}
function topList() {
  const t = isoDay(today());
  const from = new Date(today()); from.setFullYear(from.getFullYear() - 2);
  return state.releases.filter((r) => byPf(r, false) && r.date && r.date < t && r.date >= isoDay(from) && typeof r.reviews?.Metacritic === "number")
    .sort((a, b) => b.reviews.Metacritic - a.reviews.Metacritic || b.date.localeCompare(a.date));
}
function dealList(sort = state.dealSort) {
  const pf = pfPref();
  const list = state.store.filter((g) => g.d > 0 && g.k === "Vollversion" && g.b >= 15 && g.i && (!pf || g.p.includes(pf)));
  if (sort === "price") return list.sort((a, b) => a.f - b.f || b.d - a.d);
  return list.sort((a, b) => b.d - a.d || b.b - a.b);
}

// ---------- Seiten ----------
function countdown(iso) {
  const box = el("div", { class: "countdown", "data-until": iso });
  fillCountdown(box);
  return box;
}
function fillCountdown(box) {
  const ms = Math.max(0, parseDay(box.dataset.until) - Date.now());
  const d = Math.floor(ms / 86400000), h = Math.floor(ms / 3600000) % 24, m = Math.floor(ms / 60000) % 60;
  box.replaceChildren(...[[d, "Tage"], [h, "Std"], [m, "Min"]].map(([n, l]) => el("div", {}, el("b", { text: String(n).padStart(2, "0") }), el("span", { text: l }))));
}

function pageHome() {
  const out = [];
  const soon = upcomingList(true).filter((r) => r.date);
  // Teaser: die nächsten bekannten Releases mit Cover, sonst die nächsten überhaupt
  const withCover = soon.filter((r) => daysUntil(r.date) > 0 && storeFor(r.title, r.platforms)?.i).slice(0, 5);
  const feat = withCover.length ? withCover : soon.filter((r) => daysUntil(r.date) > 0).slice(0, 5);
  if (feat.length) {
    out.push(el("div", { class: "shelf__track", style: "grid-auto-columns:100%;padding:0" }, ...feat.map((r) => {
      const v = viewOfRelease(r);
      return el("a", { class: "feature", href: hrefOf(v), style: "scroll-snap-align:start;text-decoration:none" },
        el("span", { class: "feature__bg" }, cover(v.store, v.title, 1080, "")),
        el("div", {},
          el("span", { class: "feature__kicker", text: feat.length > 1 ? "Bald erhältlich · wischen für mehr" : "Bald erhältlich" }),
          el("h2", { text: r.title }),
          el("div", { class: "feature__meta", text: [fmtDate(r.date), r.platforms.join(" / "), r.publisher].filter(Boolean).join(" · ") }),
          countdown(r.date)));
    })));
  }

  const in30 = new Date(today()); in30.setDate(in30.getDate() + 30);
  const stats = [
    ["#/bald", soon.filter((r) => r.date <= isoDay(in30)).length, "Releases in 30 Tagen"],
    ["#/neu", recentList(true, 1).length, "neu im letzten Monat"],
    ["#/top", topList().filter((r) => r.reviews.Metacritic >= 85).length, "Hits mit 85+"],
    ["#/deals", dealList("off").length, "Angebote im PS Store"],
  ];
  if (state.releases.length || state.store.length) {
    out.push(el("div", { class: "stats" }, ...stats.map(([href, n, label]) => el("a", { class: "stat", href }, el("b", { text: String(n) }), el("span", { text: label })))));
  }

  const watch = loadWatch().map(viewFromWatch);
  const t = isoDay(today());
  if (watch.length) out.push(shelf("Deine Merkliste", "#/merkliste", watch.slice(0, 16).map((v) => (v.release
    ? releaseTile(v.release, v.release.date && v.release.date >= t ? "soon" : "")
    : tile(v, { meta: v.store ? [el("b", { text: priceText(v.store) })] : [] })))));
  out.push(
    shelf("Kommt bald", "#/bald", soon.slice(0, 16).map((r) => releaseTile(r, "soon"))),
    shelf("Neu erschienen", "#/neu", recentList(true).slice(0, 16).map((r) => releaseTile(r))),
    shelf("Top-Deals", "#/deals", dealList("off").slice(0, 16).map(dealTile)),
    shelf("Bestbewertet", "#/top", topList().slice(0, 16).map((r) => releaseTile(r))),
  );
  if (!state.releases.length && !state.store.length) out.push(empty("Daten werden geladen …", ""));
  return out;
}

function pageSoon() {
  const items = upcomingList(state.notable);
  return [
    pageHead("Kommt ", "bald", "Angekündigte Spiele für PS5 und PS4, nach Termin sortiert.", notableSwitch()),
    items.length ? grouped(items.slice(0, state.limit), "soon") : empty("Nichts gefunden", "Gerade keine angekündigten Spiele geladen."),
    moreButton(items.length),
  ];
}

function pageNew() {
  const items = recentList(state.notable);
  return [
    pageHead("Neu ", "erschienen", "Was in den letzten sechs Monaten rauskam, neueste zuerst.", notableSwitch()),
    items.length ? grouped(items.slice(0, state.limit), "new") : empty("Nichts gefunden", "Keine Releases in den letzten sechs Monaten."),
    moreButton(items.length),
  ];
}

// Alle Spiele aus dem PS Store mit Metacritic-Wertung, egal wie alt
function topAllList() {
  const pf = pfPref();
  const seen = new Set();
  const out = [];
  for (const r of state.releases) {
    if (typeof r.reviews?.Metacritic !== "number" || (pf && !r.platforms.includes(pf)) || !r.date || daysUntil(r.date) > 0) continue;
    seen.add(r._n);
    out.push({ v: viewOfRelease(r), mc: r.reviews.Metacritic });
  }
  for (const g of state.store) {
    if (g.k !== "Vollversion" || (pf && !g.p.includes(pf))) continue;
    const key = norm(baseName(g.n));
    const mc = state.ratings[key]?.r?.Metacritic;
    if (typeof mc !== "number" || seen.has(key)) continue;
    seen.add(key);
    const v = viewOfStore(g);
    v.title = (state.ratings[key].w || "").replace(/\s*\([^)]*\)\s*$/, "") || clean(baseName(g.n)) || v.title;
    out.push({ v, mc });
  }
  return out.sort((a, b) => b.mc - a.mc || a.v.title.localeCompare(b.v.title));
}

function storeRow(v, rank) {
  const s = v.store;
  const meta = [s ? s.p : v.release?.platforms.join("/"), v.release?.date ? fmtDate(v.release.date, { year: "numeric" }) : null, v.release?.genre].filter(Boolean).join(" · ");
  const right = el("span", { class: "s-right" }, mcBadge({ reviews: reviewsOf(v) }, starsOf(v)), s ? el("small", { text: priceText(s) + (s.d > 0 ? ` −${s.d} %` : "") }) : null);
  return el("li", {}, el("a", { class: "row", href: hrefOf(v), style: "text-decoration:none" },
    el("span", { class: `rank${rank <= 3 ? ` is-${rank}` : ""}`, text: String(rank) }),
    cover(s, v.title, 112), el("span", { style: "min-width:0" }, el("span", { class: "s-name", text: v.title }), el("span", { class: "s-meta", text: meta })), right));
}

function pageTop() {
  const chip = (key, label) => el("button", { type: "button", class: "chip", "aria-pressed": String(state.topRange === key), text: label,
    onclick: () => { state.topRange = key; state.limit = 60; render(false); } });
  const chips = el("div", { class: "chips" }, chip("2y", "Letzte 2 Jahre"), chip("all", "Alle Zeiten"));
  if (state.topRange === "all") {
    const items = topAllList();
    return [
      pageHead("Best", "bewertet", "Alle Spiele im PS Store mit Metacritic-Wertung, auch ältere.", chips),
      items.length ? el("ol", { class: "rows", style: "padding:0" }, ...items.slice(0, state.limit).map((x, i) => storeRow(x.v, i + 1))) : empty("Noch keine Wertungen", "Die Wertungen werden noch geladen."),
      moreButton(items.length),
    ];
  }
  const items = topList();
  return [
    pageHead("Best", "bewertet", "Die Spiele der letzten zwei Jahre mit der höchsten Metacritic-Wertung.", chips),
    items.length ? el("ol", { class: "rows", style: "padding:0" }, ...items.slice(0, state.limit).map((r, i) => releaseRow(r, "top", i + 1))) : empty("Noch keine Wertungen", "Die Wertungen werden noch geladen."),
    moreButton(items.length),
  ];
}

function pageDeals() {
  const items = dealList();
  const chip = (key, label) => el("button", { type: "button", class: "chip", "aria-pressed": String(state.dealSort === key), text: label,
    onclick: () => { state.dealSort = key; state.limit = 60; render(false); } });
  return [
    pageHead("Top-", "Deals", `${items.length} Spiele sind im PS Store gerade reduziert.`, el("div", { class: "chips" }, chip("off", "Größter Rabatt"), chip("price", "Günstigste"))),
    items.length ? el("ul", { class: "grid-tiles" }, ...items.slice(0, state.limit).map((g) => el("li", {}, dealTile(g)))) : empty("Keine Angebote", "Gerade ist nichts reduziert."),
    moreButton(items.length),
  ];
}

function pageWatch() {
  const list = loadWatch();
  const head = pageHead("Merk", "liste", "Wird nur in diesem Browser gespeichert.");
  if (!list.length) return [head, empty("Noch leer", "Öffne ein Spiel und tipp auf „Merken“. Dann siehst du hier Preis und Release auf einen Blick.")];
  return [head, el("ul", { class: "watch-grid" }, ...list.map((w) => {
    const v = viewFromWatch(w);
    const meta = [];
    if (v.release?.date && daysUntil(v.release.date) > 0) meta.push(`erscheint ${countdownText(daysUntil(v.release.date))}`);
    if (v.store) meta.push(priceText(v.store) + (v.store.d > 0 ? ` (−${v.store.d} %)` : ""));
    const eb = bestEbay(v);
    if (eb) meta.push(`Disc ab ${euro(eb.total)}`);
    return el("li", { class: "watch-card" },
      el("button", { type: "button", onclick: () => go(v) }, cover(v.store, v.title, 128),
        el("span", { style: "min-width:0" }, el("span", { class: "s-name", text: v.title }), el("span", { class: "s-meta", text: meta.join(" · ") || "Kein Preis bekannt" }))),
      el("button", { type: "button", class: "remove", "aria-label": `${w.title} von der Merkliste entfernen`, text: "×",
        onclick: () => { saveWatch(loadWatch().filter((x) => !sameWatch(x, w))); renderNav(); render(false); } }));
  }))];
}

// ---------- Spielseite ----------
function platformOf(v) {
  const platforms = v.release ? v.release.platforms : v.store ? v.store.p.split("/") : [pfPref() || "PS5"];
  const pf = pfPref() && platforms.includes(pfPref()) ? pfPref() : platforms[0] || "PS5";
  return { platforms, pf };
}
function ebayOf(v) {
  const { pf } = platformOf(v);
  const keys = [v.release ? v.release.title : v.title, baseName(v.title), v.store ? baseName(v.store.n) : null, storeRating(v.store)?.w?.replace(/\s*\([^)]*\)\s*$/, "")];
  for (const t of keys) if (t && state.ebay[`${norm(t)}|${pf}`]) return state.ebay[`${norm(t)}|${pf}`];
  return null;
}
function bestEbay(v) {
  const eb = ebayOf(v);
  return [eb?.new, eb?.used].filter((o) => o && safeUrl(o.url)).sort((a, b) => a.total - b.total)[0] || null;
}

function shopLogo(name) {
  const base = name.split(/[ ·:]/)[0];
  return el("span", { class: "shop__logo", style: `--h:${SHOP_HUE[base] ?? hue(base)}`, "aria-hidden": "true", text: base.slice(0, 2) });
}
function shopLinks(list, title, platform) {
  const q = encodeURIComponent(clean(title));
  return list.map((s) => el("li", { class: "shop" },
    el("a", { href: s.url.replaceAll("{q}", q).replaceAll("{p}", platform), target: "_blank", rel: "noopener noreferrer" },
      shopLogo(s.name),
      el("span", { class: "shop__name" }, s.name, el("span", { class: "shop__hint", text: s.hint })),
      el("span", { class: "shop__go", text: "Ansehen →" }))));
}
function storePrice(g) {
  const box = el("span", { class: "price" });
  const row = el("span", { class: "price-row" });
  if (g.d > 0 && g.b > g.f) row.append(el("span", { class: "price-off", text: `−${g.d} %` }), el("span", { class: "price-was", text: euro(g.b) }));
  row.append(el("span", { class: "price-now", text: priceText(g) }));
  box.append(row);
  if (g.u > 0 && g.f > 0) box.append(el("span", { class: "price-plus", text: `mit PS Plus ${euro(Math.round(g.f * (100 - g.u)) / 100)}` }));
  if (g.s) box.append(el("span", { class: "price-plus", text: "im PS-Plus-Abo enthalten" }));
  return box;
}

function gameView([kind, raw]) {
  let key = "";
  try { key = decodeURIComponent(raw || ""); } catch { key = raw || ""; }
  if (kind === "store") {
    const g = state.storeById.get(key);
    return g ? viewOfStore(g) : null;
  }
  const n = norm(key);
  const r = state.releases.find((x) => x._n === n);
  if (r) return viewOfRelease(r);
  const g = (state.storeByNorm.get(n) || [])[0];
  if (g) return viewOfStore(g);
  return key && state.releases.length ? { title: key, release: null, store: null } : null;
}

function pageGame(route) {
  const v = gameView(route);
  const back = el("button", { type: "button", class: "back", onclick: () => (history.length > 1 ? history.back() : (location.hash = "#/")) }, "← Zurück");
  if (!v) return [back, empty(state.store.length ? "Spiel nicht gefunden" : "Daten werden geladen …", "")];
  document.title = `${v.title} · PS Preisradar`;
  const r = v.release, s = v.store;
  const { platforms, pf } = platformOf(v);
  const upcoming = r && (!r.date || daysUntil(r.date) > 0);

  const tags = el("div", { class: "tags" }, ...platforms.map((p) => el("span", { class: "tag tag--pf", text: p })));
  if (r?.type) tags.append(el("span", { class: "tag", text: typeDe(r.type) }));
  if (!r && s) tags.append(el("span", { class: "tag", text: s.k }));
  if (r?.date) tags.append(el("span", { class: "tag", text: upcoming ? `erscheint ${countdownText(daysUntil(r.date))}` : fmtDate(r.date, { day: "numeric", month: "short", year: "numeric" }) }));
  else if (r) tags.append(el("span", { class: "tag", text: approxDe(r.approx) }));
  const allRev = reviewsOf(v);
  const sc = scoreOf(allRev);
  if (sc) tags.append(el("span", { class: `tag mc ${scoreClass(sc.n)}`, style: "height:auto", title: sc.title, text: sc.label ? `${sc.label === "OC " ? "OpenCritic" : "Presse Ø"} ${sc.n}` : `Metacritic ${sc.n}` }));
  const stars = starsOf(v);
  if (stars != null) tags.append(el("span", { class: "tag", title: "Spielerwertung im PS Store", text: `${starText(stars)} Spieler` }));

  const watchBtn = el("button", { type: "button", class: "btn" });
  const setWatchText = () => { const on = isWatched(v); watchBtn.setAttribute("aria-pressed", String(on)); watchBtn.textContent = on ? "♥ Gemerkt" : "♡ Merken"; };
  setWatchText();
  watchBtn.addEventListener("click", () => { toggleWatch(v); setWatchText(); });
  const actions = el("div", { class: "hero-actions" }, watchBtn,
    el("a", { class: "btn", href: `https://www.youtube.com/results?search_query=${encodeURIComponent(clean(v.title) + " trailer")}`, target: "_blank", rel: "noopener noreferrer", text: "▶ Trailer" }));

  const big = cover(s, v.title, 400, "thumb");
  if (big.classList.contains("noimg")) big.classList.add("cover-big");
  const hero = el("section", { class: "game-hero" },
    el("span", { class: "game-hero__bg", "aria-hidden": "true" }, cover(s, v.title, 240, "")),
    big,
    el("div", { style: "min-width:0" }, el("h1", { text: v.title }), tags, actions));

  // Preise auf einen Blick
  const eb = ebayOf(v);
  const best = [];
  if (s) best.push({ label: "Digital · PS Store", price: s.s && s.f === 0 ? null : s.f, text: priceText(s), sub: s.d > 0 ? `−${s.d} % statt ${euro(s.b)}` : "regulärer Preis", url: storeUrl(s) });
  for (const [cond, label] of [["new", "Disc neu · eBay"], ["used", "Disc gebraucht · eBay"]]) {
    const o = eb?.[cond];
    if (o && safeUrl(o.url)) best.push({ label, price: o.total, text: euro(o.total), sub: o.ship > 0 ? `inkl. ${euro(o.ship)} Versand` : "Versand kostenlos", url: o.url });
  }
  const min = Math.min(...best.map((b) => b.price ?? Infinity));
  const bestBox = best.length ? el("div", { class: "best" }, ...best.map((b) => {
    const win = best.length > 1 && b.price === min;
    return el("a", { href: b.url, target: "_blank", rel: "noopener noreferrer", class: win ? "is-winner" : null },
      el("small", { text: (win ? "★ Günstigster · " : "") + b.label }), el("b", { text: b.text }), el("span", { text: b.sub }));
  })) : null;

  // Reiter auf der Spielseite
  const tabs = [["preise", "Preise & Shops"], ["wertungen", "Wertungen"], ["infos", "Infos"]];
  const panel = el("div", { role: "tabpanel" });
  const fillPanel = () => {
    if (state.gameTab === "wertungen") {
      const rev = allRev;
      const scores = el("div", { class: "scores" });
      if (rev) {
        if (typeof rev.Metacritic === "number") scores.append(el("div", { class: `score score--big ${scoreClass(rev.Metacritic)}` }, el("b", { text: String(rev.Metacritic) }), el("span", { text: "Metacritic" })));
        if (typeof rev.OpenCritic === "number") scores.append(el("div", { class: `score score--big ${scoreClass(rev.OpenCritic)}` }, el("b", { text: `${rev.OpenCritic}%` }), el("span", { text: "OpenCritic empfiehlt" })));
        for (const k of REVIEW_ORDER) if (rev[k]) scores.append(el("div", { class: "score" }, el("b", { text: rev[k] }), el("span", { text: k })));
      }
      if (stars != null) scores.append(el("div", { class: `score score--big ${scoreClass(stars * 20)}` }, el("b", { text: starText(stars) }), el("span", { text: "PS-Store-Spieler" })));
      panel.replaceChildren(el("div", { class: "card" }, el("div", { class: "card__head" }, el("h3", { text: "Wertungen" }), el("span", { text: "Wikipedia und PS Store" })),
        scores.childElementCount ? scores : el("p", { class: "none", text: upcoming ? "Noch nicht erschienen, Wertungen folgen nach dem Release." : "Keine Wertungen gefunden." })));
    } else if (state.gameTab === "infos") {
      const facts = el("dl", { class: "facts" });
      const addFact = (k, val) => { if (val) facts.append(el("dt", { text: k }), el("dd", {}, val)); };
      if (r) {
        addFact("Release", r.date
          ? el("span", { class: "when" }, fmtDate(r.date), el("small", { text: daysUntil(r.date) > 0 ? countdownText(daysUntil(r.date)) : "erschienen" }))
          : el("span", { class: "when", text: approxDe(r.approx) }));
        addFact("Plattform", platforms.join(", "));
        addFact("Art", typeDe(r.type));
        addFact("Genre", r.genre);
        addFact("Entwickler", r.developer);
        if (r.publisher && r.publisher !== r.developer) addFact("Publisher", r.publisher);
      } else if (s) {
        addFact("Plattform", s.p);
        addFact("Edition", s.k);
      }
      const links = el("ul", { class: "shops" });
      if (wikiOf(v)) links.append(...shopLinks([{ name: "Wikipedia", hint: "Handlung, Entwicklung, Rezeption", url: wikiUrl(wikiOf(v)) }], v.title, pf));
      links.append(...shopLinks([{ name: "YouTube", hint: "Trailer und Gameplay", url: "https://www.youtube.com/results?search_query={q}+trailer" }], v.title, pf));
      panel.replaceChildren(
        el("div", { class: "card" }, el("div", { class: "card__head" }, el("h3", { text: "Steckbrief" })), facts.childElementCount ? facts : el("p", { class: "none", text: "Keine Angaben gefunden." })),
        el("div", { class: "card" }, el("div", { class: "card__head" }, el("h3", { text: "Mehr" })), links));
    } else {
      const digital = el("ul", { class: "shops" });
      if (s) digital.append(el("li", { class: "shop is-live" }, el("a", { href: storeUrl(s), target: "_blank", rel: "noopener noreferrer" },
        shopLogo("PlayStation Store"),
        el("span", { class: "shop__name" }, "PlayStation Store", el("span", { class: "shop__hint", text: `${clean(s.n)} · Stand ${timeAgo(state.catalogUpdated)}` })),
        storePrice(s))));
      else digital.append(...shopLinks([{ name: "PlayStation Store", hint: upcoming ? "Noch nicht im deutschen Store gelistet" : "Nicht im Katalog gefunden, Suche öffnen", url: "https://store.playstation.com/de-de/search/{q}" }], v.title, pf));
      digital.append(...shopLinks(DIGITAL_LINKS, v.title, pf));

      const ebayRows = [];
      for (const [cond, label] of [["new", "neu"], ["used", "gebraucht"]]) {
        const o = eb?.[cond];
        const url = safeUrl(o?.url);
        if (!o || !url) continue;
        ebayRows.push(el("li", { class: "shop is-live" }, el("a", { href: url, target: "_blank", rel: "noopener noreferrer" },
          shopLogo("eBay"),
          el("span", { class: "shop__name" }, `eBay · ${label}`, el("span", { class: "shop__hint", text: o.title || "" })),
          el("span", { class: "price" }, el("span", { class: "price-now", text: euro(o.total) }), el("span", { class: "price-plus", text: o.ship > 0 ? `inkl. ${euro(o.ship)} Versand` : "Versand kostenlos" })))));
      }
      const discShops = ebayRows.length ? DISC_SHOPS.map((x) => (x.name === "eBay" ? { ...x, name: "eBay: alle Angebote", hint: "Weitere Angebote ansehen" } : x)) : DISC_SHOPS;
      panel.replaceChildren(
        el("div", { class: "card" }, el("div", { class: "card__head" }, el("h3", { text: "Digital" }), el("span", { text: "Download-Version" })), digital),
        el("div", { class: "card" }, el("div", { class: "card__head" }, el("h3", { text: "Disc" }), el("span", { text: ebayRows.length ? `eBay ${timeAgo(eb.at)}` : "Physische Version" })),
          el("ul", { class: "shops" }, ...ebayRows, ...shopLinks(discShops, v.title, pf))));
    }
  };
  const tabBar = el("div", { class: "gtabs", role: "tablist", "aria-label": "Bereiche des Spiels" }, ...tabs.map(([k, label]) => el("button", {
    type: "button", role: "tab", "aria-selected": String(state.gameTab === k), text: label,
    onclick: (e) => { state.gameTab = k; tabBar.querySelectorAll("button").forEach((b) => b.setAttribute("aria-selected", String(b === e.currentTarget))); fillPanel(); },
  })));
  fillPanel();
  return [back, hero, bestBox, tabBar, panel];
}

// ---------- Router ----------
function parseRoute() {
  const parts = location.hash.replace(/^#\/?/, "").split("/");
  return isGameRoute(parts[0]) ? [parts[0], parts.slice(1).join("/")] : [parts[0] || ""];
}

function renderNav() {
  const [cur] = parseRoute();
  const n = loadWatch().length;
  for (const [id, mobile] of [["nav", false], ["dock", true]]) {
    $(id).replaceChildren(...PAGES.map((p) => el("a", { href: `#/${p.route}`, "aria-current": cur === p.route ? "page" : null },
      mobile ? icon(p.icon) : null,
      el("span", { text: mobile ? p.label : p.long || p.label }),
      p.route === "merkliste" && n ? el("span", { class: "badge", text: String(n) }) : null)));
  }
}

const ROUTES = { "": pageHome, bald: pageSoon, neu: pageNew, top: pageTop, deals: pageDeals, merkliste: pageWatch, spiel: pageGame, store: pageGame };

function render(fresh = true) {
  const route = parseRoute();
  const page = $("page");
  if (!isGameRoute(route[0])) document.title = "PS Preisradar";
  const out = (ROUTES[route[0]] || pageHome)(route);
  page.replaceChildren(...[].concat(out).filter(Boolean));
  if (fresh) { page.classList.remove("is-in"); void page.offsetWidth; page.classList.add("is-in"); }
  renderNav();
}

let lastHash = location.hash;
window.addEventListener("hashchange", () => {
  scrollMemory.set(lastHash, window.scrollY);
  lastHash = location.hash;
  state.limit = 60;
  const [k] = parseRoute();
  if (isGameRoute(k)) state.gameTab = "preise";
  render(true);
  const y = isGameRoute(k) ? 0 : scrollMemory.get(location.hash) || 0;
  window.scrollTo(0, y);
});

// ---------- Stand ----------
function timeAgo(iso) {
  if (!iso) return "unbekannt";
  const min = Math.round((Date.now() - new Date(iso)) / 60000);
  if (min < 1) return "gerade eben";
  if (min < 60) return `vor ${min} Min.`;
  const h = Math.round(min / 60);
  if (h < 24) return `vor ${h} Std.`;
  const d = Math.round(h / 24);
  return d === 1 ? "gestern" : `vor ${d} Tagen`;
}

function renderStamp() {
  const s = $("stamp");
  if (!state.catalogUpdated && !state.releasesUpdated) { s.textContent = "Lade Daten …"; s.classList.add("is-stale"); return; }
  s.classList.toggle("is-stale", !state.catalogUpdated || Date.now() - new Date(state.catalogUpdated) > 30 * 3600 * 1000);
  s.textContent = `Stand ${timeAgo(state.catalogUpdated)}`;
  s.title = `Preise ${timeAgo(state.catalogUpdated)} · Releases ${timeAgo(state.releasesUpdated)} · eBay ${timeAgo(state.ebayUpdated)}`;
  document.querySelectorAll("[data-until]").forEach(fillCountdown);
}

// ---------- Laden ----------
async function getJson(path) {
  const res = await fetch(`${path}?t=${Date.now()}`, { cache: "no-store" });
  if (!res.ok) throw new Error(res.status);
  return res.json();
}

async function refresh() {
  let changed = false;
  try {
    const cat = await getJson("data/catalog.json");
    if (cat.updated !== state.catalogUpdated && Array.isArray(cat.games)) {
      state.store = cat.games.filter((g) => g && typeof g.n === "string" && typeof g.f === "number");
      state.storeById = new Map();
      state.storeByNorm = new Map();
      for (const g of state.store) {
        g._n = norm(g.n);
        state.storeById.set(g.id, g);
        if (!state.storeByNorm.has(g._n)) state.storeByNorm.set(g._n, []);
        state.storeByNorm.get(g._n).push(g);
      }
      state.catalogUpdated = cat.updated || null;
      changed = true;
    }
  } catch { /* alter Stand bleibt */ }
  try {
    const rel = await getJson("data/releases.json");
    if (rel.updated !== state.releasesUpdated && Array.isArray(rel.games)) {
      state.releases = rel.games.filter((r) => r && typeof r.title === "string" && Array.isArray(r.platforms));
      for (const r of state.releases) r._n = norm(r.title);
      state.releasesUpdated = rel.updated || null;
      changed = true;
    }
  } catch { /* alter Stand bleibt */ }
  try {
    const eb = await getJson("data/ebay.json");
    if (eb.updated !== state.ebayUpdated && eb.prices && typeof eb.prices === "object") {
      state.ebay = eb.prices;
      state.ebayUpdated = eb.updated || null;
      changed = true;
    }
  } catch { /* noch keine eBay-Daten */ }
  try {
    const ra = await getJson("data/ratings.json");
    if (ra.updated !== state.ratingsUpdated && ra.ratings && typeof ra.ratings === "object") {
      state.ratings = ra.ratings;
      state.ratingsUpdated = ra.updated || null;
      changed = true;
    }
  } catch { /* noch keine Store-Wertungen */ }
  try {
    const st = await getJson("data/psrating.json");
    if (st.updated !== state.starsUpdated && st.ratings && typeof st.ratings === "object") {
      state.stars = st.ratings;
      state.starsUpdated = st.updated || null;
      changed = true;
    }
  } catch { /* noch keine Spielerwertungen */ }
  if (changed) {
    matchCache.clear();
    const y = window.scrollY;
    render(false);
    window.scrollTo(0, y);
  }
  renderStamp();
}

// ---------- Start ----------
const input = $("q");
input.addEventListener("input", () => { state.active = -1; renderSuggest(); });
input.addEventListener("focus", renderSuggest);
input.addEventListener("blur", () => setTimeout(closeSuggest, 120));
input.addEventListener("keydown", (e) => {
  const list = state.suggest || [];
  if (e.key === "ArrowDown" && list.length) { e.preventDefault(); state.active = (state.active + 1) % list.length; renderSuggest(); }
  else if (e.key === "ArrowUp" && list.length) { e.preventDefault(); state.active = (state.active - 1 + list.length) % list.length; renderSuggest(); }
  else if (e.key === "Escape") closeSuggest();
  else if (e.key === "Enter" && state.active >= 0 && list[state.active]) { e.preventDefault(); pick(resolve(list[state.active])); }
});
$("search-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const text = input.value.trim();
  if (!text) return;
  const hits = search(text, 1);
  pick(hits.length ? resolve(hits[0]) : { title: text, release: null, store: null });
});
document.querySelectorAll('input[name="platform"]').forEach((r) => r.addEventListener("change", () => { state.limit = 60; matchCache.clear(); render(false); }));
try { if (localStorage.getItem(NOTABLE_KEY) === "0") state.notable = false; } catch { /* egal */ }
if ("scrollRestoration" in history) history.scrollRestoration = "manual";

render(true);
refresh();
setInterval(refresh, REFRESH_MS);
setInterval(renderStamp, 60 * 1000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
