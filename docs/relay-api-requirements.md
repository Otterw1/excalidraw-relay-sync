# Fehlende Relay-API und minimaler Erweiterungsvorschlag

Dieses Dokument ist die Konsequenz aus `relay-api-analysis.md` §5. Es beschreibt
**eine** fehlende Fähigkeit, warum sie für Excalidraw nötig ist, was untersucht
wurde und welche kleinste Erweiterung sie schließen würde. Es ist ein Vorschlag
an Relay – **kein** Fork und keine Änderung an der Relay-Installation.

## 1. Was fehlt

> Ein Fremd-Plugin kann keinen **strukturierten** kollaborativen Dokumenttyp
> registrieren. Es kann nur einen View-Typ registrieren, dessen **Dateitext** als
> ein einziges `Y.Text` geteilt wird.

Belegt: `ApiV0` enthält ausschließlich `getUsers`, `getCurrentUser`,
`registerTextView`, `unregisterTextView` (`relay-plugin-api.d.ts`). ✅

## 2. Warum das für Excalidraw nicht reicht

Eine Zeichnung ist keine lineare Zeichenkette, sondern eine Menge von Elementen
mit IDs, Bindungen, Gruppen und einer Reihenfolge. Die Aufgabenstellung fordert
ausdrücklich elementgenaue Zusammenführung: „Eine vollständige Excalidraw-Szene
darf nicht bei jeder kleinen Änderung erneut übertragen werden.“

Mit dem Dateitext als Einheit gilt stattdessen:

| Anforderung | Mit Text-Transport |
|---|---|
| A verschiebt, B färbt dasselbe Element | beide Änderungen liegen in derselben Textregion → eine kann verloren gehen 🟡 |
| Gleichzeitige Textänderung in zwei Textfeldern | wird als Textdiff zusammengeführt, nicht als zwei `Y.Text`-Operationen 🟡 |
| Löschen vs. Bearbeiten | kein definiertes Ergebnis ❓ |
| 10 000 Elemente | jeder Remote-Stand wird als ganzer Text neu geladen 🟡 |

Zusätzlich fehlt Presence: Live-Cursor und Fremdselektionen sind für Canvas
intern vorhanden (`src/canvas-presence/*`), aber nicht über die API erreichbar.
`src/PublicAPI.ts` (`createApi()`) gibt exakt die vier Methoden zurück;
`src/AwarenessViewPlugin.ts` und `src/client/provider.ts` benutzen
`y-protocols/awareness` intern. ⛔

## 3. Was untersucht wurde

| Untersuchte Stelle | Ergebnis |
|---|---|
| `relay-plugin-api.d.ts` | nur Nutzer + `registerTextView` ✅ |
| `src/PublicAPI.ts` | keine Dokument-, Update- oder Presence-Methode ✅ |
| `src/TextViewRegistry.ts` | Registrierung pro View-Typ, Persistenz, Pruning ✅ |
| `src/TextViewPlugin.ts` | bestätigt: Einheit ist `getText("contents")` ✅ |
| `src/Canvas.ts`, `src/canvas-hsm/*`, `src/canvas-presence/*` | strukturierte Zusammenführung existiert intern ✅ |
| Relay-Comments `SPEC.md` | bestätigt die Grenze und nennt eine Erweiterung als offen ✅ |
| Relay Roadmap | „API access to your Relay Server“ ist *aktiv*, aber für externe Apps, nicht für Dokumenttypen ✅ |

Es gibt **keine** öffentliche Alternative: kein `observeDocument`, kein
`getSharedType`, kein `awareness`, kein `sharedFolders`-Lookup. Die
Relay-Comments-Spezifikation verbietet ausdrücklich den Zugriff auf `_liveViews`,
`sharedFolders`, `metadataBridge` und rohe Yjs-Dokumente – dieselbe Grenze gilt
hier. ✅

## 4. Kleinste notwendige Erweiterung

Zwei Ergänzungen, beide an Relays vorhandener interner Architektur orientiert.
Form: `ApiV1` mit `v0` unverändert, damit bestehende Konsumenten weiterlaufen.

```ts
export interface ApiV1 {
  v0: ApiV0;
  /** Strukturierte Dokumente, die Relay selbst besitzt und transportiert. */
  documents: {
    register(pluginId: string, viewType: string, spec: DocumentSpec): void;
    unregister(pluginId: string, viewType: string): void;
  };
  /** Presence für registrierte Dokumente. */
  presence: {
    publish(viewType: string, path: string, state: PresenceState): void;
    observe(
      viewType: string,
      path: string,
      callback: (peers: PeerPresence[]) => void,
    ): () => void;
  };
}
```

### 4.1 `DocumentSpec` – deklarativ, damit Relay die Yjs-Struktur besitzt

```ts
export interface DocumentSpec {
  /** Name des gemeinsamen Objekts im Y.Doc, z. B. "excalidraw". */
  namespace: string;
  /** Collections mit Schlüssel und Feldgruppen. */
  collections: {
    elements: {
      key: "id";
      /** Felder, die als Y.Map-Einträge zusammengeführt werden. */
      fields: readonly ("geometry" | "style" | "text" | "binding" | "meta")[];
      /** Reihenfolge als Y.Array von IDs. */
      order?: boolean;
      /** Textfelder als Y.Text je Element statt als String. */
      textFields?: readonly string[];
    };
    files: { key: "fileId"; binary: true };
  };
  /** Vorhandenes Format zum Zeitpunkt der ersten Registrierung. */
  initialise(source: string): DocumentSnapshot;
  /** Export des gemeinsamen Zustands in das Dateiformat. */
  serialize(snapshot: DocumentSnapshot): string;
}
```

