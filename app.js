"use strict";

// ---------- Shops ----------
// Digital: Preis kommt live aus dem PS-Store-Katalog, PSPrices als Vergleich.
// Disc: Die Shops sperren automatische Abfragen, deshalb Links zur Suche.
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

const IMG = "https://image.api.playstation.com/";
const REFRESH_MS = 10 * 60 * 1000;
const STORE_KEY = "ps-preisradar:watch3";
const TAB_KEY = "ps-preisradar:tab";
const NOTABLE_KEY = "ps-preisradar:notable";
const KIND_RANK = { "Vollversion": 0, "Premium-Edition": 1, "Bundle": 2 };
const TYPES_DE = {
  "Original": "Neues Spiel", "Port": "Portierung", "Remaster": "Remaster", "Remake": "Remake", "Compilation": "Sammlung",
  "Expansion": "Erweiterung", "Full release": "Vollversion", "Early access": "Early Access", "Episode": "Episode", "Rerelease": "Neuauflage",
};
const REVIEW_ORDER = ["IGN", "GameSpot", "Game Informer", "Eurogamer", "GamesRadar+", "Famitsu", "Destructoid", "PC Gamer", "Polygon"];

const $ = (id) => document.getElementById(id);
const state = {
  store: [], storeById: new Map(), storeByNorm: new Map(), catalogUpdated: null,
  releases: [], releasesUpdated: null, ebay: {}, ebayUpdated: null,
  tab: "upcoming", limit: 60, notable: true, current: null, suggest: [], active: -1,
};
const matchCache = new Map();

// ---------- Hilfsfunktionen ----------
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null) continue;
    if (k === "class") node.className = v;
    else if (k === "text") node.textContent = v;
    else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v);
  }
  for (const c of children) if (c != null && c !== false) node.append(c);
  return node;
}
const norm = (s) => String(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[™®©]/g, "").replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();
const clean = (s) => String(s).replace(/[™®©]/g, "").replace(/\s+/g, " ").trim();
const euro = (n) => (n === 0 ? "Kostenlos" : new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format(n));
const pfPref = () => document.querySelector('input[name="platform"]:checked').value;
const today = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
const parseDay = (iso) => { const [y, m, d] = iso.split("-").map(Number); return new Date(y, m - 1, d); };
const daysUntil = (iso) => Math.round((parseDay(iso) - today()) / 86400000);
const fmtDate = (iso, opts = { weekday: "short", day: "numeric", month: "long", year: "numeric" }) => parseDay(iso).toLocaleDateString("de-DE", opts);
const monthLabel = (iso) => parseDay(iso).toLocaleDateString("de-DE", { month: "long", year: "numeric" });
const safeUrl = (u) => (typeof u === "string" && u.startsWith("https://") ? u : null);
const wikiUrl = (t) => `https://en.wikipedia.org/wiki/${encodeURIComponent(t.replace(/ /g, "_"))}`;
const storeUrl = (g) => `https://store.playstation.com/de-de/product/${encodeURIComponent(g.id)}`;
const typeDe = (t) => (t ? t.split(/,\s*|\s*\+\s*/).map((x) => TYPES_DE[x] || x).join(", ") : "");

function approxDe(a) {
  if (!a) return "Termin offen";
  const months = { January: "Januar", February: "Februar", March: "März", April: "April", May: "Mai", June: "Juni", July: "Juli", August: "August", September: "September", October: "Oktober", November: "November", December: "Dezember" };
  let s = a;
  for (const [en, de] of Object.entries(months)) s = s.replace(en, de);
  s = s.replace(/\b(Spring|Summer|Fall|Autumn|Winter|Early|Mid|Late)\b/gi, (m) => ({ spring: "Frühjahr", summer: "Sommer", fall: "Herbst", autumn: "Herbst", winter: "Winter", early: "Anfang", mid: "Mitte", late: "Ende" })[m.toLowerCase()]);
  return /^\d{4}$/.test(s) ? `Im Laufe von ${s}` : s;
}

