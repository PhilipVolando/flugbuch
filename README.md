# Flugbuch

Privates Flugbuch als Web-App mit englischer Oberfläche. Läuft offline, alle Einträge liegen auf dem Gerät (IndexedDB).

```
npm install
npm run dev      # lokal starten
npm test         # Tests
npm run build    # Ausgabe in dist/
```

## Stand

- Flüge und Simulatorsitzungen eintragen, bearbeiten, löschen
- Flugzeuge mit Kennung; Typ-Abfrage bei adsbdb.com beim ersten Eintrag
- Langes Drücken auf einen Flug legt den Rückflug an
- Weltkarte der geflogenen Strecken
- Standardwerte für neue Flüge, einzelne Felder ausblendbar
- PDF-Export mit Seitensummen und Unterschriften, wählbar nach EASA (auch für Deutschland und die Schweiz), Großbritannien, Irland und FAA, je ein eigenes Logbuch für Flugzeug, TMG und Segelflug (`formats` in `src/exportPdf.ts`)
- Kategorie je Luftfahrzeug (Flugzeug, TMG, Segelflugzeug), Startart bei Segelflugzeugen, Felder für die FAA einschaltbar
- Ablaufdaten für Medical, Ratings, Sprachlevel und anderes mit Hinweis beim Öffnen
- Verlauf jeder EASA-Grenze als Graph (Limits, Karte antippen)
- Crew-Liste, Statistik und EASA-Grenzen für Flugzeit, Dienstzeit, FDP und Ruhe (siehe `src/limits.ts`)
- Nachtflugzeit immer berechnet, aus Sonnenstand und Großkreis (Definition: FCL.010, siehe `src/night.ts`); Starts und Landungen aus PF/PM, Tag oder Nacht nach Sonnenstand
- Limits mit verstärkter Crew, Ruheeinrichtung, Zeitzonenruhe und Commander’s discretion, 36- und 60-Stunden-Ruhe und eigenen Werten des Betreibers, Erklärung hinter jedem (i) (`src/RuleInfo.tsx`)
- Kalenderimport aus einer .ics-Datei (Format von cube.aero); Flüge bleiben Entwürfe, bis sie bestätigt sind
- Dienstplan als PDF einlesen: „Individual duty plan“ aus NetLine/Crew (`src/roster.ts`), Text aus der PDF über pdf.js, alles auf dem Gerät
- Kalender-Link in der App eintragen; GitHub Actions ruft ihn im privaten Repository regelmäßig ab
- Off-Block, On-Block und Kennung von FlightAware vorschlagen (`src/actualTimes.ts`); GitHub Actions fragt im privaten Repository ab, der Schlüssel liegt dort als Secret `FLIGHTAWARE_KEY`
- Flugspur je Flug auf einer Karte im Eintrag (`src/track.ts`, `src/TrackMap.tsx`), vereinfacht gespeichert und ohne Bindung an eine Quelle; eigene Datei `tracks.json` im Daten-Repository
- Bestehendes Flugbuch einlesen: PilotLog-Export (JSON oder ZIP), Excel (.xlsx) und CSV, mit Vorschau; erkannte Spaltennamen in `src/importLogbook.ts`
- Kosten für die Steuererklärung je Tour und Jahr, Anreise mit Auto, Bahn oder Flug (`src/expenses.ts`, deutsches Steuerrecht); eigene Datei `expenses.json` im Daten-Repository
- Automatischer Abgleich zwischen Geräten über ein eigenes privates GitHub-Repository
- Sicherung als Datei speichern und einlesen

Flugplatzdaten: [OurAirports](https://ourairports.com/data/), erzeugt mit `scripts/airports.py`. Karte: Natural Earth (gemeinfrei), erzeugt mit `scripts/land.py` und `scripts/details.py`.

Zeiten in UTC, Dauern in Minuten. Jeder Eintrag hat `id`, `updatedAt` und `deleted` für den späteren Abgleich zwischen Geräten.
Jeder Push auf `main` veröffentlicht die App über GitHub Pages. Der Zugangsschlüssel für den Abgleich bleibt auf dem Gerät.

Dieses Repository ist öffentlich: Dienstpläne, Kalenderdateien, Sicherungen und Schlüssel gehören nicht hinein.
