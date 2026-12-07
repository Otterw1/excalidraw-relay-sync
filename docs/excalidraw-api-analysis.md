# Excalidraw – Analyse der Schnittstellen und des Dateiformats

Grundlage: `zsviczian/obsidian-excalidraw-plugin`, Branch `master`.

## 1. View

| Fakt | Beleg |
|---|---|
| Plugin-ID: `obsidian-excalidraw-plugin` | `src/constants/constants.ts` → `PLUGIN_ID` ✅ |
| View-Typ: `"excalidraw"` | `src/constants/constants.ts` → `VIEW_TYPE_EXCALIDRAW` ✅ |
| Basisklasse: **`TextFileView`** | `src/view/ExcalidrawView.ts` → `export default class ExcalidrawView extends TextFileView` ✅ |
| `getViewData()` liefert `preparedSaveText ?? this.data` | `ExcalidrawView.getViewData()` ✅ |
| `preparedSaveText` ist `""`, bis der View einen Save vorbereitet hat – **kein** verlässlicher Lesepfad für Dritte | `ExcalidrawView.prepareGetViewDataFromSnapshot()` ✅ |
| `setViewData(data, clear)` lädt eine **andere** Datei; bei bereits geladener Datei kehrt es sofort zurück | `ExcalidrawView.setViewData()` ✅ (2.29.4, Zeile 3108: `if (this.textFileViewLoadedFile === targetFile) return;`) |
| Autosave ruft `ExcalidrawView.save()` direkt auf, **nicht** `TextFileView.requestSave()` | `ExcalidrawView`-Konstruktor (`requestSave`-Abhängigkeit → `this.save`), `ViewSaveCoordinator.setupAutosaveTimer` ✅ (2.29.4, Zeilen 639 und 533) |
| `getViewData()` liefert den zuletzt vorbereiteten Save-Text; ein Save läuft über `prepareGetViewDataFromSnapshot()` → `getViewData()` → `super.save()` | `ExcalidrawView` ✅ (2.29.4, Zeile 1322) |

Die Basisklasse `TextFileView` ist nötig, damit Relays `iterateTextFileViews`
den View überhaupt sieht (`leaf.view instanceof TextFileView`). ✅ Sie genügt
aber nicht: Relay erwartet, dass der View `requestSave()` aufruft und
`setViewData()` für dieselbe Datei anwendet. Excalidraw tut beides nicht; die
Live-Registrierung ist deshalb wirkungslos. Die Herleitung steht in
[`relay-excalidraw-limits.md`](relay-excalidraw-limits.md).

Für eigene Formatprüfungen liest dieses Plugin den Dateitext deshalb über
`vault.cachedRead` und nicht über `getViewData()`: Bei einer frisch geöffneten,
noch nicht gespeicherten Zeichnung wäre das Ergebnis sonst leer und jede
Aussage über das gespeicherte Format falsch.

## 2. Dateiformat `.excalidraw.md`

Verifiziert in `src/constants/constants.ts` (`MD_*`, `FRONTMATTER`) und
`src/shared/ExcalidrawData.ts` (`DRAWING_COMPRESSED_REG`, `isCompressedMD`,
`JSON_parse`).

```text
---
excalidraw-plugin: parsed
tags: [excalidraw]
---

# Excalidraw Data

## Text Elements
<Text des Elements> ^<elementId>

## Element Links
## Embedded Files

## Drawing
```json
{ "type": "excalidraw", "version": 2, "elements": [ … ], "appState": { … }, "files": { … } }
```
%%
```

| Detail | Wert | Beleg |
|---|---|---|
| Frontmatter-Schlüssel | `excalidraw-plugin: parsed` | `FRONTMATTER_KEYS.plugin` ✅ |
| Abschnittsüberschriften | `# Excalidraw Data`, `## Text Elements`, `## Element Links`, `## Embedded Files`, `## Drawing` | `MD_EX_SECTIONS` ✅ |
| Fences | ` ```json ` (unkomprimiert) und ` ```compressed-json ` (LZ-base64) | `DRAWING_REG`, `DRAWING_COMPRESSED_REG` ✅ |
| Kompressionstest | `data.match(/```compressed-json\n/gm) !== null` | `isCompressedMD` ✅ |
| Maskierung | `JSON_parse` liest `&#91;` als `[` (nur diese Entität; `&#93;` bleibt unverändert). Ein aktueller Writer wurde nicht gefunden; ältere Dateien können so maskiert sein. Das Plugin entpackt `&#91;` beim Parsen mit. | `JSON_parse` ✅ (Leser) / ❓ (Writer) |
| Sichtbarkeitsmarker | `%%` um den Zeichnungsblock | `FRONTMATTER`-Hinweistext, `MD_EX` ✅ |
| Kompression | `LZString.compressToBase64(JSON.stringify(scene))`, alle 256 Zeichen mit `\n\n` umbrochen; beim Lesen werden `\r`/`\n` entfernt | `src/utils/sceneDataUtils.ts` (`compress`, `decompress`) ✅ |
| Offizieller Dekompressionsbefehl | ID `excalidraw-unzip-file`, Name „Decompress current Excalidraw file“ | `src/core/managers/CommandManager.ts` ✅ |
| Befehl bei offener Excalidraw-Ansicht | `checkCallback` liefert `false`, sobald `getActiveViewOfType(ExcalidrawView)` etwas findet | `CommandManager.ts` ✅ |
| Befehl schreibt | `## Drawing` + `json`-Fence mit dekomprimiertem JSON; der `%%`-Tail bleibt | `CommandManager.ts` ✅ |
| Save-Kompression | `prepareGetViewDataFromSnapshot()` nutzt `settings.compress`, solange `disableCompression` false ist; Standard `true` | `ExcalidrawView.ts`, `settingsDefaults.ts` ✅ |
| `settings`-Zugriff | `ExcalidrawPlugin` deklariert `public settings`; `compress` ist ein boolesches Feld | `src/core/main.ts` ✅ |

