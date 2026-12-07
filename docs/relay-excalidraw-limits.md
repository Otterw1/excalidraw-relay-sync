# Warum Relay eine offene Excalidraw-Zeichnung nicht live führen kann

Stand: **5. Dezember 2026**. Geprüfte Stände: Relay **0.8.12**
(Tag `22c2aa8`) und Excalidraw **2.29.4** (Tag `198b85d`). Zusätzlich wurde
Relays `main` (Commit `4ac4c16`, Tag 0.8.13) gegengelesen; die drei Blocker
unten sind dort unverändert.

Diese Seite beantwortet die Frage, an der Version 0.1.0 gescheitert ist:
Warum reicht es nicht, Relay den View-Typ `excalidraw` über
`api.v0.registerTextView` zu melden und die Zeichnung zu dekomprimieren?

Die kurze Antwort: **Relay kann einen offenen Excalidraw-View weder lesen noch
schreiben.** Drei voneinander unabhängige Stellen verhindern es; jede einzelne
davon macht die Registrierung wirkungslos. Die Registrierung ist nicht nur
nutzlos, sie schaltet Relays normales Datei-Sync für die geöffnete Zeichnung
sogar ab.

## 1. Drei Blocker, drei Belege

### 1.1 Lokale Saves erreichen Relays Diff-Hook nicht

Relay patcht beim Anhängen eines Text-Views die **Instanz**-Methoden
`setViewData` und `requestSave`:

- `TextViewPlugin.install()` ruft
  `getPatcher().patch(this.view.view, { setViewData(...), requestSave(...) })`.
  ✅ (`No-Instructions/Relay` 0.8.12, `src/TextViewPlugin.ts`, `install()`;
  Zeilen 288 und 337 der Tag-Fassung)
- Der `requestSave`-Wrapper berechnet den Diff aus
  `view.getViewData()` und schickt ihn als `CM6_CHANGE` an die HSM. Das ist
  der **einzige** Weg, auf dem eine lokale Textänderung in Relays
  `Y.Text("contents")` gelangt. ✅ (ebd., Zeilen 337–357)

Excalidraw ruft diese Methode bei einem normalen Save nicht auf:

- `ExcalidrawView` erzeugt seinen `ViewSaveCoordinator` mit der Abhängigkeit
  `requestSave: (...) => this.save(...)`.
  ✅ (Excalidraw 2.29.4, `src/view/ExcalidrawView.ts`, Konstruktor, Zeile 639)
- Der Autosave-Timer ruft `this.dependencies.requestSave()` auf — also
  `ExcalidrawView.save()`, **nicht** `TextFileView.requestSave()`.
  ✅ (Excalidraw 2.29.4, `src/view/managers/ViewSaveCoordinator.ts`,
  `setupAutosaveTimer`, Zeile 533)
- `ExcalidrawView.save()` führt über den Coordinator zu
  `executeSaveRequest()` und dort zu `super.save()` (dem nativen
  `TextFileView.save()`), das `getViewData()` liest und die Datei schreibt.
  Es ruft nie `this.requestSave()` auf.
  ✅ (Excalidraw 2.29.4, `src/view/ExcalidrawView.ts`, Zeilen 1051 und 1322)

**Folge:** Wenn du zeichnest und Excalidraw speichert, sieht Relays
`requestSave`-Wrapper das nie. Der lokale Stand kommt nicht in den CRDT.

### 1.2 Remote-Text erreicht die offene Szene nicht

Relay wendet empfangenen Text über `view.setViewData(data, false)` an
(`TextViewPlugin.applyDataToView`). ✅ (Relay 0.8.12,
`src/TextViewPlugin.ts`, Zeile 158)

`ExcalidrawView.setViewData` prüft als Erstes, ob dieselbe Datei bereits
geladen ist:

```ts
if (this.textFileViewLoadedFile === targetFile) {
  return;
}
```

✅ (Excalidraw 2.29.4, `src/view/ExcalidrawView.ts`, Zeile 3108;
`textFileViewLoadedFile` wird am Ende eines erfolgreichen Ladevorgangs gesetzt,
Zeile 3505.)

**Folge:** Für eine bereits geöffnete Zeichnung ist `setViewData` ein No-op.
Der Remote-Text wird nicht in die Szene geladen; die Zeichnung bleibt stehen.
Nur ein neuer Ladevorgang (Datei schließen/öffnen oder `reload()`) liest den
Text.

### 1.3 Relays HSM ignoriert Plattenänderungen, solange der Text-View aktiv ist

Relays Merge-Zustandsautomat behandelt `DISK_CHANGED` im Zustand
`active.tracking` nur mit `storeDiskMetadataOnly`:

