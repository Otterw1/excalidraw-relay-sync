# Benutzerhandbuch

Dieses Handbuch beschreibt, was Excalidraw Relay Sync im Alltag tut, was es
bewusst nicht tut und wie du erkennst, was gerade passiert. Es gilt für
Version **0.1.0**.

## 1. Das Grundmodell in einem Absatz

Relay speichert den **Dateitext** einer Zeichnung als ein einziges geteiltes
Textdokument (`Y.Text("contents")`). Das Plugin registriert den View-Typ
`excalidraw` bei Relay; danach behandelt Relay jede geöffnete
`.excalidraw.md` wie eine Notiz. Es gibt **keine** elementgenaue
Zusammenführung, keine Cursor und keine Selektionen. Eine komprimierte
Zeichnung (`compressed-json`) ist ein unteilbarer LZString-Blob und deshalb
nicht sinnvoll text-mergebar; das Plugin wandelt offene Zeichnungen deshalb
vor dem Teilen in `json` um. ✅
(`docs/relay-api-analysis.md`, `docs/synchronization-flow.md`,
`src/relay/RelayTextViewRegistration.ts`)

Was das für dich bedeutet:

| Frage | Antwort |
|---|---|
| Sehen andere meine Änderungen? | Ja, sobald Excalidraw speichert und Relay die Datei in einem geteilten Ordner führt. ✅ |
| Sehe ich andere Cursor? | Nein. Relay hat keinen Presence-Kanal. ⛔ |
| Kann ich gleichzeitig am selben Element arbeiten? | Nur eingeschränkt. Zwei Änderungen in derselben Textregion können eine Seite verlieren. 🟡 |
| Wird die ganze Szene neu geladen, wenn jemand anders speichert? | Ja. `setViewData` ist der einzige öffentliche Weg. ✅ Quelle / 🟡 Laufzeit |
| Brauche ich einen eigenen Server? | Nein. Relay bleibt der Transport. ✅ |
| Muss ich komprimierte Dateien manuell entpacken? | Nein, Auto-Decompress erledigt es für offene Zeichnungen. ✅ |

## 2. Erste Schritte

1. Plugin installieren und aktivieren; siehe [Installation](installation.md).
2. **Einstellungen → Excalidraw Relay Sync** öffnen und den Status unten auf
   der Seite prüfen. Dort stehen dieselben Zeilen wie im Diagnosefenster.
3. Eine Zeichnung öffnen. Die Statusleiste sollte jetzt `Relay · <Name>`
   zeigen, wenn Relay läuft und die Registrierung aktiv ist.
4. **Show Relay sync diagnostics** ausführen. `View registration: active`,
   `Drawing storage: json` und `Drawing mergeable through Relay: yes` sind das
   Ziel.
5. Eine zweite Person einladen: Sie braucht dasselbe Vault (bzw. denselben
   geteilten Ordner), Relay und dieses Plugin. Beide öffnen dieselbe Zeichnung
   und zeichnen.

Der erste Save nach dem Öffnen kann die Datei noch komprimiert zeigen; nach
Auto-Decompress folgt der gemeinsame Relay-Text beim nächsten oder
übernächsten Save. Das ist eine Grenze von Relays `requestSave`-Hook, kein
Fehler des Plugins. 🟡 (`docs/synchronization-flow.md` §7)

## 3. Oberfläche

### 3.1 Statusleiste

Die Statusanzeige ist ein Button: Klick oder `Enter`/`Leertaste` öffnet das
Diagnosefenster. ✅ (`src/ui/StatusBar.ts`) Sie lässt sich in den Einstellungen
ausblenden; Ribbon-Symbol und Befehl bleiben.

