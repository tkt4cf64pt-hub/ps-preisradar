// Wertungen für Spiele aus dem PS-Store-Katalog, die nicht in den
// Release-Listen stehen (z. B. ältere Spiele wie Overwatch oder Elden Ring).
// Sucht pro Spiel "<Titel> (video game)" und "<Titel>" auf Wikipedia und nimmt
// nur Artikel mit Spiel-Infobox, Wertungs-Box und PS4/PS5 als Plattform.
// Arbeitet mit Zeitbudget und setzt beim nächsten Lauf fort.

import { wikiFetch, wikitext, parseReviews } from "./releases.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const norm = (s) => String(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[™®©]/g, "").replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();

// "ELDEN RING PS4 & PS5 – Deluxe Edition" -> "ELDEN RING"
export function baseName(n) {
  return String(n)
    .replace(/[™®©]/g, "")
    .replace(/\s*\((?:ps4|ps5|playstation)[^)]*\)/gi, "")
    .replace(/\s*[-–—:]\s*(standard|deluxe|digital|ultimate|gold|complete|definitive|game of the year|goty|director.?s cut|enhanced|ps4|ps5|playstation)\b.*$/i, "")
    .replace(/\s+(ps4|ps5)(\s*(&|und|and|\/)\s*(ps4|ps5))?\s*$/i, "")
    .replace(/\s+(standard|deluxe|digital|ultimate|gold|complete|definitive) edition\s*$/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

const TEMPLATES = ["Template:Infobox video game", "Template:Video game reviews"];

// Welche Titel sind Spielartikel mit Wertungs-Box? (kleine Antwort, 50 Titel pro Anfrage)
async function withReviewBox(titles) {
  const data = await wikiFetch({ action: "query", prop: "templates", tltemplates: TEMPLATES.join("|"), tllimit: "max", redirects: "1", titles: titles.join("|") });
  const fwd = new Map();
  for (const r of data.query?.normalized || []) fwd.set(r.from, r.to);
  const redir = new Map((data.query?.redirects || []).map((r) => [r.from, r.to]));
  const good = new Set();
  for (const p of data.query?.pages || []) {
    const have = new Set((p.templates || []).map((t) => t.title));
    if (TEMPLATES.every((t) => have.has(t))) good.add(p.title);
  }
  const out = new Map(); // angefragter Titel -> Artikel
  for (const t of titles) {
    let cur = fwd.get(t) || t;
    for (let i = 0; i < 3 && redir.has(cur); i++) cur = redir.get(cur);
    if (good.has(cur)) out.set(t, cur);
  }
  return out;
}

// Store-Namen in Wikipedia-Schreibweise: "ELDEN RING" -> "Elden Ring", "Marvel’s" -> "Marvel's"
export function wikiTitle(n) {
  let t = n.replace(/[’‘`´]/g, "'").replace(/[“”]/g, '"');
  if (t === t.toUpperCase() && /[A-Z]{3}/.test(t)) {
    t = t.toLowerCase().replace(/(^|[\s:\-–(])([a-z])/g, (m, a, c) => a + c.toUpperCase())
      .replace(/\b(Ii|Iii|Iv|Vi|Vii|Viii|Ix|Xi|Xii|Xiii|Xiv|Xv|Xvi|Hd|Vr|Dlc|Ea|Fc|Nba|Nfl|Nhl|Wwe|Ufc|Mlb|Pga|Wrc|Gt|Rpg)\b/g, (m) => m.toUpperCase());
  }
  return t.length < 250 ? t : null;
}

// Weiterleitungen können auf ein anderes Spiel der Reihe zeigen ("Danger Zone 2" -> "Danger Zone").
// Jede Zahl im Store-Namen muss deshalb auch im Artikeltitel stehen.
export function sameGame(key, article) {
  const words = new Set(norm(String(article).replace(/\s*\([^)]*\)\s*$/, "")).split(" "));
  return key.split(" ").filter((w) => /^\d+$/.test(w)).every((w) => words.has(w));
}

function isPlayStation(text) {
  const i = text.search(/\{\{\s*Infobox video game/i);
  if (i < 0) return false;
  return /PlayStation 4|PlayStation 5|PS4|PS5/.test(text.slice(i, i + 6000));
}

// names: Map norm -> Anzeigename. previous: { found: {norm: {w, r}}, checked: {norm: isoDate} }
export async function storeRatings(names, previous, { budgetMs = 8 * 60 * 1000, recheckDays = 30 } = {}) {
  const start = Date.now();
  const found = { ...(previous.found || {}) };
  const checked = { ...(previous.checked || {}) };
  const stale = Date.now() - recheckDays * 86400000;
  const todo = [...names.keys()]
    .filter((k) => !checked[k] || new Date(checked[k]) < stale)
    .sort((a, b) => (checked[a] || "").localeCompare(checked[b] || ""));
  let done = 0;
  for (let i = 0; i < todo.length && Date.now() - start < budgetMs; i += 25) {
    const batch = todo.slice(i, i + 25);
    const asked = new Map(); // Wikipedia-Titel -> norm
    for (const k of batch) {
      const n = wikiTitle(names.get(k));
      if (!n || /[#<>\[\]{}|]/.test(n)) continue;
      asked.set(`${n} (video game)`, k);
      asked.set(n, k);
    }
    try {
      const hits = asked.size ? await withReviewBox([...asked.keys()]) : new Map();
      const article = new Map(); // norm -> Artikel (Variante "(video game)" bevorzugt)
      for (const [t, k] of asked) if (hits.has(t) && !article.has(k)) article.set(k, hits.get(t));
      if (article.size) {
        await sleep(500);
        const texts = await wikitext([...new Set(article.values())]);
        for (const [k, a] of article) {
          const text = texts.get(a);
          if (!text || !isPlayStation(text)) continue;
          const r = parseReviews(text);
          if (r && sameGame(k, a)) found[k] = { w: a, r };
        }
      }
      const now = new Date().toISOString().slice(0, 10);
      for (const k of batch) checked[k] = now;
      done += batch.length;
    } catch (err) {
      console.warn(`Store-Wertungen: ${err.message}`);
      await sleep(5000);
    }
    await sleep(700);
  }
  // Einträge entfernen, die nicht mehr im Katalog sind oder nicht passen
  for (const k of Object.keys(found)) if (!names.has(k) || !sameGame(k, found[k].w)) delete found[k];
  for (const k of Object.keys(checked)) if (!names.has(k)) delete checked[k];
  return { found, checked, done, open: todo.length - done };
}
