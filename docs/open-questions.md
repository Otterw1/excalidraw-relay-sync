# Offene Fragen

Nummeriert, mit der Stelle, an der die Antwort zu finden wäre.

## Relay

1. **Wird ein später geöffnetes View eines registrierten Typs automatisch
   angehängt?**
   Belegt ist, dass `registerTextView` `refreshLiveViews()` aufruft und dass
   persistierte Registrierungen beim Kaltstart vor dem Ordnerverbinden
   angewandt werden. Ob `LiveViews` bei jedem `active-leaf-change` erneut prüft,
   wurde nicht nachvollzogen. 🟡
   *Zu prüfen in:* `src/LiveViews.ts`.

2. **Bleibt eine Registrierung erhalten, wenn Relays `data.json` neu geschrieben
   wird?** `TextViewRegistry.load()` entfernt Zeilen, deren View-Typ nicht auflöst.
   Das Verhalten bei einem vollständigen Reset der Einstellungen ist unklar. ❓

3. **Wie erkennt Relay, dass eine Datei in einem geteilten Ordner liegt, und
   was passiert mit einer registrierten View außerhalb?**
   Vermutlich wird das View gar nicht angehängt. Nicht verifiziert. ❓
   *Zu prüfen in:* `RelayManager.sharedFolders.lookup`, `LiveViews`.

4. **Semantik von `MergeHSM` bei gleichzeitigen Textänderungen an derselben
   Region.** Der Automat ist ~296 KB groß und wurde nicht im Detail gelesen. ❓

5. **Ist `Document.localDoc` jemals `undefined`, während ein View offen ist?**
   `TextFileViewPlugin` greift beim Konstruieren ungeschützt auf `this.doc._tfile`
   zu. Für uns nur relevant, weil ein Fehler dort als „Relay tut nichts“
   erscheint. ❓

## Excalidraw

6. **Bleibt eine dekomprimierte Datei dekomprimiert?**
   Nein. `ExcalidrawView.prepareGetViewDataFromSnapshot()` entscheidet bei jedem
   Save anhand von `plugin.settings.compress` (Standard `true`), ob der
   `json`-Block wieder als `compressed-json` geschrieben wird.
   `disableCompression` ist view-intern und wird nach dem Save zurückgesetzt. ✅
   Deshalb setzt dieses Plugin `settings.compress` im Speicher auf `false`,
   solange Auto-Decompress und Live Sync aktiv sind, prüft den Wert bei jedem
   Refresh erneut und schaltet ihn beim Ausschalten oder Entladen nicht wieder
   ein: Ein automatisches Wiedereinschalten könnte eine bewusste
   Nutzerentscheidung überschreiben und die Datei beim nächsten Save wieder
   komprimieren. Es ruft
   Excalidraws Settings-Save nicht auf; Excalidraw kann sein lebendes
   Einstellungsobjekt beim Ändern einer eigenen Einstellung persistieren. 🟡
   (Persistenz)
   *Beleg:* `src/view/ExcalidrawView.ts`, `src/core/settingsDefaults.ts`.

7. **Was macht `ExcalidrawView.setViewData` mit Auswahl, AppState und
   Undo-Historie?** Der Aufruf ist asynchron und wartet auf `onLayoutReady`; das
   sichtbare Verhalten bei einem Remote-Update ist nicht geprüft. ❓

8. **Ist `evaluateSceneChangeHook` von außen registrierbar?**
   Der Hook existiert, eine öffentliche Registrierung wurde nicht gefunden. ❓
   Falls ja, wäre er ein Kandidat für einen späteren elementgenauen Adapter.

9. **Wie verhält sich Excalidraw bei gleichzeitigem Schreiben durch einen
   externen Editor?** Es existiert ein `ownWriteReloadGuard`; das Zusammenspiel
   mit Relays Platten-Ingest ist unklar. ❓

## Dieses Plugin

10. **Statusanzeige „active“ ohne echte Verbindungsinformation.**
    Relays Verbindungszustand ist nicht öffentlich. Der Status sagt daher
    „Relay bereit“, nicht „verbunden“. Soll die Anzeige um eine eigene
    Erreichbarkeitsprüfung ergänzt werden? (Bewusst nicht gebaut: das wäre eine
    zweite Netzwerkquelle.)

