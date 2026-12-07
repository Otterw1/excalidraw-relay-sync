# Synchronisationsfluss

## 1. Beteiligte und Verantwortlichkeiten

```text
┌──────────────────────────────┐
│ Excalidraw Plugin            │  besitzt die Szene und den Schreibpfad
│ ExcalidrawView               │  (TextFileView, View-Typ "excalidraw")
└──────────────┬───────────────┘
               │ Datei-Save (vault.modify)
┌──────────────▼───────────────┐
│ Excalidraw Relay Sync        │  dekomprimiert, prüft Format/Status,
│ AutoDecompress               │  registriert den View-Typ NICHT
└──────────────┬───────────────┘
               │ dieselbe Datei auf der Platte
┌──────────────▼───────────────┐
│ Relay (idle Document)        │  vault.on("modify") → DISK_CHANGED
│ MergeHSM / Y.Text "contents" │  → Merge → Yjs-Update
└──────────────┬───────────────┘
               │ Yjs-Updates
┌──────────────▼───────────────┐
│ Relay-Server / IndexedDB     │  Transport, Persistenz, Offline
└──────────────────────────────┘
```

Dieses Plugin besitzt **keinen** Teil des Transports und **keinen** Teil der
Zusammenführung. Es hält die Zeichnung nur in einem Format, das Relays
Datei-Merge verarbeiten kann, und fragt die Entfernung der wirkungslosen
View-Typ-Registrierung aus 0.1.0 an.

## 2. Ablauf: lokal zeichnen und speichern

1. Nutzer A zeichnet ein Rechteck. Excalidraw aktualisiert seine Szene im
   Speicher. ✅
2. Excalidraws Autosave ruft `ExcalidrawView.save()` auf (über die
   `requestSave`-Abhängigkeit des `ViewSaveCoordinator`). Das ist **nicht**
   `TextFileView.requestSave()`, den Relay patcht. ✅
   (Excalidraw 2.29.4, `src/view/ExcalidrawView.ts` Zeile 639,
   `src/view/managers/ViewSaveCoordinator.ts` Zeile 533)
3. `executeSaveRequest()` schreibt über `super.save()` (TextFileView) die
   Datei. ✅ (Excalidraw 2.29.4, `src/view/ExcalidrawView.ts` Zeile 1322)
4. Obsidians `vault.on("modify")` feuert. Relay sucht den geteilten Ordner und
   ruft `Document.handleDiskChange()`. ✅ (Relay 0.8.12, `src/main.ts`,
   `src/Document.ts`)
5. Das Relay-Dokument ist **idle**, weil der Excalidraw-View nicht registriert
   ist. `DISK_CHANGED` führt in den Idle-Zuständen zu
   `idle.loading`/`idle.loadingDiskContents` und wird verarbeitet; im Zustand
   `active.tracking` würde nur `storeDiskMetadataOnly` passieren. ✅
   (Relay 0.8.12, `src/merge-hsm/machine-definition.ts`)
6. Die HSM führt den Disk-Text mit dem lokalen CRDT zusammen und schickt das
   Yjs-Update an den Server. ✅

**Wichtig:** Es gibt keinen `CM6_CHANGE` aus Excalidraw. Der Weg führt über die
Platte. Deshalb erscheint die Änderung erst nach einem Save und Relays
Sync-Zyklus, nicht während des Zeichnens.

## 3. Ablauf: remote empfangen

1. B erhält ein Yjs-Update; Relay wendet es auf seinen lokalen CRDT an. ✅
2. Bs Relay-Dokument ist idle (kein registrierter Text-View), also darf es die
   Datei schreiben: `writeDiskContents(..., excludeWhileActive: true)` prüft
   `userLock`; ohne Registrierung ist `userLock` `false`. ✅
   (Relay 0.8.12, `src/Document.ts`, `writeDiskContents`)
3. Die Datei ändert sich auf der Platte. Excalidraws
   `FileManager.modifyEventHandler` wählt für eine `.md`-Zeichnung den Pfad
   `incremental-sync` (auch bei einer dirty Ansicht) und ruft
   `requestExternalSynchronization(file)` auf; nur bei einer seit über fünf
   Minuten inaktiven Ansicht wählt es `full-reload`. ✅ (Excalidraw 2.29.4,
   `src/core/managers/fileModifyRouting.ts`, `FileManager.ts`)
4. `applyIncomingSynchronization` liest die Datei und übernimmt eingehende
   Elemente mit höherer `version` (bei Gleichstand und abweichendem Inhalt
   gewinnt das eingehende Element); fehlende Elemente werden eingefügt. Das ist
   ein elementweiser Abgleich, kein vollständiges Neuladen. ✅ (Excalidraw
   2.29.4, `src/view/ExcalidrawView.ts`) / 🟡 (Laufzeit nicht geprüft)
