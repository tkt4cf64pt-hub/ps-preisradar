"use strict";

// Andere Shops: Link zur Suche nach dem Spiel. {q} = Titel, {p} = PS5/PS4.
const SHOPS = [
  { id: "psprices", name: "PSPrices", hint: "Preisverlauf, Tiefstpreis", url: "https://psprices.com/region-de/search/?q={q}&platform={p}" },
  { id: "idealo", name: "idealo", hint: "Disc-Version, viele Händler", url: "https://www.idealo.de/preisvergleich/MainSearchProductCategory.html?q={q}%20{p}" },
  { id: "amazon", name: "Amazon", hint: "Disc und Download-Code", url: "https://www.amazon.de/s?k={q}+{p}" },
  { id: "mediamarkt", name: "MediaMarkt", hint: "Disc, Abholung im Markt", url: "https://www.mediamarkt.de/de/search.html?query={q}%20{p}" },
  { id: "saturn", name: "Saturn", hint: "Disc, Abholung im Markt", url: "https://www.saturn.de/de/search.html?query={q}%20{p}" },
];

const POPULAR = ["Gran Turismo 7", "EA Sports FC 26", "Ghost of Yōtei", "Astro Bot", "Elden Ring", "Call of Duty"];
const IMG = "https://image.api.playstation.com/";
const REFRESH_MS = 10 * 60 * 1000;
const STORE_KEY = "ps-preisradar:watch2";
const KIND_RANK = { "Vollversion": 0, "Premium-Edition": 1, "Bundle": 2 };

const $ = (id) => document.getElementById(id);
const state = { news: [], games: [], byId: new Map(), catalogUpdated: null, newsUpdated: null, filter: "Alle", current: null, results: null, active: -1 };

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "class") node.className = v;
    else if (k === "text") node.textContent = v;
    else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v);
  }
  for (const c of children) if (c != null) node.append(c);
  return node;
}

