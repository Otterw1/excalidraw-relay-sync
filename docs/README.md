# Dokumentation

Diese Dokumentation beschreibt **Excalidraw Relay Sync** – ein externes
Obsidian-Plugin, das Excalidraw-Zeichnungen über Relays Datei-Sync als
mergebaren Text bereitstellt. Sie ist nach Leserollen gegliedert und nennt zu
jeder technischen Aussage die Quelle.

Stand: **7. Dezember 2026**, Plugin-Version **0.1.1.1** (öffentlicher
Patch-Release für den GitHub-Release; BRAT/Updateprüfung mit vierstelliger
Version nicht geprüft, das Community-Verzeichnis verlangt `x.y.z`).
Die Oberfläche ist englisch, weil
Obsidian-Plugins üblicherweise englische Befehle und Einstellungen haben; die
Dokumentation ist deutsch.

## Wo anfangen?

| Du willst … | Lies |
|---|---|
| verstehen, warum Live-Zeichnen nicht geht | [Relay/Excalidraw-Grenzen](relay-excalidraw-limits.md) |
| das Plugin installieren und prüfen, ob es läuft | [Installation](installation.md) |
| verstehen, was im Alltag passiert und was nicht | [Benutzerhandbuch](user-guide.md) |
| den Code ändern, bauen oder testen | [Entwicklung](development.md) |
| eine Release bauen und im Community-Verzeichnis einreichen | [Veröffentlichung](publishing.md) |
| wissen, warum das Design so aussieht | [Architektur](architecture-analysis.md), [Synchronisationsfluss](synchronization-flow.md) |
| prüfen, ob deine Kombination unterstützt wird | [Kompatibilität](compatibility.md) |
| die genauen Grenzen der Relay-API sehen | [Relay-API](relay-api-analysis.md), [fehlende API](relay-api-requirements.md) |
| das Excalidraw-Dateiformat verstehen | [Excalidraw-Analyse](excalidraw-api-analysis.md) |
| offene, ungeprüfte Punkte sehen | [Offene Fragen](open-questions.md) |

## Kennzeichnung

Technische Aussagen über Relay, Excalidraw und Obsidian tragen eines dieser
Zeichen; Verfahrensanweisungen (Installation, Release, Einreichung) sind
Schrittfolgen und nennen ihre Quelle als Link:

| Zeichen | Bedeutung |
|---|---|
| ✅ | im Quellcode oder in der offiziellen Dokumentation verifiziert |
| 🟡 | wahrscheinlich – Indizien vorhanden, aber nicht vollständig belegt |
| ❓ | ungeklärt – in dieser Umgebung nicht feststellbar |
| ⛔ | nicht unterstützt – es gibt keine öffentliche Schnittstelle dafür |