| Anzeige | Bedeutung | Was tun? |
|---|---|---|
| `Relay sync: no Excalidraw` | Excalidraw fehlt oder ist nicht geladen | Excalidraw installieren/aktivieren |
| `Relay sync: no Relay` | Relay fehlt oder ist nicht geladen | Relay installieren/aktivieren, Obsidian neu laden |
| `Relay sync: Relay not ready` | Relay ist da, hat `api` aber noch nicht veröffentlicht | warten oder Relay neu laden |
| `Relay sync: unsupported Relay` | `api.v0.registerTextView` fehlt | Relay ≥ 0.8.12 installieren |
| `Relay sync: error` | Registrierung abgelehnt | Tooltip/Diagnose `Last registration error` lesen |
| `Relay sync: off` | Live Sync ist aus | Einstellung **Live sync** einschalten |
| `Relay sync: ready` | bereit, aber keine Zeichnung fokussiert | Zeichnung öffnen |
| `Relay sync: compressed` | fokussierte Zeichnung ist noch komprimiert | `Auto-decompress last attempt` prüfen; §8 |
| `Relay sync: pending` | Registrierung noch nicht bestätigt | kurz warten, Diagnose prüfen |
| `Relay · <Name>` | aktiv, Relay-Nutzer bekannt | – |
| `Relay · live` | aktiv, Nutzername nicht lesbar | – |

Die exakten Texte stehen in `src/status/SyncState.ts`; die Logik ist ohne
Obsidian testbar (`tests/SyncState.test.ts`). ✅

### 3.2 Diagnosefenster

Erreichbar über:

- Klick auf die Statusanzeige,
- das Funkmast-Symbol in der Ribbon-Leiste,
- Befehl **Show Relay sync diagnostics**.

Das Fenster zeigt Plugin-Version, Relay-Installation, API-Status, vorhandene
und fehlende Methoden, Relay-Nutzer, Excalidraw-Version, Registrierung, alle
Einstellungen, Excalidraws aktuellen Kompressionswert und – bei fokussierter
Zeichnung – Pfad, Speicherformat, Elementzahl, Mergefähigkeit und den letzten
Auto-Decompress-Versuch. Ein Knopf kopiert den Text. ✅
(`src/status/Diagnostics.ts`, `src/ui/DiagnosticsModal.ts`)

`Live cursors: not available (Relay's public API has no presence channel)` ist
keine Fehlfunktion, sondern eine Eigenschaft der API. ⛔

### 3.3 Ribbon und Befehle

| Befehl | Sichtbar | Wirkung |
|---|---|---|
| `Check the focused drawing's relay compatibility` | nur mit fokussierter Zeichnung | Notice mit Pfad, Speicherformat, Elementen, Text-Elementen, eingebetteten Dateien, Mergefähigkeit und Auto-Decompress-Status |
| `Show Relay sync diagnostics` | immer | öffnet das Diagnosefenster |

Der Prüfbefehl erscheint nur, wenn er etwas tun kann (`checkCallback`);
`id` und `name` sind öffentlich in `src/main.ts` definiert. ✅

## 4. Einstellungen

| Einstellung | Standard | Wirkung |
|---|---|---|
| **Live sync** | an | registriert den View-Typ `excalidraw` bei Relay. Aus: Relay behandelt Zeichnungen wieder als gewöhnliche Dateien (Registrierung wird entfernt) |
| **Auto-decompress drawings** | an | wandelt jede offene `compressed-json`-Zeichnung in `json`; Details unten |
| **Show sync status** | an | blendet die Statusanzeige ein/aus; das Diagnosefenster bleibt erreichbar |
| **Warn about compressed drawings** | an | einmal pro Datei und Sitzung ein Hinweis, wenn die fokussierte Zeichnung komprimiert bleibt **und** Relay den View-Typ führt |
| **Debug logging** | aus | ausführliche Konsolenausgaben; keine Dateien, keine Telemetrie |

Alle Werte sind boolesch; `data.json` wird beim Laden tolerant geprüft.
✅ (`src/settings/Settings.ts`, `tests/Settings.test.ts`)

### 4.1 Auto-decompress im Detail

Ablauf für jede offene Zeichnung, fokussierte zuerst:

