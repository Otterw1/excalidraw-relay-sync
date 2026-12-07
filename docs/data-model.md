# Datenmodell

## 1. Zwei Modelle, die auseinanderfallen

Die Aufgabenstellung schlägt ein elementbasiertes CRDT-Modell vor:

```ts
interface CollaborativeDocument {
  elements: Y.Map<Y.Map<unknown>>;
  elementOrder: Y.Array<string>;
  appState: Y.Map<unknown>;
  files: Y.Map<unknown>;
}
```

Dieses Modell ist für Excalidraw fachlich richtig. Es ist über Relays
öffentliche API aber **nicht erreichbar**. ⛔ (`relay-api-analysis.md`, §5)

Was tatsächlich zur Verfügung steht, ist eine Ebene tiefer:

```ts
// in Relay, nicht von uns kontrollierbar
const text: Y.Text = document.localDoc.getText("contents");
```

`contents` ist der **vollständige Dateitext** der `.excalidraw.md`. ✅
(`src/TextViewPlugin.ts`)

| Ebene | Vorhanden | Wer besitzt sie |
|---|---|---|
| Excalidraw-Szene (Elemente, Bindings, Reihenfolge) | ja | Excalidraw, im Speicher des Views |
| Dateitext `.excalidraw.md` | ja | Excalidraw schreibt, Relay teilt |
| Element-CRDT (`Y.Map` je Element) | **nein** | – ⛔ |
| `Y.Text` je Textelement | **nein** (nur der ganze Dateitext) | – ⛔ ⚠️ |
| Awareness / Presence | **nein** | – ⛔ |

⚠️ Der `## Text Elements`-Abschnitt ist eine *Spiegelung* der Texte für Suche
und Obsidian-Index, kein CRDT pro Textfeld. Zwei gleichzeitige Textänderungen
werden als Textänderungen im Dateitext zusammengeführt, nicht als
`Y.Text`-Operationen pro Element. ✅ (Formatanalyse)

## 2. Was das für Konflikte bedeutet

Weil die Einheit der Zusammenführung der Dateitext ist, entscheidet die
** Struktur des Textes**, welche gleichzeitigen Änderungen sich vertragen:

| Fall | Ergebnis |
|---|---|
| Zwei Nutzer ändern **verschiedene Elemente**, Datei ist `json` | Die geänderten JSON-Regionen sind disjunkt; beide Änderungen bleiben erhalten 🟡 |
| Zwei Nutzer ändern **dasselbe Element** (z. B. Position vs. Farbe) | Beide Änderungen liegen in derselben Region; eine Seite kann verloren gehen 🟡 |
| Zwei Nutzer zeichnen gleichzeitig **frei** | Viele neue Elemente an ähnlicher Stelle; Reihenfolge und `index` können kollidieren 🟡 |
| Datei ist `compressed-json` | Der Blob ist nicht teilbar; Auto-Decompress wandelt standardmäßig jede offene Zeichnung in `json` um (fokussierte zuerst; Retries konfigurierbar, Standard 2). Die Einstellung **Auto-decompress all open drawings** kann das auf die fokussierte Zeichnung begrenzen. Eine einzelne dirty Ansicht darf ihre eigene Szene über Excalidraws `save(true, true)` als `json` schreiben. Bleibt die Datei komprimiert (ausgeschaltet, mehrere dirty Ansichten, fehlende Save-Methoden/`isDirty`, Fehler), ist keine sinnvolle Zusammenführung möglich ⛔ |
| Löschen vs. Bearbeiten | Kein definiertes Ergebnis; das überlebende Element hängt davon ab, wessen Text zuletzt in `Y.Text` einging ❓ |

Diese Regeln sind **Eigenschaften des Text-Merge-Verfahrens**, nicht von diesem
Plugin gesetzte Regeln. Das Plugin kann sie nicht verbessern, ohne den
Transport zu besitzen. Es kann sie nur **sichtbar machen** (Formatprüfung,
Statusanzeige) und **den gefährlichen Fall vor dem Teilen umwandeln**
(Auto-Decompress) bzw. ihn melden, wenn die Umwandlung nicht möglich ist
(Kompressionswarnung).

