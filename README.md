# Excalidraw Relay Sync

> **Branchenhinweis:** `main` enthält jetzt **Synqra Relay**. Dieser Branch
> `relay-sync` bewahrt das eigenständige, nicht-Synqra-Plugin samt seiner
> Release-Historie.

Ein eigenständiges Obsidian-Plugin, das Excalidraw-Zeichnungen in einem
bestehenden Relay-Vault **als Dateitext** synchronisierbar macht – über Relays
öffentliche Plugin-API, ohne Fork, ohne eigenen Server, ohne zweite
Synchronisationsinfrastruktur.

> **Kurzfassung:** Relay kann eine **offene** Excalidraw-Zeichnung nicht live
> führen. Excalidraws Autosave umgeht den Text-View-Hook, an dem Relay lokale
> Änderungen abholt, und Excalidraw ignoriert Relays Remote-Text für eine
> bereits geladene Datei. Das Plugin registriert den View-Typ deshalb **nicht**
> mehr. Es fragt die Entfernung der Altregistrierung aus Version 0.1.0 an, hält Zeichnungen
> als mergebaren `json`-Text und überlässt Relay seinen normalen Datei-Sync:
> Nach jedem Excalidraw-Save übernimmt Relay den Dateitext, die Gegenseite
> übernimmt die neuen Elemente in die offene Zeichnung. Das ist **Datei-Sync,
> kein Live-Multiplayer**; Cursor,
> Element-CRDT und gleichzeitiges Zeichnen auf beiden Geräten gibt es nicht.
> Die drei Blocker und ihre Belegstellen stehen in
> [`docs/relay-excalidraw-limits.md`](docs/relay-excalidraw-limits.md).