Relay würde damit – wie heute für Canvas – die Shared Maps, die Reihenfolge, die
`Y.Text`-Felder, die Persistenz (IndexedDB), den Transport, die Offline-Queue
und die Hintergrund-Synchronisation besitzen. Das Plugin bekäme nur:

```ts
export interface DocumentBinding {
  /** Vollständiger Stand, nach jedem Remote-Update. */
  onChange(callback: (snapshot: DocumentSnapshot) => void): () => void;
  /** Lokale Änderung, die Relay in Yjs übersetzt. */
  apply(mutation: DocumentMutation): void;
}
```

### 4.2 Warum genau diese Form

- **Klein:** eine Registrierungsmethode, ein deklarativer Deskriptor, ein
  Binding-Callback, ein Mutationsaufruf. Kein roher `Y.Doc` nach außen.
- **Konsistent:** es ist derselbe Weg, den Relay für Canvas schon intern geht
  (Maps keyed by ID, `Y.Text` je Textobjekt, Reihenfolge separat).
- **Sicher:** Relay behält Hoheit über Schema, Persistenz, Konfliktdiagnose und
  Undo-Grenzen. Ein Plugin kann kein fremdes Dokument korrumpieren.
- **Rückwärtskompatibel:** `v0` bleibt; `registerTextView` bleibt für
  Text-Views (Markdown, Kanban) der richtige Weg.

### 4.3 Presence

`PresenceState` müsste mindestens tragen:

```ts
export interface PresenceState {
  cursor?: { x: number; y: number };        // Szenenkoordinaten
  selection?: readonly string[];            // Element-IDs
  viewport?: { x: number; y: number; zoom: number };
}
export interface PeerPresence extends PresenceState {
  user: User;
  updatedAt: number;
}
```

Damit wären Live-Cursor und Fremdselektionen ohne eigene Infrastruktur möglich –
Awareness bleibt bei Relay, das Plugin rendert nur.

## 5. Was danach in diesem Plugin implementierbar wäre

| DoD-Kriterium | heute | mit `v1` |
|---|---|---|
| Änderungen übertragen | 🟡 (Dateitext, nach dem Save) | ✅ (elementgenau, live) |
| Gleichzeitige Änderungen an verschiedenen Elementen | 🟡 | ✅ |
| Gleichzeitige Änderungen am selben Element (Position vs. Farbe) | 🟡 | ✅ (getrennte Felder) |
| Deterministische Textzusammenführung | 🟡 | ✅ (`Y.Text` je Element) |
| Löschen/Wiederherstellen korrekt | 🟡 | ✅ (explizite DELETE/RESTORE-Operationen) |
| Pfeile und Bindungen konsistent | 🟡 (Text) | ✅ (eigene Feldgruppe) |
| Live-Cursor, Fremdselektionen | ⛔ | ✅ (`presence`) |
| Keine konkurrierenden Dateischreiber | ✅ | ✅ (Relay exportiert) |
| Offline ohne eigene Infrastruktur | ✅ | ✅ |

## 6. Was dieses Plugin bis dahin tut

Es nutzt Relays normalen **Datei-Text-Sync** – den einzigen heute tragbaren
öffentlichen Weg – und macht dessen Grenzen sichtbar. `registerTextView` ruft
es **nicht** auf; es fragt nur die Entfernung der Zeile an, die 0.1.0
hinterlassen hat:

- Statusanzeige mit ehrlichem Zustand („Relay bereit“, nicht „verbunden“).
- Auto-Decompress wandelt `compressed-json` standardmäßig bei jeder offenen
  Zeichnung in `json` um (fokussierte zuerst; Retries konfigurierbar, Standard
  2); eine einzelne dirty
  Ansicht speichert Excalidraw selbst, damit der Text-Merge überhaupt eine
  Chance hat.
- Formatprüfung: was komprimiert bleibt, wird als **nicht mergebar** gemeldet,
  statt stillschweigend geteilt zu werden.
- Diagnosebefehl mit Relay-API-Status, Nutzer, Sync-Modus,
  Altregistrierungs-Cleanup und dem expliziten Hinweis, dass Cursor/Presence
  nicht verfügbar sind.
- Kein laufender zweiter Sync-Pfad und kein Fork. Die Schreiboperationen sind
  die Dekompression offener Zeichnungen (einmal pro Lauf, begrenzte Retries)
  und der von Excalidraw selbst ausgeführte Save einer einzelnen dirty Ansicht,
  bevor Relay die Datei teilt.

Auto-Decompress verbessert den bestehenden Text-Transport, schließt aber die
API-Lücke nicht: Element-CRDT und Presence brauchen weiterhin die oben
beschriebene Erweiterung. Das ist die vollständige, ehrliche Antwort auf die
Aufgabenstellung.