11. **Soll die Kompressionswarnung automatisch dekomprimieren?**
    Ja, umgesetzt als „Auto-decompress drawings“ (Standard an). Der Ablauf:
    für jede offene Zeichnung, die nicht durch eine zweite dirty Ansicht
    blockiert ist, die fokussierte zuerst, und nur wenn der
    `vault.process`-Callback den gelesenen Text unverändert vorfindet. Dass auch Hintergrund-Panes umgewandelt werden, folgt aus Relays
    Registrierung pro View-Typ und `refreshLiveViews()` (bereits offene Views
    werden angehängt); ob Relay sie danach weiterverfolgt, ist Frage 1.
    Excalidraw lädt die Datei danach über seinen Modify-Pfad neu – auch ein
    offenes Hintergrund-Pane (`FileManager.modifyEventHandler`; Laufzeit nicht
    geprüft). Solange Auto-Decompress und Live Sync aktiv sind, wird
    `settings.compress` im Speicher ausgeschaltet und bei jedem Refresh erneut
    geprüft; beim Opt-out bleibt es aus, damit kein späterer Save wieder
    komprimiert. Das Diagnosefenster zeigt den letzten Versuch pro Zeichnung.
    Wird die Datei von außen erneut komprimiert, sind bis zu zwei automatische
    Retries pro Pfad und Sitzung erlaubt (nur solange Excalidraws Kompression
    aus ist). Ein Skip wegen dirty verbraucht kein Retry; die Zeichnung wird
    beim nächsten Save/Modify erneut geprüft. Ist genau eine Ansicht dirty,
    die Datei komprimiert und Excalidraws Kompression aus, ruft das Plugin
    `ExcalidrawView.save(true, true)` auf (Fallback `saveWithOutcome()`);
    Excalidraw schreibt seine aktuelle Szene als `json`, sodass die Änderungen
    erhalten bleiben. Vor dem Save listet das Plugin die live geöffneten Views
    erneut, damit ein währenddessen geöffnetes zweites Pane den Save blockiert. Das ist nötig, weil
    Excalidraw eine Ansicht selbst dirty markiert, wenn `settings.compress`
    nicht zum Dateiformat passt (`loadDrawing`). Mehrere dirty Ansichten werden
    nicht gespeichert. Ein Aus-/Einschalten von Auto-Decompress leert Versuche,
    Fehler und Retry-Budget. Der offizielle Befehl `excalidraw-unzip-file` ist
    keine Alternative: sein `checkCallback` liefert `false`, solange eine
    Excalidraw-Ansicht aktiv ist. ✅
    *Beleg:* `src/excalidraw/AutoDecompress.ts`, `CompressionPolicy.ts`,
    `SceneDecompress.ts`, `src/view/ExcalidrawView.ts` (`loadDrawing`,
    `public async save`), `src/PublicAPI.ts`,
    `src/core/managers/CommandManager.ts`.

12. **Verhalten auf Mobile.** `isDesktopOnly: false`; die verwendeten APIs sind
    plattformneutral. Nicht getestet. ❓

13. **Bleibt eine Registrierung zurück, wenn dieses Plugin deaktiviert wird,
    während Relay entladen ist?** `onunload` kann `unregisterTextView` dann
    nicht aufrufen. Relay entfernt nur Zeilen, deren View-Typ nicht mehr auflöst –
    `excalidraw` löst weiterhin auf. Die Zeile bleibt also in Relays
    Einstellungen und würde nach einem Relay-Neustart Zeichnungen weiterhin
    teilen, obwohl dieses Plugin aus ist. Ein Cleanup ist nur über einen
    erneuten Start mit verfügbarem Relay möglich. ❓

14. **Können Cursorpositionen oder Selektionen übertragen werden?**
    Nein. `ApiV0` hat nur `getUsers`, `getCurrentUser`, `registerTextView` und
    `unregisterTextView`; Awareness ist intern (`src/AwarenessViewPlugin.ts`,
    `src/client/provider.ts`). Ein eigener Cursor-Kanal über den Dateitext wäre
    ein zweiter Sync-Pfad und würde den Text-Merge stören. ⛔
    *Beleg:* `relay-plugin-api.d.ts`, `src/PublicAPI.ts`.

15. **Übernimmt Relay den dekomprimierten Text schon beim ersten Save?**
    Nicht garantiert. Relays `requestSave`-Hook liest `view.getViewData()`
    **vor** dem nativen Save; `preparedSaveText` kann dort noch den alten
    komprimierten Text enthalten. Die Datei ist sofort `json`, der gemeinsame
    Relay-Text folgt beim nächsten oder übernächsten Save. Mit zwei Clients
    nicht geprüft. 🟡
    *Zu prüfen in:* `src/TextViewPlugin.ts`,
    `ExcalidrawView.prepareGetViewDataFromSnapshot`.