function cover(g, size = 160, cls = "thumb") {
  if (g && g.i) {
    const img = el("img", { class: cls, src: `${IMG}${g.i}?w=${size}`, alt: "", loading: "lazy", referrerpolicy: "no-referrer" });
    img.addEventListener("error", () => img.replaceWith(el("span", { class: "noimg", "aria-hidden": "true", text: "PS" })));
    return img;
  }
  return el("span", { class: "noimg", "aria-hidden": "true", text: "PS" });
}

function scoreClass(n) { return n >= 75 ? "is-good" : n >= 50 ? "is-mid" : "is-bad"; }
function mcBadge(r) {
  const n = r?.reviews?.Metacritic;
  return typeof n === "number" ? el("span", { class: `mc ${scoreClass(n)}`, title: "Metacritic", text: String(n) }) : null;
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

// Ein Treffer -> vollständige Ansicht mit Release-Daten und Store-Preis
function resolve(item) {
  if (item.release) return { title: item.release.title, release: item.release, store: storeFor(item.release.title, item.release.platforms) };
  const rel = releaseFor(item.store);
  return { title: clean(item.store.n), release: rel, store: item.store };
}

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
    right.append(s.s && s.f === 0 ? "Im Abo" : euro(s.f));
    if (s.d > 0) right.append(el("small", { text: `−${s.d} %` }));
  } else if (mcBadge(r)) right.append(mcBadge(r));
  const li = el("li", { role: "option", id: `sg-${i}`, "aria-selected": String(i === state.active) },
    cover(s, 88),
    el("span", {}, el("span", { class: "s-name", text: v.title }), el("span", { class: "s-meta", text: meta.join(" · ") })),
    right);
  li.addEventListener("mousedown", (e) => { e.preventDefault(); open(v); });
  return li;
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

// ---------- Spielansicht ----------
function shopLinks(list, title, platform) {
  const q = encodeURIComponent(clean(title));
  return list.map((s) => el("li", { class: "shop" },
    el("a", { href: s.url.replaceAll("{q}", q).replaceAll("{p}", platform), target: "_blank", rel: "noopener noreferrer" },
      el("span", { class: "shop__name" }, s.name, el("span", { class: "shop__hint", text: s.hint })),
      el("span", { class: "shop__go", text: "Preis ansehen →" }))));
}

function storePrice(g) {
  const box = el("span", { class: "price" });
  const row = el("span", { class: "price-row" });
  if (g.d > 0 && g.b > g.f) row.append(el("span", { class: "price-off", text: `−${g.d} %` }), el("span", { class: "price-was", text: euro(g.b) }));
  row.append(el("span", { class: "price-now", text: g.s && g.f === 0 ? "Im Abo" : euro(g.f) }));
  box.append(row);
  if (g.u > 0 && g.f > 0) box.append(el("span", { class: "price-plus", text: `mit PS Plus ${euro(Math.round(g.f * (100 - g.u)) / 100)}` }));
  if (g.s) box.append(el("span", { class: "price-plus", text: "im PS-Plus-Abo enthalten" }));
  return box;
}