```ts
DISK_CHANGED: { target: 'active.tracking', actions: ['storeDiskMetadataOnly'] },
```

✅ (Relay 0.8.12, `src/merge-hsm/machine-definition.ts`, Zustand
`'active.tracking'`, Zeile 766)

`active.tracking` ist genau der Zustand, in den ein registrierter Text-View
die Datei bringt. Die Plattenänderung wird nur als Metadaten vermerkt; sie
wird **nicht** in den lokalen CRDT übernommen. In den Idle-Zuständen (kein
View angehängt) führt `DISK_CHANGED` dagegen zu `idle.loading` bzw.
`idle.loadingDiskContents` und wird verarbeitet. ✅ (ebd., Zustände
`'idle.loading'`, `'idle.loadingDiskContents'`, `'idle.synced'`)

**Folge:** Gerade weil die Zeichnung registriert ist, ignoriert Relay die
Saves, die Excalidraw auf die Platte schreibt. Ohne Registrierung bleibt das
Dokument idle und Relays normaler Datei-Sync übernimmt die Änderung.

### 1.4 Unabhängige Bestätigung von Relay selbst

Relays eigene Roadmap führt „Excalidraw collaboration — Real-time
multiplayer support for the community Excalidraw plugin“ unter
**„Considering — Haven't committed to it (yet)“**, nicht unter den
unterstützten Funktionen. ✅
(<https://relay.md/roadmap>, abgerufen am 5. Dezember 2026)

## 2. Was Version 0.1.0 daraus gemacht hat

0.1.0 registrierte den View-Typ, dekomprimierte Zeichnungen und zeigte
„Relay · …“ an. Der Status beruhte auf der Registrierung, nicht auf einem
erfolgreichen Datenaustausch. Im Betrieb musste deshalb Folgendes passieren:

1. Zeichnen → Excalidraw speichert auf die Platte → Relays `requestSave`-Hook
   läuft nicht → kein `CM6_CHANGE` → kein Remote-Update. (Blocker 1.1)
2. Ein Peer, der doch einen Remote-Text erhält, ruft `setViewData` auf → die
   offene Szene ignoriert ihn. (Blocker 1.2)
3. Selbst ein externer Schreibvorgang auf die Platte (z. B. die
   Dekompression) wird im aktiven Zustand nur als Metadaten vermerkt.
   (Blocker 1.3)

Dekompression allein konnte das nicht beheben: Sie ändert das Dateiformat,
nicht den fehlenden Datenpfad.

## 3. Was das Plugin jetzt tut

### 3.1 Keine Registrierung, Entfernung der Altlast anfragen

Das Plugin ruft **kein** `registerTextView` mehr auf. Stattdessen ruft es beim
Start und bei jedem neuen Relay-API-Objekt idempotent
`unregisterTextView("excalidraw-relay-sync", "excalidraw")` auf. Damit wird
die Entfernung der Zeile angefragt, die 0.1.0 in Relays Einstellungen
persistiert hat; Relay bestätigt das Ergebnis nicht. ✅
(`src/relay/RelayTextViewCleanup.ts`)

Die Zeile ist pro Plugin-ID gespeichert
(`TextViewRegistry.persist`, Schlüssel `plugins.<pluginId>.views`); das
Entfernen betrifft daher nur diese Plugin-ID. ✅ (Relay 0.8.12,
`src/TextViewRegistry.ts`)

### 3.2 Relays normaler Datei-Sync übernimmt

Ohne Registrierung ist das Relay-Dokument für die Zeichnung **idle**. Dann
gilt:

- Excalidraw schreibt die Datei → `vault.on("modify")` →
  `Document.handleDiskChange()` → `DISK_CHANGED` → Idle-Zustand verarbeitet
  die Änderung und schickt sie in den CRDT. ✅ (Relay 0.8.12,
  `src/main.ts`, `Document.handleDiskChange`, `machine-definition.ts`)
- Ein Remote-Update schreibt Relay auf die Platte, solange kein Text-View die
  Datei sperrt (`userLock` ist ohne Registrierung `false`). ✅ (Relay 0.8.12,
  `src/Document.ts`, `writeDiskContents`, `excludeWhileActive`)
- Excalidraws `FileManager.modifyEventHandler` wählt für eine `.md`-Zeichnung
  `incremental-sync` und `applyIncomingSynchronization` übernimmt eingehende
  Elemente nach `version` in die offene Szene. ✅ (Excalidraw 2.29.4,
  `src/core/managers/fileModifyRouting.ts`, `src/view/ExcalidrawView.ts`) / 🟡
  (Laufzeit nicht geprüft)

Das ist **Datei-Text-Sync, kein Live-Canvas**: Die Änderung erscheint nach
einem Excalidraw-Save und Relays Sync-Zyklus; die Gegenseite übernimmt die
neuen Elemente. Es gibt keine feldgenaue CRDT-Zusammenführung, keine Cursor
und keine Garantie, dass zwei gleichzeitige Änderungen an derselben Textstelle
beide erhalten bleiben.

### 3.3 Warum weiterhin dekomprimiert wird

`compressed-json` ist ein einzelner LZString-Base64-Blob. Relays Merge
arbeitet auf dem Dateitext; zwei verschiedene Blobs lassen sich nicht
sinnvoll zusammenführen. Ein `json`-Block besteht dagegen aus
zeilenweisen Elementobjekten, die ein Text-Merge eher erhalten kann. Deshalb
wandelt das Plugin offene komprimierte Zeichnungen weiterhin in `json` um und
hält Excalidraws Kompressionsschalter im Speicher aus, solange
Auto-decompress an ist. ✅ (`src/excalidraw/SceneDecompress.ts`,
`CompressionPolicy.ts`) / 🟡 (Text-Merge-Semantik, siehe §4)

## 4. Grenzen, die auch der neue Weg hat

| Grenze | Ursache | Status |
|---|---|---|
| Kein Live-Zeichnen auf beiden Geräten | Relay kann den offenen View nicht treiben; Änderungen laufen über Save → Platte → Sync → Elementübernahme | ⛔ / 🟡 Laufzeit |
| Keine elementgenaue CRDT-Semantik | Relays Einheit ist `Y.Text("contents")`, der ganze Dateitext | ⛔ |
| Gleichzeitige Änderungen an derselben Textstelle können verloren gehen | Text-Merge statt Element-Merge | 🟡 |
| Kein Presence/Cursor | `ApiV0` hat keinen Presence-Kanal | ⛔ |
| Kein Wissen, ob eine Datei in einem geteilten Ordner liegt | nicht öffentlich | ⛔ |
| Remote-Update wird elementweise nach `version` angewendet | Excalidraws externer Sync pflegt die offene Szene nach; kein Feld-CRDT | 🟡 Laufzeit |
| Text-Merge von JSON kann ungültiges JSON erzeugen | zwei Einfügungen in derselben Region | 🟡 nicht gemessen |

Die Zeilen zu gleichzeitigen Textänderungen und zum Elementabgleich sind der
Grund, warum diese Lösung als **Datei-Sync** und nicht als „Multiplayer“
beschrieben wird.

## 5. Upgrade von 0.1.0

1. Relay muss beim ersten Start der neuen Version laufen, damit die
   Altregistrierung angefragt werden kann. Ist Relay nicht da, bleibt die
   Zeile in Relays Einstellungen; das Plugin versucht es beim nächsten
   **Aktivieren** erneut (ein deaktiviertes Plugin startet nicht).
2. Nach dem Update Obsidian einmal neu laden (oder das Plugin aus- und
   einschalten), damit Relay die alten Live-Views freigibt. Die Diagnose sagt
   `requested`, nicht `removed`: Relays API bestätigt weder die Zeile noch das
   Detach. Der Erfolg zeigt sich am Datei-Sync.
3. **Show Relay sync diagnostics** öffnen. Erwartet:
   - `Sync mode: file text after each save (no live view registration)`
   - `Legacy view registration: requested (Relay does not confirm whether a row existed or the view detached)`
   - `Live drawing collaboration: not supported by Relay's public API`
4. Zeichnung öffnen, speichern, auf dem zweiten Gerät kurz warten. Erwartet:
   Die Datei ändert sich auf der Platte, Excalidraw übernimmt die neuen
   Elemente.

Wenn `Legacy view registration` `not requested (Relay API unavailable)` zeigt,
ist Relays `api` noch nicht veröffentlicht; dann ist auch unklar, ob die alte
Zeile noch existiert. In diesem Fall Relay neu laden und die Diagnose erneut
öffnen.

## 6. Was Relay bräuchte, damit echtes Live-Zeichnen möglich wäre

Die öffentliche API müsste mindestens eines von beidem bieten:

1. **Einen strukturierten Dokumenttyp** (Elemente als Shared Map keyed by ID,
   wie Relays Canvas-Pipeline), den ein Plugin lesen und schreiben kann, oder
2. **einen View-Adapter-Vertrag**, mit dem ein Plugin sagen kann, wie sein
   View lokale Änderungen liefert und Remote-Änderungen anwendet — inklusive
   eines Save-Hooks, der nicht an `TextFileView.requestSave` gebunden ist.

Beides fehlt in `relay-plugin-api.d.ts`. Ein Vorschlag steht in
[`relay-api-requirements.md`](relay-api-requirements.md); er ist ausdrücklich
ein Vorschlag, keine vorhandene API.
