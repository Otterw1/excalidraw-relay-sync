# Benutzerhandbuch

Dieses Handbuch beschreibt, was Excalidraw Relay Sync im Alltag tut, was es
bewusst nicht tut und wie du erkennst, was gerade passiert. Es gilt für
Version **0.1.1.1**.

## 1. Das Grundmodell in einem Absatz

Relay speichert den **Dateitext** einer Zeichnung als ein geteiltes
Textdokument (`Y.Text("contents")`). Eine **offene** Excalidraw-Zeichnung kann
Relay aber nicht live treiben: Excalidraws Autosave umgeht den Save-Hook, den
Relay patcht, und `ExcalidrawView.setViewData` ignoriert Remote-Text für eine
bereits geladene Datei. Das Plugin registriert den View-Typ deshalb **nicht**.
Es fragt die Entfernung der Altregistrierung aus 0.1.0 an und hält die Zeichnung als
mergebaren `json`-Text. Relay übernimmt dann den Dateitext über seinen
normalen Datei-Sync: nach dem Excalidraw-Save, über die Platte, mit einer
Übernahme in die offene Zeichnung auf der Gegenseite. ✅
(`docs/relay-excalidraw-limits.md`, `src/relay/RelayTextViewCleanup.ts`)

Was das für dich bedeutet:

| Frage | Antwort |
|---|---|
| Sehen andere meine Änderungen? | Ja, nachdem Excalidraw gespeichert hat und Relay die Datei synchronisiert hat. Nicht während des Zeichnens. ✅ Quelle / 🟡 Laufzeit |
| Sehe ich andere Cursor? | Nein. Relay hat keinen Presence-Kanal. ⛔ |
| Kann ich gleichzeitig am selben Element arbeiten? | Nur eingeschränkt. Zwei Änderungen in derselben Textregion können eine Seite verlieren. 🟡 |
| Wird die ganze Szene neu geladen, wenn jemand anders speichert? | Nein. Excalidraw übernimmt eingehende Elemente nach `version` in die offene Szene; Auswahl und Undo bleiben lokal. 🟡 |
| Brauche ich einen eigenen Server? | Nein. Relay bleibt der Transport. ✅ |
| Muss ich komprimierte Dateien manuell entpacken? | Nein, Auto-Decompress erledigt es für offene Zeichnungen. ✅ |

## 2. Erste Schritte

1. Plugin installieren und aktivieren; siehe [Installation](installation.md).
2. **Einstellungen → Excalidraw Relay Sync** öffnen und den Status unten auf
   der Seite prüfen. Dort stehen dieselben Zeilen wie im Diagnosefenster.
3. Obsidian einmal neu laden, damit Relay die von 0.1.0 angehängten
   Live-Views freigibt; dabei wird die Entfernung der Altregistrierung
   angefragt. ✅ Quelle / 🟡 Laufzeit
4. **Show Relay sync diagnostics** ausführen. Ziel:
   `Sync mode: file text after each save (no live view registration)`,
   `Legacy view registration: requested (Relay does not confirm whether a row
   existed or the view detached)`, `Drawing storage: json`,
   `Drawing mergeable through Relay: yes`.
5. Eine Zeichnung öffnen, zeichnen und speichern. Auf dem zweiten Gerät sollte
   die Datei nach Relays Sync-Zyklus ankommen; Excalidraw übernimmt die
   geänderten Elemente in die offene Szene, ohne vollständigen Reload.

Die Statusanzeige zeigt `Relay · <Name>` bzw. `Relay · text`, sobald eine
mergebare Zeichnung fokussiert ist. Das heißt **nicht**, dass ein Live-Kanal
offen ist; es heißt, dass die Datei als Text synchronisierbar ist.

## 3. Oberfläche

### 3.1 Statusleiste

Die Statusanzeige ist ein Button: Klick oder `Enter`/`Leertaste` öffnet das
Diagnosefenster. ✅ (`src/ui/StatusBar.ts`) Sie lässt sich in den Einstellungen
ausblenden; Ribbon-Symbol und Befehl bleiben.