1. Datei lesen (`vault.cachedRead`).
2. Prüfen, ob die erste Fence nach `## Drawing` `compressed-json` ist.
3. Dirty-Status **aller** offenen Views dieser Datei prüfen (`isDirty()`).
4. **Sauber:** den Blob mit LZString dekomprimieren, die Szene validieren und
   über `vault.process` nur schreiben, wenn der Text im Callback noch exakt
   dem gelesenen entspricht.
5. **Genau eine dirty Ansicht:** Excalidraws `save(true, true)` aufrufen
   (Fallback `saveWithOutcome()`). Excalidraw schreibt seine eigene Szene als
   `json`; ungespeicherte Änderungen bleiben erhalten.
6. **Mehrere dirty Ansichten:** nichts schreiben; beim nächsten Save/Modify
   erneut prüfen.
7. **Kein `isDirty()`:** nichts schreiben; Grund im Diagnosefenster und
   einmaliger Hinweis.

Während Auto-Decompress und Live Sync aktiv sind, hält das Plugin
Excalidraws **Compress Excalidraw JSON in Markdown** im Speicher auf `false`
und prüft den Wert bei jedem Refresh. Es speichert die Einstellung nicht und
schaltet sie beim Ausschalten nicht wieder ein. ✅
(`src/excalidraw/CompressionPolicy.ts`, `AutoDecompress.ts`)

## 5. Typische Abläufe

### 5.1 Zeichnung teilen

1. Geteilten Ordner in Relay sicherstellen.
2. Zeichnung öffnen; warten, bis die Statusanzeige `Relay · <Name>` zeigt.
3. Diagnose prüfen: `Drawing storage: json`, `Drawing mergeable through Relay:
   yes`.
4. Zeichnen. Excalidraw speichert; Relay überträgt den Dateitext.

Ob eine Datei wirklich in einem geteilten Ordner liegt, kann das Plugin nicht
abfragen. Die Registrierung gilt pro View-Typ. ⛔
(`docs/relay-api-analysis.md` §5)

### 5.2 Vor dem Teilen prüfen

Befehl **Check the focused drawing's relay compatibility** ausführen. Die
Notice nennt:

```text
<Pfad>
storage: json | compressed-json | missing
elements: <Zahl> | unreadable
text elements: <Zahl>
embedded files: yes | no
mergeable through Relay: yes | no
auto-decompress: on | off
```

Bei `compressed-json` folgt der Warntext. ✅ (`src/status/DrawingReport.ts`)

### 5.3 Mehrere Panes derselben Datei

Beide Views hängen an derselben Datei. Das Plugin schreibt nur, wenn **alle**
Views sauber sind, oder speichert über Excalidraw nur dann, wenn **genau eine**
View dirty ist. Sind zwei Views dirty, wird nichts geschrieben; speichere
zuerst in beiden Panes. ✅ (`src/excalidraw/AutoDecompress.ts`)

### 5.4 Live Sync ausschalten

**Live sync** aus. Das Plugin ruft `unregisterTextView` auf; Relay behandelt
Zeichnungen wieder als normale Dateien. Auto-Decompress hört ebenfalls auf,
weil es nur bei aktiver Registrierung läuft. Die Dateien bleiben, wie sie
sind. ✅ (`src/main.ts`, `refresh`)

### 5.5 Plugin deaktivieren