function renderDetail() {
  const body = $("detail-body");
  const v = state.current;
  if (!v) {
    body.replaceChildren(el("div", { class: "placeholder" },
      el("p", { text: "Such oben ein Spiel oder tipp rechts auf einen Eintrag." }),
      el("p", { text: "Du siehst dann Release-Termin, Wertungen, den aktuellen PS-Store-Preis und die Shops für die Disc-Version." })));
    return;
  }
  const r = v.release, s = v.store;
  const platforms = r ? r.platforms : s ? s.p.split("/") : [pfPref() || "PS5"];
  const pf = pfPref() && platforms.includes(pfPref()) ? pfPref() : platforms[0] || "PS5";

  const tags = el("div", { class: "tags" }, ...platforms.map((p) => el("span", { class: "tag tag--pf", text: p })));
  if (r?.type) tags.append(el("span", { class: "tag", text: typeDe(r.type) }));
  if (!r && s) tags.append(el("span", { class: "tag", text: s.k }));

  const facts = el("dl", { class: "facts" });
  const addFact = (k, val) => { if (val) facts.append(el("dt", { text: k }), el("dd", {}, val)); };
  if (r) {
    let when;
    if (r.date) {
      const d = daysUntil(r.date);
      when = el("span", { class: "when" }, fmtDate(r.date),
        el("small", { text: d > 1 ? `in ${d} Tagen` : d === 1 ? "morgen" : d === 0 ? "heute" : "erschienen" }));
    } else when = el("span", { class: "when", text: approxDe(r.approx) });
    addFact("Release", when);
    addFact("Genre", r.genre);
    addFact("Entwickler", r.developer);
    if (r.publisher && r.publisher !== r.developer) addFact("Publisher", r.publisher);
  }

  // Wertungen
  const rev = r?.reviews;
  const scores = el("div", { class: "scores" });
  if (rev) {
    if (typeof rev.Metacritic === "number") scores.append(el("div", { class: `score score--big ${scoreClass(rev.Metacritic)}` }, el("b", { text: String(rev.Metacritic) }), el("span", { text: "Metacritic" })));
    if (typeof rev.OpenCritic === "number") scores.append(el("div", { class: `score score--big ${scoreClass(rev.OpenCritic)}` }, el("b", { text: `${rev.OpenCritic} %` }), el("span", { text: "OpenCritic empfiehlt" })));
    for (const k of REVIEW_ORDER) if (rev[k]) scores.append(el("div", { class: "score" }, el("b", { text: rev[k] }), el("span", { text: k })));
  }
  const upcoming = r && (!r.date || daysUntil(r.date) > 0);
  const scoreSect = el("div", { class: "sect" }, el("div", { class: "sect__head" }, el("h4", { text: "Wertungen" })),
    scores.childElementCount ? scores : el("p", { class: "none", text: upcoming ? "Noch nicht erschienen, Wertungen folgen nach dem Release." : "Keine Wertungen gefunden." }));

  // Preise digital
  const digital = el("ul", { class: "shops" });
  if (s) {
    digital.append(el("li", { class: "shop is-live" }, el("a", { href: storeUrl(s), target: "_blank", rel: "noopener noreferrer" },
      el("span", { class: "shop__name" }, "PlayStation Store", el("span", { class: "shop__hint", text: `${clean(s.n)} · Stand ${timeAgo(state.catalogUpdated)}` })),
      storePrice(s))));
  } else {
    digital.append(...shopLinks([{ name: "PlayStation Store", hint: upcoming ? "Noch nicht im deutschen Store gelistet" : "Nicht im Katalog gefunden, Suche öffnen", url: "https://store.playstation.com/de-de/search/{q}" }], v.title, pf));
  }
  digital.append(...shopLinks(DIGITAL_LINKS, v.title, pf));

  // eBay-Preise (offizielle Schnittstelle), sonst nur Links
  const eb = state.ebay[`${norm(r ? r.title : v.title)}|${pf}`];
  const ebayRows = [];
  for (const [cond, label] of [["new", "neu"], ["used", "gebraucht"]]) {
    const o = eb?.[cond];
    const url = safeUrl(o?.url);
    if (!o || !url) continue;
    ebayRows.push(el("li", { class: "shop is-live" }, el("a", { href: url, target: "_blank", rel: "noopener noreferrer" },
      el("span", { class: "shop__name" }, `eBay · ${label}`, el("span", { class: "shop__hint", text: o.title || "" })),
      el("span", { class: "price" },
        el("span", { class: "price-now", text: euro(o.total) }),
        el("span", { class: "price-plus", text: o.ship > 0 ? `inkl. ${euro(o.ship)} Versand` : "Versand kostenlos" })))));
  }
  const discShops = ebayRows.length ? DISC_SHOPS.map((s) => (s.name === "eBay" ? { ...s, name: "eBay: alle Angebote", hint: "Weitere Angebote ansehen" } : s)) : DISC_SHOPS;
  const disc = el("ul", { class: "shops" }, ...ebayRows, ...shopLinks(discShops, v.title, pf));
  const discNote = ebayRows.length ? `eBay-Preis ${timeAgo(eb.at)}, günstigstes Sofort-Kaufen-Angebot` : "Physische Version";

  const more = el("div", { class: "more" });
  if (r?.wiki) more.append(el("a", { href: wikiUrl(r.wiki), target: "_blank", rel: "noopener noreferrer", text: "Mehr bei Wikipedia" }));
  more.append(el("a", { href: `https://www.youtube.com/results?search_query=${encodeURIComponent(clean(v.title) + " trailer")}`, target: "_blank", rel: "noopener noreferrer", text: "Trailer ansehen" }));

  body.replaceChildren(el("article", { class: "card" },
    el("div", { class: "game__hero" }, cover(s, 240), el("div", {}, el("strong", { class: "game__title", text: v.title }), tags)),
    facts.childElementCount ? facts : null,
    scoreSect,
    el("div", { class: "sect" }, el("div", { class: "sect__head" }, el("h4", { text: "Digital" }), el("span", { text: "Download-Version" })), digital),
    el("div", { class: "sect" }, el("div", { class: "sect__head" }, el("h4", { text: "Disc" }), el("span", { text: discNote })), disc),
    more));
}

