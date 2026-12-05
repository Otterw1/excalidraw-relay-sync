# Excalidraw Relay Sync

Ein eigenständiges Obsidian-Plugin, das Excalidraw-Zeichnungen in einem
bestehenden Relay-Vault kollaborativ macht – über Relays **öffentliche
Plugin-API**, ohne Fork, ohne eigenen Server, ohne zweite
Synchronisationsinfrastruktur.

> **Kurzfassung:** Relay ab 0.8.12 kann den Dateitext einer Zeichnung in Echtzeit
> zusammenführen, wenn ihm der View-Typ `excalidraw` gemeldet wird. Genau das tut
> dieses Plugin – und es prüft vorher, ob die Zeichnung überhaupt mergebar ist.
> Eine elementgenaue CRDT-Zusammenführung ist über die öffentliche API **nicht**
> möglich; die Begründung und ein minimaler Erweiterungsvorschlag stehen in
> [`docs/relay-api-requirements.md`](docs/relay-api-requirements.md).

> **Status:** Externe Obsidian-Erweiterung (kein Core-Plugin), Version 0.1.0,
> öffentlich unter [Otterw1/excalidraw-relay-sync](https://github.com/Otterw1/excalidraw-relay-sync)
> mit [Release 0.1.0](https://github.com/Otterw1/excalidraw-relay-sync/releases/tag/0.1.0).
> Die Einreichung in das Community-Verzeichnis ist vorbereitet, aber noch nicht
> erfolgt. Die Laufzeitprüfung mit Obsidian, Relay und zwei Geräten steht aus –
> die genaue Liste steht in [Kompatibilität §5](docs/compatibility.md#5-getestete-umgebungen).

## Schnellstart

1. **Installieren.** Manuell (drei Dateien), über BRAT mit dem Repository
   `Otterw1/excalidraw-relay-sync` (Ablauf nach BRAT-Dokumentation, in Obsidian
   nicht geprüft) oder – nach der Einreichung – über das Community-Verzeichnis;
   alle Wege stehen in [Installation](docs/installation.md).
2. **Aktivieren.** *Einstellungen → Community-Plugins → Excalidraw Relay Sync*.
3. **Prüfen.** Befehl **Show Relay sync diagnostics** ausführen. Erwartet:
   `Relay API: available`, `View registration: active`, `Live sync: on`.
4. **Zeichnung öffnen.** Erwartet: `Drawing storage: json` und
   `Drawing mergeable through Relay: yes`.

## Was das Plugin tut

1. **Relay erkennen und prüfen.** Es liest `app.plugins.plugins["system3-relay"].api`
   und prüft strukturell, ob `api.v0.registerTextView` vorhanden ist. Es gibt
   keine Versionsnummer in Relays API, gegen die man prüfen könnte.
2. **Den View-Typ übergeben.** `registerTextView("excalidraw")` veranlasst Relay,
   jede offene Zeichnung wie eine Notiz zu behandeln: Relay bindet den Dateitext
   an ein `Y.Text`, überträgt Diffs, wendet Remote-Stände über `setViewData` an
   und persistiert lokal (IndexedDB) und serverseitig.
3. **Komprimierte Zeichnungen automatisch dekomprimieren.** `.excalidraw.md`
   speichert die Szene entweder als `json` oder als `compressed-json`. Der
   `compressed-json`-Block ist ein LZString-Blob und damit für Relays Text-Merge
   unteilbar. Wenn Auto-Decompress und Live Sync aktiv sind, wandelt das Plugin
   den Blob bei jeder offenen Zeichnung in das von Excalidraw erwartete
   `json`-Format um (gleiche LZString-Daten, gleicher Header/Footer) und lässt
   Excalidraw die Szene neu laden. Ist genau eine Ansicht dabei dirty, darf sie
   ihre eigene Szene über Excalidraws `save(true, true)` als `json` schreiben
   (siehe unten). Solange
   Auto-Decompress und Live Sync aktiv sind, wird außerdem Excalidraws
   `compress`-Einstellung im Speicher ausgeschaltet, damit der nächste Save die
   Datei nicht sofort wieder komprimiert.
4. **Mergebarkeit prüfen.** Das Plugin meldet die fokussierte Zeichnung, die
   trotz Auto-Decompress komprimiert bleibt, in Statusleiste, Prüfbefehl und
   Diagnosefenster, statt sie stillschweigend zu teilen. Offene
   Hintergrund-Zeichnungen werden beim Fokussieren geprüft.
5. **Sauber abmelden.** Beim Deaktivieren wird die Registrierung entfernt, damit
   Relay Zeichnungen wieder als gewöhnliche Dateien behandelt; Excalidraws
   Kompression wird nicht wieder eingeschaltet, damit ein späterer Save die
   Datei nicht erneut komprimiert.

## Was es ausdrücklich nicht tut

| Nicht enthalten | Grund |
|---|---|
| Element-CRDT (`Y.Map` je Element) | über die öffentliche API nicht erreichbar |
| Live-Cursor / Fremdselektionen | `api.v0` hat keinen Presence-, Pointer- oder Selection-Kanal (belegt in `src/PublicAPI.ts`); Awareness existiert nur intern |
| Laufendes Schreiben in `.excalidraw.md` | Excalidraw besitzt den Speicherpfad; die Ausnahmen sind die Formatumwandlung durch Auto-Decompress (einmal pro Lauf, begrenzte Retries) und der von Excalidraw selbst ausgeführte `save(true, true)` einer einzelnen dirty komprimierten Ansicht |
| Monkey-Patching von `ExcalidrawView` | Relay patcht `setViewData`/`requestSave` bereits; ein zweiter Patch bräche die Echo-Unterdrückung |
| Eigener Sync, eigene Offline-Queue, eigener Server | ausgeschlossen durch die Projektgrenzen |
| Eigene Cursor-Übertragung über den Dateitext | würde jede Mausbewegung in die geteilte Datei schreiben und den Text-Merge zerstören; außerdem liefert Relay keine Cursor-/Presence-Daten, die ein Plugin an Excalidraw weitergeben könnte (`src/PublicAPI.ts`) |
| Fork von Relay oder Excalidraw | ausgeschlossen |

## Komprimierte Zeichnungen

Excalidraw schreibt die Szene standardmäßig als LZString-base64 in einen
`compressed-json`-Block. Ein Text-Merge kann zwei verschiedene Blobs nicht
sinnvoll zusammenführen. Deshalb:

- **Auto-Decompress** (Standard an) erkennt den Block bei jeder offenen
  Zeichnung, dekomprimiert ihn mit demselben LZString-Verfahren wie Excalidraw
  und ersetzt nur den Fence durch `json`. Frontmatter, `## Text Elements`,
  `## Embedded Files` und der Rest der Notiz bleiben unverändert. Die Datei wird
  dabei geschrieben (einmal pro Lauf; wird sie von außen erneut komprimiert,
  sind bis zu zwei automatische Retries pro Pfad erlaubt); danach lädt
  Excalidraw sie neu.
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
- **Kein erneutes Komprimieren.** Solange Auto-Decompress und Live Sync aktiv
  sind, setzt das Plugin Excalidraws `settings.compress` **im Speicher** auf
  `false` und prüft den Wert bei jedem Refresh erneut. Beim Ausschalten oder
  Entladen wird er **nicht** automatisch wieder eingeschaltet: Der aktuelle
  Wert kann auch von dir stammen, und ein Wiedereinschalten würde die Datei
  beim nächsten Save wieder unmergebar machen. Willst du komprimierte Dateien,
  schalte Excalidraws Kompression in seinen Einstellungen ein. Das Plugin ruft
  Excalidraws Settings-Speicher nicht auf; Excalidraw kann sein lebendes
  Einstellungsobjekt aber selbst speichern, wenn du während der Sitzung eine
  Excalidraw-Einstellung änderst. Auto-Decompress auszuschalten beendet die
  Übersteuerung.
- **Gilt für alle offenen Zeichnungen.** Relay registriert einen
  View-Typ, nicht einzelne Ordner; die öffentliche API sagt nicht, welche
  Ordner geteilt sind, und `registerTextView` hängt bereits offene Views an
  (`refreshLiveViews()`). Deshalb wird jede offene komprimierte Zeichnung
  umgewandelt, auch in einem Hintergrund-Pane und außerhalb eines geteilten
  Ordners. Die fokussierte Zeichnung kommt zuerst. Eine saubere Zeichnung
  schreibt das Plugin direkt. Ist genau eine Ansicht dirty, ruft das Plugin
  Excalidraws `save(true, true)` auf; Excalidraw schreibt seine Szene als
  `json`, sodass die Änderungen erhalten bleiben. Sind mehrere Ansichten derselben Datei
  dirty, wird nichts geschrieben (eine Szene würde die andere überschreiben)
  und der nächste Save/Modify prüft erneut. Das
  Umwandeln eines Hintergrund-Panes lässt Excalidraw dieses neu laden
  (direkte Umwandlung; der Save einer dirty Ansicht unterdrückt das eigene
  Neuladen über `save(true, true)`):
  `FileManager.modifyEventHandler` behandelt alle initialisierten Views,
  überspringt schließende/migrierende und uninitialisierte und nutzt bei einer
  sauberen Markdown-Ansicht `incremental-sync`. ✅
  (`src/core/managers/FileManager.ts`, `src/view/ExcalidrawView.ts`) / 🟡
  (nicht in Obsidian geprüft). Ob Relay das View nach der Registrierung
  weiterverfolgt, ist nicht nachvollzogen (offene Frage 1).
- **Relay übernimmt den neuen Text bei einem folgenden Save.** `api.v0` hat
  keine Methode, den aktiven Relay-Dokumenttext von außen zu ersetzen; Relays
  HSM behandelt einen externen Dateischreibvorgang im Zustand `active.tracking`
  nur als Metadatenänderung. Außerdem liest Relays `requestSave`-Hook
  `view.getViewData()` **vor** dem nativen Save; dort kann noch der alte
  komprimierte Text stehen. Die Datei ist sofort `json`, der gemeinsame
  Relay-Text folgt beim nächsten oder übernächsten Save, sobald Excalidraw den
  Text frisch vorbereitet hat. Bis dahin kann ein Peer noch einen komprimierten
  Stand senden. Nicht mit zwei Clients geprüft. 🟡
- **Retry.** Wurde die Umwandlung wegen mehrerer dirty Ansichten übersprungen
  oder hat Excalidraw seinen Save als beschäftigt übersprungen, prüft das
  Plugin die Zeichnung beim nächsten Save/Modify erneut; das verbraucht kein
  Retry-Budget. Hat ein Peer die Datei erneut komprimiert, sind bis zu zwei
  automatische Retries pro Pfad erlaubt, solange Excalidraws Kompression aus ist.
  Bei einem korrupten/ungültigen Payload oder einem Lese-/Schreibfehler gibt es
  keine automatischen Retries; dann hilft ein Aus- und Einschalten von
  **Auto-decompress drawings** (oder ein Neustart), um den Sitzungszustand zu
  leeren.
- **Keine Cursor.** Diese Umwandlung ändert nichts an Relays API-Grenze:
  Cursorpositionen, Selektionen und Presence werden nicht übertragen.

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
| Show Relay sync diagnostics | Öffnet ein Fenster mit Relay-API-Status, fehlenden Methoden, Relay-Nutzer, Excalidraw-Version, Registrierungszustand und Einstellungen; bei fokussierter Zeichnung zusätzlich deren Speicherformat, Mergefähigkeit und den letzten Auto-Decompress-Versuch. Ein Knopf kopiert alles als Text. |

## Einstellungen

| Einstellung | Standard | Wirkung |
|---|---|---|
| Live sync | an | Registriert den View-Typ `excalidraw` bei Relay |
| Show sync status | an | Statusanzeige in der Statusleiste |
| Auto-decompress drawings | an | Schreibt jede offene `compressed-json`-Zeichnung als `json` um; eine einzelne dirty Ansicht speichert Excalidraw selbst als `json` (fokussierte zuerst; begrenzte automatische Retries). Hält Excalidraws Kompression aus, solange Auto-Decompress und Live Sync an sind |
| Warn about compressed drawings | an | Einmal pro Datei und Sitzung ein Hinweis, wenn die fokussierte Zeichnung auch nach Auto-Decompress noch `compressed-json` ist **und** Relay den View-Typ registriert hat (Live Sync an, Relay verfügbar). Ob die Datei in einem geteilten Ordner liegt, ist nicht öffentlich; der Hinweistext ist deshalb konditional |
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
- [Relay](https://github.com/No-Instructions/Relay) ≥ 0.8.12 (erste Version mit
  Plugin-API, geprüft mit 0.8.12) und eine geteilte Ordnerstruktur

Ohne Relay oder ohne Excalidraw arbeitet das Plugin nicht – und stört auch nicht.

## Installation

```text
<vault>/.obsidian/plugins/excalidraw-relay-sync/
├── main.js
├── manifest.json
└── styles.css
```

`main.js` ist 42.066 Bytes groß (Version 0.1.0, minifiziert).
Danach in Obsidian unter *Einstellungen → Community-Plugins* aktivieren.
Alle Installationswege, Updates, Deinstallation und Fehlerbilder stehen in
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
│   └── RelayTextViewRegistration.ts die einzige Übergabe an Relay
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
| [`docs/architecture-analysis.md`](docs/architecture-analysis.md) | Relays Bausteine und die vier Betriebsarten |
| [`docs/relay-api-analysis.md`](docs/relay-api-analysis.md) | vollständiger API-Umfang, Lebenszyklus, Grenzen |
| [`docs/excalidraw-api-analysis.md`](docs/excalidraw-api-analysis.md) | View, Dateiformat, Elementmodell |
| [`docs/data-model.md`](docs/data-model.md) | erreichbares vs. benötigtes Datenmodell |
| [`docs/synchronization-flow.md`](docs/synchronization-flow.md) | Ablauf lokal/remote, Latenz, Offline |
| [`docs/compatibility.md`](docs/compatibility.md) | 13 Szenarien, Degradation, Testmatrix |
| [`docs/open-questions.md`](docs/open-questions.md) | offene Punkte mit Fundstelle |
| [`docs/relay-api-requirements.md`](docs/relay-api-requirements.md) | fehlende Fähigkeit + minimaler `v1`-Vorschlag |
| [`docs/alternatives.md`](docs/alternatives.md) | Abgrenzung zu excalidraw-live-sync, übernommene Ideen |

Die verlinkten Dokumente kennzeichnen Aussagen über Relay, Excalidraw und
Obsidian als **verifiziert**, **wahrscheinlich**, **ungeklärt** oder **nicht
unterstützt** und belegen sie mit Quelldatei bzw. Dokumentationsstelle. Diese
README fasst sie zusammen; Verfahrensanweisungen (Installation, Release,
Einreichung) nennen ihre Quelle als Link und behaupten kein Laufzeitverhalten.

## Teststatus

| Prüfung | Ergebnis |
|---|---|
| `tsc --noEmit` (strict, keine `any`) | bestanden (Exit 0) |
| Unit-Tests (Format, Dekompression, Auto-Decompress inkl. Dirty-Save, Kompressions-Override, API-Prüfung, Lifecycle, Registrierung, Adapter, Settings, Status-/Warnlogik, Diagnose, Zeichnungsbericht, Hinweistexte) | 204 Tests, 0 Fehler, 565 `expect()`-Aufrufe, 14 Dateien |
| Bundle-Build | bestanden (Exit 0, 42.066 Bytes) |
| Obsidian mit Relay + Excalidraw, ein Gerät | **nicht ausgeführt** |
| Auto-Decompress gegen eine echte Excalidraw-Datei in Obsidian | **nicht ausgeführt** |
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
