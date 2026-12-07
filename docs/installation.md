# Installation und Aktualisierung

Diese Seite beschreibt jede unterstützte Installationsart, die Prüfung nach
dem ersten Start, Updates und die Deinstallation. Sie gilt für Version
**0.1.1.1** (öffentlicher Patch-Release). `0.1.1.1` ist vierstellig und damit
**kein gültiges Obsidian-Plugin-Update**: Manifest und Community-Verzeichnis
verlangen `x.y.z`. Der Release ist ein manueller GitHub-Download; für BRAT und
den Pluginmanager bleibt **0.1.1** die installierbare Version, bis eine
semver-konforme Fassung erscheint.

## 1. Voraussetzungen

| Komponente | Anforderung | Warum |
|---|---|---|
| Obsidian | ≥ 1.5.0 für das Plugin; **effektiv ≥ 1.8.7** für den geprüften Stack | `manifest.json` setzt `minAppVersion` auf 1.5.0; das Plugin benutzt `Plugin`, `PluginSettingTab`, `TextFileView`-Nachbarn und `vault.process`. Excalidraw 2.29.4 deklariert 1.8.7, Relay 0.8.12 deklariert 1.6.6. ✅ (`manifest.json`, `src/main.ts`; `minAppVersion` der beiden Companion-Manifeste) |
| Relay | ≥ 0.8.12 für die Plugin-API (Relay-Nutzer, Altregistrierungs-Cleanup) | Erst 0.8.12 veröffentlicht `api.v0`; der Datei-Sync selbst ist älter. Ohne API läuft der Sync weiter, aber die Diagnose kann den Relay-Nutzer nicht lesen und die Altregistrierung nicht prüfen. ✅ (`docs/relay-api-analysis.md`) |
| Excalidraw | Version mit `ExcalidrawView extends TextFileView`, View-Typ `"excalidraw"` und öffentlichem `isDirty()` sowie `save()` | Das Plugin findet offene Views über den View-Typ; ohne `isDirty` schreibt es nichts; ohne `save()`/`saveWithOutcome()` bleibt eine dirty komprimierte Ansicht unverändert. ✅ (`docs/excalidraw-api-analysis.md`, `src/excalidraw/ExcalidrawAdapter.ts`) |
| Relay-Vault | ein geteilter Ordner und ein Relay-Konto | Relay entscheidet, welche Dateien geteilt werden; das Plugin kann das nicht abfragen. ⛔ (`docs/relay-api-analysis.md` §5) |

Das Plugin selbst öffnet **keine** Netzwerkverbindung und braucht kein Konto.
Es liest den lokalen Plugin-Zustand, den Dateitext und Relays lokale API.
✅ (`README.md`, Abschnitt „Netzwerknutzung“; `src/main.ts`)

## 2. Welche Installationsart?

| Art | Geeignet für | Automatische Updates | Hinweis |
|---|---|---|---|
| Community-Verzeichnis | alle Anwender | ja, über Obsidian | erst nach der Einreichung |
| BRAT | Beta-Tester | ja, über BRAT | Release 0.1.1.1 vorhanden; 0.1.0 war **für offene Zeichnungen fehlerhaft**. `0.1.1.1` ist wegen `x.y.z` kein gültiges Update; für BRAT **0.1.1** verwenden 🟡 |
| Manuell | Offline-Installation, eigene Builds, Mobile | nein | drei Dateien, kein Netzzugriff |
| Aus dem Quellcode | Entwicklung | nein | braucht Node/npm für den Build und Bun für die Tests |