### Kompression ist der Standardfall

Beim Speichern im Markdown-Modus wird komprimiert: Im Speicherpfad wird
`this.excalidrawData.disableCompression = false` gesetzt, bevor der Text
zusammengesetzt wird (`ExcalidrawView.prepareGetViewDataFromSnapshot`). ✅
Excalidraw bietet dafür den Befehl **„Decompress current Excalidraw file“**
(Hinweis direkt in der Frontmatter-Konstante). Der Befehl ist aber nur in der
Markdown-Ansicht verfügbar: Sein `checkCallback` liefert `false`, sobald eine
`ExcalidrawView` aktiv ist. ✅

Für die Zusammenarbeit ist das entscheidend: Ein `compressed-json`-Block ist ein
einziges LZ-base64-Blob. Zwei unabhängige Zeichnungen erzeugen dort völlig
verschiedene Bytes; eine Textzusammenführung kann keinen der beiden Stände
erhalten. Ein `json`-Block ist dagegen zeilenweise adressierbar. 🟡 (die
Schlussfolgerung ist eine Eigenschaft des Verfahrens, nicht von Excalidraw)

### Ob ein dekomprimierter Zustand erhalten bleibt

**Nein, nicht von allein.** Beim Speichern setzt
`prepareGetViewDataFromSnapshot()` `disableCompression` zurück und entscheidet
anhand von `plugin.settings.compress`, ob wieder komprimiert wird. Der
Standardwert ist `true` (`settingsDefaults.ts`). Eine einmal dekomprimierte
Datei wird also beim nächsten Excalidraw-Save wieder `compressed-json`, sofern
die Einstellung nicht aus ist. ✅

`disableCompression` ist view-intern und wird nach dem Save auf `false`
zurückgesetzt; es gibt keinen öffentlichen Setter. Dieses Plugin ändert deshalb
`ExcalidrawPlugin.settings.compress` **im Speicher**, solange Auto-Decompress
an ist, prüft den Wert bei jedem Refresh erneut und schaltet
ihn beim Ausschalten oder Entladen nicht wieder ein: Ein automatisches
Wiedereinschalten könnte eine bewusste Nutzerentscheidung überschreiben und die
Datei beim nächsten Save wieder komprimieren. Es ruft
Excalidraws Settings-Save nicht auf; die Auto-Decompress-Einstellung des Plugins
ist der Opt-out. Der
**gespeicherte** Wert bleibt nur dann unverändert, wenn Excalidraw sein lebendes
Einstellungsobjekt während der Sitzung nicht selbst speichert; beim Ändern einer
Excalidraw-Einstellung kann es `false` persistieren. Das Plugin setzt die
Einstellung bei jedem Refresh erneut auf `false`; der Opt-out ist seine eigene
Auto-Decompress-Einstellung. Die Persistenzgefahr kommt von
`PluginSettingsManager.saveSettings()`, das das lebende Objekt serialisiert
(`src/core/managers/PluginSettingsManager.ts:384`, Aufruf in
`src/core/main.ts:1091-1092`). ✅ (Mechanik) / 🟡 (Persistenz)

## 3. Elementmodell

Aus `@zsviczian/excalidraw/types` und der Dokumentation zu JSON Canvas:

| Eigenschaft | Bedeutung |
|---|---|
| `id` | stabile Element-ID, Bezugsziel für Bindungen |
| `type` | `rectangle`, `ellipse`, `diamond`, `arrow`, `line`, `freedraw`, `text`, `image`, `frame`, … |
| `x`, `y`, `width`, `height`, `angle` | Geometrie |
| `version`, `versionNonce` | Versionszähler für Excalidraws eigene Konfliktauflösung |
| `index` | Reihenfolge im Zeichenstapel (Fractional Index) |
| `groupIds` | Gruppenzugehörigkeit |
| `frameId` | Frame-Zugehörigkeit |
| `boundElements` | ausgehende Bindungen (z. B. Pfeil an Form) |
| `containerId` | eingehende Bindung (Text in Form) |
| `isDeleted` | Löschmarkierung (Soft Delete für Undo) |
| `text`, `originalText`, `rawText` | Textinhalt, Zeilenumbrüche, Markup |
| `fileId` | Verweis auf einen Eintrag in `files` (Bilder) |

