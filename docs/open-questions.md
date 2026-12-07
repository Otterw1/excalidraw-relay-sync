# Offene Fragen

Nummeriert, mit der Stelle, an der die Antwort zu finden wäre.

## Relay

1. **~~Wird ein später geöffnetes View eines registrierten Typs automatisch
   angehängt?~~** Erledigt. Das Plugin registriert keinen View-Typ mehr; die
   Frage ist für dieses Design gegenstandslos. Die Entfernung der
   Altregistrierung aus 0.1.0 wird angefragt. ✅
   (`src/relay/RelayTextViewCleanup.ts`)
2. **~~Bleibt eine Registrierung erhalten, wenn Relays `data.json` neu
   geschrieben wird?~~** Erledigt. `unregisterTextView` ist idempotent und wird
   bei jedem neuen API-Objekt erneut versucht. ✅
   (`src/relay/RelayTextViewCleanup.ts`)
3. **Wie erkennt Relay, dass eine Datei in einem geteilten Ordner liegt, und
   was passiert mit einer Zeichnung außerhalb?**
   Relay entscheidet das intern; die öffentliche API sagt es nicht. Auto-
   Decompress gilt deshalb standardmäßig für jede offene komprimierte Zeichnung;
   die Einstellung **Auto-decompress all open drawings** kann auf die fokussierte
   Zeichnung begrenzen. ⛔
   *Zu prüfen in:* `RelayManager.sharedFolders.lookup`, `LiveViews`.
4. **Semantik von `MergeHSM` bei gleichzeitigen Textänderungen an derselben
   Region.** Der Automat ist ~296 KB groß und wurde nicht im Detail gelesen. ❓
5. **Übernimmt Relay den dekomprimierten Text, wenn die Zeichnung offen ist?**
   Ja, sofern der View **nicht** registriert ist: Das Dokument ist idle, und
   `DISK_CHANGED` wird in den Idle-Zuständen verarbeitet. ✅ Quelle
   (Relay 0.8.12, `machine-definition.ts`); mit zwei Clients nicht geprüft 🟡.
6. **Schreibt Relay Remote-Text auf die Platte, während die Zeichnung offen
   ist?** Ja, solange kein Text-View die Datei sperrt (`userLock` ist ohne
   Registrierung `false`). ✅ Quelle (`src/Document.ts`,
   `writeDiskContents`); Laufzeit nicht geprüft 🟡.
7. **Übernimmt Excalidraw eine externe Änderung an einer offenen Zeichnung
   zuverlässig?** Der `modifyEventHandler` wählt für `.md` den Pfad
   `incremental-sync` und `applyIncomingSynchronization` übernimmt eingehende
   Elemente nach `version`; bei einer dirty Ansicht bleiben lokal neuere
   Elemente erhalten. Ob das mit Relays Dateischreibvorgängen in jeder
   Reihenfolge sauber konvergiert, ist nicht nachvollzogen. ❓ (Excalidraw
   2.29.4, `src/core/managers/fileModifyRouting.ts`,
   `src/view/ExcalidrawView.ts`)
8. **Kann ein Text-Merge von JSON ungültiges JSON erzeugen?** Zwei Einfügungen
   in derselben Region können das. Nicht gemessen. ❓

## Excalidraw

9. **Bleibt eine dekomprimierte Datei dekomprimiert?**
   Nein. `ExcalidrawView.prepareGetViewDataFromSnapshot()` entscheidet bei jedem
   Save anhand von `plugin.settings.compress` (Standard `true`), ob der
   `json`-Block wieder als `compressed-json` geschrieben wird.
   `disableCompression` ist view-intern und wird nach dem Save zurückgesetzt. ✅
   Deshalb setzt dieses Plugin `settings.compress` im Speicher auf `false`,
   solange Auto-decompress an ist, prüft den Wert bei jedem Refresh erneut und
   schaltet ihn beim Ausschalten oder Entladen nicht wieder ein: Ein
   automatisches Wiedereinschalten könnte eine bewusste Nutzerentscheidung
   überschreiben und die Datei beim nächsten Save wieder komprimieren. Es ruft
   Excalidraws Settings-Save nicht auf; Excalidraw kann sein lebendes
   Einstellungsobjekt beim Ändern einer eigenen Einstellung persistieren. 🟡
   (Persistenz)
   *Beleg:* `src/view/ExcalidrawView.ts`, `src/core/settingsDefaults.ts`.
