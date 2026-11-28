const UA = "PS-Preisradar/1.0 (https://github.com/tkt4cf64pt-hub/ps-preisradar; private non-commercial site)";
const BUA = "Mozilla/5.0 (compatible; PS-Preisradar/1.0; +https://github.com/tkt4cf64pt-hub/ps-preisradar)";
async function get(url, ua = UA) {
  try { const r = await fetch(url, { headers: { "user-agent": ua, "accept-language": "de-DE,de;q=0.9,en;q=0.8" }, signal: AbortSignal.timeout(25000) }); const t = await r.text(); return { status: r.status, text: t, len: t.length }; }
  catch (e) { return { status: "ERR " + (e.cause?.code || e.message), text: "", len: 0 }; }
}
const W = "https://en.wikipedia.org/w/api.php?format=json&formatversion=2&";
for (const page of ["2026_in_video_games", "2027_in_video_games"]) {
  const r = await get(W + "action=query&prop=revisions&rvprop=content&rvslots=main&titles=" + page);
  console.log(`\n### ${page}: ${r.status} len=${r.len}`);
  let wt = ""; try { wt = JSON.parse(r.text).query.pages[0].revisions[0].slots.main.content; } catch {}
  console.log("wikitext len", wt.length);
  const i = wt.search(/==\s*Game releases|==\s*Releases/i);
  console.log("RELEASES AT", i);
  console.log(wt.slice(i, i + 3500));
  const j = wt.indexOf("PS5", i + 20000);
  console.log("---- LATER SAMPLE ----\n", wt.slice(j - 1500, j + 800));
}
let r = await get(W + "action=query&prop=revisions&rvprop=content&rvslots=main&titles=Ghost_of_Y%C5%8Dtei");
console.log("\n### ghost wikitext", r.status, (r.text.match(/(MC|OC|Fam|IGN|GSpot|GI|EuroG|PCGUS|Destruct|PCGamer)\s*=[^|}\\]{0,60}/g) || []).slice(0, 12));
r = await get("https://www.metacritic.com/game/ghost-of-yotei/", BUA);
console.log("\n### metacritic ghost", r.status, (r.text.match(/"ratingValue":\s?"?[0-9.]+/g) || []).slice(0, 2), (r.text.match(/"datePublished":"[^"]+"/g) || []).slice(0, 1));
r = await get("https://www.metacritic.com/game/ghost-of-yotei/", UA);
console.log("### metacritic ghost honestUA", r.status, (r.text.match(/"ratingValue":\s?"?[0-9.]+/g) || []).slice(0, 2));
r = await get("https://api.opencritic.com/api/game/search?criteria=ghost%20of%20yotei", BUA);
console.log("\n### opencritic api search", r.status, r.text.slice(0, 300));
r = await get("https://opencritic.com/search?criteria=ghost%20of%20yotei", BUA);
console.log("### opencritic search page", r.status, (r.text.match(/\/game\/[0-9]+\/[a-z0-9-]+/g) || []).slice(0, 3));