| Anzeige | Bedeutung | Was tun? |
|---|---|---|
| `Relay sync: no Excalidraw` | Excalidraw fehlt oder ist nicht geladen | Excalidraw installieren/aktivieren |
| `Relay sync: no Relay` | Relay fehlt oder ist nicht geladen | Relay installieren/aktivieren, Obsidian neu laden |
| `Relay sync: Relay not ready` | Relay ist da, hat `api` aber noch nicht veröffentlicht | warten oder Relay neu laden; der Datei-Sync läuft trotzdem |
| `Relay sync: Relay API incomplete` | Relay-API ist unvollständig | Relay aktualisieren; Entfernung der Altregistrierung kann nicht angefragt werden |
| `Relay sync: decompress off` | Auto-decompress ist aus | Einstellung **Auto-decompress drawings** einschalten |
| `Relay sync: ready` | bereit, aber keine Zeichnung fokussiert | Zeichnung öffnen |
| `Relay sync: compressed` | fokussierte Zeichnung ist noch komprimiert | `Auto-decompress last attempt` prüfen; §8 |
| `Relay sync: unreadable` | die fokussierte Datei hat keine lesbare Szene | `Drawing storage`/`Drawing elements` in der Diagnose prüfen; §8.1 |
| `Relay · <Name>` | mergebare Zeichnung fokussiert, Relay-Nutzer bekannt | speichern; Relay übernimmt den Dateitext |
| `Relay · text` | mergebare Zeichnung fokussiert, Nutzername nicht lesbar | speichern; Relay übernimmt den Dateitext |

Die exakten Texte stehen in `src/status/SyncState.ts`; die Logik ist ohne
Obsidian testbar (`tests/SyncState.test.ts`). ✅

### 3.2 Diagnosefenster

Erreichbar über:

- Klick auf die Statusanzeige,
- das Funkmast-Symbol in der Ribbon-Leiste,
- Befehl **Show Relay sync diagnostics**.

Das Fenster zeigt Plugin-Version, Relay-Installation, API-Status, vorhandene
und fehlende Methoden, Relay-Nutzer, Excalidraw-Version, **Sync-Modus**,
**Altregistrierungs-Cleanup**, alle Einstellungen, Excalidraws aktuellen
Kompressionswert und – bei fokussierter Zeichnung – Pfad, Speicherformat,
Elementzahl, Mergefähigkeit und den letzten Auto-Decompress-Versuch. Ein Knopf
kopiert den Text. ✅ (`src/status/Diagnostics.ts`, `src/ui/DiagnosticsModal.ts`)

`Sync mode: file text after each save` und
`Live drawing collaboration: not supported by Relay's public API` sind keine
Fehlfunktion, sondern die Eigenschaft der API. ⛔

### 3.3 Ribbon und Befehle

| Befehl | Sichtbar | Wirkung |
|---|---|---|
| `Check the focused drawing's relay compatibility` | nur mit fokussierter Zeichnung | Notice mit Pfad, Speicherformat, Elementen, Text-Elementen, eingebetteten Dateien, Mergefähigkeit und Auto-Decompress-Status |
| `Show Relay sync diagnostics` | immer | öffnet das Diagnosefenster |

Der Prüfbefehl erscheint nur, wenn er etwas tun kann (`checkCallback`);
`id` und `name` sind öffentlich in `src/main.ts` definiert. ✅
Das Funkmast-Symbol lässt sich mit **Show ribbon icon** ausblenden; der Befehl
**Show Relay sync diagnostics** bleibt erreichbar.

## 4. Einstellungen

