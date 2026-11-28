import { writeFile, mkdir } from "node:fs/promises";
const UA = "PS-Preisradar/1.0 (https://github.com/tkt4cf64pt-hub/ps-preisradar; private non-commercial site)";
const W = "https://en.wikipedia.org/w/api.php?format=json&formatversion=2&action=query&prop=revisions&rvprop=content&rvslots=main&titles=";
await mkdir("probe/raw", { recursive: true });
for (const page of ["List_of_video_games_released_in_2025", "List_of_video_games_released_in_2026", "List_of_video_games_released_in_2027"]) {
  const r = await fetch(W + encodeURIComponent(page), { headers: { "user-agent": UA } });
  const j = await r.json();
  await writeFile(`probe/raw/${page}.wiki`, j.query.pages[0].revisions[0].slots.main.content);
  console.log(page, r.status);
  await new Promise((r) => setTimeout(r, 500));
}
