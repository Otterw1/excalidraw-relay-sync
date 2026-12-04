# Synchronisationsfluss

## 1. Beteiligte und Verantwortlichkeiten

```text
┌──────────────────────────────┐
│ Excalidraw Plugin            │  besitzt die Szene und den Schreibpfad
│ ExcalidrawView               │  (TextFileView, View-Typ "excalidraw")
└──────────────┬───────────────┘
               │ Dateitext (getViewData / setViewData)
┌──────────────▼───────────────┐
│ Excalidraw Relay Sync        │  registriert nur den View-Typ,
│ RelayTextViewRegistration    │  prüft Format, zeigt Status
└──────────────┬───────────────┘
               │ api.v0.registerTextView("excalidraw-relay-sync", "excalidraw")
┌──────────────▼───────────────┐
│ Relay TextFileViewPlugin     │  patcht setViewData/requestSave,
│ Y.Text "contents"            │  führt den Dateitext zusammen
└──────────────┬───────────────┘
               │ Yjs-Updates
┌──────────────▼───────────────┐
│ Relay-Server / IndexedDB     │  Transport, Persistenz, Offline
└──────────────────────────────┘
```

Dieses Plugin besitzt **keinen** Teil des Transports und **keinen** Teil der
Zusammenführung. Es öffnet Relay die Tür und prüft, ob die Tür sicher ist.
Die Formatprüfung liest dafür den Dateitext über `vault.cachedRead` – nicht über
`ExcalidrawView.getViewData()`, das bei einer ungespeicherten Zeichnung leer ist.

Für jede offene komprimierte Zeichnung kommt ein Schritt hinzu (fokussierte
zuerst; einmal pro Lauf, nach externem Recompress begrenzte Retries):
`SceneDecompress` ersetzt den `json`-Fence im Text, `AutoDecompress` schreibt
ihn über `vault.process`; danach lädt Excalidraw die Datei über seinen
Modify-Pfad neu. Ist genau eine Ansicht dirty, ruft das Plugin stattdessen
`ExcalidrawView.save(true, true)` auf, damit Excalidraw seine eigene Szene als
`json` schreibt. Das ist keine laufende Synchronisation.

## 2. Ablauf: lokal zeichnen

1. Nutzer A zeichnet ein Rechteck. Excalidraw aktualisiert seine Szene im
   Speicher. ✅
2. Excalidraw ruft seinen Speicherpfad auf; `requestSave()` ist von Relay
   gepatcht. ✅ (`TextFileViewPlugin.install`)
3. Relay vergleicht `document.localText` (der gemeinsame Text) mit
   `view.getViewData()` und bildet daraus Textänderungen
   (`hsm.computeDiffChanges`), die als `CM6_CHANGE` in die HSM gehen. ✅
4. Die HSM überträgt die Änderung in `Y.Text("contents")`. ✅
5. Relay sendet das Yjs-Update an den Server. ✅
6. Lokal schreibt Excalidraw wie gewohnt die `.excalidraw.md`. ✅

## 2.1 Ablauf: komprimierte Zeichnung öffnen

1. `refresh()` liest den Dateitext jeder offenen Zeichnung, fokussierte zuerst,
   und erkennt `compressed-json`. ✅
2. `drawingDirtyState()` prüft `ExcalidrawView.isDirty()` für alle offenen Views
   eines Pfads. `unknown` (kein oder werfendes `isDirty`) schreibt nichts und
   wird im Diagnosefenster und einmal pro Pfad als Hinweis genannt, damit kein
   stiller Dead End entsteht. Bei genau einer dirty Ansicht, einer
   `compressed-json`-Datei und ausgeschalteter Excalidraw-Kompression ruft das
   Plugin `ExcalidrawView.save(true, true)` auf; Excalidraw schreibt seine Szene
   dann selbst als `json`. Vor dem Aufruf werden die live geöffneten Views
   erneut gelistet; ein währenddessen geöffnetes zweites Pane blockiert den
   Save. Mehrere dirty Ansichten werden nicht gespeichert, weil eine den Stand
   der anderen überschreiben würde. ✅
   (`src/view/ExcalidrawView.ts`: `isDirty`, `public async save`,
   `loadDrawing` markiert die Ansicht bei einem Kompressions-Mismatch dirty.)
3. `SceneDecompress` entfernt `\r`/`\n` aus dem LZString-Payload,
   dekomprimiert ihn und validiert `elements`. ✅
4. Der `vault.process`-Callback schreibt nur, wenn der Dateitext noch exakt der
   gelesene ist; sonst gewinnt die zwischenzeitliche Änderung. ✅
5. `FileManager.modifyEventHandler` lädt die Szene aus dem neuen `json`-Block;
   bei einem offenen Hintergrund-Pane ebenfalls, sofern es initialisiert und
   nicht in Migration/Schließen ist. ✅ (Quelle) / 🟡 (Laufzeit)
6. Für die Sitzung ist `ExcalidrawPlugin.settings.compress` im Speicher
   `false`; beim Ausschalten/Entladen wird es nicht wieder eingeschaltet,
   damit der nächste Save nicht erneut komprimiert. ✅

## 3. Ablauf: remote empfangen

