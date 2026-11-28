# PS Preisradar

Eine Website, auf der du PS5- und PS4-Spiele suchst und direkt zu den Preisen in den
wichtigsten Shops springst. Dazu gibt es die neuesten PlayStation- und Gaming-News.
Ein GitHub-Job aktualisiert die Daten alle 2 Stunden. Die geöffnete Seite lädt sie
alle 10 Minuten neu.

## Was die Seite kann

- **Spielesuche mit echten Preisen:** Beim Tippen schlägt die Seite Spiele aus dem kompletten
  deutschen PS Store vor (PS4 und PS5, rund 16.700 Einträge), mit aktuellem Preis, Rabatt und
  PS-Plus-Preis. Dazu kommen direkte Links zur Suche nach dem Spiel bei PSPrices, idealo,
  Amazon, MediaMarkt und Saturn.
- **Top-Angebote:** die stärksten aktuellen Rabatte im PS Store.
- **Merkliste:** Spiele merken und immer den aktuellen Preis sehen (wird im Browser gespeichert).
- **News:** PlayStation Blog (deutsch), PLAY3.DE und Push Square (englisch), neueste zuerst,
  filterbar nach Quelle. Bei einer Suche erscheinen passende News zum Spiel.

## Online stellen (einmalig, ca. 5 Minuten)

1. Auf GitHub ein neues, **öffentliches** Repository anlegen, z. B. `ps-preisradar`.
2. Den Inhalt dieses Ordners hochladen, also `index.html`, `app.js`, `style.css`, `data/`,
   `scripts/` und `.github/` direkt ins Hauptverzeichnis des neuen Repos (Branch `main`).
3. Im Repo **Settings → Pages**: unter „Source" **GitHub Actions** auswählen.
4. Im Repo **Settings → Actions → General**: unter „Workflow permissions"
   **Read and write permissions** auswählen und speichern.
5. Im Tab **Actions** den Workflow „Daten aktualisieren und veröffentlichen" öffnen und
   **Run workflow** klicken.

Danach ist die Seite unter `https://<dein-name>.github.io/ps-preisradar/` erreichbar und
aktualisiert sich von selbst.

## Woher die Preise kommen

`scripts/update.mjs` lädt den Katalog über die inoffizielle Schnittstelle, mit der
store.playstation.com selbst seine Kategorieseiten füllt, und speichert ihn in `data/catalog.json`.
Sony dokumentiert diese Schnittstelle nicht und kann sie jederzeit ändern. Schlägt der Abruf fehl,
bleibt der letzte Stand erhalten und im Log des GitHub-Jobs steht eine Warnung. Andere Shops haben
keine freie Schnittstelle, deshalb gibt es für sie Such-Links.

## Lokal ansehen

```bash
node scripts/update.mjs        # News und PS-Store-Katalog holen (ca. 1,5 Min.)
python3 -m http.server 8000    # dann http://localhost:8000 öffnen
```

## Weitere News-Quellen

In `scripts/update.mjs` oben in der Liste `FEEDS` eine Zeile mit Name, Sprache und RSS-Adresse ergänzen.
