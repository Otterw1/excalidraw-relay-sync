# Relay – Architekturanalyse

Stand der Untersuchung: Relay `main` (Commit `4ac4c16`, Tag 0.8.13) sowie
Release **0.8.12** (Tag `22c2aa8`). Quellen sind der Quellcode des
Obsidian-Plugins (MIT) und die offizielle Dokumentation.

## Kennzeichnung

| Zeichen | Bedeutung |
|---|---|
| ✅ | Verifiziert im Quellcode oder in der offiziellen Dokumentation |
| 🟡 | Wahrscheinlich – Indizien vorhanden, nicht vollständig belegt |
| ❓ | Ungeklärt – in dieser Untersuchung nicht feststellbar |
| ⛔ | Nicht unterstützt – es gibt keine öffentliche Schnittstelle dafür |

## 1. Bausteine

| Baustein | Rolle | Beleg |
|---|---|---|
| `RelayManager` | Verbindungen, Nutzer, geteilte Ordner | `src/RelayManager.ts` ✅ |
| `LiveViews` | verbindet ein offenes Obsidian-View mit einem Relay-Dokument | `src/LiveViews.ts` ✅ |
| `Document` | gekoppeltes Dateidokument, hält `localDoc` (Y.Doc) und die HSM | `src/Document.ts` ✅ |
| Merge-HSM / `MergeHSM` | Zustandsautomat für Zusammenführung, Konflikte und Staging | `src/merge-hsm/MergeHSM.ts`, `src/merge-hsm/MergeManager.ts` ✅ |
| `TextFileViewPlugin` | treibt Live-Text in ein `TextFileView` | `src/TextViewPlugin.ts` ✅ |
| Canvas-Pipeline | eigener Pfad für `.canvas`, inkl. Presence | `src/Canvas.ts`, `src/CanvasPlugin.ts`, `src/canvas-hsm/*`, `src/canvas-presence/*` ✅ |
| Hintergrund-Sync | Ordner ohne geöffnete Notiz aktuell halten | `src/background-sync/*`, Release-Notes 0.8.12 ✅ |
| Lokale Persistenz | Yjs-Zustand in IndexedDB | `src/storage/y-indexeddb.js`, `src/storage/yjs-validation.ts` ✅ |

## 2. Vier Betriebsarten, die nicht verwechselt werden dürfen

Relay hat – anders als der Name „Sync“ vermuten lässt – mehrere getrennte
Mechanismen. Für Excalidraw ist nur der Datei-Sync relevant.

| Betriebsart | Einheit der Zusammenführung | Echtzeit | Beleg |
|---|---|---|---|
| **Live-Text** (Notizen, registrierte Text-Views) | `Y.Text` mit dem Namen `contents` – d. h. der **Dateitext** | ja, für Views, die Relay treiben kann | `src/TextViewPlugin.ts`: `localDoc.getText("contents")` ✅ |
| **Live-Struktur** (Canvas, Bases) | strukturierte Shared Types (Maps keyed by ID, `Y.Text` je Karte) | ja | `docs.relay.md/how-relay-works/canvas-collaboration` ✅ |
| **Datei-/Hintergrund-Sync** (Ordner ohne aktiven Text-View) | Dateien/Ordner im Hintergrund, inkl. `DISK_CHANGED`-Ingest | nein, im Hintergrund | Release-Notes 0.8.12, `src/main.ts` (`vault.on("modify")`), `machine-definition.ts` ✅ |
| **Attachment-Storage** (Bilder, PDF, Bases) | Blobs in S3-kompatiblem Speicher | nein | `README.md` FAQ, `docs.relay.md` ✅ |

Die Dokumentation beschreibt den Unterschied ausdrücklich: bei echtem
Multiplayer wird die *Shared Data* zusammengeführt, bei „repurposed file sync“
werden ganze Dateien gegeneinander ausgetauscht
(`docs.relay.md/how-relay-works/real-time-multiplayer-vs-repurposed-file-sync`). ✅

## 3. Wie Relay eine Notiz synchronisiert (Referenzpfad)

1. `LiveViews` erzeugt für ein offenes Markdown-View ein `Document`. ✅
2. Das `Document` hält `localDoc` (Y.Doc); der Text liegt als
   `localDoc.getText("contents")`. ✅ (`src/TextViewPlugin.ts`)
3. Lokale Änderungen gehen über `hsm.send({ type: "CM6_CHANGE", changes, docText })`
   in die HSM. ✅ (`src/TextViewPlugin.ts`, `src/plugins/ViewHookPlugin.ts`)
4. Eingehende Yjs-Updates beobachtet ein `YText`-Observer und schreibt sie über
   `view.setViewData(...)` zurück. ✅ (`src/TextViewPlugin.ts`)
5. Persistiert wird lokal (IndexedDB) plus Export in die Datei. ✅

Dieser Pfad funktioniert für Markdown, weil Obsidians Markdown-Editor
`requestSave()` aufruft und `setViewData()` den Editorinhalt ersetzt.

## 4. Wie Relay Canvas synchronisiert

Laut offizieller Dokumentation: ✅

- Karten und Verbindungen liegen in **Shared Maps, keyed by ID**.
- Jede Textkarte hat zusätzlich einen **eigenen Shared Text**.
- Die Maps speichern die Eigenschaften einer Karte **als ganzes Objekt**;
  Position, Größe und Farbe sind *keine* einzelnen Shared Types.