5. Ist die Zeichnung auf B dirty, bleibt der lokale Stand nur für Elemente mit
   strikt höherer `version` erhalten; bei gleicher `version` und abweichendem
   Inhalt gewinnt das eingehende Element. Beim nächsten Save schreibt
   Excalidraw ihn; Relay führt den Dateitext mit dem Remote-Head zusammen. Das
   kann zu einem Text-Konflikt führen. 🟡

**Wichtig:** Der Remote-Pfad ist ein **elementweiser Abgleich nach
`version`**, kein CRDT pro Feld. Auswahl, AppState und Undo-Historie werden
nicht zusammengeführt; gleichzeitige Änderungen am selben Element können eine
Seite verlieren.

## 4. Warum die alte Registrierung das kaputt gemacht hat

0.1.0 registrierte `"excalidraw"` bei Relay. Damit wurde die Datei
`active.tracking`, und dann gilt:

- `DISK_CHANGED` → `storeDiskMetadataOnly`: Der lokale Save kommt nicht in den
  CRDT. ✅ (Relay 0.8.12, `machine-definition.ts`, `'active.tracking'`)
- Relay ruft `view.setViewData(remoteText, false)` auf; Excalidraw kehrt bei
  bereits geladener Datei sofort zurück. ✅ (Excalidraw 2.29.4,
  `src/view/ExcalidrawView.ts` Zeile 3108)
- Relays `requestSave`-Patch feuert nicht, weil Excalidraw ihn nicht aufruft.
  ✅ (siehe §2)

Damit war in beide Richtungen kein Datenaustausch möglich. Die Dekompression
konnte das nicht beheben; sie ändert nur das Dateiformat.

## 5. Ablauf: komprimierte Zeichnung öffnen

1. `refresh()` liest den Dateitext jeder einbezogenen Zeichnung, fokussierte
   zuerst (standardmäßig alle offenen; die Einstellung kann begrenzen),
   und erkennt `compressed-json`. ✅
2. `drawingDirtyState()` prüft `ExcalidrawView.isDirty()` für alle offenen
   Views eines Pfads. `unknown` (kein oder werfendes `isDirty`) schreibt nichts
   und wird im Diagnosefenster und einmal pro Pfad als Hinweis genannt. Bei
   genau einer dirty Ansicht, einer `compressed-json`-Datei und ausgeschalteter
   Excalidraw-Kompression ruft das Plugin `ExcalidrawView.save(true, true)`
   auf; Excalidraw schreibt seine Szene dann selbst als `json`. Vor dem Aufruf
   werden die live geöffneten Views erneut gelistet; ein währenddessen
   geöffnetes zweites Pane blockiert den Save. Mehrere dirty Ansichten werden
   nicht gespeichert, weil eine den Stand der anderen überschreiben würde. ✅
   (`src/view/ExcalidrawView.ts`: `isDirty`, `public async save`,
   `loadDrawing` markiert die Ansicht bei einem Kompressions-Mismatch dirty.)
3. `SceneDecompress` entfernt `\r`/`\n` aus dem LZString-Payload,
   dekomprimiert ihn und validiert `elements`. ✅
4. Der `vault.process`-Callback schreibt nur, wenn der Dateitext noch exakt der
   gelesene ist; sonst gewinnt die zwischenzeitliche Änderung. ✅
5. `FileManager.modifyEventHandler` übernimmt den neuen `json`-Block
   elementweise; bei einem offenen Hintergrund-Pane ebenfalls, sofern es
   initialisiert und nicht in Migration/Schließen ist. Ein vollständiger
   Reload ist der Ausnahmefall für eine lange inaktive Ansicht. ✅ (Quelle) /
   🟡 (Laufzeit)
6. Für die Sitzung ist `ExcalidrawPlugin.settings.compress` im Speicher
   `false`; beim Ausschalten/Entladen wird es nicht wieder eingeschaltet,
   damit der nächste Save nicht erneut komprimiert. ✅
7. Relay verarbeitet den Schreibvorgang als `DISK_CHANGED` im Idle-Zustand
   (siehe §2) und übernimmt den dekomprimierten Text. ✅ Quelle / 🟡 Laufzeit.
   Die frühere Annahme, der Text folge erst beim nächsten Save, hing an der
   aktiven Registrierung und gilt nicht mehr.

## 6. Echo-Unterdrückung und Neuladen

- Relay schreibt Remote-Text auf die Platte; Excalidraw lädt die Datei über
  seinen Modify-Pfad neu. Es gibt keinen `setViewData`-Aufruf, der die offene
  Szene direkt ersetzt.