const safeUrl = (u) => (typeof u === "string" && u.startsWith("https://") ? u : null);
const norm = (s) => String(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[™®©]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const cleanTitle = (s) => String(s).replace(/[™®©]/g, "").replace(/\s+/g, " ").trim();
const euro = (n) => (n === 0 ? "Kostenlos" : new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format(n));
const platformPref = () => document.querySelector('input[name="platform"]:checked').value;
const storeUrl = (g) => `https://store.playstation.com/de-de/product/${encodeURIComponent(g.id)}`;

function cover(g, size = 160) {
  if (!g.i) return el("span", { class: "noimg", "aria-hidden": "true" });
  const img = el("img", { src: `${IMG}${g.i}?w=${size}`, alt: "", loading: "lazy", referrerpolicy: "no-referrer" });
  img.addEventListener("error", () => img.replaceWith(el("span", { class: "noimg", "aria-hidden": "true" })));
  return img;
}

function timeAgo(iso) {
  if (!iso) return "";
  const min = Math.round((Date.now() - new Date(iso)) / 60000);
  if (min < 1) return "gerade eben";
  if (min < 60) return `vor ${min} Min.`;
  const h = Math.round(min / 60);
  if (h < 24) return `vor ${h} Std.`;
  const d = Math.round(h / 24);
  return d === 1 ? "gestern" : `vor ${d} Tagen`;
}

function priceBlock(g, cls = "") {
  const wrap = el("span", { class: cls });
  if (g.d > 0 && g.b > g.f) {
    wrap.append(el("span", { class: "price-off", text: `−${g.d} %` }), " ", el("span", { class: "price-was", text: euro(g.b) }), " ");
  }
  wrap.append(el("span", { class: "price-now", text: g.s && g.f === 0 ? "Im Abo" : euro(g.f) }));
  return wrap;
}

// ---------- Katalogsuche ----------
function search(query, limit = 8) {
  const q = norm(query);
  if (q.length < 2) return [];
  const words = q.split(" ");
  const pf = platformPref();
  const hits = [];
  for (const g of state.games) {
    if (pf && !g.p.includes(pf)) continue;
    const t = g._n;
    if (!words.every((w) => t.includes(w))) continue;
    const score = (t === q ? 0 : t.startsWith(q) ? 1 : (" " + t).includes(" " + q) ? 2 : 3) * 10 + Math.min(t.length / 10, 6) + (KIND_RANK[g.k] ?? 3) * 0.5;
    hits.push([score, g]);
  }
  hits.sort((a, b) => a[0] - b[0]);
  return hits.slice(0, limit).map((h) => h[1]);
}

function renderSuggest() {
  const input = $("q");
  const box = $("suggest");
  const list = document.activeElement === input ? search(input.value) : [];
  state.suggest = list;
  const show = input.value.trim().length >= 2 && document.activeElement === input && state.games.length > 0;
  box.hidden = !show;
  input.setAttribute("aria-expanded", String(show));
  if (!show) return;
  if (!list.length) {
    box.replaceChildren(el("li", { class: "s-empty", role: "option", "aria-disabled": "true", text: "Nicht im PS Store gefunden. Mit Enter trotzdem in allen Shops suchen." }));
    return;
  }
  box.replaceChildren(...list.map((g, i) => {
    const price = el("span", { class: "s-price" }, g.s && g.f === 0 ? "Im Abo" : euro(g.f));
    if (g.d > 0) price.append(el("small", { text: `−${g.d} %` }));
    const li = el("li", { role: "option", id: `sg-${i}`, "aria-selected": String(i === state.active) },
      cover(g, 88),
      el("span", {}, el("span", { class: "s-name", text: cleanTitle(g.n) }), el("span", { class: "s-meta", text: `${g.p} · ${g.k}` })),
      price);
    li.addEventListener("mousedown", (e) => { e.preventDefault(); pickGame(g); });
    return li;
  }));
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
const watchKey = (c) => (c.type === "game" ? `id:${c.id}` : `q:${norm(c.title)}:${c.platform}`);

function renderWatch() {
  const list = loadWatch();
  $("watch").hidden = list.length === 0;
  $("watch-list").replaceChildren(...list.map((w) => {
    const g = w.type === "game" ? state.byId.get(w.id) : null;
    const label = el("span", {}, cleanTitle(g ? g.n : w.title));
    const price = g ? el("span", { class: "w-price" }, g.s && g.f === 0 ? "Im Abo" : euro(g.f), g.d > 0 ? el("small", { text: `−${g.d} %` }) : null) : el("span", { class: "w-price", text: w.platform || "" });
    return el("li", {},
      el("button", { type: "button", onclick: () => (g ? pickGame(g) : showQuery(w.title, w.platform)) }, label, price),
      el("button", { type: "button", class: "remove", "aria-label": `${cleanTitle(w.title)} von der Merkliste entfernen`, text: "×",
        onclick: () => { saveWatch(loadWatch().filter((x) => watchKey(x) !== watchKey(w))); renderWatch(); updateWatchBtn(); } }));
  }));
}

function currentWatchItem() {
  const c = state.current;
  if (!c) return null;
  return c.type === "game" ? { type: "game", id: c.game.id, title: c.game.n } : { type: "query", title: c.title, platform: c.platform };
}

function updateWatchBtn() {
  const btn = $("watch-btn");
  const item = currentWatchItem();
  btn.hidden = !item;
  if (!item) return;
  const on = loadWatch().some((w) => watchKey(w) === watchKey(item));
  btn.setAttribute("aria-pressed", String(on));
  btn.textContent = on ? "Gemerkt" : "Merken";
}

// ---------- Preisvergleich ----------
function shopRows(title, platform) {
  const q = encodeURIComponent(cleanTitle(title));
  return SHOPS.map((s) => el("li", { class: "shop" },
    el("a", { href: s.url.replaceAll("{q}", q).replaceAll("{p}", platform), target: "_blank", rel: "noopener noreferrer" },
      el("span", { class: "shop__name" }, s.name, el("span", { class: "shop__hint", text: s.hint })),
      el("span", { class: "shop__go", text: "Preis ansehen →" }))));
}

function renderCompare() {
  const body = $("compare-body");
  const c = state.current;
  if (!c) {
    body.replaceChildren(el("div", { class: "placeholder" },
      el("p", { text: "Gib oben einen Spieletitel ein und wähle einen Vorschlag." }),
      el("p", { text: "Du siehst den aktuellen PS-Store-Preis mit Rabatt und die Links zu den anderen Shops." })));
    return;
  }

  if (c.type === "results") {
    const head = el("p", { class: "results-head", text: c.list.length ? `${c.list.length} Treffer im PS Store für „${c.title}“` : `„${c.title}“ nicht im PS Store gefunden.` });
    const nodes = [head];
    if (c.list.length) {
      nodes.push(el("ul", { class: "results" }, ...c.list.map((g) => el("li", {}, el("button", { type: "button", onclick: () => pickGame(g) },
        cover(g, 88),
        el("span", {}, el("span", { class: "s-name", text: cleanTitle(g.n) }), el("span", { class: "s-meta", text: `${g.p} · ${g.k}` })),
        priceBlock(g, "shop__price-wrap"))))));
    }
    nodes.push(el("article", { class: "game" },
      el("div", { class: "game__title" }, el("strong", { text: `„${c.title}“ in anderen Shops` }), el("span", { class: "game__pf", text: c.platform })),
      el("ul", { class: "shops" }, ...shopRows(c.title, c.platform))));
    body.replaceChildren(...nodes);
    return;
  }

  const g = c.game;
  const pf = platformPref() && g.p.includes(platformPref()) ? platformPref() : g.p.split("/").pop();
  const plusPrice = g.u > 0 && g.f > 0 ? Math.round(g.f * (100 - g.u)) / 100 : null;
  const storePrice = el("span", { class: "shop__price-wrap" }, priceBlock(g));
  if (plusPrice != null) storePrice.append(el("span", { class: "shop__plus", text: `mit PS Plus ${euro(plusPrice)}` }));
  if (g.s) storePrice.append(el("span", { class: "shop__plus", text: "im PS-Plus-Abo enthalten" }));

  const storeRow = el("li", { class: "shop is-best" },
    el("a", { href: storeUrl(g), target: "_blank", rel: "noopener noreferrer" },
      el("span", { class: "shop__name" }, "PlayStation Store", el("span", { class: "shop__hint", text: "Download, Preis von " + timeAgo(state.catalogUpdated) })),
      storePrice));

  body.replaceChildren(el("article", { class: "game" },
    el("div", { class: "game__hero" }, cover(g, 240),
      el("div", {}, el("strong", { text: cleanTitle(g.n) }),
        el("div", { class: "game__tags" }, el("span", { class: "game__pf", text: g.p }), el("span", { text: g.k })))),
    el("ul", { class: "shops" }, storeRow, ...shopRows(g.n, pf)),
    el("p", { class: "game__note", text: "Der PS-Store-Preis wird automatisch abgerufen. Für Disc-Versionen und Codes zeigen PSPrices und idealo alle Händler auf einen Blick." })));
}

function renderRelated() {
  const box = $("related");
  const c = state.current;
  if (!c) { box.hidden = true; return; }
  const title = c.type === "game" ? cleanTitle(c.game.n).replace(/\s*[-–:(].*$/, "") : c.title;
  const words = norm(title).split(" ").filter((w) => w.length > 2 || /\d/.test(w));
  const hits = words.length ? state.news.filter((n) => { const t = norm(n.title); return words.every((w) => t.includes(w)); }).slice(0, 5) : [];
  box.hidden = hits.length === 0;
  $("related-title").textContent = `News zu ${title}`;
  $("related-list").replaceChildren(...hits.map((n) => el("li", {}, el("a", { href: safeUrl(n.url) || "#", target: "_blank", rel: "noopener noreferrer" },
    n.title, el("small", { text: `${n.source} · ${timeAgo(n.published)}` })))));
}

function afterSelect() {
  closeSuggest();
  renderCompare();
  renderRelated();
  updateWatchBtn();
  if (window.matchMedia("(max-width: 880px)").matches) $("compare").scrollIntoView({ behavior: "smooth", block: "start" });
}

function pickGame(g) {
  state.current = { type: "game", game: g };
  $("q").value = cleanTitle(g.n);
  afterSelect();
}

function showQuery(title, platform) {
  title = title.trim();
  if (!title) return;
  const list = search(title, 12);
  state.current = { type: "results", title, platform: platform || platformPref() || "PS5", list };
  $("q").value = title;
  if (list.length === 1) return pickGame(list[0]);
  afterSelect();
}

// ---------- Angebote ----------
function renderDeals() {
  const pf = platformPref();
  const deals = state.games
    .filter((g) => g.d > 0 && g.k === "Vollversion" && g.b >= 15 && g.i && (!pf || g.p.includes(pf)))
    .sort((a, b) => b.d - a.d || b.b - a.b)
    .slice(0, 16);
  const all = state.games.filter((g) => g.d > 0).length;
  $("deals-sub").textContent = all ? `${all.toLocaleString("de-DE")} Spiele gerade reduziert` : "";
  $("deals").replaceChildren(...deals.map((g) => el("li", { class: "deal" }, el("button", { type: "button", onclick: () => pickGame(g) },
    el("div", { class: "deal__cover" }, cover(g, 320), el("span", { class: "price-off", text: `−${g.d} %` })),
    el("span", { class: "deal__name", text: cleanTitle(g.n) }),
    el("span", { class: "deal__price" }, el("span", { class: "price-now", text: euro(g.f) }), el("span", { class: "price-was", text: euro(g.b) }))))));
  $("deals").closest("section").hidden = deals.length === 0;
}

// ---------- News ----------
function renderFilters() {
  const sources = ["Alle", ...new Set(state.news.map((n) => n.source))];
  $("filters").replaceChildren(...sources.map((s) => el("button", {
    type: "button", "aria-pressed": String(state.filter === s), text: s,
    onclick: () => { state.filter = s; renderFilters(); renderNews(); },
  })));
}

function renderNews() {
  const items = state.news.filter((n) => state.filter === "Alle" || n.source === state.filter).slice(0, 30);
  $("news-empty").hidden = items.length > 0;
  $("news").replaceChildren(...items.map((n) => {
    const url = safeUrl(n.url);
    if (!url) return null;
    const img = safeUrl(n.image);
    const media = el("div", { class: "item__media" });
    if (img) {
      const im = el("img", { src: img, alt: "", loading: "lazy", referrerpolicy: "no-referrer" });
      im.addEventListener("error", () => im.replaceWith(el("span", { text: n.source })));
      media.append(im);
    } else media.append(el("span", { text: n.source }));
    const fresh = n.published && Date.now() - new Date(n.published) < 3 * 3600 * 1000;
    const meta = el("div", { class: "item__meta" }, el("b", { text: n.source }), el("span", { text: timeAgo(n.published) }));
    if (fresh) meta.append(el("span", { class: "item__new", text: "Neu" }));
    if (n.lang === "en") meta.append(el("span", { text: "Englisch" }));
    return el("li", { class: "item" }, el("a", { href: url, target: "_blank", rel: "noopener noreferrer" },
      media, el("div", { class: "item__body" }, meta, el("span", { class: "item__title", text: n.title }), n.summary ? el("span", { class: "item__sum", text: n.summary }) : null)));
  }));
}

function renderStamp() {
  const s = $("stamp");
  const t = [state.catalogUpdated, state.newsUpdated].filter(Boolean).sort()[0];
  if (!t) { s.textContent = "Noch keine Daten"; s.classList.add("is-stale"); return; }
  s.classList.toggle("is-stale", Date.now() - new Date(t) > 6 * 3600 * 1000);
  s.textContent = `Preise & News aktualisiert ${timeAgo(t)}`;
}

// ---------- Laden ----------
async function getJson(path) {
  const res = await fetch(`${path}?t=${Date.now()}`, { cache: "no-store" });
  if (!res.ok) throw new Error(res.status);
  return res.json();
}

async function refresh() {
  try {
    const news = await getJson("data/news.json");
    state.news = Array.isArray(news.items) ? news.items : [];
    state.newsUpdated = news.updated || null;
  } catch { /* alte Daten behalten */ }
  try {
    const cat = await getJson("data/catalog.json");
    if (cat.updated !== state.catalogUpdated && Array.isArray(cat.games)) {
      state.games = cat.games.filter((g) => g && typeof g.n === "string" && typeof g.f === "number");
      state.games.forEach((g) => { g._n = norm(g.n); });
      state.byId = new Map(state.games.map((g) => [g.id, g]));
      state.catalogUpdated = cat.updated || null;
      if (state.current?.type === "game") state.current.game = state.byId.get(state.current.game.id) || state.current.game;
    }
  } catch { /* alte Daten behalten */ }
  renderFilters();
  renderNews();
  renderDeals();
  renderStamp();
  renderWatch();
  renderCompare();
  renderRelated();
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
  else if (e.key === "Enter" && state.active >= 0 && list[state.active]) { e.preventDefault(); pickGame(list[state.active]); }
});
$("search-form").addEventListener("submit", (e) => { e.preventDefault(); showQuery(input.value, platformPref()); });
document.querySelectorAll('input[name="platform"]').forEach((r) => r.addEventListener("change", () => {
  renderDeals();
  if (state.current?.type === "results") showQuery(state.current.title, platformPref());
  else renderCompare();
}));
$("watch-btn").addEventListener("click", () => {
  const item = currentWatchItem();
  if (!item) return;
  const list = loadWatch();
  const exists = list.some((w) => watchKey(w) === watchKey(item));
  saveWatch(exists ? list.filter((w) => watchKey(w) !== watchKey(item)) : [item, ...list].slice(0, 30));
  renderWatch();
  updateWatchBtn();
});
$("chips").replaceChildren(el("span", { text: "Beliebt:" }), ...POPULAR.map((t) => el("button", {
  type: "button", class: "chip", text: t, onclick: () => showQuery(t, platformPref()),
})));

renderCompare();
refresh();
setInterval(refresh, REFRESH_MS);
setInterval(renderStamp, 60 * 1000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