function open(v) {
  state.current = v;
  $("q").value = v.title;
  closeSuggest();
  renderDetail();
  updateWatchBtn();
  renderList();
  if (window.matchMedia("(max-width: 880px)").matches) $("detail").scrollIntoView({ behavior: "smooth", block: "start" });
}

function openByQuery(text) {
  const hits = search(text, 1);
  if (hits.length) return open(resolve(hits[0]));
  open({ title: text.trim(), release: null, store: null });
}

// ---------- Merkliste (nur in diesem Browser) ----------
function loadWatch() {
  try { const v = JSON.parse(localStorage.getItem(STORE_KEY)); return Array.isArray(v) ? v : []; } catch { return []; }
}
function saveWatch(list) {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(list)); } catch { /* Speicher nicht verfügbar */ }
}
const watchItem = (v) => ({ title: v.title, storeId: v.store?.id || null });
const sameWatch = (a, b) => norm(a.title) === norm(b.title);

function viewFromWatch(w) {
  const store = w.storeId ? state.storeById.get(w.storeId) : null;
  const release = state.releases.find((r) => r._n === norm(w.title)) || (store ? releaseFor(store) : null);
  return { title: w.title, release, store: store || (release ? storeFor(release.title, release.platforms) : null) };
}

function renderWatch() {
  const list = loadWatch();
  $("watch").hidden = list.length === 0;
  $("watch-list").replaceChildren(...list.map((w) => {
    const v = viewFromWatch(w);
    let info;
    if (v.store) info = el("span", { class: "w-info is-price" }, v.store.s && v.store.f === 0 ? "Im Abo" : euro(v.store.f), v.store.d > 0 ? el("small", { text: `−${v.store.d} %` }) : null);
    else if (v.release?.date && daysUntil(v.release.date) > 0) info = el("span", { class: "w-info", text: `in ${daysUntil(v.release.date)} T.` });
    else info = el("span", { class: "w-info", text: "" });
    return el("li", {},
      el("button", { type: "button", onclick: () => open(v) }, el("span", { text: v.title }), info),
      el("button", { type: "button", class: "remove", "aria-label": `${w.title} von der Merkliste entfernen`, text: "×",
        onclick: () => { saveWatch(loadWatch().filter((x) => !sameWatch(x, w))); renderWatch(); updateWatchBtn(); } }));
  }));
}

function updateWatchBtn() {
  const btn = $("watch-btn");
  if (!state.current) { btn.hidden = true; return; }
  const on = loadWatch().some((w) => sameWatch(w, state.current));
  btn.hidden = false;
  btn.setAttribute("aria-pressed", String(on));
  btn.textContent = on ? "Gemerkt" : "Merken";
}