1. B erhält ein Yjs-Update; Relay wendet es auf `Y.Text` an. ✅
2. Der `YText`-Observer in `TextFileViewPlugin` feuert. ✅
3. `applyDataToView(document.localText)` ruft `view.setViewData(text, false)`. ✅
4. `ExcalidrawView.setViewData` lädt die Zeichnung neu (asynchron, wartet auf
   `onLayoutReady`). ✅
5. Anschließend `requestNativeViewSave()` und `tracking = true`. ✅

**Wichtig:** Der Remote-Pfad ist ein **vollständiges Neuladen der Szene**, kein
inkrementelles Element-Update. Das ist die zentrale UX-Einschränkung dieser
Lösung (siehe §7).

## 4. Echo-Unterdrückung

Relay verhindert Rückkopplung doppelt: ✅

- `adoptedText` merkt sich Text, den der View selbst übernommen hat; ein
  identischer `setViewData`-Aufruf wird verworfen (`hasAdoptedText`).
- Der Observer ignoriert Events, deren `tr.origin` das eigene Dokument bzw. die
  eigene HSM ist.

Deshalb darf **kein weiteres Plugin** `setViewData`/`requestSave` patchen – die
Reihenfolge und das Flag wären sonst inkonsistent. Dieses Projekt patcht nichts.

## 5. Latenz

Die Aufgabenstellung nennt < 100 ms als Ziel. Dazu ist eine ehrliche Einordnung
nötig:

| Strecke | Wer bestimmt sie | In dieser Untersuchung gemessen? |
|---|---|---|
| Lokale Reaktion beim Zeichnen | Excalidraw | nein – nicht Teil dieses Plugins |
| Erfassung der Textänderung | Relays HSM/Diff | nein ❓ |
| Netzwerk | Relay-Server | nein ❓ |
| Anwendung beim Peer | Relays Observer + `setViewData` | nein ❓ |

**Es wurden keine Latenzmessungen durchgeführt.** Ein Vergleich mit der
100-ms-Zielmarke ist damit nicht möglich und wird hier nicht behauptet.

Bekannt ist nur: Es gibt **kein** Polling. Die Übertragung hängt an Relays
Update-Pfad, nicht an einem Timer dieses Plugins. ✅ (eigener Code)

## 6. Offline und Wiederanlauf

- Offline-Änderungen werden von Relays lokaler Persistenz getragen
  (IndexedDB + local-first-Design). ✅ (Dokumentation)
- Yjs-Updates sind kommutativ und idempotent; doppelte Zustellung ist
  unschädlich. ✅ (Dokumentation)
- Nach einem Neustart lädt Relay den lokalen Zustand und konvergiert mit dem
  Server. ✅ (Dokumentation, Background-Sync seit 0.8.12)
- Dieses Plugin hält **keinen** eigenen Offline-Zustand, keine Warteschlange und
  keine eigene Persistenz. Es kann daher weder Updates verlieren noch doppelt
  einspielen.

## 7. Bekannte Einschränkungen des Flusses

| Einschränkung | Ursache | Auswirkung |
|---|---|---|
| Remote-Update lädt die ganze Szene neu | `setViewData` ist der einzige öffentliche Weg | Auswahl/AppState können springen; Undo-Historie wird nicht erweitert 🟡 |
| Zusammenführung auf Textebene | `Y.Text("contents")` | gleichzeitige Änderungen am selben Element können eine Seite verlieren 🟡 |
| Komprimierte Dateien sind nicht mergebar | LZ-Blob ist unteilbar | Auto-Decompress wandelt jede offene um (fokussierte zuerst); eine einzelne dirty Ansicht speichert Excalidraw selbst. Bleibt sie komprimiert, Status „compressed“ und Warnung ⛔ |
| Excalidraw komprimiert nach dem Save wieder | `settings.compress` (Standard `true`) | Plugin setzt es im Speicher auf `false`, solange Auto-Decompress und Live Sync an sind, prüft es bei jedem Refresh erneut und lässt es beim Ausschalten/Entladen aus (ein späterer Save soll die Datei nicht wieder komprimieren); es ruft Excalidraws Settings-Save nicht auf, Excalidraw kann sein lebendes Objekt aber selbst speichern ✅ (Quelle) / 🟡 (Laufzeit) |
| Kein Presence/Cursor | Awareness nicht öffentlich | keine Live-Cursor in der Zeichnung; `ApiV0` hat keine Presence-Methode ⛔ |
| Keine Kenntnis über „geteilter Ordner“ | nicht öffentlich | Status kann nur „Relay bereit“ sagen; Auto-Decompress gilt für jede offene komprimierte Zeichnung, auch außerhalb geteilter Ordner ⛔ |
| Relay-Dokument übernimmt den dekomprimierten Text erst bei einem folgenden Save | `api.v0` hat keine Dokument-Ingest-Methode; `active.tracking` behandelt `DISK_CHANGED` nur als Metadaten; `requestSave` liest `view.getViewData()` vor dem nativen Save (`src/TextViewPlugin.ts`, `src/merge-hsm/machine-definition.ts`) | Datei ist sofort `json`, gemeinsamer Text folgt beim nächsten oder übernächsten Save; mit zwei Clients nicht geprüft 🟡 |
| Undo/Redo | Undo bleibt lokal (Release-Notes 0.8.12: „Undo history is local to each editor“) | Ctrl-Z macht fremde Änderungen nicht rückgängig ✅ |
