// Aktualisiert die Daten der Seite:
//  - data/catalog.json:  kompletter PS-Store-Katalog (PS4/PS5) mit Preisen und Rabatten
//  - data/releases.json: Releases und Ankündigungen von Wikipedia, mit Wertungen
// Läuft ohne Abhängigkeiten mit Node 20+ (wird vom GitHub-Workflow aufgerufen).

import { writeFile, readFile, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { wikitext, parseReleaseList, parseReviews } from "./releases.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATA = join(ROOT, "data");
const UA = "PS-Preisradar/1.0 (https://github.com/tkt4cf64pt-hub/ps-preisradar; private non-commercial site)";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function readJson(file, fallback) {
  try { return JSON.parse(await readFile(file, "utf8")); } catch { return fallback; }
}

// ---------- PS-Store-Katalog mit Preisen ----------
// Nutzt die inoffizielle Schnittstelle, über die store.playstation.com selbst
// seine Kategorieseiten lädt. Sony kann sie jederzeit ändern; dann bleibt der
// zuletzt erfolgreich geladene Katalog stehen.
const STORE_API = "https://web.np.playstation.com/api/graphql/v1/op";
const GRID_HASH = "4ce7d410a4db2c8b635a48c1dcec375906ff63b19dadd87e073f8fd0c0481d35";
const CATEGORIES = [
  { platform: "PS5", id: "4cbf39e2-5749-4970-ba81-93a489e4570c" },
  { platform: "PS4", id: "44d8bb20-653e-431e-8ad0-c0a365f68d2f" },
];
const KINDS = { FULL_GAME: "Vollversion", PREMIUM_EDITION: "Premium-Edition", GAME_BUNDLE: "Bundle" };
const PAGE = 1000;
const IMG_PREFIX = "https://image.api.playstation.com/";

function euroToNumber(s) {
  if (!s) return null;
  const m = String(s).replace(/\./g, "").match(/(\d+)(?:,(\d{1,2}))?/);
  return m ? Number(`${m[1]}.${(m[2] || "0").padEnd(2, "0")}`) : null;
}

function percent(s) {
  const m = String(s || "").match(/(\d+)\s*%/);
  return m ? Number(m[1]) : 0;
}

async function fetchGrid(categoryId, offset) {
  const params = new URLSearchParams({
    operationName: "categoryGridRetrieve",
    variables: JSON.stringify({ id: categoryId, pageArgs: { size: PAGE, offset }, sortBy: null, filterBy: [], facetOptions: [] }),
    extensions: JSON.stringify({ persistedQuery: { version: 1, sha256Hash: GRID_HASH } }),
  });
  const res = await fetch(`${STORE_API}?${params}`, {
    headers: { "user-agent": UA, "content-type": "application/json", "x-psn-store-locale-override": "de-DE" },
    signal: AbortSignal.timeout(60000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const body = await res.json();
  const grid = body?.data?.categoryGridRetrieve;
  if (!grid) throw new Error(body?.errors?.[0]?.message || "keine Daten");
  return grid;
}

function toEntry(p, platform) {
  if (!KINDS[p.storeDisplayClassification] || !p.price) return null;
  const pr = p.price;
  const media = p.media || [];
  const img = (media.find((m) => m.role === "MASTER") || media.find((m) => m.role === "GAMEHUB_COVER_ART") || {}).url || "";
  const base = pr.isFree ? 0 : euroToNumber(pr.basePrice);
  const now = pr.isFree ? 0 : euroToNumber(pr.discountedPrice);
  if (now == null) return null;
  // Kompaktes Format, damit die Datei klein bleibt (siehe app.js)
  return {
    id: p.id,
    n: p.name,
    p: (p.platforms && p.platforms.length ? p.platforms : [platform]).join("/"),
    k: KINDS[p.storeDisplayClassification],
    b: base,
    f: now,
    d: percent(pr.discountText),
    s: pr.isTiedToSubscription ? 1 : 0,
    u: pr.upsellText && (pr.upsellServiceBranding || []).includes("PS_PLUS") ? percent(pr.upsellText) : 0,
    i: img.startsWith(IMG_PREFIX) ? img.slice(IMG_PREFIX.length) : "",
  };
}

// Die PS4-/PS5-Kategorien sind unvollständig (z. B. fehlt Batman: Arkham Knight).
// Die Gesamtliste "Alle Spiele" (nach Verkäufen sortiert, max. 10.000) enthält sie,
// aber ohne Preise. Für fehlende Spiele wird der Preis einzeln abgefragt.
const ALL_GAMES = "28c9c2b2-cecc-415c-9a08-482a605cb104";
const CONCEPT_HASH = "906eef4a71644e7c6c9c7b300b68754e385f01149240c1767bbca493c5d92485";
const normName = (s) => String(s).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[™®©]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

async function storeQuery(operationName, hash, variables) {
  const params = new URLSearchParams({ operationName, variables: JSON.stringify(variables), extensions: JSON.stringify({ persistedQuery: { version: 1, sha256Hash: hash } }) });
  const res = await fetch(`${STORE_API}?${params}`, {
    headers: { "user-agent": UA, "content-type": "application/json", "x-psn-store-locale-override": "de-DE" },
    signal: AbortSignal.timeout(60000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function fetchConcepts() {
  const concepts = [];
  for (let offset = 0; offset < 10000; offset += PAGE) {
    const body = await storeQuery("categoryGridRetrieve", GRID_HASH, { id: ALL_GAMES, pageArgs: { size: PAGE, offset }, sortBy: null, filterBy: [], facetOptions: [] });
    const grid = body?.data?.categoryGridRetrieve;
    if (!grid) break;
    concepts.push(...(grid.concepts || []));
    if (grid.pageInfo?.isLast) break;
    await sleep(1500);
  }
  return concepts;
}

async function conceptInfo(id) {
  const body = await storeQuery("queryRetrieveTelemetryDataPDPConcept", CONCEPT_HASH, { conceptId: id });
  return body?.data?.conceptRetrieve?.defaultProduct || null;
}

// Fehlende Spiele ergänzen; nebenbei die Spielerwertung (Sterne) merken
async function addMissingConcepts(concepts, byId, stars) {
  const names = new Set([...byId.values()].map((g) => normName(g.n)));
  const missing = concepts.filter((c) => c.name && !(c.products || []).some((p) => byId.has(p.id)) && !names.has(normName(c.name)));
  let added = 0;
  for (const c of missing.slice(0, 600)) {
    try {
      const prod = await conceptInfo(c.id);
      if (prod) noteStars(stars, c, prod);
      const price = prod?.webctas?.find((w) => w.price)?.price;
      if (!prod?.id || !price || byId.has(prod.id)) continue;
      const free = /kostenlos|free|gratis/i.test(price.discountedPrice || "");
      const now = free ? 0 : euroToNumber(price.discountedPrice);
      const base = free ? 0 : euroToNumber(price.basePrice) ?? now;
      if (now == null) continue; // "Nicht verfügbar"
      const media = c.media || [];
      const img = (media.find((m) => m.role === "MASTER") || media.find((m) => m.role === "GAMEHUB_COVER_ART") || {}).url || "";
      byId.set(prod.id, {
        id: prod.id,
        n: prod.name || c.name,
        p: /^PPSA/.test(prod.npTitleId || "") ? "PS5" : "PS4",
        k: "Vollversion",
        b: base,
        f: now,
        d: base > now ? Math.round((1 - now / base) * 100) : 0,
        s: 0,
        u: 0,
        i: img.startsWith(IMG_PREFIX) ? img.slice(IMG_PREFIX.length) : "",
      });
      added++;
    } catch { /* einzelnes Spiel überspringen */ }
    await sleep(300);
  }
  return added;
}

// ---------- Spielerwertung im PS Store (Sterne) ----------
// data/psrating.json: { ratings: { "<norm titel>": { s: 4.64, c: "<concept id>", at: "YYYY-MM-DD" } } }
// Pro Lauf höchstens STARS_BUDGET_MS, meistverkaufte Spiele zuerst, nach 30 Tagen erneut.
const STARS_BUDGET_MS = 6 * 60 * 1000;
const starKey = (name) => normName(String(name)
  .replace(/\s*\((?:ps4|ps5|playstation)[^)]*\)/gi, "")
  .replace(/\s*[-–—:]\s*(standard|deluxe|digital|ultimate|gold|complete|definitive|game of the year|goty|director.?s cut|enhanced|ps4|ps5|playstation)\b.*$/i, "")
  .replace(/\s+(ps4|ps5)(\s*(&|und|and|\/)\s*(ps4|ps5))?\s*$/i, "")
  .replace(/\s+(standard|deluxe|digital|ultimate|gold|complete|definitive) edition\s*$/i, ""));
function noteStars(stars, c, prod) {
  const s = prod?.starRating?.averageRating;
  const key = starKey(c.name);
  if (!key) return;
  stars[key] = { ...(typeof s === "number" && s > 0 ? { s: Math.round(s * 100) / 100 } : {}), c: c.id, at: new Date().toISOString().slice(0, 10) };
}
async function updateStars(concepts, stars) {
  const start = Date.now();
  const stale = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
  let done = 0;
  for (const c of concepts) {
    if (Date.now() - start > STARS_BUDGET_MS) break;
    const key = starKey(c.name || "");
    if (!key || (stars[key] && stars[key].at >= stale)) continue;
    try { noteStars(stars, c, await conceptInfo(c.id)); done++; } catch { /* nächstes Mal */ }
    await sleep(300);
  }
  return done;
}

async function updateCatalog() {
  const byId = new Map();
  for (const cat of CATEGORIES) {
    let offset = 0, total = Infinity;
    while (offset < total) {
      const grid = await fetchGrid(cat.id, offset);
      total = grid.pageInfo?.totalCount ?? 0;
      for (const p of grid.products || []) {
        const e = toEntry(p, cat.platform);
        if (e && !byId.has(e.id)) byId.set(e.id, e);
      }
      if (grid.pageInfo?.isLast || !(grid.products || []).length) break;
      offset += PAGE;
      await sleep(1500); // Schnittstelle schonen
    }
  }
  if (byId.size < 1000) throw new Error(`nur ${byId.size} Einträge, Katalog wird nicht ersetzt`);
  const starFile = join(DATA, "psrating.json");
  const stars = (await readJson(starFile, {})).ratings || {};
  try {
    const concepts = await fetchConcepts();
    const added = await addMissingConcepts(concepts, byId, stars);
    console.log(`Katalog: ${added} bekannte Spiele aus der Gesamtliste ergänzt`);
    const done = await updateStars(concepts, stars);
    const n = Object.values(stars).filter((x) => x.s).length;
    await writeFile(starFile, JSON.stringify({ updated: new Date().toISOString(), source: "PlayStation Store Spielerwertung", ratings: stars }).replace(/\},"/g, '},\n"') + "\n");
    console.log(`Spielerwertungen: ${done} abgefragt, ${n} Spiele mit Sternen`);
  } catch (err) {
    console.warn(`Katalog-Ergänzung fehlgeschlagen: ${err.message}`);
  }
  const games = [...byId.values()].sort((a, b) => a.n.localeCompare(b.n, "de"));
  const out = { updated: new Date().toISOString(), source: "PlayStation Store (de-DE)", games };
  await writeFile(join(DATA, "catalog.json"), JSON.stringify(out).replace(/\},\{/g, "},\n{") + "\n");
  console.log(`Katalog: ${games.length} Spiele, davon ${games.filter((g) => g.d > 0).length} im Angebot`);
}

// ---------- Releases und Wertungen (Wikipedia) ----------
const RELEASES_EVERY_H = 12; // Wikipedia nicht bei jedem Lauf abfragen
const RATING_BATCH = 20;

async function updateReleases() {
  const file = join(DATA, "releases.json");
  const prev = await readJson(file, null);
  if (prev?.updated && Date.now() - new Date(prev.updated) < RELEASES_EVERY_H * 3600 * 1000 && !process.env.FORCE_RELEASES) {
    console.log(`Releases: Stand ist jünger als ${RELEASES_EVERY_H} Std., übersprungen.`);
    return;
  }
  const year = new Date().getUTCFullYear();
  const games = [];
  for (const y of [year - 1, year, year + 1, year + 2]) {
    const page = `List of video games released in ${y}`;
    const texts = await wikitext([page]);
    const text = texts.get(page);
    if (!text) { console.log(`Releases ${y}: keine Liste vorhanden`); continue; }
    const list = parseReleaseList(y, text);
    games.push(...list);
    console.log(`Releases ${y}: ${list.length} PS4/PS5-Spiele`);
    await sleep(1000);
  }
  if (games.length < 100) throw new Error(`nur ${games.length} Releases, Stand wird nicht ersetzt`);

  // Wertungen für erschienene Spiele mit eigenem Artikel
  const today = new Date().toISOString().slice(0, 10);
  const oldRatings = new Map((prev?.games || []).filter((g) => g.reviews).map((g) => [g.wiki, g.reviews]));
  const titles = [...new Set(games.filter((g) => g.wiki && g.date && g.date <= today).map((g) => g.wiki))];
  const ratings = new Map();
  let failed = 0;
  for (let i = 0; i < titles.length; i += RATING_BATCH) {
    const batch = titles.slice(i, i + RATING_BATCH);
    try {
      const texts = await wikitext(batch);
      for (const t of batch) {
        const r = texts.has(t) ? parseReviews(texts.get(t)) : null;
        if (r) ratings.set(t, r);
      }
    } catch (err) {
      failed++;
      batch.forEach((t) => oldRatings.has(t) && ratings.set(t, oldRatings.get(t)));
    }
    await sleep(800);
  }
  for (const g of games) if (g.wiki && ratings.has(g.wiki)) g.reviews = ratings.get(g.wiki);

  games.sort((a, b) => (a.date || "9999") .localeCompare(b.date || "9999") || a.title.localeCompare(b.title));
  const out = { updated: new Date().toISOString(), source: "Wikipedia (List of video games released in …)", games };
  await writeFile(file, JSON.stringify(out).replace(/\},\{"title"/g, '},\n{"title"') + "\n");
  console.log(`Wertungen: ${ratings.size} von ${titles.length} Spielen${failed ? `, ${failed} Abfragen fehlgeschlagen` : ""}`);
}

// ---------- Disc-Preise (eBay, offizielle Schnittstelle) ----------
// eBay erlaubt 5.000 Abfragen pro Tag. Neue Spiele (letzte 2 Jahre, Vorbestellungen)
// werden bei jedem Lauf abgefragt, ältere bekannte Spiele (mit Wertung) reihum alle paar Tage.
const EBAY_EVERY_H = 12; // neue Spiele höchstens alle 12 Stunden
const EBAY_DAY_LIMIT = 4500; // Puffer unter dem eBay-Tageslimit von 5.000
const EBAY_BUDGET_MS = 30 * 60 * 1000;
const EBAY_OLD_EVERY_DAYS = 3;

async function updateEbay() {
  const id = process.env.EBAY_CLIENT_ID, secret = process.env.EBAY_CLIENT_SECRET;
  if (!id || !secret) { console.log("eBay: keine Zugangsdaten hinterlegt, übersprungen."); return; }
  const file = join(DATA, "ebay.json");
  const prev = await readJson(file, null);
  const day = new Date().toISOString().slice(0, 10);
  // Ältere Stände ohne Zähler: Lauf von heute mit rund 1.700 Abfragen annehmen
  const usedToday = prev?.usage ? (prev.usage.day === day ? prev.usage.calls : 0) : (prev?.updated?.startsWith(day) ? 1700 : 0);
  const callsLeft = EBAY_DAY_LIMIT - usedToday;
  if (callsLeft < 50) { console.log("eBay: Tageskontingent aufgebraucht, übersprungen."); return; }
  const { ebayPrices, norm } = await import("./ebay.mjs");
  const { baseName } = await import("./storeratings.mjs");
  const rel = await readJson(join(DATA, "releases.json"), { games: [] });
  const cat = await readJson(join(DATA, "catalog.json"), { games: [] });
  const ratings = (await readJson(join(DATA, "ratings.json"), {})).ratings || {};
  const now = new Date();
  const from = new Date(now); from.setFullYear(from.getFullYear() - 2);
  const until = new Date(now); until.setDate(until.getDate() + 60);
  const iso = (d) => d.toISOString().slice(0, 10);

  // 1) bekannte Spiele der letzten zwei Jahre und Vorbestellungen der nächsten 60 Tage
  const recent = [];
  const seen = new Set();
  for (const r of rel.games) {
    if (!r.wiki || !r.date || r.date < iso(from) || r.date > iso(until)) continue;
    for (const platform of r.platforms) {
      const key = `${norm(r.title)}|${platform}`;
      if (!seen.has(key)) { seen.add(key); recent.push({ title: r.title, platform, key }); }
    }
  }
  // 2) ältere Spiele aus dem PS Store, die eine Wertung haben (also bekannt sind)
  const platformsOf = new Map();
  for (const g of cat.games) {
    if (g.k !== "Vollversion") continue;
    const k = norm(baseName(g.n));
    if (!platformsOf.has(k)) platformsOf.set(k, new Set());
    for (const p of g.p.split("/")) if (p === "PS4" || p === "PS5") platformsOf.get(k).add(p);
  }
  const old = [];
  for (const r of rel.games) {
    if (!r.wiki || !r.reviews || !r.date || r.date >= iso(from)) continue;
    for (const platform of r.platforms) {
      const key = `${norm(r.title)}|${platform}`;
      if (!seen.has(key)) { seen.add(key); old.push({ title: r.title, platform, key, mc: r.reviews.Metacritic || 0 }); }
    }
  }
  for (const [k, v] of Object.entries(ratings)) {
    const title = String(v.w || "").replace(/\s*\([^)]*\)\s*$/, "");
    for (const platform of platformsOf.get(k) || []) {
      const key = `${k}|${platform}`;
      if (title && !seen.has(key)) { seen.add(key); old.push({ title, platform, key, mc: v.r?.Metacritic || 0 }); }
    }
  }
  const prevPrices = prev?.prices || {};
  const checkedFile = join(DATA, "ebay-checked.json");
  const lastChecked = (await readJson(checkedFile, {})).checked || {};
  for (const [k, v] of Object.entries(prevPrices)) if (!lastChecked[k] && v.at) lastChecked[k] = v.at;
  const due = (list, ms) => list
    .filter((g) => !lastChecked[g.key] || Date.now() - new Date(lastChecked[g.key]) > ms)
    .sort((a, b) => (lastChecked[a.key] || "").localeCompare(lastChecked[b.key] || "") || (b.mc || 0) - (a.mc || 0)); // bestbewertete zuerst
  const games = [...due(recent, (EBAY_EVERY_H - 1) * 3600000), ...due(old, EBAY_OLD_EVERY_DAYS * 86400000)];
  if (!games.length) { console.log("eBay: nichts fällig."); return; }

  const { prices, checked, calls, found } = await ebayPrices(games, { id, secret, maxCalls: callsLeft, deadline: Date.now() + EBAY_BUDGET_MS });
  // alten Stand übernehmen, neu geprüfte Spiele ersetzen, nicht mehr gesuchte Spiele entfernen
  const out = {};
  for (const [k, v] of Object.entries(prevPrices)) if (seen.has(k)) out[k] = v;
  const stamp = new Date().toISOString();
  for (const k of checked) { lastChecked[k] = stamp; if (prices[k]) out[k] = prices[k]; else delete out[k]; }
  for (const k of Object.keys(lastChecked)) if (!seen.has(k)) delete lastChecked[k];
  await writeFile(file, JSON.stringify({ updated: stamp, source: "eBay Browse API (EBAY_DE)", usage: { day, calls: usedToday + calls }, prices: out }).replace(/\},"/g, '},\n"') + "\n");
  await writeFile(checkedFile, JSON.stringify({ checked: lastChecked }) + "\n");
  console.log(`eBay: ${checked.length} von ${games.length} fälligen Spielen geprüft, ${found} mit Angebot, insgesamt ${Object.keys(out).length} Spiele mit Preis (${calls} Abfragen)`);
}

// ---------- Wertungen für ältere Spiele aus dem PS Store ----------
// data/ratings.json (für die Seite) und data/ratings-checked.json (Fortschritt)
async function updateStoreRatings() {
  const { storeRatings, baseName, norm } = await import("./storeratings.mjs");
  const cat = await readJson(join(DATA, "catalog.json"), { games: [] });
  const rel = await readJson(join(DATA, "releases.json"), { games: [] });
  const known = new Set(rel.games.filter((r) => r.reviews).map((r) => norm(r.title)));
  const names = new Map();
  for (const g of cat.games) {
    if (g.k !== "Vollversion") continue;
    const b = baseName(g.n);
    const k = norm(b);
    if (k.length > 1 && !known.has(k) && !names.has(k)) names.set(k, b);
  }
  const prevFound = await readJson(join(DATA, "ratings.json"), {});
  const prevChecked = await readJson(join(DATA, "ratings-checked.json"), {});
  const { found, checked, done, open } = await storeRatings(names, { found: prevFound.ratings, checked: prevChecked.checked });
  await writeFile(join(DATA, "ratings.json"), JSON.stringify({ updated: new Date().toISOString(), source: "Wikipedia (Video game reviews)", ratings: found }).replace(/\},"/g, '},\n"') + "\n");
  await writeFile(join(DATA, "ratings-checked.json"), JSON.stringify({ checked }) + "\n");
  console.log(`Store-Wertungen: ${done} Spiele geprüft, ${Object.keys(found).length} mit Wertung, ${open} noch offen`);
}

await mkdir(DATA, { recursive: true });
for (const [name, job] of [["PS-Store-Katalog", updateCatalog], ["Releases", updateReleases], ["eBay", updateEbay], ["Store-Wertungen", updateStoreRatings]]) {
  try {
    await job();
  } catch (err) {
    console.warn(`! ${name}: ${err.message} (alter Stand bleibt erhalten)`);
  }
}
