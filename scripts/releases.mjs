// Liest die Wikipedia-Listen "List of video games released in <Jahr>" und
// die Wertungen aus den Artikeln der einzelnen Spiele.

const UA = "PS-Preisradar/1.0 (https://github.com/tkt4cf64pt-hub/ps-preisradar; private non-commercial site)";
const API = "https://en.wikipedia.org/w/api.php";
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const norm = (s) => String(s).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function wikiFetch(params) {
  const url = `${API}?${new URLSearchParams({ format: "json", formatversion: "2", ...params })}`;
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(url, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(30000) });
    if (res.status === 429) { await sleep(5000 * (attempt + 1)); continue; }
    if (!res.ok) throw new Error(`Wikipedia HTTP ${res.status}`);
    return res.json();
  }
  throw new Error("Wikipedia: zu viele Anfragen");
}

export async function wikitext(titles) {
  const out = new Map();
  const data = await wikiFetch({ action: "query", prop: "revisions", rvprop: "content", rvslots: "main", redirects: "1", titles: titles.join("|") });
  const redirects = new Map((data.query?.redirects || []).map((r) => [r.to, r.from]));
  const normalized = new Map((data.query?.normalized || []).map((r) => [r.to, r.from]));
  for (const p of data.query?.pages || []) {
    const text = p.revisions?.[0]?.slots?.main?.content;
    if (!text) continue;
    let key = p.title;
    if (redirects.has(key)) key = redirects.get(key);
    if (normalized.has(key)) key = normalized.get(key);
    out.set(key, text);
    out.set(p.title, text);
  }
  return out;
}

// ---------- Wikitext aufräumen ----------
function stripRefs(s) {
  return s
    .replace(/<ref[^>/]*\/>/gi, "")
    .replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "");
}