## 3. Warum keine zusätzliche Konfliktauflösung eingebaut wurde

Die Aufgabenstellung verlangt, keine Konfliktauflösung zu erfinden, wo Yjs die
Situation bereits behandelt („Verwende Yjs-Mechanismen, wo sie sinnvoll sind“)
– und keine zweite Synchronisationsinfrastruktur aufzubauen.

Ein Plugin-seitiger Element-Merge würde bedeuten:

1. die Szene selbst zu lesen,
2. Änderungen zu berechnen,
3. sie in den Dateitext zu schreiben,
4. während Relay parallel denselben Text zusammenführt.

Das sind zwei konkurrierende Schreiber auf derselben Datei – genau die
Konstellation, die die Aufgabenstellung ausdrücklich ausschließt (§7). Deshalb
existiert hier bewusst **kein** `ElementSync`, `TextSync` oder
`ConflictResolution`-Modul: Es wäre entweder toter Code oder eine zweite
Sync-Infrastruktur. Die einzige Schreibausnahme ist die Formatumwandlung von
`compressed-json` nach `json` (siehe §4; einmal pro Lauf, begrenzte Retries);
sie läuft nicht parallel zu einem Save und ist kein Element-Merge.

## 4. Was das Plugin über die Szene weiß

`SceneFormat.analyzeExcalidrawMarkdown()` liest den Dateitext und liefert:

| Feld | Aussage |
|---|---|
| `storage` | `json` \| `compressed-json` \| `missing` |
| `elementCount` | Anzahl Elemente, wenn lesbar, sonst `null` |
| `textElementCount` | Anzahl Einträge in `## Text Elements` |
| `hasEmbeddedFiles` | `## Embedded Files` vorhanden |
| `mergeable` | `json` und lesbar |
| `problems` | `missing-frontmatter`, `missing-drawing-block`, `compressed-storage`, `invalid-json`, `not-an-excalidraw-scene` |

`analyzeExcalidrawMarkdown()` ist bewusst **read-only** und **zustandslos**:
keine Kopie der Szene, kein Cache, keine Serialisierung. Das Plugin schreibt nur
an einer Stelle: `AutoDecompress`/`main.ts` ersetzen über `vault.process` den
`compressed-json`-Fence durch den `json`-Text von `SceneDecompress`; es hält
keinen Live-Save-Pfad und keine Szenenkopie.

## 5. Persistenz des gemeinsamen Zustands

| Aspekt | Zuständig | Beleg |
|---|---|---|
| Kollaborationszustand lokal | Relay (IndexedDB) | `src/storage/y-indexeddb.js`, Doku ✅ |
| Kollaborationszustand serverseitig | Relay-Server | Doku ✅ |
| Export in die `.excalidraw.md` | Excalidraw (über sein eigenes Save) | `ExcalidrawView` ✅ |
| Schreiben durch dieses Plugin | **nur die Dekompression** (`vault.process`, Guard gegen zwischenzeitliche Änderungen; einmal pro Lauf, begrenzte Retries) | `SceneDecompress.ts` (Text), `AutoDecompress.ts`/`main.ts` (`vault.process`) ✅ |
| Excalidraw-Kompression während der Sitzung | dieses Plugin (nur `settings.compress` im Speicher; es ruft Excalidraws Settings-Save nicht auf) | `ExcalidrawCompression.ts` ✅ |

Damit gibt es genau einen **laufenden** Schreiber (Excalidraw) und eine
guard-gestützte Formatumwandlung. Beim Ausschalten wird der vorherige
`true`-Wert bewusst nicht zurückgeschrieben: Er könnte eine Nutzerentscheidung
überschreiben und die Datei wieder komprimieren. Die gespeicherte
Excalidraw-Einstellung bleibt
nur dann unverändert, wenn Excalidraw sein lebendes Einstellungsobjekt während
der Sitzung nicht selbst speichert; beim Ändern einer Excalidraw-Einstellung
kann es den temporären Wert persistieren (`PluginSettingsManager.saveSettings`,
`src/core/managers/PluginSettingsManager.ts:384`). 🟡
