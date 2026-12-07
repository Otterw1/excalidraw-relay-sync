# Kompatibilität

## 1. Voraussetzungen

| Komponente | Anforderung | Warum |
|---|---|---|
| Relay | ≥ 0.8.12 mit `api.v0.unregisterTextView` | Erst 0.8.12 führt die Plugin-API ein ✅. Der Datei-Sync selbst ist älter; die API wird nur für den Relay-Nutzer in der Diagnose und für die Entfernungsanfrage der Altregistrierung gebraucht. |
| Excalidraw | Version, in der `ExcalidrawView extends TextFileView`, View-Typ `"excalidraw"` gilt und `isDirty()` sowie `save()` öffentlich sind | Das Plugin liest offene Views und lässt eine einzelne dirty Ansicht ihre Szene speichern. Ohne `isDirty` schreibt es nichts; ohne `save()`/`saveWithOutcome()` bleibt eine dirty komprimierte Ansicht unverändert ✅ |
| Obsidian | ≥ 1.5.0 (`minAppVersion`); **effektiv ≥ 1.8.7** für den geprüften Stack | `TextFileView`, `registerView`; Excalidraw 2.29.4 verlangt 1.8.7, Relay 0.8.12 verlangt 1.6.6 ✅ (deren Manifeste) |

Es gibt **keine** Versionsnummer in Relays API, gegen die geprüft werden
könnte. Die Prüfung ist deshalb strukturell (`RelayCompatibility`):
`api.v0` vorhanden, `unregisterTextView` eine Funktion; `getCurrentUser` ist
optional (Diagnose), `getUsers` und `registerTextView` werden nur angezeigt.

**Wichtig:** Eine Live-Kollaboration für eine offene Zeichnung ist **nicht**
Teil der Kompatibilitätsmatrix, weil sie nicht unterstützt wird. Die drei
Quellcode-Blocker stehen in
[`relay-excalidraw-limits.md`](relay-excalidraw-limits.md).

## 2. Szenarien

| # | Situation | Verhalten | Status |
|---|---|---|---|
| 1 | Relay installiert und aktiviert | Datei-Sync läuft; Status „Relay · <Name>“ oder „Relay · text“ | ✅ Quelle / 🟡 Laufzeit |
| 2 | Relay installiert, API noch nicht veröffentlicht | Datei-Sync läuft; keine Nutzeranzeige, Entfernung der Altregistrierung nicht anfragbar; Status „Relay sync: Relay not ready“ | ✅ Quelle / 🟡 Laufzeit |
| 3 | Relay nicht installiert | Kein Schreiben, keine Warnung; Excalidraw unverändert | ✅ |
| 4 | Relay während der Laufzeit deaktiviert | Aufrufe werfen `API_UNLOADED_ERROR`; werden abgefangen, Status wechselt auf „no Relay“ | ✅ |
| 5 | Relay aktualisiert (Neuladen) | Neues API-Objekt → Altregistrierungs-Cleanup wird erneut versucht (idempotent) | ✅ |
| 6 | Excalidraw aktualisiert | Benutzt werden `getViewType`, `file`, `isDirty`, `data` und für eine dirty komprimierte Ansicht `save(true, true)` (Fallback `saveWithOutcome`); der Dateitext wird aus dem Vault gelesen. Fehlt `isDirty`, wird nichts geschrieben und das Diagnosefenster nennt den Grund | 🟡 |
| 7 | Zeichnung auf mehreren Geräten offen | Relay schreibt Remote-Text auf die Platte; Excalidraw übernimmt eingehende Elemente nach `version` in die offene Szene. Kein Live-Canvas | 🟡 |
| 8 | Zeichnung außerhalb Excalidraw verändert | Relay 0.8.12 nimmt Plattenänderungen im Idle-Zustand auf; Excalidraws `modifyEventHandler` synchronisiert initialisierte Views inkrementell (schließende/migrierende und uninitialisierte ausgenommen) ✅ (Quelle) / 🟡 (Laufzeit) |
| 9 | Zeichnung umbenannt | Plugin hält keinen Pfadzustand; Warn-, Dekompressions- und Retry-Listen pro Pfad (unkritisch) | ✅ |
| 10 | Zeichnung verschoben | wie 9 | ✅ |
| 11 | Zeichnung gelöscht | Plugin hält keine Referenzen | ✅ |
| 12 | Zeichnung in zwei Fenstern | Beide Views hängen an derselben Datei; der Dirty-Guard prüft alle offenen Views einer Datei. Sind beide dirty, wird auch der Save-durch-Excalidraw-Pfad nicht benutzt | ✅ (eigener Guard) / 🟡 (Excalidraw-Verhalten) |
| 13 | Upgrade von 0.1.0 | Plugin ruft `unregisterTextView` auf; Relay gibt die Live-Views frei, das Dokument wird idle und nimmt Saves von der Platte an | ✅ Quelle / 🟡 Laufzeit |
| 14 | Komprimierte Zeichnung wird geöffnet | Auto-Decompress schreibt standardmäßig jede offene Zeichnung als `json` (fokussierte zuerst; Retries konfigurierbar, Standard 2); die Einstellung kann auf die fokussierte Zeichnung begrenzen. Eine einzelne dirty Ansicht speichert Excalidraw selbst als `json` (`save(true, true)`), mehrere dirty Ansichten bleiben unverändert. Excalidraws `compress` ist im Speicher aus, solange Auto-Decompress an ist | 🟡 Laufzeit nicht geprüft |
| 15 | Beide Geräte zeichnen gleichzeitig dasselbe Element | Text-Merge kann eine Seite verlieren; Relay kann einen Konflikt stagen | 🟡 |

