# Aufstellungsliste

Webapp, die für jedes Stück einer Show die Aufstellung berechnet: möglichst wenig umstellen zwischen den Stücken, und möglichst der Grösse nach.

**Ausprobieren:** `index.html` doppelklicken. Ohne Einrichtung bleiben die Daten nur auf diesem Gerät.

## Gemeinsam benutzen: Google Sheet + GitHub Pages

GitHub Pages liefert nur die Seite aus. Die Daten liegen in einem Google Sheet, das ein kleines Apps Script liest und beschreibt.

### 1. Google Sheet

1. Neues Google Sheet erstellen, dann **Erweiterungen → Apps Script**.
2. Den Inhalt von `backend/Code.gs` hineinkopieren (den vorhandenen Code ersetzen).
3. Oben bei `TEAMCODE` einen eigenen Code eintragen (mindestens 8 Zeichen), speichern.
4. **Bereitstellen → Neue Bereitstellung → Web-App**. «Ausführen als»: *Ich*. «Zugriff»: *Jeder*. Danach den Zugriff bestätigen.
   Fehlt «Jeder», sperrt das eure Organisation. Dann ein privates Google-Konto nehmen.
5. Die Web-App-Adresse (endet auf `/exec`) in `config.js` bei `API_URL` eintragen.
6. `index.html` **auf diesem Computer** öffnen, Teamcode eingeben, **Daten dieses Geräts hochladen** drücken.

Wird `Code.gs` später geändert: **Bereitstellungen verwalten → Bearbeiten → Neue Version**. So bleibt die Adresse gleich.

### 2. GitHub Pages

1. Neues Repository erstellen und diesen Ordner hochladen, **ohne `startdaten.js`**. Bei `git` sorgt `.gitignore` dafür; beim Hochladen über die Webseite selbst weglassen.
2. **Settings → Pages → Deploy from a branch**, Branch `main`, Ordner `/ (root)`.
3. Link und Teamcode ans Team schicken.

`startdaten.js` enthält Kürzel und Körpergrössen. Die Daten kommen aus dem Google Sheet, auf GitHub braucht es die Datei nicht. Der Teamcode gehört nie in `config.js`.

## Ablauf an einem Auftritt

1. **Neuer Auftritt** drücken, falls noch der letzte drin ist.
2. Oben die Initialen aller Anwesenden eingeben. Danach erscheint die Aufstellung für jedes Stück.
3. Bei den Stücken Änderungen hinschreiben, falls es welche gibt.

4. **Word-Dokument erstellen** lädt die fertige Showinfo herunter. Die Vorlage ist eingebaut, es muss nichts ausgewählt werden.

Im Word ist die Schrift der Stimme A blau, jene der Stimme B schwarz. Auf der ersten Seite stehen alle Teilnehmenden und das Total. Massgebend ist die Webseite: Stücke und Reihenfolge kommen von dort. Kopf, Perkussion, Dauer und Übergänge kommen aus der Vorlage, gefunden über den Namen des Stücks. Was nur in der Vorlage steht, fällt weg und wird gemeldet.

Die Vorlage liegt öffentlich in `vorlage.js`, ohne Kontaktangaben. Die Kontaktzeile der Fusszeile steht im Google Sheet und wird auf der Webseite unter «Word-Fusszeile» bearbeitet. Neue Vorlage einbauen: `python3 -I werkzeuge/vorlage.py Vorlage.docx`, danach die Versionsnummer `?v=` in `index.html` und `js/app.js` erhöhen.

## Änderungen bei einem Stück

Leer lassen heisst: Es bleibt, wie es ist. Sonst mit Komma getrennt hinschreiben oder die Person in der Reihe antippen.

| Eingabe | Wirkung |
|---|---|
| `SBe b` | SBe spielt in diesem Stück B |
| `MZw raus` | MZw setzt aus |
| `SBe tauscht mit MZw` | die beiden tauschen die Stimme |
| `XYz statt SBe` | XYz übernimmt die Stimme von SBe |
| `XYz a 175` | jemand Neues, Stimme A, 175 cm |

Unter dem Feld steht, wie die Eingabe verstanden wurde. Änderungen gelten nur für diesen Auftritt, ausser man übernimmt sie dauerhaft.

## So wird aufgestellt

- **Abwechselnd:** a b a b. Geht es nicht auf, werden die Überzähligen symmetrisch verteilt. Sind A und B beide ungerade und nicht gleich viele, ist keine Spiegelung möglich; beim Stück kann man dann antippen, wer aussetzt.
- **Blöcke (Knightfire):** Blöcke zu 2–4 Personen, je zwei nebeneinander gleich gross. Haben A und B nicht gleich viele Leute, wird das gemeldet und die Blöcke stehen so symmetrisch wie möglich.
- **Keine Stimmen (Powerplay):** nur nach Grösse und möglichst wenig umstellen.
- Alle Stücke werden gemeinsam optimiert. Ein Schritt bis zu einem Platz gilt als Aufrücken, nicht als Umstellen. Wer im Stück davor aussetzt, darf überall einsteigen.
- Der Regler verschiebt das Gewicht zwischen «wenig umstellen» und «nach Grösse».

## Gleichzeitig arbeiten

Die Seite gleicht alle 6 Sekunden ab. Jede Eingabe wird einzeln gespeichert, verschiedene Stellen überschreiben sich also nicht; am selben Feld gilt die letzte Eingabe. Ohne Netz warten die Änderungen auf dem Gerät. Frühere Stände gibt es im Google Sheet unter **Datei → Versionsverlauf**.

## Entwickeln

```bash
node --test 'tests/*.test.js'
```

```bash
node tests/testserver.js
```

Der Testserver führt das echte `Code.gs` gegen ein nachgebautes Sheet aus (http://localhost:8123, Teamcode `testcode1`).
