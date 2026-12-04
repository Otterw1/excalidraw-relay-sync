# Kompatibilität

## 1. Voraussetzungen

| Komponente | Anforderung | Warum |
|---|---|---|
| Relay | ≥ 0.8.12 mit `api.v0.registerTextView` | erst 0.8.12 führt die Plugin-API ein ✅ |
| Excalidraw | Version, in der `ExcalidrawView extends TextFileView`, View-Typ `"excalidraw"` gilt und `isDirty()` sowie `save()` öffentlich sind | sonst greift `registerTextView` nicht; ohne `isDirty` schreibt der Dirty-Guard nichts, ohne `save()`/`saveWithOutcome()` bleibt eine dirty komprimierte Ansicht unverändert ✅ |
| Obsidian | ≥ 1.5.0 (`minAppVersion`); **effektiv ≥ 1.8.7** für den geprüften Stack | `TextFileView`, `registerView`; Excalidraw 2.29.4 verlangt 1.8.7, Relay 0.8.12 verlangt 1.6.6 ✅ (deren Manifeste) |

Es gibt **keine** Versionsnummer in Relays API, gegen die geprüft werden
könnte. Die Prüfung ist deshalb strukturell (`RelayCompatibility`):
`api.v0` vorhanden, `registerTextView` eine Funktion.

## 2. Szenarien

| # | Situation | Verhalten | Status |
|---|---|---|---|
| 1 | Relay installiert und aktiviert | View-Typ wird registriert, Status „Relay · <Name>“ | ✅ |
| 2 | Relay installiert, noch nicht geladen | Keine Registrierung; `system3-relay:api-ready` löst sie aus. Zeichnungen funktionieren normal | ✅ |
| 3 | Relay nicht installiert | Kein Aufruf, Status „no Relay“, keine Kompressionswarnung; Excalidraw unverändert | ✅ |
| 4 | Relay während der Laufzeit deaktiviert | Aufrufe werfen `API_UNLOADED_ERROR`; werden abgefangen, Status wechselt auf „no Relay“/„not ready“ | ✅ |
| 5 | Relay aktualisiert (Neuladen) | Neues API-Objekt → Registrierung wird erneut gesetzt (idempotent) | ✅ |
| 6 | Excalidraw aktualisiert | Benutzt werden `getViewType`, `file`, `isDirty` und für eine dirty komprimierte Ansicht `save(true, true)` (Fallback `saveWithOutcome`); der Dateitext wird aus dem Vault gelesen. Fehlt `isDirty`, wird nichts geschrieben und das Diagnosefenster nennt den Grund; fehlen beide Save-Methoden, bleibt die dirty Ansicht unverändert. Ändert sich die Basisklasse, wird die Registrierung wirkungslos, Zeichnungen bleiben nutzbar | 🟡 |
| 7 | Zeichnung auf mehreren Geräten offen | Relay führt den Dateitext zusammen | ✅ Mechanik / 🟡 Semantik |
| 8 | Zeichnung außerhalb Excalidraw verändert | Relay 0.8.12 nimmt Plattenänderungen auf; `FileManager.modifyEventHandler` lädt alle initialisierten Views neu (schließende/migrierende und uninitialisierte ausgenommen; saubere Markdown-Views über `incremental-sync`) ✅ (Quelle) / 🟡 (Laufzeit) |
| 9 | Zeichnung umbenannt | Plugin hält keinen Pfadzustand; Warn-, Dekompressions- und Retry-Listen pro Pfad (unkritisch) | ✅ |
| 10 | Zeichnung verschoben | wie 9 | ✅ |
| 11 | Zeichnung gelöscht | Plugin hält keine Referenzen | ✅ |
| 12 | Zeichnung in zwei Fenstern | Beide Views hängen am selben Dokument; der Dirty-Guard prüft alle offenen Views einer Datei, ein dirty Hintergrund-Pane verhindert das Schreiben. Sind beide dirty, wird auch der Save-durch-Excalidraw-Pfad nicht benutzt, weil eine Szene die andere überschreiben würde. Excalidraw hat zusätzlich ein `sameFileEditGate` | ✅ (eigener Guard) / 🟡 (Excalidraw-Verhalten) |
| 13 | Komprimierte Zeichnung wird mit aktivem Live Sync geöffnet | Auto-Decompress schreibt jede offene Zeichnung als `json` (fokussierte zuerst; bis zu zwei automatische Retries); eine einzelne dirty Ansicht speichert Excalidraw selbst als `json` (`save(true, true)`), mehrere dirty Ansichten bleiben unverändert. Ein Hintergrund-Pane lädt danach in Excalidraw neu (direkte Umwandlung; der dirty Save unterdrückt das eigene Neuladen). Excalidraws `compress` ist im Speicher aus, solange Auto-Decompress und Live Sync an sind, und bleibt nach dem Ausschalten für die Sitzung aus (einschalten in Excalidraws Einstellungen) | 🟡 Laufzeit nicht geprüft |

