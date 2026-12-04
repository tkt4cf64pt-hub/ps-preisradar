# PS Preisradar

Eine Website, auf der du PS5- und PS4-Spiele suchst und direkt zu den Preisen in den
wichtigsten Shops springst. Dazu kommende Releases, neue Spiele und Wertungen.
Ein GitHub-Job aktualisiert die Daten einmal täglich gegen 12 Uhr (im Sommer gegen 13 Uhr). Die geöffnete Seite lädt sie
alle 10 Minuten neu.

## Was die Seite kann

- **Kommt bald:** angekündigte PS5- und PS4-Spiele mit Termin und Countdown, nach Monat gruppiert.
  Der Schalter „Nur bekannte Spiele“ blendet kleine Titel ohne eigenen Wikipedia-Artikel aus.
- **Neu erschienen:** die Releases der letzten sechs Monate, mit Metacritic-Wertung und PS-Store-Preis.
- **Bestbewertet:** die besten Spiele der letzten zwei Jahre laut Metacritic.
- **Angebote:** die größten Rabatte im PS Store.
- **Spielansicht:** Release-Termin, Genre, Entwickler, Wertungen (Metacritic, OpenCritic, IGN,
  GameSpot, Eurogamer und weitere), der aktuelle PS-Store-Preis (digital) und Links zu den
  Shops für die Disc-Version (idealo, Amazon, MediaMarkt, Saturn, eBay, Otto).
- **Suche** über alle Releases und den kompletten deutschen PS Store, mit Vorschlägen beim Tippen.
- **Merkliste:** Spiele merken und Preis oder Countdown im Blick behalten (im Browser gespeichert).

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

## Woher die Daten kommen

- **Digitale Preise:** `scripts/update.mjs` lädt täglich den Katalog über die inoffizielle
  Schnittstelle, mit der store.playstation.com seine Kategorieseiten füllt (`data/catalog.json`).
  Sony kann sie jederzeit ändern. Dann bleibt der letzte Stand erhalten.
- **Releases und Wertungen:** `scripts/releases.mjs` liest täglich die Wikipedia-Listen
  „List of video games released in <Jahr>“ und die Wertungen aus den Artikeln der Spiele
  (`data/releases.json`). Bei Portierungen stammen die Wertungen oft von der Originalversion.
- **Wertungen älterer Spiele:** `scripts/storeratings.mjs` sucht für Spiele aus dem PS Store, die
  nicht in den Release-Listen stehen (z. B. Overwatch), den passenden Wikipedia-Artikel und liest
  dessen Wertungen (`data/ratings.json`). Jeder Lauf prüft höchstens 8 Minuten lang und macht beim
  nächsten Mal weiter; gefundene Spiele werden alle 30 Tage neu geprüft.
- **Disc-Preise:** eBay über die offizielle Browse API (`scripts/ebay.mjs`, täglich,
  `data/ebay.json`): günstigstes Sofort-Kaufen-Angebot neu und gebraucht inklusive Versand, für
  bekannte Spiele der letzten zwei Jahre und Vorbestellungen der nächsten 60 Tage. Dafür braucht
  das Repo die Secrets `EBAY_CLIENT_ID` und `EBAY_CLIENT_SECRET`
  (Settings → Secrets and variables → Actions). idealo, Amazon, MediaMarkt und
  Saturn blockieren automatische Abrufe, dort gibt es Links zur Suche.

## Lokal ansehen

```bash
node scripts/update.mjs        # Katalog und Releases holen (ca. 2 Min.)
python3 -m http.server 8000    # dann http://localhost:8000 öffnen
```
