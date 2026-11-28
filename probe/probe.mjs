// Einmaliger Test: welche Quellen sind vom GitHub-Runner erreichbar und was liefern sie?
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const H = { "user-agent": UA, "accept-language": "de-DE,de;q=0.9", accept: "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8" };
async function get(url) {
  try {
    const r = await fetch(url, { headers: H, redirect: "follow", signal: AbortSignal.timeout(25000) });
    const t = await r.text();
    return { status: r.status, url: r.url, len: t.length, text: t };
  } catch (e) { return { status: "ERR " + (e.cause?.code || e.message), len: 0, text: "" }; }
}
const show = (name, r, pats = []) => {
  console.log(`\n### ${name}: ${r.status} len=${r.len} final=${r.url}`);
  for (const p of pats) console.log("  ", p, "=>", JSON.stringify((r.text.match(new RegExp(p, "g")) || []).slice(0, 6)).slice(0, 700));
};
const W = "https://en.wikipedia.org/w/api.php?format=json&formatversion=2&";
let r = await get(W + "action=parse&page=2026_in_video_games&prop=sections");
show("wiki sections 2026", r);
try { console.log(JSON.parse(r.text).parse.sections.map(s => s.index + ":" + s.line).join(" | ").slice(0, 1500)); } catch {}
r = await get(W + "action=parse&page=2027_in_video_games&prop=sections");
show("wiki sections 2027", r);
try { console.log(JSON.parse(r.text).parse.sections.map(s => s.index + ":" + s.line).join(" | ").slice(0, 800)); } catch {}
r = await get(W + "action=query&prop=revisions&rvprop=content&rvslots=main&titles=Elden_Ring");
show("wiki elden ring wikitext", r, ["MC = [^|}\\n]{0,40}", "OC = [^|}\\n]{0,40}", "Fam = [^|}\\n]{0,30}", "IGN = [^|}\\n]{0,30}", "GSpot = [^|}\\n]{0,30}"]);
r = await get("https://www.idealo.de/preisvergleich/MainSearchProductCategory.html?q=elden+ring+ps5");
show("idealo search", r, ["/preisvergleich/OffersOfProduct/[0-9]+_[^\"'?]{0,80}", "ab [0-9]+,[0-9]{2}\\s?€", "captcha|Captcha|robot"]);
const m = r.text.match(/\/preisvergleich\/OffersOfProduct\/[0-9]+_[^"'?]+\.html/);
if (m) {
  const p = await get("https://www.idealo.de" + m[0]);
  show("idealo product " + m[0], p, ["data-shop-name=\"[^\"]+\"", "productOffers-listItemOfferShopV2LogoImage[^>]{0,200}alt=\"[^\"]+\"", "[0-9]+,[0-9]{2}\\s?€", "captcha|Captcha|robot", "application/ld\\+json"]);
  const ld = p.text.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g) || [];
  ld.forEach(x => console.log("  LD:", x.slice(0, 600)));
}
r = await get("https://www.amazon.de/s?k=elden+ring+ps5");
show("amazon search", r, ["a-price-whole\">[0-9.]+", "captcha|Captcha|robot", "data-asin=\"[A-Z0-9]{10}\""]);
r = await get("https://www.mediamarkt.de/de/search.html?query=elden%20ring%20ps5");
show("mediamarkt search", r, ["\"price\":\\s?[0-9.]+", "€[^<]{0,20}", "captcha|Captcha|Access Denied|challenge"]);
r = await get("https://www.ebay.de/sch/i.html?_nkw=elden+ring+ps5&LH_BIN=1&_sop=15");
show("ebay search", r, ["s-item__price\">[^<]{0,30}", "EUR [0-9]+,[0-9]{2}", "captcha|Captcha|challenge"]);
r = await get("https://www.metacritic.com/game/elden-ring/");
show("metacritic", r, ["\"ratingValue\":\\s?\"?[0-9]+", "captcha|Access Denied"]);
r = await get("https://opencritic.com/game/12090/elden-ring");
show("opencritic", r, ["topCriticScore\\D{0,5}[0-9.]+", "captcha|Access Denied"]);