## 3. Degradationsverhalten

Das Plugin ist so gebaut, dass **jeder** Fehlerpfad zu „Excalidraw funktioniert
normal“ führt:

- Kein API-Zugriff wirft nach außen; `RelayConnector` fängt und liefert `null`.
- `registerTextView`-Fehler werden als Zustand gemeldet, nicht geworfen
  (`RegistrationState.error`).
- Es gibt keinen Polling-Timer und keinen Dateisystem-Watcher; Auto-Decompress
  arbeitet nur auf Workspace- und Modify-Ereignisse hin, auch für offene
  Zeichnungen ohne Fokus. Der 120-ms-Debounce in `scheduleRefresh` fragt
  nichts ab. ✅ (`src/main.ts`)
- Es gibt zwei Dateischreiboperationen: die Dekompression (einmal pro Lauf,
  begrenzte Retries), deren `vault.process`-Callback nur bei sauberer Ansicht
  und unverändertem Dateitext schreibt, und den von Excalidraw selbst
  ausgelösten `save(true, true)` einer einzelnen dirty komprimierten Ansicht.
  Letzterer schreibt die Szene der Ansicht, nicht den gelesenen Dateitext, und
  wird vor und nach dem Aufruf frisch geprüft; unmittelbar davor werden die
  live geöffneten Views erneut gelistet, damit ein neues Pane den Save
  blockiert.
- `onunload` meldet die Registrierung ab, schaltet Excalidraws Kompression
  nicht wieder ein (ein späterer Save soll die Datei nicht erneut komprimieren)
  und entfernt die Statusanzeige.
- Ohne Relay liest oder schreibt der automatische Ablauf keine Zeichnungsdatei und registriert nichts; ein manueller Diagnose-/Report-Befehl liest sie auf Anforderung.

## 4. Nicht unterstützte Kombinationen

| Kombination | Grund |
|---|---|
| Relay < 0.8.12 | keine Plugin-API, also auch keine Warnung (nichts wird geteilt) ⛔ |
| Excalidraw-View, der kein `TextFileView` ist | `iterateTextFileViews` überspringt ihn ⛔ |
| `compressed-json`-Zeichnungen | Auto-Decompress wandelt sie um; bleibt die Datei komprimiert (Setting aus, mehrere dirty Ansichten, fehlendes `isDirty`/`save`, Fehler, Kompression vom Nutzer wieder an), ist der Blob nicht teilbar. Ein Aus-/Einschalten von Auto-Decompress wiederholt den Versuch ⛔ |
| Presence/Selektion/Cursor | `ApiV0` hat keine Presence-Methode (`src/PublicAPI.ts`) ⛔ |

## 5. Getestete Umgebungen

| Umgebung | Geprüft |
|---|---|
| Node/Bun-Unit-Tests der eigenen Module | ja, alle Unit-Tests ✅ |
| TypeScript-Compiler (strict) | ja ✅ |
| Bundle-Build (`main.js`) | ja ✅ |
| Obsidian mit installiertem Relay + Excalidraw | **nein** – installiert, aber nicht neu geladen oder gesteuert |
| Auto-Decompress in Obsidian an einer echten Datei | **nein** |
| Zwei Geräte / zwei Nutzer | **nein** |
| Relay-Server | **nein** |

Die Zeilen „nein“ sind nicht erledigt, sondern ausdrücklich offen.

Das Diagnosefenster selbst (Modal, Kopierknopf) ist nicht in Obsidian geöffnet
worden; getestet sind die Zeilen, die es anzeigt (`tests/Diagnostics.test.ts`).