Siehe [Installation §7](installation.md#7-deinstallation). Zeichnungen und
Einstellungen bleiben erhalten; die Registrierung wird nach Möglichkeit
entfernt.

## 6. Was „mergebar“ bedeutet

`Drawing mergeable through Relay: yes` heißt: Die Datei enthält einen
lesbaren `json`-Block mit gültigen Elementen. Es heißt **nicht**, dass jede
gleichzeitige Bearbeitung verlustfrei ist.

| Situation | Wahrscheinliches Ergebnis | Status |
|---|---|---|
| Zwei Personen ändern verschiedene Elemente | beide Änderungen bleiben meist erhalten | 🟡 |
| Zwei Personen ändern dasselbe Element (Position vs. Farbe) | eine Änderung kann verloren gehen | 🟡 |
| Zwei Personen zeichnen gleichzeitig frei | Reihenfolge/`index` können kollidieren | 🟡 |
| Löschen vs. Bearbeiten | kein definiertes Ergebnis | ❓ |
| Datei bleibt `compressed-json` | Text-Merge kann keinen Stand sinnvoll erhalten | ⛔ |

Die Ursache ist der Text-Transport, nicht dieses Plugin. ✅
(`docs/data-model.md` §2)

## 7. Verhalten bei Verbindungsproblemen

Das Plugin kennt Relays Verbindungszustand **nicht**; die API bietet dafür
keine Methode. Die Anzeige sagt deshalb „Relay bereit“, nicht „verbunden“.
⛔ (`docs/relay-api-analysis.md` §5)

- Offline zeichnen: Excalidraw speichert lokal; Relay hält seinen lokalen
  Zustand in IndexedDB und synchronisiert später. ✅ (Relay-Dokumentation)
- Das Plugin hat keine eigene Warteschlange und keinen eigenen
  Offline-Zustand. Es kann nichts verlieren, was Relay bereits hat. ✅
- Ist Relay während des Zeichnens weg, fängt das Plugin die Aufrufe ab; die
  Zeichnung funktioniert weiter. ✅ (`src/relay/RelayConnector.ts`)

## 8. Fehlerbilder

### 8.1 `Drawing mergeable through Relay: no`

| `Drawing storage` | Bedeutung | Nächster Schritt |
|---|---|---|
| `compressed-json` | Die Datei ist noch komprimiert | `Auto-decompress last attempt` lesen; Tabelle 8.2 |
| `json` mit `Drawing elements: unreadable` | Der `json`-Block ist ungültig oder kein Excalidraw-Scene-Objekt | Datei in einem Editor prüfen; Backups/Dateiversionen nutzen |
| `missing` | Kein `## Drawing`-Block oder keine erkennbare Fence | Prüfen, ob die Datei wirklich eine `.excalidraw.md` ist; ggf. aus Backup wiederherstellen |

Die Analyse unterscheidet `missing-frontmatter`, `missing-drawing-block`,
`invalid-json` und `not-an-excalidraw-scene`. ✅
(`src/excalidraw/SceneFormat.ts`)

### 8.2 `Auto-decompress last attempt`

Die Zeile erscheint nur, wenn ein Versuch etwas zu berichten hatte. Das
Format ist `<status>: <Grund>`, z. B. `skipped: unsaved changes`.

| Grund | Status | Bedeutung | Was tun? |
|---|---|---|---|
| `unsaved changes` (`dirty`) | skipped | Die Zeichnung hat ungespeicherte Änderungen | Speichern (`Strg`/`Cmd`+`S`), zweites dirty Pane schließen, erneut prüfen |
| `the view does not report unsaved changes` (`dirty-check-unavailable`) | skipped | Excalidraws View hat kein `isDirty()` | Excalidraw aktualisieren; das Plugin schreibt bewusst nichts |
| `Excalidraw did not write the file` (`save-skipped`) | skipped | Excalidraw hat den Save als beschäftigt/unchanged/handed off übersprungen | nichts – der nächste Save/Modify prüft erneut; kein Retry-Budget verbraucht |
| `Excalidraw could not save it` (`save-error`) | failed | `save()`/`saveWithOutcome()` warf oder meldete `failed` | Konsole prüfen; Auto-Decompress aus/ein; Datei manuell speichern |
| `the file is still compressed after Excalidraw's save` (`save-did-not-decompress`) | failed | Excalidraw meldete Erfolg, die Datei ist aber weiter komprimiert | Excalidraws Kompression in den Einstellungen prüfen; Auto-Decompress aus/ein |
| `Excalidraw compression is on` (`compression-on`) | skipped | Eine bereits konvertierte Datei wurde erneut komprimiert, während Excalidraws Kompression an ist | Kompression in Excalidraw ausschalten oder Auto-Decompress neu starten |
| `retry limit reached` (`retry-limit`) | skipped | Zwei automatische Re-Konvertierungen sind verbraucht | Auto-Decompress aus/ein oder Obsidian neu laden |
| `corrupted payload` (`corrupted`) | failed | LZString-Daten sind leer/kaputt | Backup/Dateiversion wiederherstellen; kein automatischer Retry |
| `not an Excalidraw scene` (`not-an-excalidraw-scene`) | failed | Dekomprimiert, aber keine gültige Szene | Backup prüfen; kein automatischer Retry |
| `file changed during the write` (`changed-during-write`) | skipped | Datei/Views haben sich zwischen Lesen und Schreiben geändert | nichts; der nächste Save/Modify prüft erneut |
| `file not found` (`file-missing`) | skipped | Datei wurde verschoben/gelöscht | Zeichnung neu öffnen |
| `read error` (`read-error`) | failed | Datei konnte nicht gelesen werden | Dateirechte/Sync-Konflikt prüfen; Auto-Decompress aus/ein |
| `write error` (`write-error`) | failed | Datei konnte nicht geschrieben werden | Dateirechte/Sync-Konflikt prüfen; Auto-Decompress aus/ein |
| `unexpected error` (`unexpected-error`) | failed | unerwartete Ausnahme | Entwicklerkonsole prüfen; Auto-Decompress aus/ein |

„failed“ blockiert den Pfad bis zum Reset (Auto-Decompress aus/ein oder
Neustart); „skipped“ ist transient und wird beim nächsten Save/Modify erneut
versucht. ✅ (`src/excalidraw/AutoDecompress.ts`, `src/status/ConversionReport.ts`)

### 8.3 Keine Live-Updates

1. Statusanzeige: Ist sie `Relay · …` oder `Relay sync: pending`?
2. Diagnose: `View registration: active`?
3. Liegt die Datei in einem **geteilten** Ordner? Das Plugin kann das nicht
   sehen; prüfe es in Relay.
4. Ist Relay selbst verbunden? Das Plugin kann es nicht abfragen; prüfe
   Relays eigene Anzeige.
5. Ist die Datei `compressed-json`? Dann greift der Text-Merge nicht; §8.2.
6. Sind beide Geräte auf derselben Relay-/Plugin-Version?

### 8.4 Zeichnung springt beim Remote-Update

Das ist erwartet: Relay ruft `setViewData` mit dem vollständigen Text auf;
Excalidraw lädt die Szene neu. Auswahl, AppState und Undo-Historie werden
nicht zusammengeführt. 🟡 (`docs/synchronization-flow.md` §7)

### 8.5 Kompression lässt sich nicht dauerhaft ausschalten

Das Plugin ändert nur `ExcalidrawPlugin.settings.compress` **im Speicher** und
schreibt die Einstellung nicht. Wenn du in Excalidraws Einstellungen etwas
änderst, kann Excalidraw sein lebendes Einstellungsobjekt speichern und den
temporären Wert persistieren. Dann schaltest du die Kompression in
Excalidraws Einstellungen aus oder lässt Auto-Decompress aus. 🟡
(`docs/excalidraw-api-analysis.md` §2)

## 9. Grenzen

| Grenze | Grund | Status |
|---|---|---|
| Keine Element-CRDT | Relay teilt nur den Dateitext | ⛔ |
| Keine Live-Cursor/Selektionen | keine Presence-API | ⛔ |
| Keine Kenntnis „geteilter Ordner“ | nicht öffentlich | ⛔ |
| Remote-Update lädt die ganze Szene | `setViewData` ist der einzige öffentliche Weg | ✅ Quelle / 🟡 Laufzeit |
| Gleichzeitige Änderung am selben Element kann verloren gehen | Text-Merge | 🟡 |
| Komprimierte Datei bleibt unmergebar, wenn Auto-Decompress sie nicht wandeln kann | Blob ist unteilbar | ⛔ |
| Kein Latenzversprechen | keine Messung möglich | ❓ |
| Mobile nicht getestet | keine Testumgebung | ❓ |

Details: [Kompatibilität](compatibility.md).

## 10. FAQ

**Braucht das Plugin Internet oder ein Konto?**
Nein. Es öffnet keine Verbindung und speichert keine Zugangsdaten. Relay
entscheidet über Netzwerk, Verschlüsselung und Server. ✅

**Ersetzt es Relay?**
Nein. Ohne Relay passiert nichts; Zeichnungen funktionieren normal. ✅

**Kann ich es mit mehreren Vaults nutzen?**
Ja, die Einstellungen gelten pro Vault. Es gibt keinen globalen Zustand. ✅

**Werden meine Zeichnungen verändert?**
Nur durch Auto-Decompress: Der `compressed-json`-Fence wird durch `json`
ersetzt, der Rest der Notiz bleibt unverändert. Zusätzlich kann Excalidraw
auf Bitte des Plugins seine eigene dirty Szene speichern. ✅
(`src/excalidraw/SceneDecompress.ts`)

**Warum steht `Excalidraw JSON compression: off`, obwohl ich sie nie
ausgeschaltet habe?**
Solange Auto-Decompress und Live Sync aktiv sind, hält das Plugin sie im
Speicher aus, damit der nächste Save die Datei nicht wieder komprimiert. Die
gespeicherte Excalidraw-Einstellung wird nicht geschrieben. ✅/🟡

**Warum sehe ich keine Cursor?**
Relays öffentliche API hat keinen Presence-Kanal. Ein eigener Cursor-Kanal
über den Dateitext würde den Text-Merge zerstören. ⛔

**Kann ich komprimierte Dateien behalten?**
Ja: **Auto-decompress drawings** aus. Dann bleibt die Datei komprimiert, ist
aber nicht text-mergebar; das Plugin warnt. ✅

**Was passiert mit Undo?**
Undo bleibt lokal. Ein Remote-Update erweitert die Undo-Historie nicht. ✅
(Relay-Release-Notes 0.8.12: Undo history is local to each editor.)

**Ist das Plugin auf Mobilgeräten nutzbar?**
Es ist nicht als Desktop-only markiert und benutzt keine Node-API. Getestet
ist Mobilbetrieb nicht. ❓

**Warum ist die Version im Diagnosefenster noch alt?**
Dann läuft eine ältere `main.js`. Das aktuelle Diagnosefenster gibt immer
`Auto-decompress drawings`, `Excalidraw JSON compression` und `Live cursors`
aus. Fehlen sie, ist die Datei alt. ✅ (`src/status/Diagnostics.ts`)

## 11. Datenschutz und Sicherheit

- Keine Netzwerkverbindung, keine Telemetrie, keine Konten. ✅
- Keine Speicherung von Zeichnungsinhalten außerhalb der Datei; der
  Auto-Decompress-Zustand ist eine Menge von Pfaden und Statuswerten im
  Speicher. ✅
- Debug-Logging schreibt in die Entwicklerkonsole, nicht in eine Datei. ✅
- Der Plugin-Code ist quelloffen; die Release-Assets werden aus diesem
  Repository gebaut. ✅

## 12. Gute Praxis für die Zusammenarbeit

1. Vor dem Teilen **eine** Person speichert die Zeichnung und prüft
   `mergeable: yes`.
2. Nicht gleichzeitig dasselbe Element bearbeiten, wenn es vermeidbar ist.
3. Bei mehreren Panes zuerst alle speichern.
4. Nach einem Update kurz die Diagnose prüfen; die Zeilen sind billiger als
   ein verlorener Strich.
5. Vor großen Änderungen ein Backup/Dateiversion anlegen. Das Plugin ersetzt
   kein Backup.