| Einstellung | Standard | Wirkung |
|---|---|---|
| **Auto-decompress drawings** | an | wandelt `compressed-json`-Zeichnungen in `json`; Details unten |
| **Auto-decompress all open drawings** | an | an = alle offenen Zeichnungen, aus = nur die fokussierte; Hintergrund-Panes bleiben sonst komprimiert und unmergebar |
| **Automatic decompress retries** | 2 | erneute Umwandlung pro Pfad und Sitzung nach externer Rekompression, 0 bis 5; 0 schaltet sie ab |
| **Show auto-decompress notices** | an | Hinweise zu Umwandlungen, Fehlern und nicht lesbaren Dirty-Checks; aus blendet sie aus |
| **Show sync status** | an | blendet die Statusanzeige ein/aus; das Diagnosefenster bleibt erreichbar |
| **Show ribbon icon** | an | blendet das Funkmast-Symbol ein/aus; der Diagnosebefehl bleibt erreichbar |
| **Warn about compressed drawings** | an | einmal pro Datei und Sitzung ein Hinweis, wenn die fokussierte Zeichnung komprimiert bleibt **und** Relay installiert ist |
| **Debug logging** | aus | ausführliche Konsolenausgaben; keine Dateien, keine Telemetrie |

`liveSync` aus 0.1.0 wird ignoriert; die Einstellung existiert nicht mehr.
`data.json` wird beim Laden tolerant geprüft: Boolesche Werte fallen bei
falschem Typ auf den Standard zurück, **Automatic decompress retries** wird auf
ganze Zahlen von 0 bis 5 begrenzt. ✅ (`src/settings/Settings.ts`,
`tests/Settings.test.ts`)

### 4.1 Auto-decompress im Detail

Ablauf für die einbezogenen Zeichnungen (standardmäßig alle offenen, fokussierte zuerst):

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

Mit **Auto-decompress all open drawings** aus wird nur die fokussierte
Zeichnung einbezogen. **Automatic decompress retries** begrenzt, wie oft eine
bereits umgewandelte Zeichnung nach einer externen Rekompression erneut
umgewandelt wird; transiente Save-Skips verbrauchen dieses Budget nicht.
**Show auto-decompress notices** blendet die Hinweise aus, ohne die
Diagnosezeile zu entfernen. Bereits ausgeblendete Hinweise werden beim
Wiedereinschalten nicht nachgeholt; die Diagnose bleibt maßgeblich.

Während Auto-decompress an ist, hält das Plugin Excalidraws **Compress
Excalidraw JSON in Markdown** im Speicher auf `false` und prüft den Wert bei
jedem Refresh. Es speichert die Einstellung nicht und schaltet sie beim
Ausschalten nicht wieder ein. ✅ (`src/excalidraw/CompressionPolicy.ts`,
`AutoDecompress.ts`)

## 5. Typische Abläufe

### 5.1 Zeichnung teilen

1. Geteilten Ordner in Relay sicherstellen.
2. Zeichnung öffnen; warten, bis die Statusanzeige `Relay · <Name>` zeigt.
3. Diagnose prüfen: `Drawing storage: json`, `Drawing mergeable through Relay:
   yes`.
4. Zeichnen und speichern. Excalidraw schreibt die Datei; Relay übernimmt sie
   im Idle-Zustand.
5. Auf dem zweiten Gerät warten, bis Relay die Datei schreibt und Excalidraw
   die neuen Elemente übernimmt.

Ob eine Datei wirklich in einem geteilten Ordner liegt, kann das Plugin nicht
abfragen. ⛔ (`docs/relay-api-analysis.md` §5)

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

### 5.4 Auto-decompress ausschalten

**Auto-decompress drawings** aus. Das Plugin schreibt keine Zeichnungsdatei
mehr um und hört auf, Excalidraws Kompression zu übersteuern. Die Dateien
bleiben, wie sie sind; komprimierte Dateien sind dann nicht text-mergebar.
✅ (`src/main.ts`, `refresh`)

### 5.5 Plugin deaktivieren