> **Status:** Externe Obsidian-Erweiterung (kein Core-Plugin), Arbeitsstand
> **0.1.1.1**. Der öffentliche [Release 0.1.1.1](https://github.com/Otterw1/excalidraw-relay-sync/releases/tag/0.1.1.1)
> ergänzt vier Einstellungen für Auto-decompress und die Oberfläche; der
> [Release 0.1.1](https://github.com/Otterw1/excalidraw-relay-sync/releases/tag/0.1.1)
> reparierte die wirkungslose Live-Registrierung aus
> [0.1.0](https://github.com/Otterw1/excalidraw-relay-sync/releases/tag/0.1.0).
> **Hinweis:** `0.1.1.1` ist eine vierstellige Patch-Version und damit **kein
> gültiges Obsidian-Plugin-Update**: Manifest und Community-Verzeichnis
> verlangen `x.y.z`. Der Release ist ein manueller GitHub-Download; für BRAT
> und den Pluginmanager bleibt **0.1.1** die installierbare Version, bis eine
> semver-konforme Fassung erscheint.
> Die Einreichung in das Community-Verzeichnis ist
> vorbereitet, aber noch nicht erfolgt. Die Laufzeitprüfung mit Obsidian, Relay
> und zwei Geräten steht aus – die genaue Liste steht in
> [Kompatibilität §5](docs/compatibility.md#5-getestete-umgebungen).

## Schnellstart

1. **Installieren.** Manuell mit den drei Dateien aus dem GitHub-Release
   `0.1.1.1`; für BRAT oder den Pluginmanager den semver-konformen Release
   `0.1.1` verwenden. Nach der Einreichung kommt das Community-Verzeichnis
   hinzu; alle Wege stehen in [Installation](docs/installation.md).
2. **Aktivieren.** *Einstellungen → Community-Plugins → Excalidraw Relay Sync*.
3. **Einmal neu laden.** Damit Relay die von 0.1.0 angehängten Live-Views
   freigibt; dabei wird die Entfernung der Altregistrierung angefragt.
4. **Prüfen.** Befehl **Show Relay sync diagnostics** ausführen. Erwartet:
   `Relay API: available`,
   `Sync mode: file text after each save (no live view registration)`,
   `Legacy view registration: requested (Relay does not confirm whether a row
   existed or the view detached)`.
5. **Zeichnung öffnen und speichern.** Danach sollte die Datei auf dem zweiten
   Gerät ankommen; Excalidraw übernimmt die neuen Elemente dort.

## Was das Plugin tut

1. **Relay erkennen und prüfen.** Es liest
   `app.plugins.plugins["system3-relay"].api` und prüft strukturell, ob die
   die benötigte `api.v0`-Methode `unregisterTextView` eine Funktion ist.
   `getCurrentUser` ist optional (nur für die Diagnose), `getUsers` und
   `registerTextView` werden nur angezeigt. Es gibt keine Versionsnummer in
   Relays API, gegen die man prüfen könnte.
2. **Die Altregistrierung entfernen lassen.** Version 0.1.0 rief
   `registerTextView("excalidraw")` auf. Das Plugin ruft jetzt idempotent
   `unregisterTextView("excalidraw-relay-sync", "excalidraw")` auf und
   registriert nie wieder. Relay bestätigt nur den Aufruf, nicht die gelöschte
   Zeile oder das Detach. Nur ohne aktive Registrierung bleibt Relays Dokument
   im Idle-Zustand und nimmt Excalidraws Saves von der Platte auf.
3. **Komprimierte Zeichnungen automatisch dekomprimieren.** `.excalidraw.md`
   speichert die Szene entweder als `json` oder als `compressed-json`. Der
   `compressed-json`-Block ist ein LZString-Blob und damit für Relays
   Text-Merge unteilbar. Wenn Auto-decompress an ist, wandelt das Plugin den
   Blob standardmäßig bei jeder offenen Zeichnung in das von Excalidraw erwartete
   `json`-Format um (gleicher Header/Footer, nur der Fence ändert sich); die
   offene Zeichnung übernimmt den neuen Block elementweise, ohne vollständigen
   Reload. Ist genau eine Ansicht dabei dirty,
   darf sie ihre eigene Szene über Excalidraws `save(true, true)` als `json`
   schreiben. Solange Auto-decompress an ist, wird außerdem Excalidraws
   `compress`-Einstellung im Speicher ausgeschaltet, damit der nächste Save die
   Datei nicht sofort wieder komprimiert.
4. **Mergebarkeit prüfen.** Das Plugin meldet die fokussierte Zeichnung, die
   trotz Auto-decompress komprimiert bleibt, in Statusleiste, Prüfbefehl und
   Diagnosefenster, statt sie stillschweigend zu teilen.
5. **Den Datei-Sync nicht stören.** Es patcht weder `ExcalidrawView` noch
   `TextFileView`; es schreibt nur die Formatumwandlung (einmal pro Lauf,
   begrenzte Retries) und lässt Excalidraw den Save einer dirty Ansicht selbst
   ausführen.

## Was es ausdrücklich nicht tut

| Nicht enthalten | Grund |
|---|---|
| Live-Zeichnen auf beiden Geräten | Excalidraws Autosave umgeht Relays `requestSave`-Hook; `ExcalidrawView.setViewData` ignoriert eine bereits geladene Datei. Belege: [`docs/relay-excalidraw-limits.md`](docs/relay-excalidraw-limits.md) |
| Element-CRDT (`Y.Map` je Element) | über die öffentliche API nicht erreichbar; Relays Einheit ist `Y.Text("contents")` |
| Live-Cursor / Fremdselektionen | `api.v0` hat keinen Presence-, Pointer- oder Selection-Kanal (belegt in `src/PublicAPI.ts`); Awareness existiert nur intern |
| Registrierung des View-Typs `excalidraw` | Sie würde Relays Datei-Ingest für die offene Zeichnung abschalten (`active.tracking` + `DISK_CHANGED` → `storeDiskMetadataOnly`) |
| Laufendes Schreiben in `.excalidraw.md` | Excalidraw besitzt den Speicherpfad; die Ausnahmen sind die Formatumwandlung durch Auto-decompress und der von Excalidraw selbst ausgeführte `save(true, true)` einer einzelnen dirty komprimierten Ansicht |
| Monkey-Patching von `ExcalidrawView` oder `TextFileView` | Ein zweiter Patch würde Relays Echo-Unterdrückung und Excalidraws Save-Zustand brechen |
| Eigener Sync, eigene Offline-Queue, eigener Server | ausgeschlossen durch die Projektgrenzen |
| Fork von Relay oder Excalidraw | ausgeschlossen |

## Komprimierte Zeichnungen

Excalidraw schreibt die Szene standardmäßig als LZString-base64 in einen
`compressed-json`-Block. Relays Text-Merge kann zwei verschiedene Blobs nicht
sinnvoll zusammenführen. Deshalb:

- **Auto-decompress** (Standard an) erkennt den Block bei jeder einbezogenen
  Zeichnung (standardmäßig alle offenen; die Einstellung kann auf die
  fokussierte begrenzen), dekomprimiert ihn mit demselben LZString-Verfahren
  wie Excalidraw und ersetzt nur den Fence durch `json`. Frontmatter,
  `## Text Elements`, `## Embedded Files` und der Rest der Notiz bleiben
  unverändert. Die Datei wird dabei geschrieben (einmal pro Lauf; wird sie von
  außen erneut komprimiert, sind standardmäßig bis zu zwei automatische
  Retries pro Pfad erlaubt, einstellbar von 0 bis 5); danach übernimmt
  Excalidraw den neuen Text.
- **Keine Überschreibung ungespeicherter Änderungen.** Eine saubere Zeichnung
  schreibt das Plugin direkt. Ist genau eine Ansicht dirty, speichert sie ihre
  eigene Szene über Excalidraw; sind mehrere Ansichten derselben Datei dirty,
  schreibt das Plugin nicht und prüft es beim nächsten Save/Modify erneut.
  Zwischen Lesen und Schreiben prüft der `vault.process`-Callback den
  Dateitext erneut; hat sich die Datei inzwischen geändert, gewinnt die andere
  Änderung.
- **Eine dirty Ansicht darf sich selbst speichern.** Excalidraw setzt eine
  Ansicht auf dirty, wenn `settings.compress` nicht zum Dateiformat passt
  (`ExcalidrawView.loadDrawing` vergleicht beides und ruft `setDirty()`). Genau
  dieser Zustand entsteht, wenn das Plugin die Kompression vor dem Öffnen einer
  noch komprimierten Datei ausschaltet. Ist nur **eine** Ansicht dirty, die
  Datei `compressed-json` und Excalidraws Kompression aus, ruft das Plugin
  `ExcalidrawView.save(true, true)` auf – dieselbe öffentliche Methode, die
  Excalidraws Autosave benutzt; die Argumente unterdrücken das Neuladen der
  eigenen Ansicht und erzwingen die Persistenz. Fehlt `save()`, wird
  `saveWithOutcome()` als Fallback benutzt. Excalidraw schreibt dabei seine
  aktuelle Szene als `json`; ungespeicherte Änderungen bleiben erhalten. Sind
  mehrere Ansichten derselben Datei dirty, wird nichts geschrieben. Vor und
  nach dem Save liest das Plugin die Datei frisch (`vault.read`), prüft die
  live geöffneten Views erneut und bricht bei einer zwischenzeitlichen
  Änderung ab. ✅ (`src/view/ExcalidrawView.ts`: `loadDrawing`,
  `public async save`, `isDirty`) / 🟡 (nicht in Obsidian geprüft)
- **Kein erneutes Komprimieren.** Solange Auto-decompress an ist, setzt das
  Plugin Excalidraws `settings.compress` **im Speicher** auf `false` und prüft
  den Wert bei jedem Refresh erneut. Beim Ausschalten oder Entladen wird er
  **nicht** automatisch wieder eingeschaltet: Der aktuelle Wert kann auch von
  dir stammen, und ein Wiedereinschalten würde die Datei beim nächsten Save
  wieder unmergebar machen. Willst du komprimierte Dateien, schalte
  Excalidraws Kompression in seinen Einstellungen ein. Das Plugin ruft
  Excalidraws Settings-Speicher nicht auf; Excalidraw kann sein lebendes
  Einstellungsobjekt aber selbst speichern, wenn du während der Sitzung eine
  Excalidraw-Einstellung änderst.
- **Gilt standardmäßig für alle offenen Zeichnungen.** Relays öffentliche API
  sagt nicht, welche Ordner geteilt sind. Deshalb wird standardmäßig jede offene
  komprimierte Zeichnung umgewandelt, auch in einem Hintergrund-Pane und
  außerhalb eines geteilten Ordners. Die fokussierte Zeichnung kommt zuerst. Mit
  **Auto-decompress
  all open drawings** aus wird nur die fokussierte Zeichnung umgewandelt;
  Hintergrund-Panes bleiben dann komprimiert und bis zum Fokussieren unmergebar.
- **Relay übernimmt den neuen Text über den Datei-Sync.** Ohne Registrierung
  ist das Relay-Dokument idle; ein `DISK_CHANGED` wird dann verarbeitet, nicht
  nur als Metadaten vermerkt. Die Datei ist sofort `json`, und Relay übernimmt
  sie beim nächsten Sync-Zyklus. Ob das auf beiden Geräten sichtbar wird, ist
  ohne zweiten Client nicht geprüft. 🟡
- **Retry.** Wurde die Umwandlung wegen mehrerer dirty Ansichten übersprungen
  oder hat Excalidraw seinen Save als beschäftigt übersprungen, prüft das
  Plugin die Zeichnung beim nächsten Save/Modify erneut; das verbraucht kein
  Retry-Budget. Hat ein Peer die Datei erneut komprimiert, sind bis zur
  eingestellten Zahl automatische Retries pro Pfad erlaubt (Einstellung
  **Automatic decompress retries**, Standard 2, 0 bis 5), solange Excalidraws
  Kompression aus ist. Bei
  einem korrupten/ungültigen Payload oder einem Lese-/Schreibfehler
  gibt es keine automatischen Retries; dann hilft ein Aus- und Einschalten von
  **Auto-decompress drawings** (oder ein Neustart), um den Sitzungszustand zu
  leeren.

## Netzwerknutzung

Dieses Plugin öffnet **keine** Verbindungen: kein Socket, kein HTTP-Request,
keine Telemetrie, keine Konten. Es liest den lokalen Plugin-Zustand und den
Dateitext und ruft Relays lokale API auf. Der gesamte Datenaustausch –
einschließlich Verschlüsselung und Serverwahl – findet in Relay statt und folgt
dessen Einstellungen; was ein geteilter Ordner überträgt, entscheidet Relay,
nicht dieses Plugin.

## Bedienung

- **Statusanzeige anklicken** oder das **Funkmast-Symbol** in der Ribbon-Leiste
  öffnet das Diagnosefenster.
- Die Statusanzeige lässt sich in den Einstellungen ausblenden; das Fenster
  bleibt über das Symbol und den Befehl erreichbar.

## Befehle

| Befehl | Wirkung |
|---|---|
| Check the focused drawing's relay compatibility | Erscheint nur, wenn eine Zeichnung fokussiert ist. Zeigt Speicherformat, Elementzahl, eingebettete Dateien und Mergefähigkeit; eine Zeichnung in einem Hintergrund-Pane wird nicht geprüft. |
| Show Relay sync diagnostics | Öffnet ein Fenster mit Relay-API-Status, fehlenden Methoden, Relay-Nutzer, Excalidraw-Version, Sync-Modus, Altregistrierungs-Cleanup und Einstellungen; bei fokussierter Zeichnung zusätzlich deren Speicherformat, Mergefähigkeit und den letzten Auto-decompress-Versuch. Ein Knopf kopiert alles als Text. |

## Einstellungen

| Einstellung | Standard | Wirkung |
|---|---|---|
| Auto-decompress drawings | an | Schreibt offene `compressed-json`-Zeichnungen als `json` um; eine einzelne dirty Ansicht speichert Excalidraw selbst als `json` (fokussierte zuerst; begrenzte automatische Retries). Hält Excalidraws Kompression aus, solange die Einstellung an ist |
| Auto-decompress all open drawings | an | Wandelt alle offenen Zeichnungen um; aus = nur die fokussierte Zeichnung. Hintergrund-Panes bleiben sonst komprimiert und unmergebar |
| Automatic decompress retries | 2 | Automatische erneute Umwandlung pro Pfad und Sitzung nach externer Rekompression, 0 bis 5; 0 schaltet sie ab. Transiente Save-Skips zählen nicht gegen dieses Budget |
| Show auto-decompress notices | an | Hinweise zu erfolgreichen Umwandlungen, Fehlern und nicht lesbaren Dirty-Checks; aus blendet sie aus, die Diagnose bleibt |
| Show sync status | an | Statusanzeige in der Statusleiste |
| Show ribbon icon | an | Funkmast-Symbol für die Diagnose; der Befehl bleibt auch ohne Symbol erreichbar |
| Warn about compressed drawings | an | Einmal pro Datei und Sitzung ein Hinweis, wenn die fokussierte Zeichnung auch nach Auto-decompress noch `compressed-json` ist **und** Relay installiert ist. Ob die Datei in einem geteilten Ordner liegt, ist nicht öffentlich; der Hinweistext ist deshalb konditional |
| Debug logging | aus | Ausführliche Konsolenausgaben |

## Voraussetzungen

- Obsidian ≥ 1.5.0 für das Plugin selbst. **Effektiv ≥ 1.8.7** für den hier
  geprüften Stack: Excalidraw 2.29.4 deklariert `minAppVersion` 1.8.7 und
  Relay 0.8.12 deklariert 1.6.6 in seinen jeweiligen `manifest.json`. Auf
  älteren App-Versionen lässt sich der aktuelle Stack nicht installieren.
- [Excalidraw](https://github.com/zsviczian/obsidian-excalidraw-plugin), in einer
  Version, in der `ExcalidrawView` ein `TextFileView` mit View-Typ `excalidraw`
  ist und `isDirty()` sowie `save()` (bevorzugt) öffentlich sind (geprüft mit
  2.29.4). Fehlt `isDirty`, schreibt das Plugin nichts und nennt den Grund im
  Diagnosefenster; fehlen `save()` und `saveWithOutcome()`, bleibt eine dirty
  komprimierte Zeichnung unverändert.
- [Relay](https://github.com/No-Instructions/Relay) (geprüft mit 0.8.12) und
  eine geteilte Ordnerstruktur. Relays Plugin-API wird nur für den Relay-Nutzer
  in der Diagnose und für die Entfernungsanfrage der Altregistrierung
  gebraucht; der
  Datei-Sync selbst funktioniert auch ohne veröffentlichte API.

Ohne Relay oder ohne Excalidraw arbeitet das Plugin nicht – und stört auch nicht.

## Installation

```text
<vault>/.obsidian/plugins/excalidraw-relay-sync/
├── main.js
├── manifest.json
└── styles.css
```

`main.js` wird aus `src/main.ts` gebaut und ist im Repository enthalten.
Danach in Obsidian unter *Einstellungen → Community-Plugins* aktivieren und
einmal neu laden (siehe Schnellstart). Alle Installationswege, Updates,
Deinstallation und Fehlerbilder stehen in
[`docs/installation.md`](docs/installation.md).

## Entwicklung

```bash
npm ci              # Abhängigkeiten aus package-lock.json
npm run typecheck   # tsc --noEmit (strict)
bun test            # Unit-Tests (Bun)
npm run build       # typecheck + minifiziertes main.js (esbuild)
npm run dev         # Bundle mit Sourcemap im Watch-Modus
```

## Aufbau

```text
src/
├── main.ts                          Plugin-Lebenszyklus, Verdrahtung, Befehle
├── relay/
│   ├── relay-plugin-api.d.ts        Relays Vertrag, unverändert übernommen
│   ├── RelayCompatibility.ts        strukturelle Fähigkeitsprüfung
│   ├── RelayConnector.ts            Discovery, api-ready, Nutzer, kein Caching
│   └── RelayTextViewCleanup.ts      fragt die Entfernung der Altregistrierung an
├── excalidraw/
│   ├── ExcalidrawAdapter.ts         offene Zeichnungen + Views (Save bleibt bei Excalidraw)
│   ├── AutoDecompress.ts            Umwandlungs-Zustandsautomat (getestet)
│   ├── CompressionPolicy.ts         sessionweiser compress-Schalter (getestet)
│   ├── SceneFormat.ts               Format-/Mergebarkeitsanalyse
│   ├── SceneDecompress.ts           LZString-Blob → json-Fence (getestet)
│   └── ExcalidrawCompression.ts     Lese-/Schreibzugriff auf compress (getestet)
├── settings/                        Einstellungen + Tab
├── status/SyncState.ts              reine Status-/Warnlogik inkl. Warntext (getestet)
├── status/Diagnostics.ts            Zeilen des Diagnosefensters (getestet)
├── status/DrawingReport.ts          Text des Prüfbefehls (getestet)
├── status/ConversionReport.ts       Hinweise + Reporter der Umwandlung (getestet)
├── ui/StatusBar.ts                  Statusanzeige, anklickbar
├── ui/DiagnosticsModal.ts           Diagnosefenster mit Kopierknopf
└── utils/
    ├── Logger.ts
    └── records.ts
```

## Dokumentation

| Datei | Inhalt |
|---|---|
| [`docs/README.md`](docs/README.md) | Dokumentationsindex, Lesepfade, Kennzeichnung |
| [`docs/installation.md`](docs/installation.md) | Installation, BRAT, Updates, Deinstallation, Fehlerbilder |
| [`docs/user-guide.md`](docs/user-guide.md) | Statusanzeige, Befehle, Einstellungen, Abläufe, FAQ |
| [`docs/development.md`](docs/development.md) | Aufbau, Invarianten, Tests, Build, manuelles Prüfprotokoll |
| [`docs/publishing.md`](docs/publishing.md) | GitHub-Repository, Release, Obsidian-Einreichung |
| [`docs/relay-excalidraw-limits.md`](docs/relay-excalidraw-limits.md) | **Die drei Blocker und ihre Belegstellen; was stattdessen funktioniert** |
| [`docs/architecture-analysis.md`](docs/architecture-analysis.md) | Relays Bausteine und die vier Betriebsarten |
| [`docs/relay-api-analysis.md`](docs/relay-api-analysis.md) | vollständiger API-Umfang, Lebenszyklus, Grenzen |
| [`docs/excalidraw-api-analysis.md`](docs/excalidraw-api-analysis.md) | View, Dateiformat, Elementmodell |
| [`docs/data-model.md`](docs/data-model.md) | erreichbares vs. benötigtes Datenmodell |
| [`docs/synchronization-flow.md`](docs/synchronization-flow.md) | Datei-Sync-Ablauf, Latenz, Offline |
| [`docs/compatibility.md`](docs/compatibility.md) | Szenarien, Degradation, Testmatrix |
| [`docs/open-questions.md`](docs/open-questions.md) | offene Punkte mit Fundstelle |
| [`docs/relay-api-requirements.md`](docs/relay-api-requirements.md) | fehlende Fähigkeit + minimaler `v1`-Vorschlag |
| [`docs/alternatives.md`](docs/alternatives.md) | Abgrenzung zu excalidraw-live-sync, übernommene Ideen |

Die verlinkten Dokumente kennzeichnen Aussagen über Relay, Excalidraw und
Obsidian als **verifiziert**, **wahrscheinlich**, **ungeklärt** oder **nicht
unterstützt** und belegen sie mit Quelldatei bzw. Dokumentationsstelle.

## Teststatus

| Prüfung | Ergebnis |
|---|---|
| `tsc --noEmit` (strict, keine `any`) | bestanden (Exit 0) |
| Unit-Tests (Format, Dekompression, Auto-decompress inkl. Dirty-Save und Retry-Limit, Kompressions-Override, API-Prüfung, Lifecycle, Altregistrierungs-Cleanup, Adapter, Settings, Status-/Warnlogik, Diagnose, Zeichnungsbericht, Hinweistexte) | 208 Root-Tests, 0 Fehler, 595 `expect()`-Aufrufe, 14 Dateien; zusätzlich 136 Tests in `synqra-relay` (344 gesamt) |
| Bundle-Build | bestanden (Exit 0), `main.js` 45.336 Bytes |
| Obsidian mit Relay + Excalidraw, ein Gerät | **nicht ausgeführt** |
| Auto-decompress gegen eine echte Excalidraw-Datei in Obsidian | **nicht ausgeführt** |
| Zwei Geräte / zwei Nutzer | **nicht ausgeführt** |
| Lasttest 6/10 Nutzer, 1 000/10 000 Elemente | nur 10 000-Elemente-Parsing als Unit-Test; Mehrbenutzer-Last **nicht ausgeführt** |

Nicht ausgeführte Prüfungen sind nicht bestanden, sondern offen. Eine
Obsidian-Installation mit Relay und Excalidraw ist auf diesem Rechner
vorhanden, wurde aber nicht neu geladen oder automatisiert gesteuert; ein
zweites Gerät und ein Relay-Server standen nicht zur Verfügung.

## Lizenz und Herkunft

Dieses Projekt steht unter der [MIT-Lizenz](LICENSE). Es ist kein offizielles
Produkt von Obsidian, Relay oder Excalidraw und wird von deren Maintainern
nicht unterstützt. „Obsidian“, „Relay“ und „Excalidraw“ sind die Namen der
jeweiligen Projekte; die Nennung beschreibt nur die Integration.

`src/relay/relay-plugin-api.d.ts` ist unverändert aus
[No-Instructions/Relay](https://github.com/No-Instructions/Relay) (MIT)
übernommen; Relay bezeichnet diese Datei selbst als den Vertrag, den Konsumenten
kopieren. Alle anderen Dateien sind eigenständig.

`lz-string` (MIT, [pieroxy/lz-string](https://github.com/pieroxy/lz-string))
wird als Laufzeitabhängigkeit gebündelt. Es ist derselbe Algorithmus, den
Excalidraw für `compressed-json` verwendet.