## 3. Degradationsverhalten

Das Plugin ist so gebaut, dass **jeder** Fehlerpfad zu „Excalidraw funktioniert
normal“ führt:

- Kein API-Zugriff wirft nach außen; `RelayConnector` fängt und liefert `null`.
- Ein fehlgeschlagenes `unregisterTextView` wird als Zustand gemeldet, nicht
  geworfen (`RelayTextViewCleanup`); der nächste Refresh versucht es erneut.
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
- `onunload` fragt die Entfernung der Altregistrierung noch einmal an, schaltet
  Excalidraws Kompression nicht wieder ein und entfernt die Statusanzeige.
- Ohne Relay liest oder schreibt der automatische Ablauf keine Zeichnungsdatei
  und entfernt nichts; ein manueller Diagnose-/Report-Befehl liest sie auf
  Anforderung.

## 4. Nicht unterstützte Kombinationen

| Kombination | Grund |
|---|---|
| Live-Zeichnen auf zwei Geräten | Excalidraws Autosave umgeht Relays `requestSave`; `setViewData` ignoriert die geladene Datei ⛔ |
| Elementgenaue CRDT-Zusammenführung | Relays Einheit ist `Y.Text("contents")`; keine strukturierte API ⛔ |
| Presence/Selektion/Cursor | `ApiV0` hat keine Presence-Methode ⛔ |
| `compressed-json`-Zeichnungen | Auto-Decompress wandelt sie um; bleibt die Datei komprimiert (Setting aus, mehrere dirty Ansichten, fehlendes `isDirty`/`save`, Fehler, Kompression vom Nutzer wieder an), ist der Blob nicht teilbar ⛔ |
| Relay < 0.8.12 | keine Plugin-API; der Datei-Sync funktioniert, aber die Entfernung der Altregistrierung kann nicht angefragt und der Relay-Nutzer nicht gelesen werden ⛔ (API-Teil) |
| Excalidraw-View, der kein `TextFileView` ist | Das Plugin findet ihn nicht; dann greift auch der Dirty-Guard nicht ⛔ |

## 5. Getestete Umgebungen

| Umgebung | Geprüft |
|---|---|
| Node/Bun-Unit-Tests der eigenen Module | ja, alle Unit-Tests ✅ |
| TypeScript-Compiler (strict) | ja ✅ |
| Bundle-Build (`main.js`) | ja ✅ |
| Obsidian mit installiertem Relay + Excalidraw | **nein** – installiert, aber nicht neu geladen oder gesteuert |
| Auto-Decompress in Obsidian an einer echten Datei | **nein** |
| Entfernungsanfrage an Relay (Ergebnis geprüft) | **nein** |
| Zwei Geräte / zwei Nutzer | **nein** |
| Relay-Server | **nein** |

Die Zeilen „nein“ sind nicht erledigt, sondern ausdrücklich offen.

Das Diagnosefenster selbst (Modal, Kopierknopf) ist nicht in Obsidian geöffnet
worden; getestet sind die Zeilen, die es anzeigt (`tests/Diagnostics.test.ts`).