// ---------- Listen ----------
const INTROS = {
  upcoming: "Angekündigte Spiele für PS5 und PS4, nach Termin sortiert.",
  recent: "Was in den letzten Monaten erschienen ist, neueste zuerst.",
  top: "Die bestbewerteten Spiele der letzten zwei Jahre laut Metacritic.",
  deals: "Die größten Rabatte im PS Store gerade.",
};

function releaseRow(r, showCountdown) {
  const s = storeFor(r.title, r.platforms);
  const day = r.date
    ? el("span", { class: "day" }, el("b", { text: String(parseDay(r.date).getDate()) }), el("span", { text: parseDay(r.date).toLocaleDateString("de-DE", { month: "short" }).replace(".", "") }))
    : el("span", { class: "day is-open" }, el("b", { text: "?" }), el("span", { text: "offen" }));
  const meta = [r.platforms.join("/"), typeDe(r.type), r.genre].filter(Boolean).join(" · ");
  const right = el("span", { class: "s-right" });
  if (showCountdown && r.date) {
    const d = daysUntil(r.date);
    right.append(el("span", { class: "count", text: d === 0 ? "heute" : d === 1 ? "morgen" : `in ${d} T.` }));
  }
  const badge = mcBadge(r);
  if (badge && !showCountdown) right.append(badge);
  if (s && !showCountdown) right.append(el("small", { class: "", text: euro(s.f) }));
  const active = state.current?.release === r;
  return el("li", {}, el("button", { type: "button", class: "row" + (active ? " is-active" : ""), onclick: () => open({ title: r.title, release: r, store: s }) },
    day, cover(s, 88), el("span", { style: "min-width:0" }, el("span", { class: "s-name", text: r.title }), el("span", { class: "s-meta", text: meta })), right));
}

function grouped(list, showCountdown) {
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
    ul.append(releaseRow(r, showCountdown));
  }
  return frag;
}

