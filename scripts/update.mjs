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
const EBAY_EVERY_H = 12; // eBay erlaubt 5.000 Abfragen pro Tag

async function updateEbay() {
  const id = process.env.EBAY_CLIENT_ID, secret = process.env.EBAY_CLIENT_SECRET;
  if (!id || !secret) { console.log("eBay: keine Zugangsdaten hinterlegt, übersprungen."); return; }
  const file = join(DATA, "ebay.json");
  const prev = await readJson(file, null);
  if (prev?.updated && Date.now() - new Date(prev.updated) < EBAY_EVERY_H * 3600 * 1000 && !process.env.FORCE_EBAY) {
    console.log(`eBay: Stand ist jünger als ${EBAY_EVERY_H} Std., übersprungen.`);
    return;
  }
  const rel = await readJson(join(DATA, "releases.json"), { games: [] });
  const now = new Date();
  const from = new Date(now); from.setFullYear(from.getFullYear() - 2);
  const until = new Date(now); until.setDate(until.getDate() + 60);
  const iso = (d) => d.toISOString().slice(0, 10);
  // bekannte Spiele der letzten zwei Jahre und Vorbestellungen der nächsten 60 Tage
  const games = [];
  for (const r of rel.games) {
    if (!r.wiki || !r.date || r.date < iso(from) || r.date > iso(until)) continue;
    for (const platform of r.platforms) games.push({ title: r.title, platform });
  }
  games.sort((a, b) => a.title.localeCompare(b.title));
  const { ebayPrices } = await import("./ebay.mjs");
  const { prices, calls, found } = await ebayPrices(games, { id, secret, previous: prev?.prices || {} });
  await writeFile(file, JSON.stringify({ updated: new Date().toISOString(), source: "eBay Browse API (EBAY_DE)", prices }).replace(/\},"/g, '},\n"') + "\n");
  console.log(`eBay: ${found} von ${games.length} Spielen mit Angebot (${calls} Abfragen)`);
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