function plain(s) {
  let t = stripRefs(s);
  t = t.replace(/\{\{(?:efn|refn|sfn|nbsp|small|abbr)[^{}]*\}\}/gi, "");
  t = t.replace(/\{\{\s*(?:dts|date)\s*\|([^{}]*)\}\}/gi, (_, a) => a.split("|").filter((x) => !x.includes("=")).join(" "));
  t = t.replace(/\{\{\s*(?:Unknown|TBA)\s*\}\}/gi, "");
  t = t.replace(/\{\{\s*(?:nowrap|vgy|sortname)\s*\|([^{}]*)\}\}/gi, (_, a) => a.split("|").filter((x) => !x.includes("=")).join(" "));
  t = t.replace(/\{\{[^{}]*\}\}/g, "");
  t = t.replace(/\[\[(?:[^|\]]*\|)?([^\]]*)\]\]/g, "$1");
  t = t.replace(/'''?/g, "").replace(/<br\s*\/?>/gi, ", ").replace(/<[^>]+>/g, "");
  t = t.replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
  return t;
}

// Wikipedia-Artikel nur, wenn der Link den ganzen Titel abdeckt (nicht nur die Reihe).
function titleLink(raw, title) {
  const re = /\[\[([^|\]#]+)(#[^|\]]*)?(?:\|([^\]]*))?\]\]/g;
  let m;
  const t = norm(title);
  while ((m = re.exec(stripRefs(raw)))) {
    if (m[2]) continue; // Link auf einen Abschnitt eines anderen Artikels
    const target = m[1].trim();
    const shown = plain(m[3] || target);
    // Ziel muss dasselbe Spiel sein, z. B. "Foo (2026 video game)" für "Foo"
    if (norm(shown) === t && norm(target.replace(/\s*\([^)]*\)\s*$/, "")) === t) return target;
  }
  return null;
}

// Teilt eine Tabellenzelle in Attribute und Inhalt ("rowspan=2 | Inhalt").
function splitCell(raw) {
  let depthB = 0, depthL = 0;
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i], n = raw[i + 1];
    if (c === "{" && n === "{") { depthB++; i++; continue; }
    if (c === "}" && n === "}") { depthB--; i++; continue; }
    if (c === "[" && n === "[") { depthL++; i++; continue; }
    if (c === "]" && n === "]") { depthL--; i++; continue; }
    if (c === "|" && depthB === 0 && depthL === 0) {
      const attrs = raw.slice(0, i);
      if (/^\s*([a-z-]+\s*=\s*("[^"]*"|\S+)\s*)+$/i.test(attrs)) return { attrs, content: raw.slice(i + 1) };
      break;
    }
  }
  return { attrs: "", content: raw };
}

const span = (attrs, name) => {
  const m = attrs.match(new RegExp(`${name}\\s*=\\s*"?(\\d+)`, "i"));
  return m ? Number(m[1]) : 1;
};

// Wandelt eine Wikitabelle in Zeilen um, inklusive rowspan/colspan.
export function parseTable(tableText) {
  const lines = tableText.split("\n");
  const header = [];
  const rows = [];
  let cur = null;
  const pending = []; // pending[col] = { left, value }
  const flush = () => {
    if (!cur) return;
    const out = [];
    let col = 0;
    let ci = 0;
    while (ci < cur.length || pending.some((p, idx) => p && p.left > 0 && idx >= col)) {
      if (pending[col] && pending[col].left > 0) {
        out[col] = pending[col].value;
        pending[col].left--;
        col++;
        continue;
      }
      if (ci >= cur.length) break;
      const cell = cur[ci++];
      const rs = span(cell.attrs, "rowspan");
      const cs = span(cell.attrs, "colspan");
      for (let k = 0; k < cs; k++) {
        out[col] = cell.content;
        if (rs > 1) pending[col] = { left: rs - 1, value: cell.content };
        col++;
      }
    }
    if (out.length) rows.push(out);
    cur = null;
  };
  let lastCell = null;
  for (const line of lines) {
    if (line.startsWith("|-")) { flush(); cur = []; lastCell = null; continue; }
    if (line.startsWith("|}")) { flush(); break; }
    if (line.startsWith("!")) {
      for (const h of line.slice(1).split("!!")) header.push(plain(splitCell(h).content));
      continue;
    }
    if (line.startsWith("|+") || line.startsWith("{|")) continue;
    if (line.startsWith("|")) {
      if (!cur) cur = [];
      for (const part of line.slice(1).split("||")) {
        lastCell = splitCell(part);
        cur.push(lastCell);
      }
      continue;
    }
    if (lastCell) lastCell.content += "\n" + line; // Zelle geht über mehrere Zeilen
  }
  flush();
  return { header, rows };
}

function tables(text) {
  const out = [];
  let i = 0;
  while ((i = text.indexOf("{|", i)) !== -1) {
    let depth = 0, j = i;
    for (; j < text.length; j++) {
      if (text.startsWith("{|", j)) depth++;
      else if (text.startsWith("|}", j)) { depth--; if (depth === 0) break; }
    }
    out.push({ start: i, text: text.slice(i, j + 2) });
    i = j + 2;
  }
  return out;
}

const PS = /\bPS5\b|\bPS4\b|PlayStation 5|PlayStation 4/;

function platformsOf(s) {
  const p = plain(s);
  const list = [];
  if (/\bPS5\b|PlayStation 5/.test(p)) list.push("PS5");
  if (/\bPS4\b|PlayStation 4/.test(p)) list.push("PS4");
  return list;
}

function parseDate(year, s) {
  const p = plain(s);
  const m = p.match(new RegExp(`(${MONTHS.join("|")})\\s+(\\d{1,2})`));
  if (m) return { date: `${year}-${String(MONTHS.indexOf(m[1]) + 1).padStart(2, "0")}-${m[2].padStart(2, "0")}`, approx: null };
  const mo = p.match(new RegExp(`(${MONTHS.join("|")})`));
  if (mo) return { date: null, approx: `${mo[1]} ${year}` };
  const q = p.match(/Q([1-4])/i);
  if (q) return { date: null, approx: `Q${q[1]} ${year}` };
  return { date: null, approx: p ? `${p} ${year}`.trim() : `${year}` };
}

export function parseReleaseList(year, text) {
  const games = [];
  for (const t of tables(text)) {
    const { header, rows } = parseTable(t.text);
    const idx = (re) => header.findIndex((h) => re.test(h));
    const cTitle = idx(/^Title/i);
    const cPlat = idx(/^Platform/i);
    if (cTitle < 0 || cPlat < 0) continue;
    const cDate = idx(/Release date/i);
    const cApprox = idx(/Approximate/i);
    const cType = idx(/^Type/i), cGenre = idx(/^Genre/i), cDev = idx(/^Developer/i), cPub = idx(/^Publisher/i);
    for (const r of rows) {
      const platCell = r[cPlat] || "";
      if (!PS.test(plain(platCell))) continue;
      const rawTitle = r[cTitle] || "";
      const title = plain(rawTitle).replace(/\s*\((?:WW|NA|JP|EU|PAL|AU|KOR|AS|CHN|EU\/AU)(?:,\s*[A-Z]+)*\)\s*$/, "").trim();
      if (!title) continue;
      const when = cDate >= 0 ? parseDate(year, r[cDate] || "") : parseDate(year, cApprox >= 0 ? r[cApprox] || "" : "");
      games.push({
        title,
        wiki: titleLink(rawTitle, title),
        date: when.date,
        approx: when.date ? null : when.approx,
        platforms: platformsOf(platCell),
        type: cType >= 0 ? plain(r[cType] || "") : "",
        genre: cGenre >= 0 ? plain(r[cGenre] || "") : "",
        developer: cDev >= 0 ? plain(r[cDev] || "") : "",
        publisher: cPub >= 0 ? plain(r[cPub] || "") : "",
      });
    }
  }
  // gleiche Spiele zusammenfassen (z. B. getrennte Einträge pro Region)
  const seen = new Map();
  for (const g of games) {
    const key = g.title.toLowerCase();
    const prev = seen.get(key);
    if (!prev) seen.set(key, g);
    else if (!prev.date && g.date) seen.set(key, g);
  }
  return [...seen.values()];
}

// ---------- Wertungen aus der Infobox "Video game reviews" ----------
const REVIEW_FIELDS = {
  MC: "Metacritic", OC: "OpenCritic", IGN: "IGN", GSpot: "GameSpot", GI: "Game Informer",
  Fam: "Famitsu", EuroG: "Eurogamer", PCGUS: "PC Gamer", Destruct: "Destructoid", GRadar: "GamesRadar+", Poly: "Polygon",
};

export function parseReviews(text) {
  const i = text.search(/\{\{\s*Video game reviews/i);
  if (i < 0) return null;
  const chunk = stripRefs(text.slice(i, i + 15000));
  const out = {};
  for (const [field, name] of Object.entries(REVIEW_FIELDS)) {
    const m = chunk.match(new RegExp(`\\|\\s*${field}\\s*=\\s*([^|\\n}]*)`));
    if (!m) continue;
    const full = plain(m[1].replace(/\{\{[^}]*$/, "")); // abgeschnittene Vorlagen wie "{{cite web" entfernen
    let v = field === "MC" ? full : full.replace(/\s*\(.*$/, "").trim();
    if (!v || (field !== "MC" && v.length > 30)) continue;
    if (field !== "MC" && field !== "OC") v = v.split(/,\s*/)[0];
    if (field === "MC") {
      const n = v.match(/^(\d{1,3})$/) || v.match(/PS5\)?\s*:?\s*(\d{1,3})\s*\/\s*100/) || v.match(/(\d{1,3})\s*\/\s*100/);
      if (!n) continue;
      v = Number(n[1]);
    }
    if (field === "OC") {
      const n = v.match(/(\d{1,3})\s*%/);
      if (!n) continue;
      v = Number(n[1]);
    }
    out[name] = v;
  }
  return Object.keys(out).length ? out : null;
}