- Relay exportiert den gemeinsamen Zustand in JSON Canvas für die lokale
  `.canvas`-Datei und hält den Kollaborationszustand in IndexedDB.

Das ist das Modell, das man für Excalidraw-Elemente bräuchte. Es ist über die
öffentliche API **nicht** zugänglich (siehe `relay-api-analysis.md`). ⛔

## 5. Registrierte Text-Views – und warum Excalidraw nicht dazugehört

Der Pfad `registerTextView` ist real und funktioniert für View-Typen, die
Relays Erwartungen erfüllen:

- `TextViewRegistry` führt die Menge der View-Typen, in die Relay Live-Text
  treibt. Startmenge: `["markdown", "kanban"]`
  (`ALLOWED_TEXT_FILE_VIEWS`, `src/TextViewRegistry.ts`). ✅
- `register()` erweitert diese Menge und **persistiert** die Registrierung unter
  `plugins.<pluginId>.views` in Relays Einstellungen. ✅
- `iterateTextFileViews()` besucht alle Leaves, deren View eine Instanz von
  `TextFileView` ist **und** deren `getViewType()` registriert ist; `"canvas"`
  wird ausgenommen. ✅
- `TextFileViewPlugin` patcht dann `setViewData` und `requestSave` der
  View-Instanz und bindet `getText("contents")`. ✅

**Excalidraw erfüllt diese Erwartungen nicht.** Drei unabhängige Blocker:

1. **Lokale Saves:** Excalidraws Autosave ruft `ExcalidrawView.save()` auf
   (über die `requestSave`-Abhängigkeit des `ViewSaveCoordinator`), nicht
   `TextFileView.requestSave()`. Nur letzteres patcht Relay. ✅
   (Excalidraw 2.29.4, `src/view/ExcalidrawView.ts` Zeile 639,
   `src/view/managers/ViewSaveCoordinator.ts` Zeile 533)
2. **Remote-Text:** `ExcalidrawView.setViewData` kehrt sofort zurück, wenn
   dieselbe Datei bereits geladen ist
   (`textFileViewLoadedFile === targetFile`). Relays `setViewData` ist für eine
   offene Zeichnung ein No-op. ✅ (Excalidraw 2.29.4,
   `src/view/ExcalidrawView.ts` Zeile 3108)
3. **Platten-Ingest:** Relays HSM behandelt `DISK_CHANGED` im Zustand
   `active.tracking` nur mit `storeDiskMetadataOnly`; ein registrierter
   Text-View hält die Datei in genau diesem Zustand. ✅
   (Relay 0.8.12, `src/merge-hsm/machine-definition.ts`, `'active.tracking'`)

Die vollständige Herleitung steht in
[`relay-excalidraw-limits.md`](relay-excalidraw-limits.md).

Wichtig: Registrierung gilt **pro View-Typ**, nicht pro Datei. Ob eine konkrete
Datei tatsächlich in einem geteilten Ordner liegt, entscheidet Relay selbst –
diese Information ist über die öffentliche API nicht abfragbar. ⛔

## 6. Persistenz, Offline, Wiederanlauf

- „Relay ist local-first“; Updates werden lokal erfasst, der Server relayt sie
  nur (`README.md`). ✅
- Updates sind laut Dokumentation kommutativ und idempotent, Offline-Arbeit ist
  entsprechend unproblematisch (Dokumentation, nicht selbst nachgemessen). ✅
- 0.8.12 hat die Sync-Engine neu geschrieben: Änderungen direkt auf der Platte
  werden aufgenommen und zusammengeführt, inklusive kontinuierlichem
  Hintergrund-Sync. ✅ (Release-Notes)
- Der genaue Ablauf von Konflikterkennung und Staging in der HSM ist umfangreich
  (`MergeHSM.ts` ≈ 296 KB) und wurde **nicht** im Detail nachvollzogen. ❓

## 7. Konsequenz für Excalidraw Relay Sync

| Frage | Antwort |
|---|---|
| Kann ein Fremd-Plugin die Live-Text-Pipeline für einen eigenen View-Typ nutzen? | Ja, wenn der View `requestSave` aufruft und `setViewData` für dieselbe Datei anwendet ✅ |
| Ist `ExcalidrawView` ein `TextFileView` mit eigenem View-Typ? | Ja, `"excalidraw"` ✅ |
| Erfüllt `ExcalidrawView` die Erwartungen? | **Nein** – Autosave umgeht `requestSave`, `setViewData` ist für dieselbe Datei ein No-op ⛔ |
| Ist damit Echtzeit-Kollaboration für Zeichnungen möglich? | **Nein** ⛔ |
| Funktioniert Relays normaler Datei-Sync für eine **nicht** registrierte Zeichnung? | Ja: Excalidraws Save löst `DISK_CHANGED` aus, das Idle-Dokument verarbeitet es; Remote-Text wird auf die Platte geschrieben und Excalidraw übernimmt die Elemente über seinen externen Sync ✅ Quelle / 🟡 Laufzeit |
| Sind elementweise CRDTs erreichbar? | Nein ⛔ |
| Ist Presence (Cursor/Selektion) für einen eigenen View-Typ erreichbar? | Nein ⛔ |
| Ist „liegt die Datei in einem geteilten Ordner?“ abfragbar? | Nein ⛔ |

Die daraus folgende Architektur ist in `synchronization-flow.md` beschrieben,
die fehlende API in `relay-api-requirements.md`.