Siehe [Installation §7](installation.md#7-deinstallation). Zeichnungen und
Einstellungen bleiben erhalten. Beim nächsten **Aktivieren** mit laufendem
Relay wird die Entfernung der Altregistrierung erneut angefragt, falls das noch
nicht geschehen ist; ein deaktiviertes Plugin startet nicht von selbst.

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
| `Excalidraw could not save it` (`save-error`) | failed | `save()`/`saveWithOutcome()` warf oder meldete `failed` | Konsole prüfen; Auto-decompress aus/ein; Datei manuell speichern |
| `the file is still compressed after Excalidraw's save` (`save-did-not-decompress`) | failed | Excalidraw meldete Erfolg, die Datei ist aber weiter komprimiert | Excalidraws Kompression in den Einstellungen prüfen; Auto-decompress aus/ein |
| `Excalidraw compression is on` (`compression-on`) | skipped | Eine bereits konvertierte Datei wurde erneut komprimiert, während Excalidraws Kompression an ist | Kompression in Excalidraw ausschalten oder Auto-decompress neu starten |
| `retry limit reached` (`retry-limit`) | skipped | Zwei automatische Re-Konvertierungen sind verbraucht | Auto-decompress aus/ein oder Obsidian neu laden |
| `corrupted payload` (`corrupted`) | failed | LZString-Daten sind leer/kaputt | Backup/Dateiversion wiederherstellen; kein automatischer Retry |
| `not an Excalidraw scene` (`not-an-excalidraw-scene`) | failed | Dekomprimiert, aber keine gültige Szene | Backup prüfen; kein automatischer Retry |
| `file changed during the write` (`changed-during-write`) | skipped | Datei/Views haben sich zwischen Lesen und Schreiben geändert | nichts; der nächste Save/Modify prüft erneut |
| `file not found` (`file-missing`) | skipped | Datei wurde verschoben/gelöscht | Zeichnung neu öffnen |
| `read error` (`read-error`) | failed | Datei konnte nicht gelesen werden | Dateirechte/Sync-Konflikt prüfen; Auto-decompress aus/ein |
| `write error` (`write-error`) | failed | Datei konnte nicht geschrieben werden | Dateirechte/Sync-Konflikt prüfen; Auto-decompress aus/ein |
| `unexpected error` (`unexpected-error`) | failed | unerwartete Ausnahme | Entwicklerkonsole prüfen; Auto-decompress aus/ein |

„failed“ blockiert den Pfad bis zum Reset (Auto-decompress aus/ein oder
Neustart); „skipped“ ist transient und wird beim nächsten Save/Modify erneut
versucht. ✅ (`src/excalidraw/AutoDecompress.ts`, `src/status/ConversionReport.ts`)

### 8.3 Änderungen kommen nicht an

1. Statusanzeige: `Relay · …` oder `Relay sync: Relay not ready`?
2. Diagnose: `Legacy view registration: requested`? Steht dort `not requested`,
   ist Relays API nicht verfügbar; Relay neu laden. `requested` heißt: Relay hat
   den Auftrag angenommen, meldet aber nicht, ob die Zeile existierte oder der
   View wirklich freigegeben wurde. Prüfe den Erfolg am Datenaustausch, nicht an
   dieser Zeile.
3. Liegt die Datei in einem **geteilten** Ordner? Das Plugin kann das nicht
   sehen; prüfe es in Relay.
4. Ist Relay selbst verbunden? Das Plugin kann es nicht abfragen; prüfe
   Relays eigene Anzeige.
5. Ist die Datei `compressed-json`? Dann greift der Text-Merge nicht; §8.2.
6. Ist die Zeichnung auf dem anderen Gerät gerade **dirty**? Dann behält
   Excalidraw lokal neuere Elemente; die Remote-Fassung kann dort warten.
   Dort speichern oder die Zeichnung schließen/neu öffnen.
7. Wurde auf dem sendenden Gerät gespeichert? Ohne Excalidraw-Save gibt es
   keinen Datei-Sync.
8. Sind beide Geräte auf derselben Relay-/Plugin-Version?

### 8.4 Zeichnung springt beim Remote-Update

Das ist erwartet: Relay schreibt den vollständigen Dateitext auf die Platte;
Excalidraw übernimmt eingehende Elemente mit höherer `version`. Bei gleicher
`version` und abweichendem Inhalt gewinnt das eingehende Element. Auswahl,
AppState und Undo-Historie werden nicht zusammengeführt. 🟡
(`docs/synchronization-flow.md` §3)

### 8.5 Kompression lässt sich nicht dauerhaft ausschalten

Das Plugin ändert nur `ExcalidrawPlugin.settings.compress` **im Speicher** und
schreibt die Einstellung nicht. Wenn du in Excalidraws Einstellungen etwas
änderst, kann Excalidraw sein lebendes Einstellungsobjekt speichern und den
temporären Wert persistieren. Dann schaltest du die Kompression in
Excalidraws Einstellungen aus oder lässt Auto-decompress aus. 🟡
(`docs/excalidraw-api-analysis.md` §2)

## 9. Grenzen

| Grenze | Grund | Status |
|---|---|---|
| Kein Live-Zeichnen | Relay kann den offenen View nicht treiben | ⛔ |
| Keine Element-CRDT | Relay teilt nur den Dateitext | ⛔ |
| Keine Live-Cursor/Selektionen | keine Presence-API | ⛔ |
| Keine Kenntnis „geteilter Ordner“ | nicht öffentlich | ⛔ |
| Remote-Update wird elementweise nach `version` angewendet | Relays Weg ist die Platte + Excalidraws externer Sync; kein Feld-CRDT | 🟡 |
| Gleichzeitige Änderung am selben Element kann verloren gehen | Text-Merge | 🟡 |
| Komprimierte Datei bleibt unmergebar, wenn Auto-decompress sie nicht wandeln kann | Blob ist unteilbar | ⛔ |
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
Nur durch Auto-decompress: Der `compressed-json`-Fence wird durch `json`
ersetzt, der Rest der Notiz bleibt unverändert. Zusätzlich kann Excalidraw
auf Bitte des Plugins seine eigene dirty Szene speichern. ✅
(`src/excalidraw/SceneDecompress.ts`)

**Warum steht `Excalidraw JSON compression: off`, obwohl ich sie nie
ausgeschaltet habe?**
Solange Auto-decompress an ist, hält das Plugin sie im Speicher aus, damit der
nächste Save die Datei nicht wieder komprimiert. Die gespeicherte
Excalidraw-Einstellung wird nicht geschrieben. ✅/🟡

**Warum gibt es keine Live-Cursor?**
Relays öffentliche API hat keinen Presence-Kanal. Ein eigener Cursor-Kanal
über den Dateitext würde den Text-Merge zerstören. ⛔

**Warum ist „Live sync“ aus den Einstellungen verschwunden?**
Die Registrierung des Excalidraw-View-Typs konnte nicht funktionieren und
verschlechterte den Datei-Sync. Die drei Belege stehen in
[`relay-excalidraw-limits.md`](relay-excalidraw-limits.md). Das Plugin arbeitet
jetzt über Relays normalen Datei-Sync.

**Kann ich komprimierte Dateien behalten?**
Ja: **Auto-decompress drawings** aus. Dann bleibt die Datei komprimiert, ist
aber nicht text-mergebar; das Plugin warnt. ✅

**Was passiert mit Undo?**
Undo bleibt lokal. Eine Remote-Übernahme erweitert die Undo-Historie nicht. ✅
(Relay-Release-Notes 0.8.12: Undo history is local to each editor.)

**Ist das Plugin auf Mobilgeräten nutzbar?**
Es ist nicht als Desktop-only markiert und benutzt keine Node-API. Getestet
ist Mobilbetrieb nicht. ❓

**Warum ist die Version im Diagnosefenster noch alt?**
Dann läuft eine ältere `main.js`. Das aktuelle Diagnosefenster gibt immer
`Sync mode`, `Legacy view registration` und `Live drawing collaboration` aus.
Fehlen sie, ist die Datei alt. ✅ (`src/status/Diagnostics.ts`)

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
3. Nach dem Zeichnen speichern und kurz warten, bis Relay synchronisiert hat.
4. Bei mehreren Panes zuerst alle speichern.
5. Nach einem Update kurz die Diagnose prüfen; die Zeilen sind billiger als
   ein verlorener Strich.
6. Vor großen Änderungen ein Backup/Dateiversion anlegen. Das Plugin ersetzt
   kein Backup.
