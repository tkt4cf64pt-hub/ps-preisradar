import { writeFile, mkdir } from "node:fs/promises";
const UA = "PS-Preisradar/1.0 (https://github.com/tkt4cf64pt-hub/ps-preisradar; private non-commercial site)";
const W = "https://en.wikipedia.org/w/api.php?format=json&formatversion=2&action=query&prop=revisions&rvprop=content&rvslots=main&titles=";
await mkdir("probe/raw", { recursive: true });
for (const page of ["2025_in_video_games", "2026_in_video_games", "2027_in_video_games", "Ghost_of_Yōtei", "Elden_Ring", "Gran_Turismo_7"]) {
  const r = await fetch(W + encodeURIComponent(page), { headers: { "user-agent": UA } });
  const j = await r.json();
  await writeFile(`probe/raw/${page}.wiki`, j.query.pages[0].revisions[0].slots.main.content);
  console.log(page, r.status);
  await new Promise((r) => setTimeout(r, 500));
}
const m = await fetch("https://www.metacritic.com/game/ghost-of-yotei/", { headers: { "user-agent": UA } });
await writeFile("probe/raw/metacritic-ghost.html", await m.text());
console.log("metacritic", m.status);