function renderList() {
  const box = $("list");
  const pf = pfPref();
  const byPf = (r) => (!pf || r.platforms.includes(pf)) && (!state.notable || r.wiki);
  $("notable-wrap").hidden = state.tab === "deals" || state.tab === "top";
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const todayIso = iso(today());
  $("list-intro").textContent = INTROS[state.tab];
  document.querySelectorAll(".tabs button").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.tab === state.tab)));
  box.setAttribute("aria-labelledby", `tab-${state.tab}`);

  let items = [];
  if (state.tab === "upcoming") {
    const dated = state.releases.filter((r) => byPf(r) && r.date && r.date >= todayIso);
    const open = state.releases.filter((r) => byPf(r) && !r.date && r.approx && /\d{4}/.test(r.approx) && Number(r.approx.match(/\d{4}/)[0]) >= today().getFullYear());
    items = [...dated, ...open];
    if (!items.length) { box.replaceChildren(el("p", { class: "empty", text: "Gerade keine angekündigten Spiele geladen." })); return; }
    box.replaceChildren(grouped(items.slice(0, state.limit), true));
  } else if (state.tab === "recent") {
    const from = new Date(today()); from.setMonth(from.getMonth() - 6);
    items = state.releases.filter((r) => byPf(r) && r.date && r.date < todayIso && r.date >= iso(from)).sort((a, b) => b.date.localeCompare(a.date));
    box.replaceChildren(items.length ? grouped(items.slice(0, state.limit), false) : el("p", { class: "empty", text: "Keine Releases in den letzten sechs Monaten gefunden." }));
  } else if (state.tab === "top") {
    const from = new Date(today()); from.setFullYear(from.getFullYear() - 2);
    items = state.releases.filter((r) => byPf(r) && r.date && r.date < todayIso && r.date >= iso(from) && typeof r.reviews?.Metacritic === "number")
      .sort((a, b) => b.reviews.Metacritic - a.reviews.Metacritic || b.date.localeCompare(a.date));
    const ul = el("ul", { class: "rows" }, ...items.slice(0, state.limit).map((r) => releaseRow(r, false)));
    box.replaceChildren(items.length ? ul : el("p", { class: "empty", text: "Noch keine Wertungen geladen." }));
  } else {
    items = state.store.filter((g) => g.d > 0 && g.k === "Vollversion" && g.b >= 15 && g.i && (!pf || g.p.includes(pf))).sort((a, b) => b.d - a.d || b.b - a.b);
    box.replaceChildren(el("ul", { class: "deals" }, ...items.slice(0, state.limit).map((g) => el("li", { class: "deal" }, el("button", { type: "button", onclick: () => open(resolve({ store: g })) },
      el("div", { class: "deal__cover" }, cover(g, 320, ""), el("span", { class: "price-off", text: `−${g.d} %` })),
      el("span", { class: "deal__name", text: clean(g.n) }),
      el("span", { class: "price-row" }, el("span", { class: "price-now", text: euro(g.f) }), el("span", { class: "price-was", text: euro(g.b) })))))));
  }
  if (items.length > state.limit) {
    box.append(el("button", { type: "button", class: "ghost list-more", text: `${items.length - state.limit} weitere anzeigen`, onclick: () => { state.limit += 60; renderList(); } }));
  }
}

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
  if (!state.catalogUpdated && !state.releasesUpdated) { s.textContent = "Noch keine Daten"; s.classList.add("is-stale"); return; }
  s.classList.toggle("is-stale", !state.catalogUpdated || Date.now() - new Date(state.catalogUpdated) > 30 * 3600 * 1000);
  s.textContent = `Preise ${timeAgo(state.catalogUpdated)} · Releases ${timeAgo(state.releasesUpdated)}`;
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
  if (changed) {
    matchCache.clear();
    if (state.current) {
      const t = state.current.title;
      state.current = state.current.release
        ? (() => { const r = state.releases.find((x) => x._n === norm(t)); return r ? { title: r.title, release: r, store: storeFor(r.title, r.platforms) } : state.current; })()
        : state.current.store ? resolve({ store: state.storeById.get(state.current.store.id) || state.current.store }) : state.current;
    }
    renderDetail();
    renderWatch();
    renderList();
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
  else if (e.key === "Enter" && state.active >= 0 && list[state.active]) { e.preventDefault(); open(resolve(list[state.active])); }
});
$("search-form").addEventListener("submit", (e) => { e.preventDefault(); if (input.value.trim()) openByQuery(input.value); });
document.querySelectorAll('input[name="platform"]').forEach((r) => r.addEventListener("change", () => { state.limit = 60; renderList(); renderDetail(); }));
document.querySelectorAll(".tabs button").forEach((b) => b.addEventListener("click", () => {
  state.tab = b.dataset.tab;
  state.limit = 60;
  try { localStorage.setItem(TAB_KEY, state.tab); } catch { /* egal */ }
  renderList();
}));
$("watch-btn").addEventListener("click", () => {
  if (!state.current) return;
  const list = loadWatch();
  const exists = list.some((w) => sameWatch(w, state.current));
  saveWatch(exists ? list.filter((w) => !sameWatch(w, state.current)) : [watchItem(state.current), ...list].slice(0, 40));
  renderWatch();
  updateWatchBtn();
});
try { const t = localStorage.getItem(TAB_KEY); if (INTROS[t]) state.tab = t; } catch { /* egal */ }
try { if (localStorage.getItem(NOTABLE_KEY) === "0") state.notable = false; } catch { /* egal */ }
$("notable").checked = state.notable;
$("notable").addEventListener("change", (e) => {
  state.notable = e.target.checked;
  state.limit = 60;
  try { localStorage.setItem(NOTABLE_KEY, state.notable ? "1" : "0"); } catch { /* egal */ }
  renderList();
});

renderDetail();
renderList();
refresh();
setInterval(refresh, REFRESH_MS);
setInterval(renderStamp, 60 * 1000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