10. **Was macht `ExcalidrawView.setViewData` mit einer bereits geladenen
    Datei?** Es kehrt sofort zurück:
    `if (this.textFileViewLoadedFile === targetFile) return;`.
    ✅ (Excalidraw 2.29.4, `src/view/ExcalidrawView.ts` Zeile 3108)
    Das ist einer der drei Gründe, warum die Live-Registrierung nicht
    funktioniert. Siehe [`relay-excalidraw-limits.md`](relay-excalidraw-limits.md).
11. **Wie verhält sich Excalidraw bei gleichzeitigem Schreiben durch einen
    externen Editor?** Es existiert ein `ownWriteReloadGuard`; das Zusammenspiel
    mit Relays Platten-Ingest ist unklar. ❓

## Dieses Plugin

12. **Statusanzeige „Relay bereit“ ohne echte Verbindungsinformation.**
    Relays Verbindungszustand ist nicht öffentlich. Der Status sagt daher
    „Relay bereit“, nicht „verbunden“. Soll die Anzeige um eine eigene
    Erreichbarkeitsprüfung ergänzt werden? (Bewusst nicht gebaut: das wäre eine
    zweite Netzwerkquelle.) ⛔
13. **Soll Auto-Decompress weiterhin jede offene Zeichnung umwandeln?**
    Standardmäßig ja. Relays API sagt nicht, welche Ordner geteilt sind. Der
    Ablauf: für jede einbezogene Zeichnung, die nicht durch eine zweite dirty
    Ansicht blockiert ist, die fokussierte zuerst, und nur wenn der
    `vault.process`-Callback den gelesenen Text unverändert vorfindet. Die
    Einstellung **Auto-decompress all open drawings** erlaubt die Begrenzung auf
    die fokussierte Zeichnung. Ist genau eine Ansicht dirty, die
    Datei komprimiert und Excalidraws Kompression aus, ruft das Plugin
    `ExcalidrawView.save(true, true)` auf; mehrere dirty Ansichten werden nicht
    gespeichert. Ein Aus-/Einschalten von Auto-Decompress leert Versuche,
    Fehler und Retry-Budget. Der offizielle Befehl `excalidraw-unzip-file` ist
    keine Alternative: sein `checkCallback` liefert `false`, solange eine
    Excalidraw-Ansicht aktiv ist. ✅
    *Beleg:* `src/excalidraw/AutoDecompress.ts`, `CompressionPolicy.ts`,
    `SceneDecompress.ts`, `src/view/ExcalidrawView.ts` (`loadDrawing`,
    `public async save`), `src/core/managers/CommandManager.ts`.
14. **Verhalten auf Mobile.** `isDesktopOnly: false`; die verwendeten APIs sind
    plattformneutral. Nicht getestet. ❓
15. **Bleibt eine Altregistrierung zurück, wenn dieses Plugin deaktiviert wird,
    während Relay entladen ist?** Ja, bis zum nächsten **Aktivieren** mit
    laufendem Relay. `onunload` versucht das Entfernen, kann es aber ohne API
    nicht ausführen; ein deaktiviertes Plugin startet nicht von selbst. Bis
    dahin kann Relay die Zeichnung als aktiven Text-View anhängen und ihren
    Datei-Sync aussetzen. Deshalb nach dem Update einmal mit laufendem Relay
    aktivieren. 🟡
16. **Können Cursorpositionen oder Selektionen übertragen werden?**
    Nein. `ApiV0` hat nur `getUsers`, `getCurrentUser`, `registerTextView` und
    `unregisterTextView`; dieses Plugin braucht davon nur
    `unregisterTextView`, `getCurrentUser` ist optional. Awareness ist intern
    (`src/AwarenessViewPlugin.ts`,
    `src/client/provider.ts`). Ein eigener Cursor-Kanal über den Dateitext wäre
    ein zweiter Sync-Pfad und würde den Text-Merge stören. ⛔
    *Beleg:* `relay-plugin-api.d.ts`, `src/PublicAPI.ts`.
17. **Ist der Datei-Sync auf zwei Geräten wirklich sichtbar?**
    Der Quellcode sagt ja (Idle-Ingest + Platten-Write + Excalidraw-Sync), aber es
    gab kein zweites Gerät und keinen Relay-Server. Genau dieser Laufzeittest
    fehlt. 🟡/❓
