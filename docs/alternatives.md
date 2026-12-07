# Abgrenzung: excalidraw-live-sync

Vergleich mit [SHENID1/excalidraw-live-sync](https://github.com/SHENID1/excalidraw-live-sync)
(README und `src/` gelesen, Stand Dezember 2026). Jenes Plugin ist die naheliegende
Alternative, wenn Relay keine Rolle spielt: Es bringt seinen eigenen Transport mit
und kommt deshalb ohne Relay aus.

## 1. Die zwei Architekturen

| | excalidraw-live-sync | dieses Plugin |
|---|---|---|
| Transport | eigenes TCP (Host/Join), ein Teilnehmer hostet | Relay |
| Geteiltes Objekt | Excalidraw-Szene: Elemente, eingebettete Dateien, Cursor | Dateitext der Zeichnung (`Y.Text`); komprimierte Szenen werden vorher dekomprimiert |
| Konflikte | Excalidraws Regel: höhere `version` gewinnt, Gleichstand → kleinere `versionNonce` | Text-Merge von Relay; danach übernimmt Excalidraw eingehende Elemente nach `version` |
| Presence | eigener Kanal, Anzeige über `collaborators` | nicht verfügbar: Relay hat keine Awareness-API |
| Plattformen | nur Desktop (Node-TCP) | überall, wo Relay läuft; Mobilbetrieb von Relay: ❓ (§5) |
| Voraussetzung | gleiche Plugin-Version bei allen, erreichbare IP/Port, ggf. Firewall-Freigabe | Relay ≥ 0.8.12 und ein geteilter Ordner |

Belege: deren README („How it works“, „Limitations“) ✅; Relay-Umfang in
[`relay-api-analysis.md`](relay-api-analysis.md) §5 ✅.

## 2. Warum die Element-Ebene hier nicht übernommen wurde

Deren `src/session.ts` und `src/excalidraw.ts` tauschen `ExcalidrawView.onChange`
und `onPointerUpdate` pro View aus und lesen `view.excalidrawAPI`. Das sind
Instanzfelder des Excalidraw-Plugins, kein veröffentlichter Vertrag; ein
Update würde sie still brechen. `ExcalidrawAutomate` ist zwar dokumentiert und
liefert die Szene des laufenden Editors, aber keinen kollaborativen Kanal: Für
Element-Updates bräuchte es weiterhin einen eigenen Transport. Relay nimmt
solche Updates nicht an (`relay-api-analysis.md` §5 ⛔), und ein eigener Server
ist hier ausgeschlossen. Deshalb bleibt die Datei die Einheit.

## 3. Was übernommen wurde

| Idee | Umsetzung |
|---|---|
| Statusanzeige ist anklickbar und öffnet Details | `ui/StatusBar.ts` → `ui/DiagnosticsModal.ts` ✅ |
| Ribbon-Symbol als zweiter Einstieg | `addRibbonIcon("radio-tower")` in `main.ts` ✅ |
| Befehle nur anbieten, wenn sie etwas tun können (`checkCallback`) | Prüfbefehl erscheint nur bei fokussierter Zeichnung ✅ |
| Detailfenster statt Notice, mit Kopierknopf | `DiagnosticsModal` ✅ |
| Ehrlicher Abschnitt „Network use“ | README, Abschnitt „Netzwerknutzung“ ✅ |

Neu gegenüber dem Vergleichsprojekt ist der **Auto-Decompress**: Weil Relay den
Dateitext und nicht die Szene zusammenführt, muss ein `compressed-json`-Blob
vor dem Teilen zu `json` werden. Das Vergleichsprojekt braucht diesen Schritt
nicht, weil es Elemente überträgt.

## 4. Was bewusst nicht übernommen wurde

| Idee | Grund |
|---|---|
| TCP-Host/Join, Passwort, AES-GCM | eigener Transport ist ausgeschlossen; Relay regelt Verbindung und Verschlüsselung |
| Live-Cursor, Laserpointer | `ApiV0` hat keine Presence-Methode (`src/PublicAPI.ts`); `collaborators` ist nur ein Anzeige-Slot, `y-protocols/awareness` ist intern |
| Elementweises Mergen, Übertragung eingebetteter Dateien | kein Dokumentzugriff über Relay; die Datei bleibt die Einheit |
| „New / replace / merge“ beim Beitreten | es gibt keine Session und keinen Snapshot; Relay synchronisiert fortlaufend |
| i18n RU/EN | nicht angefordert; Oberfläche englisch, Doku deutsch |

## 5. Wann welches Plugin passt

- **excalidraw-live-sync**, wenn alle Beteiligten Desktop-Obsidian nutzen, sich
  im selben Netz erreichen können und ohne Relay arbeiten wollen. Preis: eigener
  Server pro Session, Portfreigabe, Versionsgleichstand, keine mobilen Geräte ✅
  (deren README).
- **dieses Plugin**, wenn ohnehin ein Relay-Vault existiert: kein zusätzlicher
  Dienst, kein Port, keine Versionsgleichheit, dafür Dateitext-Ebene statt
  Element-CRDT, Dekompression mit begrenzten Retries und keine Cursor ✅. Ob Relay selbst auf Mobilgeräten läuft, ist
  hier **nicht geprüft**: Relays eigene Dokumentation nennt mobile
  Unterstützung, der Obsidian-Hub-Eintrag führt Relay als Desktop-Only – siehe
  [`open-questions.md`](open-questions.md) Nr. 12 ❓. Dieses Plugin deklariert
  sich selbst mit `isDesktopOnly: false` und benutzt nur plattformneutrale
  APIs ✅.