Welcher Weg derzeit verfügbar ist, führt
[Veröffentlichung §1](publishing.md#1-aktueller-stand-7-dezember-2026). Die
Einreichung in das Community-Verzeichnis ist beschrieben und noch offen. Das
öffentliche Repository mit Release 0.1.1.1 existiert dagegen. Die Assets sind
vorhanden, aber `0.1.1.1` ist wegen der vierstelligen Version **nicht** als
BRAT-/Pluginmanager-Update vorgesehen; dafür bleibt 0.1.1 die Wahl. Den Ablauf
selbst hat hier niemand in Obsidian ausgeführt 🟡. Die **manuelle Installation**
bleibt der Weg ohne Netzzugriff und ist für 0.1.1.1 der passende Weg. Für das
Community-Verzeichnis ist eine semver-konforme Version nötig; die Einreichung
ist noch offen.

## 3. Manuelle Installation

### 3.1 Dateien

Ein Obsidian-Plugin besteht aus einem Ordner mit `manifest.json`, `main.js`
und optional `styles.css`. Für dieses Plugin:

```text
<vault>/.obsidian/plugins/excalidraw-relay-sync/
├── main.js         minifiziert, aus src/main.ts gebaut
├── manifest.json
└── styles.css
```

`main.js` wird aus `src/main.ts` gebaut und ist bereits im Repository
enthalten. Es ist **kein** Quelltext-Ordner und keine ZIP-Datei nötig.

### 3.2 Schritte

1. Obsidian schließen oder den Befehl **Reload app without saving** ausführen
   (Standard-Hotkey `Strg`/`Cmd` + `R`).
2. Den Ordner `<vault>/.obsidian/plugins/excalidraw-relay-sync/` anlegen.
   Der Ordnername sollte der Plugin-ID entsprechen; Obsidian identifiziert das
   Plugin über `id` in der `manifest.json`, der Ordner ist der übliche
   Ablageort. ✅ (Obsidian-Dokumentation „Submit your plugin“, Abschnitt
   *Before you begin*)
3. `main.js`, `manifest.json` und `styles.css` aus diesem Repository in den
   Ordner kopieren. Die drei Dateien müssen **direkt** im Ordner liegen, nicht
   in einem Unterordner.
4. Obsidian neu laden.
5. **Einstellungen → Community-Plugins → Installierte Plugins** öffnen,
   **Excalidraw Relay Sync** aktivieren. Falls Obsidian noch im
   eingeschränkten Modus läuft, muss dieser zuerst ausgeschaltet werden; ohne
   das lassen sich keine externen Plugins aktivieren. ✅
6. Eine Zeichnung öffnen und den Befehl **Show Relay sync diagnostics**
   ausführen (siehe §5).

Typische Speicherorte:

| System | Vault-Pfad (Beispiel) |
|---|---|
| Windows | `C:\Users\<Name>\Documents\<Vault>\.obsidian\plugins\excalidraw-relay-sync\` |
| macOS | `~/Documents/<Vault>/.obsidian/plugins/excalidraw-relay-sync/` |
| Linux | `~/Documents/<Vault>/.obsidian/plugins/excalidraw-relay-sync/` |
| Android | `<Vault>/.obsidian/plugins/excalidraw-relay-sync/` (Dateimanager-Zugriff je nach Android-Version eingeschränkt) ❓ |
| iOS/iPadOS | über die Dateien-App im Obsidian-Container; `.obsidian` ist dort normalerweise verborgen. Die manuelle Installation ist unpraktisch; nutze BRAT oder – nach der Einreichung – das Community-Verzeichnis. ❓ |

Die App ist **nicht** als Desktop-only deklariert (`isDesktopOnly: false`) und
benutzt keine Node.js- oder Electron-API. ✅ (`manifest.json`, `src/main.ts`)
Ob der gesamte Ablauf auf Mobilgeräten funktioniert, ist trotzdem **nicht
getestet**; siehe [Offene Fragen](open-questions.md) Nr. 12. ❓

## 4. Installation über BRAT

BRAT (Beta Reviewers Auto-update Tester) installiert ein Plugin aus einem
GitHub-Repository und aktualisiert es auf Wunsch. ✅
([BRAT-README](https://github.com/TfTHacker/obsidian42-brat))

Voraussetzungen:

1. BRAT ist installiert und aktiviert.
2. Das Plugin-Repository ist öffentlich und hat ein GitHub-Release, dessen Tag
   exakt der Version in `manifest.json` entspricht, mit `main.js`,
   `manifest.json` und `styles.css` als Release-Assets. ✅
   (Obsidian-Dokumentation „Submit your plugin“, Schritt 2)

Ablauf:

1. In Obsidian die Befehlspalette öffnen und BRATs Befehl zum Hinzufügen eines
   Beta-Plugins ausführen.
2. Die Repository-Adresse eingeben:
   `https://github.com/Otterw1/excalidraw-relay-sync`.
3. BRAT liest das Release, legt den Plugin-Ordner an und lädt die Dateien.
4. Plugin in **Einstellungen → Community-Plugins** aktivieren.
5. Updates über BRATs Befehl zum Prüfen auf Aktualisierungen.

Das Repository und die Releases sind öffentlich, die drei Assets liegen an
allen drei Releases (0.1.0, 0.1.1 und 0.1.1.1). **0.1.0 ist für offene Zeichnungen fehlerhaft** und sollte
nicht neu installiert werden; der neueste Release ist 0.1.1.1. Für BRAT und
den Pluginmanager bleibt 0.1.1 die installierbare Version, weil `0.1.1.1`
vierstellig ist. Alternativ die `main.js` aus diesem Arbeitsstand manuell
installieren (§3). Dass
BRAT aus dem Repository installiert, ist hier **nicht geprüft** 🟡; belegt ist
nur, dass die von BRAT verlangten Voraussetzungen erfüllt sind. Die Einrichtung
für spätere Versionen steht in [Veröffentlichung](publishing.md).

## 5. Prüfung nach dem ersten Start

### 5.1 Statusanzeige

Die Statusleiste zeigt zunächst einen der Zustände aus
`src/status/SyncState.ts`. Die wichtigsten:

| Anzeige | Bedeutung |
|---|---|
| `Relay sync: no Excalidraw` | Excalidraw ist nicht installiert oder nicht geladen |
| `Relay sync: no Relay` | Relay ist nicht installiert oder nicht geladen |
| `Relay sync: Relay not ready` | Relay ist da, hat aber `api` noch nicht veröffentlicht; der Datei-Sync läuft trotzdem |
| `Relay sync: Relay API incomplete` | Relay-API ist unvollständig; Entfernung der Altregistrierung nicht anfragbar |
| `Relay sync: decompress off` | Auto-decompress ist in den Plugin-Einstellungen aus |
| `Relay sync: ready` | alles bereit; die nächste geöffnete Zeichnung wird als Dateitext synchronisiert |
| `Relay sync: compressed` | die fokussierte Zeichnung ist noch `compressed-json` |
| `Relay sync: unreadable` | die fokussierte Datei enthält keine lesbare Excalidraw-Szene |
| `Relay · <Name>` | mergebare Zeichnung fokussiert, Relay-Nutzer bekannt |
| `Relay · text` | mergebare Zeichnung fokussiert, Nutzername nicht lesbar |

Ein Klick auf die Anzeige öffnet das Diagnosefenster. ✅
(`src/ui/StatusBar.ts`, `src/main.ts`)

### 5.2 Diagnosefenster

Befehl **Show Relay sync diagnostics** oder das Funkmast-Symbol in der
Ribbon-Leiste. Bei fokussierter Zeichnung erscheinen zusätzlich die
Zeichnungszeilen. Eine gesunde Installation zeigt sinngemäß:

```text
Plugin version: 0.1.1.1
Relay installed: yes
Relay API: available
Relay API methods: getUsers, getCurrentUser, registerTextView, unregisterTextView
Sync mode: file text after each save (no live view registration)
Relay user: <Name> (<ID>)
Excalidraw installed: yes
Excalidraw version: <Version>
Legacy view registration: requested (Relay does not confirm whether a row existed or the view detached)
Auto-decompress drawings: on
Auto-decompress scope: all open drawings
Automatic decompress retries: 2
Excalidraw JSON compression: off
Compressed-drawing warning: on
Live drawing collaboration: not supported by Relay's public API
Live cursors: not available (Relay's public API has no presence channel)
Focused drawing: <Pfad>
Drawing storage: json
Drawing elements: <Zahl>
Drawing mergeable through Relay: yes
Auto-decompress last attempt: decompressed
```

Die Zeilen stammen aus `src/status/Diagnostics.ts`; die letzte Zeile erscheint
nur, wenn für den Pfad ein Versuch protokolliert wurde. `decompressed` ist der
Erfolgsstatus; bei einer dirty Ansicht kann dort `saved` stehen. ✅
(`src/excalidraw/AutoDecompress.ts`, `src/status/ConversionReport.ts`)

Wichtig: `Drawing storage` und `Drawing mergeable` beschreiben die **Datei**,
nicht die ungespeicherte Szene im View. Deshalb liest das Plugin
`vault.cachedRead` und nicht `ExcalidrawView.getViewData()`, das vor dem ersten
Save leer sein kann. ✅ (`src/main.ts`, `docs/excalidraw-api-analysis.md` §1)

### 5.3 Wenn die Zeilen fehlen

Das Diagnosefenster des aktuellen Builds gibt immer `Sync mode`,
`Legacy view registration`, `Auto-decompress drawings`,
`Auto-decompress scope`, `Automatic decompress retries`,
`Excalidraw JSON compression` und `Live cursors` aus. Fehlen diese Zeilen,
läuft eine ältere `main.js`. Das ältere Plugin konnte eine komprimierte
Zeichnung dauerhaft überspringen, weil Excalidraw sie beim Öffnen dirty
markiert. ✅ (`src/status/Diagnostics.ts`; `ExcalidrawView.loadDrawing` in
Excalidraw 2.29.4)

Dann:

1. `main.js` gegen die aktuelle Datei austauschen (Größe steht im Release bzw.
   nach `npm run build` in der Konsole).
2. Obsidian neu laden.
3. **Auto-decompress drawings** einmal aus- und wieder einschalten, damit der
   Sitzungszustand geleert wird. ✅ (`src/main.ts`, `updateSettings`)

## 6. Updates

| Installationsart | Vorgehen |
|---|---|
| Community-Verzeichnis | **Einstellungen → Community-Plugins → Aktualisieren**; Obsidian lädt die Release-Assets zur neuen Version |
| BRAT | BRATs Update-Befehl ausführen; BRAT lädt das neueste Release |
| Manuell | `main.js` (und bei Bedarf `manifest.json`, `styles.css`) ersetzen, Obsidian neu laden |
| Eigener Build | `npm ci && npm run build`, danach die drei Dateien kopieren |

`data.json` mit den Einstellungen bleibt beim Update erhalten; sie liegt im
Plugin-Ordner. Die Einstellungen werden beim Laden tolerant geprüft: fehlende
oder falsch typisierte Werte fallen auf den Standard zurück, statt das Plugin
zu blockieren. ✅ (`src/settings/Settings.ts`, `tests/Settings.test.ts`)

Die angezeigte Version steht im Diagnosefenster unter `Plugin version`. Nach
einem manuellen Update kann Obsidian die alte Version im Manifest-Cache halten,
bis die App neu geladen wurde.

## 7. Deinstallation

1. Plugin zuerst in **Einstellungen → Community-Plugins** deaktivieren.
   Dabei fragt `onunload` erneut die Entfernung der Altregistrierung an, sofern
   Relay gerade erreichbar ist. ✅ (`src/main.ts`,
   `src/relay/RelayTextViewCleanup.ts`)
2. Den Ordner `.obsidian/plugins/excalidraw-relay-sync/` löschen.
3. Optional `data.json` mitlöschen; sie enthält nur die vier booleschen
   Einstellungen. ✅ (`src/settings/Settings.ts`)

Zeichnungen werden dabei nicht verändert. Das Plugin hält keine Kopien und
keine eigene Persistenz. ✅

Zwei Einschränkungen:

- Ist Relay beim Deaktivieren entladen oder nicht installiert, kann
  `unregisterTextView` nicht aufgerufen werden. Relays Eintrag bleibt dann in
  seinen Einstellungen. Beim nächsten **Aktivieren** des Plugins mit laufendem
  Relay wird er erneut angefragt; ein deaktiviertes Plugin startet nicht. Bis
  dahin kann Relay die Zeichnung als aktiven Text-View anhängen
  und ihren Datei-Sync aussetzen. Deshalb das Plugin nach einem Update einmal
  mit laufendem Relay aktivieren. 🟡 ([Offene Fragen](open-questions.md) Nr. 13)
- Excalidraws Kompression wird beim Deaktivieren **nicht** automatisch wieder
  eingeschaltet. Das ist Absicht: Der aktuelle Wert kann von dir stammen, und
  ein Wiedereinschalten würde die Datei beim nächsten Save wieder
  unmergebar machen. Willst du komprimierte Dateien, schalte
  **Compress Excalidraw JSON in Markdown** in Excalidraws Einstellungen ein.
  🟡 (`src/excalidraw/CompressionPolicy.ts`)

## 8. Installationsprobleme

| Symptom | Ursache | Lösung |
|---|---|---|
| Plugin erscheint nicht in „Installierte Plugins“ | Ordner fehlt, Dateien liegen eine Ebene zu tief, `manifest.json` ist ungültig | Ordnerstruktur prüfen: drei Dateien direkt in `.obsidian/plugins/excalidraw-relay-sync/`; JSON mit einem Editor validieren; Obsidian neu laden |
| „Failed to load plugin“ | `main.js` fehlt, ist leer oder abgeschnitten | Datei erneut kopieren; Größe muss deutlich über 0 liegen; Entwicklerkonsole auf den genauen Fehler prüfen |
| „requires a newer version of Obsidian“ | `minAppVersion` ist höher als die App-Version | Obsidian aktualisieren; das Plugin verlangt 1.5.0, der geprüfte Relay-/Excalidraw-Stack effektiv 1.8.7 |
| Einstellungen-Tab fehlt | Plugin ist nicht aktiviert oder Obsidian läuft im eingeschränkten Modus | eingeschränkten Modus ausschalten, Plugin aktivieren |
| Status `Relay sync: no Relay` | Relay nicht installiert, deaktiviert oder noch nicht geladen | Relay installieren/aktivieren; Obsidian neu laden; Relay einmal öffnen |
| Status `Relay sync: Relay API incomplete` | Relay < 0.8.12 oder API unvollständig | Relay auf ≥ 0.8.12 aktualisieren; der Datei-Sync läuft weiter |
| Status `Relay sync: no Excalidraw` | Excalidraw fehlt oder ist deaktiviert | Excalidraw installieren/aktivieren |
| `Legacy view registration: failed` | `unregisterTextView` hat geworfen | Relay neu laden; Diagnose erneut öffnen |
| Status `Relay sync: compressed` trotz Auto-Decompress | siehe [Benutzerhandbuch, Fehlerbilder](user-guide.md#8-fehlerbilder) | Grund in `Auto-decompress last attempt` lesen |
| Plugin funktioniert nach Update nicht | alte `main.js` oder alter Manifest-Cache | Datei ersetzen, Obsidian vollständig neu starten |
| Mobile: Plugin nicht sichtbar | manueller Kopiervorgang im App-Sandbox nicht möglich | BRAT nutzen (Community-Verzeichnis erst nach der Einreichung); manuelle Mobile-Installation ist nicht getestet ❓ |

## 9. Was das Plugin im Vault anfasst

| Zugriff | Wann | Beleg |
|---|---|---|
| `app.plugins.plugins["system3-relay"]` lesen | bei jedem Refresh und bei API-Events | `src/main.ts`, `src/relay/RelayConnector.ts` |
| `app.plugins.plugins["obsidian-excalidraw-plugin"]` lesen | bei jedem Refresh | `src/main.ts` |
| offene Leaves nach Excalidraw-Views durchsuchen | bei Refresh, Fokus, Layout-Änderung, Datei-Modify | `src/excalidraw/ExcalidrawAdapter.ts` |
| Zeichnungsdatei lesen (`vault.cachedRead` / `vault.read`) | Statusprüfung, Dekompression, Diagnose | `src/main.ts` |
| Zeichnungsdatei schreiben (`vault.process`) | nur Auto-Decompress einer **sauberen** Ansicht, mit Text-Gleichheits-Guard | `src/excalidraw/AutoDecompress.ts` |
| `ExcalidrawView.save(true, true)` aufrufen | nur bei genau einer **dirty** komprimierten Ansicht; Excalidraw schreibt selbst | `src/excalidraw/ExcalidrawAdapter.ts`, `AutoDecompress.ts` |
| `ExcalidrawPlugin.settings.compress` im Speicher setzen | solange Auto-Decompress an ist und Relay installiert ist | `src/excalidraw/CompressionPolicy.ts` |

Kein Netzwerk, kein Polling-Timer, kein Dateisystem-Watcher, kein
Monkey-Patch. Der einzige Timer ist der 120-ms-Debounce in `scheduleRefresh`,
der keine Abfrage ausführt. ✅ (`src/main.ts`, `src/relay/RelayTextViewCleanup.ts`)
