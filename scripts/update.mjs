// Holt die neuesten Gaming-News aus RSS-Feeds
// und den PS-Store-Katalog mit Preisen; schreibt data/news.json und data/catalog.json.
// Läuft ohne Abhängigkeiten mit Node 20+ (wird vom GitHub-Workflow aufgerufen).

import { writeFile, readFile, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATA = join(ROOT, "data");

// Quellen: Name, Sprache, Feed-URL. Weitere Feeds einfach hier ergänzen.
const FEEDS = [
  { source: "PlayStation Blog", lang: "de", url: "https://blog.de.playstation.com/feed/" },
  { source: "PLAY3.DE", lang: "de", url: "https://www.play3.de/feed/" },
  { source: "Push Square", lang: "en", url: "https://www.pushsquare.com/feeds/latest" },
];

const MAX_ITEMS = 60;
const UA = "Mozilla/5.0 (compatible; PS-Preisradar/1.0; RSS reader)";

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", hellip: "…", ndash: "–", mdash: "—", laquo: "«", raquo: "»", bdquo: "„", ldquo: "“", rdquo: "”", lsquo: "‘", rsquo: "’", auml: "ä", ouml: "ö", uuml: "ü", Auml: "Ä", Ouml: "Ö", Uuml: "Ü", szlig: "ß", eacute: "é" };

function decode(s = "") {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n] ?? m);
}

function stripHtml(s = "") {
  return decode(decode(s).replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}

function tag(xml, name) {
  const m = xml.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i"));
  return m ? m[1] : "";
}

function attr(xml, tagName, attrName) {
  const m = xml.match(new RegExp(`<${tagName}\\b[^>]*\\b${attrName}=["']([^"']+)["']`, "i"));
  return m ? decode(m[1]) : "";
}

function findImage(item) {
  const candidates = [
    attr(item, "media:content", "url"),
    attr(item, "media:thumbnail", "url"),
    attr(item, "enclosure", "url"),
    attr(decode(tag(item, "content:encoded")), "img", "src"),
    attr(decode(tag(item, "description")), "img", "src"),
  ];
  return candidates.find((u) => u.startsWith("https://")) || "";
}

function summarize(text, max = 220) {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  return cut.slice(0, cut.lastIndexOf(" ")) + " …";
}

function parseFeed(xml, feed) {
  const items = xml.match(/<item\b[\s\S]*?<\/item>/gi) || [];
  return items.map((item) => {
    const link = stripHtml(tag(item, "link")) || attr(item, "link", "href");
    const date = new Date(stripHtml(tag(item, "pubDate")) || stripHtml(tag(item, "dc:date")));
    return {
      title: stripHtml(tag(item, "title")),
      url: link,
      source: feed.source,
      lang: feed.lang,
      published: isNaN(date) ? null : date.toISOString(),
      summary: summarize(stripHtml(tag(item, "description"))),
      image: findImage(item),
    };
  }).filter((n) => n.title && n.url.startsWith("https://"));
}

async function fetchText(url) {
  const res = await fetch(url, { headers: { "user-agent": UA, accept: "application/rss+xml, application/xml, text/xml" }, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

async function readJson(file, fallback) {
  try { return JSON.parse(await readFile(file, "utf8")); } catch { return fallback; }
}

async function updateNews() {
  const previous = await readJson(join(DATA, "news.json"), { items: [] });
  const results = await Promise.allSettled(FEEDS.map(async (f) => parseFeed(await fetchText(f.url), f)));
  const sources = [];
  let items = [];
  results.forEach((r, i) => {
    const f = FEEDS[i];
    if (r.status === "fulfilled") {
      items.push(...r.value);
      sources.push({ name: f.source, ok: true, count: r.value.length });
    } else {
      // Quelle ausgefallen: alte Meldungen dieser Quelle behalten
      const old = previous.items.filter((n) => n.source === f.source);
      items.push(...old);
      sources.push({ name: f.source, ok: false, error: String(r.reason?.message || r.reason) });
      console.warn(`! ${f.source}: ${r.reason}`);
    }
  });
  const seen = new Set();
  items = items
    .filter((n) => (seen.has(n.url) ? false : seen.add(n.url)))
    .sort((a, b) => (b.published || "").localeCompare(a.published || ""))
    .slice(0, MAX_ITEMS);
  const out = { updated: new Date().toISOString(), sources, items };
  await writeFile(join(DATA, "news.json"), JSON.stringify(out, null, 1) + "\n");
  console.log(`News: ${items.length} Meldungen (${sources.map((s) => `${s.name} ${s.ok ? s.count : "FEHLER"}`).join(", ")})`);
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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
  // Kompaktes Format, damit die Datei klein bleibt (siehe app.js -> loadCatalog)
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

await mkdir(DATA, { recursive: true });
await updateNews();
try {
  await updateCatalog();
} catch (err) {
  console.warn(`! PS-Store-Katalog: ${err.message} (alter Stand bleibt erhalten)`);
}
