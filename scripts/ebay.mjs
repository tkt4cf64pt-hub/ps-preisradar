// Disc-Preise über die offizielle eBay Browse API (eBay Deutschland).
// Braucht die GitHub-Secrets EBAY_CLIENT_ID und EBAY_CLIENT_SECRET.
// Pro Spiel: günstigstes Angebot "neu" und "gebraucht" (Sofort-Kaufen, inkl. Versand).

const TOKEN_URL = "https://api.ebay.com/identity/v1/oauth2/token";
const SEARCH_URL = "https://api.ebay.com/buy/browse/v1/item_summary/search";
const CATEGORY_GAMES = "139973"; // Videospiele
const CONDITIONS = { new: "NEW", used: "USED" };
const MIN_PRICE = 5; // darunter sind es fast nie echte Discs
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Angebote, die kein Spiel auf Disc sind
const EXCLUDE = new RegExp("\\b(" + [
  // Zubehör und Sammlerkram
  "steelbook only", "nur steelbook", "nur hülle", "leerhülle", "hülle ohne", "ohne spiel", "ohne disc", "ohne cd", "cover only", "poster",
  "lösungsbuch", "guide", "strategy", "artbook", "soundtrack", "ost", "figur", "figure", "amiibo", "controller", "headset", "konsole", "console",
  // Digitales und Ingame-Handel
  "dlc", "add ?on", "addon", "code", "key", "download", "season pass", "ps ?plus", "guthaben", "psn karte", "account", "konto",
  "blueprint", "blaupause", "mod", "modded", "modding", "promo", "freischalten", "unlock", "unlocked", "boost", "boosting",
  "carry", "service", "items?", "waffen", "weapons?", "coins?", "credits?", "solari", "gold", "runen", "runes", "build", "builds", "level ?up",
  "camo", "tarnung", "bundle set", "complete set", "max level", "lobby", "pc", "xbox", "steam", "switch",
].join("|") + ")\\b", "i");

export const norm = (s) => String(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[™®©]/g, "").replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();

export async function ebayToken(id, secret) {
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: {
      authorization: "Basic " + Buffer.from(`${id}:${secret}`).toString("base64"),
      "content-type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials&scope=" + encodeURIComponent("https://api.ebay.com/oauth/api_scope"),
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`eBay-Anmeldung fehlgeschlagen (HTTP ${res.status}). Stimmen die Secrets?`);
  return (await res.json()).access_token;
}

function matches(item, title, platform) {
  const t = norm(item.title || "");
  const words = norm(title).split(" ").filter((w) => w.length > 1 || /\d/.test(w));
  if (!words.every((w) => t.includes(w))) return false;
  // Sperrwörter nur außerhalb des Spielnamens prüfen ("Gold Pen" ist ein Spiel, "Gold" allein nicht)
  const rest = words.reduce((acc, w) => acc.replace(new RegExp(`\\b${w}\\b`), " "), t);
  if (EXCLUDE.test(rest) || /\bkein spiel\b/.test(rest)) return false;
  const plat = platform === "PS5" ? /\bps ?5\b|playstation ?5/ : /\bps ?4\b|playstation ?4/;
  return plat.test(t);
}

function total(item) {
  const price = Number(item.price?.value);
  const ship = Number(item.shippingOptions?.[0]?.shippingCost?.value ?? 0);
  if (!Number.isFinite(price) || item.price?.currency !== "EUR") return null;
  return { price, ship: Number.isFinite(ship) ? ship : 0, total: Math.round((price + (Number.isFinite(ship) ? ship : 0)) * 100) / 100 };
}

async function searchOne(token, title, platform, condition) {
  const params = new URLSearchParams({
    q: `${title} ${platform}`,
    category_ids: CATEGORY_GAMES,
    filter: `buyingOptions:{FIXED_PRICE},conditions:{${CONDITIONS[condition]}},itemLocationCountry:DE,priceCurrency:EUR`,
    sort: "price",
    limit: "50",
  });
  const res = await fetch(`${SEARCH_URL}?${params}`, {
    headers: { authorization: `Bearer ${token}`, "x-ebay-c-marketplace-id": "EBAY_DE", "accept-language": "de-DE" },
    signal: AbortSignal.timeout(20000),
  });
  if (res.status === 429) throw new Error("eBay: Tageslimit erreicht");
  if (!res.ok) throw new Error(`eBay HTTP ${res.status}`);
  const data = await res.json();
  let best = null;
  for (const it of data.itemSummaries || []) {
    if (!matches(it, title, platform)) continue;
    const p = total(it);
    if (!p || p.total < MIN_PRICE) continue;
    if (!best || p.total < best.total) best = { ...p, url: it.itemWebUrl, title: it.title };
  }
  return best;
}

// games: [{ title, platform }] -> { "<norm titel>|PS5": { new, used, at } }
export async function ebayPrices(games, { id, secret, previous = {}, maxCalls = 1600 }) {
  const token = await ebayToken(id, secret);
  const out = {};
  let calls = 0, found = 0;
  const errors = {};
  for (const g of games) {
    const key = `${norm(g.title)}|${g.platform}`;
    if (calls + 2 > maxCalls) { if (previous[key]) out[key] = previous[key]; continue; }
    try {
      const entry = { at: new Date().toISOString() };
      for (const cond of ["new", "used"]) {
        calls++;
        try {
          const best = await searchOne(token, g.title, g.platform, cond);
          if (best) entry[cond] = best;
        } catch (err) {
          if (/Tageslimit/.test(err.message)) throw err;
          errors[cond] = (errors[cond] || 0) + 1;
        }
        await sleep(250);
      }
      if (entry.new || entry.used) { out[key] = entry; found++; }
    } catch (err) {
      if (previous[key]) out[key] = previous[key];
      if (/Tageslimit/.test(err.message)) break;
    }
  }
  if (Object.keys(errors).length) console.warn("eBay-Fehler pro Zustand:", JSON.stringify(errors));
  return { prices: out, calls, found };
}