- Das Plugin patcht weder `setViewData` noch `requestSave`; es gibt also keinen
  zweiten Echo-Unterdrücker, der mit Relay kollidieren könnte.
- Relay erkennt seine eigenen Schreibvorgänge (`isEngineWrite`) und schickt sie
  nicht als externes `DISK_CHANGED` zurück. ✅ (Relay 0.8.12,
  `src/Document.ts`, `sendExternalDiskChange`)
- Excalidraw unterdrückt das Neuladen seiner **eigenen** Saves über
  `ownWriteReloadGuard`; ein externer Schreibvorgang bleibt davon getrennt. ✅
  (Excalidraw 2.29.4, `src/view/managers/OwnWriteReloadGuard.ts`)

## 7. Latenz

Die Aufgabenstellung nennt < 100 ms als Ziel. Dazu ist eine ehrliche Einordnung
nötig:

| Strecke | Wer bestimmt sie | In dieser Untersuchung gemessen? |
|---|---|---|
| Lokale Reaktion beim Zeichnen | Excalidraw | nein – nicht Teil dieses Plugins |
| Erfassung des Saves | Excalidraws Autosave-Intervall | nein ❓ |
| Netzwerk | Relay-Server | nein ❓ |
| Anwendung beim Peer | Relays Platten-Write + Excalidraws externer Sync | nein ❓ |

**Es wurden keine Latenzmessungen durchgeführt.** Ein Vergleich mit der
100-ms-Zielmarke ist damit nicht möglich und wird hier nicht behauptet. Der
Weg über die Platte und Excalidraws externen Sync ist strukturell langsamer
als ein Live-Text-View; das ist keine Messung, sondern folgt aus dem Ablauf.

## 8. Offline und Wiederanlauf

- Offline-Änderungen werden von Relays lokaler Persistenz getragen
  (IndexedDB + local-first-Design). ✅ (Dokumentation)
- Yjs-Updates sind kommutativ und idempotent; doppelte Zustellung ist
  unschädlich. ✅ (Dokumentation)
- Nach einem Neustart lädt Relay den lokalen Zustand und konvergiert mit dem
  Server. ✅ (Dokumentation, Background-Sync seit 0.8.12)
- Dieses Plugin hält **keinen** eigenen Offline-Zustand, keine Warteschlange und
  keine eigene Persistenz. Es kann daher weder Updates verlieren noch doppelt
  einspielen.

## 9. Bekannte Einschränkungen des Flusses

| Einschränkung | Ursache | Auswirkung |
|---|---|---|
| Kein Live-Zeichnen | Excalidraw speichert auf die Platte; Relay liest erst dort | Änderungen erscheinen nach Save + Sync-Zyklus ⛔ / 🟡 |
| Remote-Update wird elementweise nach `version` angewendet | Excalidraws externer Sync pflegt die offene Szene nach | Auswahl/AppState können springen; Undo-Historie wird nicht erweitert; gleiche `version` mit anderem Inhalt wird überschrieben 🟡 |
| Zusammenführung auf Textebene | `Y.Text("contents")` | gleichzeitige Änderungen am selben Element können eine Seite verlieren 🟡 |
| Komprimierte Dateien sind nicht mergebar | LZ-Blob ist unteilbar | Auto-Decompress wandelt standardmäßig jede offene um (Einstellung kann auf die fokussierte begrenzen); bleibt sie komprimiert, Status „compressed“ und Warnung ⛔ |
| Excalidraw komprimiert nach dem Save wieder | `settings.compress` (Standard `true`) | Plugin setzt es im Speicher auf `false`, solange Auto-decompress an ist, prüft es bei jedem Refresh erneut und lässt es beim Ausschalten/Entladen aus; es ruft Excalidraws Settings-Save nicht auf ✅ Quelle / 🟡 Laufzeit |
| Kein Presence/Cursor | Awareness nicht öffentlich | keine Live-Cursor in der Zeichnung ⛔ |
| Keine Kenntnis über „geteilter Ordner“ | nicht öffentlich | Auto-decompress gilt standardmäßig für jede offene komprimierte Zeichnung, auch außerhalb geteilter Ordner (Einstellung kann auf die fokussierte begrenzen) ⛔ |
| Dirty View und Remote-Änderung am selben Element | Excalidraw vergleicht `version`; Relay vergleicht Text | eine Seite kann verlieren; nächster Save kann einen Text-Konflikt erzeugen 🟡 |
| Undo/Redo | Undo bleibt lokal (Release-Notes 0.8.12: „Undo history is local to each editor“) | Ctrl-Z macht fremde Änderungen nicht rückgängig ✅ |
