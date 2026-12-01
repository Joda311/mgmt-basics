# Management Basics – Lern-App

Statische Web-App ohne Backend und ohne Login. Der Lernfortschritt liegt im Browser (`localStorage`), gespeichert pro Karten-`id`.

## Dateien

| Datei | Zweck |
|---|---|
| `index.html`, `styles.css` | Oberfläche (hell/dunkel nach System) |
| `engine.js` | Lernlogik (6 Phasen, Fälligkeit) und Rechengeneratoren |
| `app.js` | Bildschirme: Start, Lernen, Statistik, Einstellungen |
| `cards_3.json` | 310 Karten + 18 Rechengeneratoren |
| `manifest.webmanifest`, `sw.js`, `icons/` | Installierbar als PWA, offline nutzbar |

## Neue Karten hinzufügen

1. Lege eine neue Datei an, z. B. `cards_4.json`, im selben Format wie `cards_3.json`.
2. Trage den Dateinamen in `app.js` oben in `CARD_FILES` ein. Trage ihn auch in `sw.js` in `OPTIONAL` ein.
3. Zähle in `sw.js` die Zahl in `CACHE` hoch (z. B. `mb-v3`). Erst dann laden installierte Geräte die neuen Dateien.

Der Fortschritt hängt an der `id` jeder Karte. Ändere deshalb nie die `id` einer bestehenden Karte. Neue Karten kommen hinzu, ohne dass alter Fortschritt verloren geht.

`cards.json` und `cards_2.json` sind bereits in `CARD_FILES` eingetragen. Fehlen die Dateien, überspringt die App sie einfach.

## Kartenformat

```json
{ "id": "n001", "topic": "Business Plan", "type": "mc",
  "q": "Frage", "answer": "richtig", "wrong": ["falsch 1", "falsch 2", "falsch 3"],
  "explain": "Erklärung", "src": "Skript 1, S. 47", "core": true }
```

- `type: "flash"` hat kein `wrong`.
- `core: true` bedeutet Skript 1/2. Kern-Karten kommen bei neuen Karten zuerst dran.

Generatoren stehen in der Liste `"generators"`:

```json
{ "id": "ng01", "q": "... {KF} ...", "params": {"KF": [min, max, schritt]},
  "constraint": "p > kv", "answer": "KF/(p-kv)", "distractors": ["...", "...", "..."],
  "decimals": 0, "unit": "Stück", "schema_hint": "..." }
```

## Lernregeln

- Neue Karten starten in Phase 1.
- Richtig beim ersten Versuch: eine Phase höher.
- Falsch: zurück in Phase 1. Die Karte kommt in derselben Sitzung wieder, bis sie einmal richtig war.
- Fällig wieder nach: P1 1 Tag, P2 2, P3 4, P4 7, P5 14, P6 28 Tagen.
- „Sitzt“ bedeutet: an 3 verschiedenen Tagen nacheinander richtig, ohne Fehler dazwischen.

## Abfrage-Modus

- **Antippen:** Multiple Choice bzw. „Antwort anzeigen“ und dann „Gewusst“ oder „Nicht gewusst“.
- **Eintippen:** Du tippst die Antwort ein.
  - Rechenkarten prüft die App selbst. Komma, Punkt, Tausenderpunkte, Leerzeichen, € und % sind egal. Richtig ist, was auf die geforderten Nachkommastellen gerundet stimmt oder höchstens 0,5 % abweicht.
  - Bei MC-Karten prüft die App den Text. Stimmt er nicht genau, entscheidest du selbst: Richtig, Fast richtig (zählt als richtig) oder Falsch.
  - Bei Karteikarten zeigt die App die Musterantwort, und du bewertest dich selbst.
- Der Schalter „Tipp-Modus nur für Rechenkarten“ lässt alle anderen Karten beim Antippen.

## Formeln in Karten schreiben

Beim Anzeigen wandelt `formatMath()` in `engine.js` diese Schreibweisen um:

| Eingabe in JSON | Anzeige |
|---|---|
| `(1 + r)^t`, `x^{-n}` | hochgestellt |
| `K_F`, `r_{EK}` | tiefgestellt |
| `a * b` | a · b |
| `\\frac{JÜ}{EK}` (in JSON mit doppeltem Backslash) | gestapelter Bruch |
| `200/1.000`, `(a + b)/30` | 200 ÷ 1.000 |
| ` - ` | − |
