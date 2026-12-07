# Entwicklung

Diese Seite richtet sich an alle, die den Code ändern, bauen oder prüfen. Sie
beschreibt den aktuellen Stand von Version **0.1.1.1**, die Invarianten, die
Tests und das manuelle Prüfprotokoll, das in dieser Umgebung nicht ausgeführt
werden konnte.

## 1. Werkzeuge

| Werkzeug | Version | Verwendung |
|---|---|---|
| Node.js / npm | 22.14.0 / 10.9.2 (getestet) | Bauen, `npm ci`, `npm run build` |
| esbuild | 0.28.2 | Bundeln nach `main.js` |
| [Bun](https://bun.sh) | 1.4.2 (getestet) | Unit-Tests (`bun test`) |
| TypeScript | 5.9.3 (Bereich `^5.7.3`) | `tsc --noEmit`, strict |
| `obsidian`-Typen | 1.16.0 (Bereich `^1.8.7`) | öffentliche Obsidian-API |
| `lz-string` | 1.5.0 | LZString für `compressed-json` |

Der Build läuft mit Node/npm und esbuild, weil der Obsidian-Scanner `npm ci`
und das erste gefundene Build-Skript ausführt; Bun allein wäre dort nicht
vorhanden. ✅ ([obsidian-workflows](https://github.com/obsidianmd/obsidian-workflows),
[Scanner-FAQ](https://docs.obsidian.md/community-directory/faq))
Die Tests laufen weiterhin mit Bun. Das Bundle ist CommonJS
(`--format cjs`), weil Obsidian `main.js` so lädt; `obsidian` bleibt external
und wird von der App bereitgestellt. ✅ (`package.json`, `package-lock.json`,
`.github/workflows/release.yml`)

`tsconfig.json` ist strict und verbietet unter anderem implizites `any`,
ungenutzte Locals/Parameter und Fallthrough in `switch`. Es gibt keine
`// @ts-ignore`- oder `any`-Ausnahmen im Quellcode. ✅

## 2. Einrichten und prüfen

```bash
npm ci              # Abhängigkeiten aus package-lock.json
npm run typecheck   # tsc --noEmit (strict)
bun test            # alle Unit-Tests (Bun)
npm run build       # typecheck + minifiziertes main.js (esbuild)
npm run dev         # Bundle mit Sourcemap im Watch-Modus
```

Stand 0.1.1.1:

| Prüfung | Ergebnis |
|---|---|
| `bun run typecheck` | Exit 0 |
| `bun test tests/*.test.ts` | 208 Root-Tests, 0 Fehler, 595 `expect()`-Aufrufe, 14 Dateien |
| `bun test` (inkl. `synqra-relay`) | 344 Tests, 0 Fehler, 912 `expect()`-Aufrufe, 27 Dateien |
| `bun run build` | Exit 0, `main.js` 45.336 Bytes |
| Obsidian-Laufzeit | **nicht ausgeführt** |

`bun test` benötigt kein Obsidian; alle Entscheidungen mit Datenverlustrisiko
sind in Obsidian-freie Module ausgelagert und werden mit Fakes getestet. ✅
(`tests/AutoDecompress.test.ts`, `tests/ExcalidrawAdapter.test.ts`)

## 3. Aufbau

```text
src/
├── main.ts                          Lebenszyklus, Verdrahtung, Befehle, Vault-Adapter
├── relay/
│   ├── relay-plugin-api.d.ts        Relays Vertrag, unverändert übernommen
│   ├── RelayCompatibility.ts        strukturelle Fähigkeitsprüfung
│   ├── RelayConnector.ts            Discovery, api-ready, Nutzer, kein Caching
│   └── RelayTextViewCleanup.ts      fragt die Entfernung der Altregistrierung an
├── excalidraw/
│   ├── ExcalidrawAdapter.ts         offene Zeichnungen, View-Felder, Save-Anfrage
│   ├── AutoDecompress.ts            Umwandlungs-Zustandsautomat
│   ├── CompressionPolicy.ts         sessionweiser compress-Schalter
│   ├── SceneFormat.ts               Format-/Mergebarkeitsanalyse
│   ├── SceneDecompress.ts           LZString-Blob → json-Fence
│   └── ExcalidrawCompression.ts     Lese-/Schreibzugriff auf compress
├── settings/                        Einstellungen + Tab
├── status/
│   ├── SyncState.ts                 reine Status-/Warnlogik
│   ├── Diagnostics.ts               Zeilen des Diagnosefensters
│   ├── DrawingReport.ts             Text des Prüfbefehls
│   └── ConversionReport.ts          Hinweise + Reporter der Umwandlung
├── ui/
│   ├── StatusBar.ts                 Statusanzeige, anklickbar
│   └── DiagnosticsModal.ts          Diagnosefenster mit Kopierknopf
└── utils/
    ├── Logger.ts
    └── records.ts
```

Die Tests liegen flach unter `tests/` und entsprechen den Modulen:

| Testdatei | Prüft |
|---|---|
| `AutoDecompress.test.ts` | Zustandsautomat, Dirty-Save, Mehrfach-View-Guard, In-flight, Retries, Status |
| `ExcalidrawAdapter.test.ts` | View-Erkennung, Save-Request, Dirty-Views |
| `SceneFormat.test.ts` | Frontmatter, Fences, Elementzählung, Probleme |
| `SceneDecompress.test.ts` | LZString, Validierung, Randfälle |
| `CompressionPolicy.test.ts` | Override, Re-Assertion, Release |
| `ExcalidrawCompression.test.ts` | Lesen/Schreiben von `settings.compress` |
| `RelayCompatibility.test.ts` | API-Erkennung, fehlende Methoden |
| `RelayConnector.test.ts` | Discovery, api-ready, Nutzer, Dispose |
| `RelayTextViewCleanup.test.ts` | Entfernungsanfrage, Idempotenz, Fehler, Zustand |
| `Settings.test.ts` | Defaults, Koerzierung, fremde Daten |
| `SyncState.test.ts` | alle Status-/Warnkombinationen |
| `Diagnostics.test.ts` | Zeilen, Texte, Optionen |
| `DrawingReport.test.ts` | Prüfbericht |
| `ConversionReport.test.ts` | Hinweistexte, einmalige Zustellung |

## 4. Architektur und Lebenszyklus

```text
Obsidian
  │  lädt main.js
  ▼
ExcalidrawRelaySyncPlugin
  ├─ RelayConnector ──────► app.plugins.plugins["system3-relay"].api
  │                          (nie gecacht; api-ready → neu auflösen)
  ├─ RelayTextViewCleanup ──► api.v0.unregisterTextView(pluginId, "excalidraw")
  │                          (nur Altlast aus 0.1.0; nie registerTextView)
  ├─ AutoDecompressor ────► offene Excalidraw-Views + vault.process
  ├─ CompressionPolicy ───► ExcalidrawPlugin.settings.compress (nur Speicher)
  ├─ SyncStatusBar ───────► StatusState aus reinen Eingaben
  └─ DiagnosticsModal ────► Facts + letzter Umwandlungsversuch
```

Ablauf beim Laden:

1. Einstellungen laden und koerzieren. ✅ (`loadSettings`)
2. Statusanzeige, Ribbon-Symbol, Befehle und Einstellungen-Tab anlegen.
3. Relay-Connector starten; `system3-relay:api-ready` abonnieren.
4. Auf `onLayoutReady` und Workspace-/Modify-Ereignisse einen verzögerten
   Refresh planen (120 ms). ✅ (`scheduleRefresh`)
5. Refresh: Relay-Fähigkeit lesen, Entfernung der Altregistrierung anfragen,
   Kompressions-Override anwenden, Status setzen, offene Zeichnungen
   analysieren und Auto-Decompress anbieten.

Beim Entladen:

1. Refresh-Timer löschen, `unloaded` setzen und Analyse-Token erhöhen. Eine
   laufende Analyse startet danach keine neue Konvertierung und schreibt nicht
   mehr direkt; ein bereits an Excalidraw übergebener Save kann noch
   abschließen.
2. Entfernung der Altregistrierung noch einmal anfragen, falls Relay
   erreichbar ist.
3. Kompressions-Override freigeben, Connector entsorgen, Statusanzeige
   entfernen. ✅ (`onunload`)

## 5. Invarianten

Diese Regeln sind keine Stilfragen; sie schützen Daten oder die
Echo-Unterdrückung von Relay.

1. **Nur öffentliche APIs.** Kein Import von Relay- oder
   Excalidraw-Modulen, kein Zugriff auf `_liveViews`, `sharedFolders`, `Y.Doc`,
   `excalidrawData` oder `scene`. Gelesen werden `plugin.api.v0`,
   `getViewType()`, `file`, `data`, `isDirty()`, `manifest.version` und
   `settings.compress`. ✅
2. **Kein Monkey-Patch.** Relay patcht `setViewData`/`requestSave` nur, wenn
   der View registriert ist; dieses Plugin registriert ihn nicht. Ein eigener
   Patch wäre ein zweiter, konkurrierender Save-Pfad und würde Excalidraws
   `ownWriteReloadGuard` und Relays Echo-Unterdrückung umgehen. ✅
3. **Ein laufender Schreiber.** Excalidraw besitzt den Speicherpfad. Das
   Plugin schreibt nur den dekomprimierten Text einer sauberen Ansicht
   (mit Text-Gleichheits-Guard) oder bittet eine einzelne dirty Ansicht, sich
   selbst zu speichern. ✅
4. **Nie ungespeicherte Änderungen überschreiben.** Vor jedem Schreiben wird
   `isDirty()` aller offenen Views geprüft; bei einem unbekannten Zustand wird
   nichts geschrieben. Vor dem Dirty-Save werden die Live-Views erneut
   gelistet. ✅
5. **Datei ist die Wahrheit.** `readFresh` über `vault.read` umgeht den Cache,
   wenn geprüft wird, ob ein erzwungener Save tatsächlich geschrieben hat. ✅
6. **API nie cachen.** Relay entwertet alte API-Objekte; jeder Zugriff löst
   frisch auf. ✅
7. **Kein Netzwerk, kein Polling-Timer, kein Watcher.** Refreshs hängen an
   Workspace-/Vault-Ereignissen. Der einzige Timer ist der 120-ms-Debounce in
   `scheduleRefresh`; er fragt nichts ab. ✅ (`src/main.ts:223-226`)
8. **Settings sind total.** `coerceSettings` akzeptiert jedes `unknown` und
   liefert immer ein vollständiges Objekt. ✅
9. **Kein `any`, keine Stilllegung von Prüfungen.** Der Compiler läuft strict;
   Grenzen werden über `unknown` + Prüfungen oder eine dokumentierte
   Cast-Grenze gelöst (`asRelayApi`). ✅
10. **Dokumentation mit Quellen.** Verhaltensänderungen ziehen README und die
    betroffene Dokumentseite nach; jede Aussage über fremdes Verhalten bekommt
    eine Kennzeichnung, Verfahrensanweisungen nennen ihre Quelle. ✅ (siehe
    [Dokumentationsindex](README.md))

## 6. Datenfluss im Detail

### 6.1 Lokaler Save

1. Excalidraws Autosave ruft `ExcalidrawView.save()` auf, nicht
   `TextFileView.requestSave()`. ✅ (Excalidraw 2.29.4,
   `src/view/ExcalidrawView.ts` Zeile 639,
   `src/view/managers/ViewSaveCoordinator.ts` Zeile 533)
2. Excalidraw schreibt die Datei über `super.save()` (TextFileView).
3. Obsidians `vault.on("modify")` feuert; Relay ruft
   `Document.handleDiskChange()`. ✅ (Relay 0.8.12, `src/main.ts`)
4. Das Relay-Dokument ist idle (kein registrierter Text-View); `DISK_CHANGED`
   wird verarbeitet und in `Y.Text("contents")` übernommen. ✅
   (`machine-definition.ts`, Idle-Zustände)

Das Plugin ist an diesem Pfad **nicht** beteiligt. ✅

### 6.2 Remote-Update

1. Relay wendet das Yjs-Update an.
2. Relay schreibt den Text auf die Platte, weil `userLock` ohne Registrierung
   `false` ist (`writeDiskContents`, `excludeWhileActive`). ✅
3. Excalidraws `FileManager.modifyEventHandler` wählt für `.md` den Pfad
   `incremental-sync` und ruft `requestExternalSynchronization`; der übernimmt
   eingehende Elemente nach `version` in die offene Szene. ✅ Quelle / 🟡
   Laufzeit
4. Ist die Zeichnung dirty, bleiben lokal neuere Elemente erhalten; der
   nächste Save erzeugt einen Text-Konflikt. 🟡

Das ist ein elementweiser Abgleich nach `version`, kein CRDT pro Feld. ✅
Quelle / 🟡 Laufzeit (`docs/synchronization-flow.md` §3)

### 6.3 Auto-Decompress

Der Zustandsautomat (`AutoDecompressor.run`) hat diese Reihenfolge:

1. Feature aktiv? Sonst `disabled`.
2. Pfad früher hart gescheitert? Sonst `failed-earlier`.
3. Bereits konvertiert? Retry-Budget und Kompressionszustand prüfen
   (`retry-limit`, `compression-on`).
4. Datei lesen; Fehler → `read-error` (hart).
5. Datei weg → `file-missing`.
6. Dirty-Zustand:
   - `dirty` → `saveDirtyDrawing`; wenn nicht anwendbar → `dirty`
   - `unknown` → `dirty-check-unavailable`
7. Dekomprimieren und validieren; Fehler → hart.
8. `vault.process` mit erneuter Prüfung von Text, Feature, Dirty-State und
   Live-View-Set.
9. Ergebnis `written` → `decompressed`; sonst differenzierter Skip.

Der Dirty-Save (`saveDirtyDrawing`) prüft zusätzlich:

- Fence ist `compressed-json`,
- Excalidraws Kompression ist `false`,
- genau eine dirty View,
- View-Pfad und geladener Text passen zur Datei,
- Payload ist gültig,
- Datei ist frisch unverändert,
- Feature und Kompression sind noch im gewünschten Zustand,
- Live-View-Set und Dirty-View sind unverändert,
- nach dem Save ist die Datei wirklich `json`; sonst `save-error` (hart),
  `save-skipped` (transient) oder `save-did-not-decompress` (hart).

✅ (`src/excalidraw/AutoDecompress.ts`)

### 6.4 Kompressions-Override

`CompressionPolicy.apply(active)` liest Excalidraws aktuellen Wert, setzt ihn
bei Bedarf auf `false` und merkt sich, ob das Plugin ihn gesetzt hat. Bei
jedem Refresh wird erneut gelesen und ggf. erneut ausgeschaltet
(`re-disabled`). `release()` schreibt **nie** `true` zurück. ✅
(`src/excalidraw/CompressionPolicy.ts`)

## 7. Eine Einstellung hinzufügen

1. Feld in `RelaySyncSettings` ergänzen. ✅ (`src/settings/Settings.ts`)
2. Standardwert in `DEFAULT_SETTINGS` setzen.
3. Schlüssel in `BOOLEAN_KEYS` aufnehmen (nur boolesche Einstellungen).
   Zahlenwerte in `coerceSettings` separat prüfen und begrenzen, wie
   `decompressRetryLimit` (0 bis 5). ✅ (`src/settings/Settings.ts`)
4. `Setting` im Tab ergänzen, mit `setName`, `setDesc` und passendem Control
   (`addToggle`, `addSlider`); bei Umschaltern `this.display()` nach der
   Änderung. ✅ (`src/settings/SettingsTab.ts`)
5. Falls die Einstellung das Verhalten ändert: in `main.ts` verdrahten und
   beim Wiedereinschalten ggf. `autoDecompressor.reset()` /
   `conversionReporter.reset()` aufrufen. Der Retry-Wert wird über
   `AutoDecompressDeps.retryLimit` live gelesen, ohne den Zustand zu leeren.
6. Tests in `tests/Settings.test.ts` und – bei Verhalten – im betroffenen
   Modul ergänzen.
7. README-Tabelle und [Benutzerhandbuch](user-guide.md) aktualisieren.
   Diagnosezeilen in `src/status/Diagnostics.ts` ergänzen, wenn die Einstellung
   den Sync-Zustand erklärt.

## 8. Bauen und veröffentlichen

```bash
# Version in manifest.json und versions.json erhöhen
npm run build
git add main.js manifest.json versions.json package.json package-lock.json CHANGELOG.md
git commit -m "Release 0.1.1.1"
git tag -a 0.1.1.1 -m "0.1.1.1"
git push origin main
git push origin 0.1.1.1
```

Der Tag **ohne** `v` muss exakt der `version` in `manifest.json` entsprechen.
`0.1.1.1` ist eine vierstellige Patch-Version und damit **kein gültiges
Obsidian-Plugin-Update**: Manifest und Community-Verzeichnis verlangen
`x.y.z`. Sie ist ein manueller GitHub-Download; für BRAT und den Pluginmanager
bleibt 0.1.1 die installierbare Version, bis eine semver-konforme Fassung
erscheint.
Der Workflow `.github/workflows/release.yml` installiert mit `npm ci`, führt
`bun test` aus, baut mit `npm run build`, prüft die Tag-Gleichheit, erzeugt eine
Build-Attestation und legt einen **Draft**-Release mit `main.js`,
`manifest.json` und `styles.css` an. Der Draft wird manuell geprüft und
veröffentlicht. ✅ für den Lauf
[47777078156](https://github.com/Otterw1/excalidraw-relay-sync/actions/runs/47777078156)
am 7. Dezember 2026 mit Tag `0.1.1` (`@v5`, Notizen aus dem
`CHANGELOG.md`-Abschnitt); der Draft wurde anschließend veröffentlicht.

Manuell ohne Workflow:

```bash
npm run build
gh release create 0.1.1.1 --title 0.1.1.1 main.js manifest.json styles.css
```

Die vollständige Einreichung steht in [Veröffentlichung](publishing.md).

## 9. Manuelles Prüfprotokoll

Diese Prüfungen konnten in der Entwicklungsumgebung **nicht** ausgeführt
werden: Obsidian lief mit Relay und Excalidraw, wurde aber nicht neu geladen
und nicht gesteuert; ein zweites Gerät und ein Relay-Server waren nicht
verfügbar. Sie sind offen, nicht bestanden. Wer sie
ausführt, trägt das Ergebnis in [Kompatibilität §5](compatibility.md#5-getestete-umgebungen)
und die Beobachtungen hier ein.

### 9.1 Ein Gerät, komprimierte Zeichnung

Vorbereitung: eine `.excalidraw.md` mit `compressed-json` und mindestens einem
Element; Relay und Excalidraw aktiv; Auto-Decompress an.

1. Zeichnung öffnen. Erwartet: Status `Relay · <Name>`; Diagnose
   `Sync mode: file text after each save (no live view registration)` und
   `Legacy view registration: requested` (Relay bestätigt das Entfernen nicht).
2. Diagnose nach dem ersten Refresh: `Drawing storage: json`,
   `Drawing elements: <n>`, `Drawing mergeable through Relay: yes`,
   `Auto-decompress last attempt: decompressed` (oder `saved`).
3. Datei in einem Texteditor prüfen: Die erste Fence nach `## Drawing` ist
   `json`; Frontmatter und `## Text Elements` sind unverändert.
4. Zeichnung bearbeiten und speichern. Erwartet: Datei bleibt `json`;
   `Excalidraw JSON compression: off`.
5. Auto-Decompress aus, Zeichnung bearbeiten, speichern. Erwartet: Datei kann
   wieder `compressed-json` werden (Excalidraws Einstellung), Plugin schreibt
   nicht mehr um.
6. Auto-Decompress wieder an. Erwartet: erneute Umwandlung; Status wird
   wieder `json`.

### 9.2 Dirty-Ansicht

1. Zeichnung öffnen und ändern, **nicht** speichern.
2. Diagnose: `Auto-decompress last attempt: saved` (wenn Excalidraw die
   Ansicht speichern konnte) oder `skipped: unsaved changes`.
3. Erwartet: keine Änderung geht verloren; die Datei ist nach dem Save `json`.
4. Zwei Panes derselben Datei öffnen, beide ändern. Erwartet: Plugin schreibt
   nicht; `skipped: unsaved changes`; nach dem Speichern beider Panes wird
   beim nächsten Modify erneut geprüft.

### 9.3 Zwei Geräte

1. Beide Geräte öffnen dieselbe Zeichnung in einem geteilten Ordner.
2. Gerät A zeichnet ein Rechteck. Erwartet: Gerät B sieht es nach Relays
   Update; die neuen Elemente werden übernommen.
3. Gerät B ändert die Farbe eines anderen Elements. Erwartet: beide
   Änderungen bleiben.
4. Beide ändern dasselbe Element gleichzeitig. Erwartet: eine Änderung kann
   verloren gehen (dokumentierte Grenze, kein Bug).
5. Cursor/Selektion prüfen. Erwartet: keine Übertragung; die Diagnose nennt
   `Live cursors: not available`.
6. Verbindung auf einem Gerät trennen, zeichnen, wieder verbinden. Erwartet:
   Relay synchronisiert; das Plugin verliert nichts.

### 9.4 Fehlerfälle

| Fall | Vorbereitung | Erwartung |
|---|---|---|
| Relay fehlt | Relay deaktivieren | Status `no Relay`; keine Warnung; Zeichnung funktioniert |
| Relay zu alt | `unregisterTextView` entfernen/faken | Status `Relay sync: Relay API incomplete`; Altregistrierung bleibt |
| Excalidraw fehlt | Excalidraw deaktivieren | Status `no Excalidraw` |
| Datei gesperrt | Datei schreibgeschützt | `write-error`; keine Endlosschleife |
| Datei korrupt | Blob absichtlich beschädigen | `corrupted`; kein automatischer Retry; Meldung |
| Fremder Schreiber | Datei während der Umwandlung ändern | `changed-during-write`; andere Änderung gewinnt |
| Mehrere Panes | zwei Views, beide dirty | kein Schreiben; `dirty` |
| Kompression an | Excalidraw-Einstellung während der Sitzung an | `compression-on` oder erneutes Ausschalten |

## 10. Debugging

1. **Debug logging** in den Plugin-Einstellungen einschalten.
2. Entwicklerkonsole öffnen (`Strg`/`Cmd` + `Shift` + `I`).
3. Nach `[excalidraw-relay-sync]` filtern.
4. Diagnosefenster öffnen und **Copy** benutzen; die Zeilen sind stabil und
   enthalten keine Zeichnungsinhalte.
5. Bei einem API-Problem: `Relay API methods` und `Relay API missing` prüfen;
   bei einem Cleanup-Problem `Legacy view registration` (zeigt `failed: …`).

Der Logger schreibt nur in die Konsole und ist ohne Debug-Flag still. ✅
(`src/utils/Logger.ts`)

## 11. Beiträge

- Änderungen klein halten und auf eine Ursache begrenzen.
- Keine neuen Laufzeitabhängigkeiten ohne Not; `lz-string` ist die einzige.
- Keine internen APIs „nur zum Ausprobieren“.
- Tests für jede Entscheidung, die eine Datei schreiben oder eine Meldung
  unterdrücken könnte.
- `npm run typecheck`, `bun test`, `npm run build` vor dem Commit.
- Dokumentation mitziehen; neue technische Aussagen kennzeichnen und belegen.
- Keine Secrets, keine Zugangsdaten, keine `.env`-Dateien committen.

## 12. Bekannte Lücken

| Lücke | Warum sie bleibt |
|---|---|
| Keine Obsidian-Laufzeittests | Die Umgebung hat keine steuerbare Obsidian-Instanz; die Logik ist stattdessen Obsidian-frei getestet. |
| Keine Zwei-Geräte-Tests | kein zweites Gerät/Relay-Server verfügbar |
| Keine Latenzmessung | Relay und Netzwerk nicht instrumentiert; keine Zahl wird behauptet. |
| Kein Live-Zeichnen | Relay kann den offenen Excalidraw-View nicht treiben; drei Quellcode-Blocker in [relay-excalidraw-limits.md](relay-excalidraw-limits.md). |
| Keine Element-CRDT | öffentliche API gibt sie nicht her; Vorschlag in [relay-api-requirements.md](relay-api-requirements.md). |
| Keine Presence | dito. |
| `saveWithOutcome`-Fallback nicht live geprüft | Excalidraw 2.29.4 hat `save`; der Fallback ist nur für ältere Views. |
| Mobile nicht geprüft | keine Testumgebung. |