Excalidraw-Elemente sind **immutable**; Änderungen erzeugen neue Objekte mit
erhöhter `version` (`docs/API/ExcalidrawAutomate.d.ts`, Hinweis
„Elements in the Excalidraw Scene are immutable“). ✅

## 4. Löschungen

- Gelöschte Elemente bleiben als `isDeleted: true` in der Szene, damit Undo
  funktioniert. ✅ (Elementmodell)
- Beim Speichern werden nicht mehr benötigte gelöschte Elemente und
  unbenutzte eingebettete Dateien entfernt. 🟡 (Sekundärquelle; nicht im
  Speicherpfad selbst verifiziert)
- `ExcalidrawView` hält zusätzlich `deletedElements` im `ExcalidrawData`. ✅

## 5. Öffentliche Automate-API

Verifiziert in dieser Untersuchung:

| Symbol | Status |
|---|---|
| `ea.plugin`, `ea.targetView` | ✅ |
| `ea.setView("active" \| "first" \| ExcalidrawView)` | ✅ |
| `ea.getAPI(view?)` | ✅ |
| `ea.isExcalidrawFile(file)` | ✅ |
| `ea.addElementsToView(...)`, `ea.getSceneElements()`, `ea.getExcalidrawAPI()` | 🟡 in `docs/API/ExcalidrawAutomate.d.ts` gelistet, hier nicht Zeile für Zeile geprüft |

## 6. Szenenänderungen beobachten

`ExcalidrawView` enthält eine Hook-Auswertung
`evaluateSceneChangeHook(...)` mit `hook.trackElements` und
`hook.appStateKeys`, die Element- und AppState-Änderungen erkennt und einen
Callback aufruft. ✅ (Quellcodeausschnitt in `src/view/ExcalidrawView.ts`)

Ob dieser Hook von einem **anderen** Plugin registriert werden kann und ob es
sich um eine zugesicherte öffentliche Schnittstelle handelt, ist **nicht**
geklärt. ❓

Für dieses Projekt ist das nicht nötig: Die Zusammenarbeit läuft über den
Dateitext, den Relay bereits beobachtet. Ein zusätzlicher Szenen-Observer wäre
eine zweite, konkurrierende Quelle und würde Doppelarbeit erzeugen.

## 7. Was dieses Projekt bewusst nicht anfasst

- Kein Monkey-Patching von `ExcalidrawView` (`setViewData`, `requestSave`,
  `getViewData`). Relay würde die Instanz nur patchen, wenn der View
  registriert wäre; dieses Plugin registriert ihn nicht. Ein eigener Patch wäre
  ein zweiter, konkurrierender Save-Pfad und würde Excalidraws
  `ownWriteReloadGuard` sowie Relays Echo-Unterdrückung umgehen. ✅
- Kein **laufender** dritter Schreiber. Excalidraw besitzt den Speicherpfad,
  Relay den gemeinsamen Zustand. Die Ausnahme ist die Formatumwandlung von
  `compressed-json` nach `json` beim Öffnen (einmal pro Lauf, begrenzte
  Retries): Sie verwendet Excalidraws eigenes LZString-Format, prüft vorher
  `isDirty` und schreibt nur, wenn der `vault.process`-Callback den gelesenen
  Dateitext unverändert vorfindet. Ist genau eine Ansicht dirty, ruft das
  Plugin stattdessen `ExcalidrawView.save(true, true)` auf (Fallback
  `saveWithOutcome()`); den eigentlichen Schreibvorgang führt dann Excalidraw
  aus, mit seiner eigenen Szene und seinem eigenen Speicherpfad. ✅
  (`AutoDecompress.ts`, `src/view/ExcalidrawView.ts`)
- Kein Zugriff auf `excalidrawData`, `scene`, `deletedElements`,
  `excalidrawAPI` oder `collaborators`. Gelesen werden die öffentlichen
  View-Felder `file`, `data` und `isDirty()`; aufgerufen werden bevorzugt
  `save(true, true)`, sonst `saveWithOutcome()`, damit Excalidraw seine eigene
  Szene schreibt. Geschrieben wird nur `ExcalidrawPlugin.settings.compress`.

## 8. Cursor und Presence

Excalidraws Collaborator-Cursor liegen in `appState.collaborators` und werden
von Excalidraws eigener Collaboration-Schicht über `onPointerUpdate` /
`excalidrawAPI` gefüllt (`src/types/excalidrawViewTypes.ts` listet
`collaborators` als AppState-Feld). Das ist ein Anzeige-Slot, kein Dateiformat.
Relay überträgt nur den Dateitext und `ApiV0` hat keine Methode, die
Cursorpositionen, Selektionen oder Presence liefert (`src/PublicAPI.ts`). Ohne
diese Daten gibt es nichts, was dieses Plugin in den Slot schreiben könnte; ein
eigener Kanal über den Dateitext würde den Text-Merge zerstören. ⛔