„Nicht ausgeführt“ ist **kein** bestandener Test. Wo eine Prüfung eine neu
geladene und gesteuerte Obsidian-Instanz, ein zweites Gerät oder einen
Relay-Server braucht und diese nicht verfügbar waren, steht das ausdrücklich
dabei. Die Testmatrix führt
[Kompatibilität §5](compatibility.md#5-getestete-umgebungen).

## Dokumente

| Datei | Beantwortet | Zielgruppe |
|---|---|---|
| [relay-excalidraw-limits.md](relay-excalidraw-limits.md) | die drei Quellcode-Blocker, warum 0.1.0 nicht funktionieren konnte, was stattdessen funktioniert | Entwickler, neugierige Anwender |
| [installation.md](installation.md) | Voraussetzungen, manuelle Installation, BRAT, Community-Verzeichnis, Updates, Deinstallation, Installationsfehler | Anwender |
| [user-guide.md](user-guide.md) | Statusanzeige, Befehle, Einstellungen, Abläufe, Fehlerbilder, FAQ, Grenzen | Anwender |
| [development.md](development.md) | Aufbau, Invarianten, Tests, Build, manuelles Prüfprotokoll, Änderungen | Entwickler |
| [publishing.md](publishing.md) | GitHub-Repository, Release, Obsidian-Einreichung, Review, Updates | Maintainer |
| [architecture-analysis.md](architecture-analysis.md) | Relays Bausteine und die vier Betriebsarten | Entwickler |
| [relay-api-analysis.md](relay-api-analysis.md) | vollständiger öffentlicher API-Umfang, Lebenszyklus, Grenzen | Entwickler |
| [excalidraw-api-analysis.md](excalidraw-api-analysis.md) | View, Dateiformat, Elementmodell, Kompressionsverhalten | Entwickler |
| [data-model.md](data-model.md) | erreichbares vs. benötigtes Datenmodell, Konfliktsemantik | Entwickler |
| [synchronization-flow.md](synchronization-flow.md) | Datei-Save, Relay-Ingest, Remote-Sync, Latenz, Offline | Entwickler |
| [compatibility.md](compatibility.md) | Szenarien, Degradation, nicht unterstützte Kombinationen, Testmatrix | Anwender, Entwickler |
| [open-questions.md](open-questions.md) | offene Punkte mit der Stelle, an der die Antwort zu finden wäre | Entwickler |
| [relay-api-requirements.md](relay-api-requirements.md) | fehlende Fähigkeit und minimaler `v1`-Vorschlag an Relay | Relay-Maintainer |
| [alternatives.md](alternatives.md) | Abgrenzung zu `excalidraw-live-sync`, übernommene Ideen | Entwickler |

## Quellen und Gültigkeit

Die Aussagen über Relay beziehen sich auf Relay **0.8.12** (Tag `22c2aa8`)
und den Stand des `main`-Branches (Commit `4ac4c16`, Tag 0.8.13). Die Aussagen
über Excalidraw beziehen sich auf **2.29.4** (Tag `198b85d`). Die Aussagen über
Obsidian beziehen sich auf die offizielle Entwicklerdokumentation und die
Typdefinitionen aus `obsidian` 1.16.0 (Paketbereich ab 1.8.7).

Weil alle drei Projekte sich ändern können, ist die Laufzeitprüfung wichtiger
als die Versionsnummer:

- Relay wird **strukturell** geprüft (`api.v0` mit `unregisterTextView`;
  `getCurrentUser` ist optional, `getUsers`/`registerTextView` werden nur
  angezeigt), weil es keine API-Versionsnummer gibt. ✅
  (`src/relay/RelayCompatibility.ts`)
- Excalidraw wird über den View-Typ und die öffentlichen View-Felder geprüft;
  fehlt `isDirty` oder `save`, wird nicht geschrieben und der Grund im
  Diagnosefenster genannt. ✅ (`src/excalidraw/ExcalidrawAdapter.ts`)
- Ob die geöffnete Zeichnung wirklich live mit Relay zusammenarbeitet, wird
  **nicht** behauptet. Die Quellen sagen das Gegenteil; siehe
  [Relay/Excalidraw-Grenzen](relay-excalidraw-limits.md).

## Dokumentationsregeln

Für Beiträge an der Dokumentation:

1. **Quelle nennen.** Jede Aussage über Relay, Excalidraw oder Obsidian bekommt
   eine Fundstelle (Datei, Symbol, Abschnitt) und eine Kennzeichnung.
2. **Keine erfundenen APIs.** Was nicht im öffentlichen Vertrag steht, wird
   nicht als vorhanden beschrieben. Vorschläge stehen ausdrücklich als
   Vorschlag in [relay-api-requirements.md](relay-api-requirements.md).
3. **Laufzeit von Quelle trennen.** „Im Quellcode verifiziert“ ist nicht
   „in Obsidian gesehen“. Beides wird getrennt benannt.
4. **UI-Texte wörtlich.** Befehle, Einstellungen und Diagnosezeilen werden mit
   ihrem englischen Wortlaut zitiert, damit sie in Obsidian wiedergefunden
   werden.
5. **Bei Verhaltensänderungen mitziehen.** Wer Code ändert, aktualisiert
   README, die betroffene Dokumentseite und – wenn nötig – die Testmatrix.
