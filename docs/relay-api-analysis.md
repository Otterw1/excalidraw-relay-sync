# Relay – Analyse der öffentlichen Plugin-API

Grundlage: `relay-plugin-api.d.ts` im Relay-Repository (die Datei, die Relay
selbst als Vertrag für Konsumenten bezeichnet), `src/PublicAPI.ts` und
`src/TextViewRegistry.ts`. Geprüft gegen Relay **0.8.12** (Tag `22c2aa8`) und
`main` (Commit `4ac4c16`). Die Kopie in `src/relay/relay-plugin-api.d.ts`
dieses Projekts ist unverändert übernommen.

## 1. Der vollständige öffentliche Umfang

```ts
export interface ApiV0 {
  getUsers(): User[];
  getCurrentUser(): User | null;
  registerTextView(pluginId: string, viewType: string): void;
  unregisterTextView(pluginId: string, viewType: string): void;
}

export interface Api {
  v0: ApiV0;
}

export interface User {
  id: string;
  name: string;
  picture?: string;
  color?: string;
}
```

Mehr ist es nicht. ✅ (`src/PublicAPI.ts`, `createApi()`)

Zusätzlich drei Workspace-Events (`relay-plugin-api.d.ts`): ✅

| Event | Nutzlast | Bedeutung |
|---|---|---|
| `system3-relay:api-ready` | – | API wurde (neu) veröffentlicht |
| `system3-relay:v0:users` | `RelayEvent<User>` | Nutzerverzeichnis geändert |
| `system3-relay:v0:current-user` | `RelayEvent<User \| null>` | angemeldeter Nutzer geändert |

## 2. Lebenszyklus

- `publishPublicApi()` setzt zuerst `plugin.api` und **danach**
  `workspace.trigger("system3-relay:api-ready")`. ✅
- `detach()` setzt `attached = false`, beendet die Abonnements und setzt
  `registry`/`refreshLiveViews` auf `null`. ✅
- Jeder Aufruf über ein **festgehaltenes** API-Objekt nach dem Entladen wirft
  `API_UNLOADED_ERROR`. ✅

Daraus folgen zwei harte Regeln, die dieses Plugin einhält:

1. Das API-Objekt wird **nie gecacht**, sondern bei jedem Zugriff neu über
   `app.plugins.plugins["system3-relay"]?.api` aufgelöst
   (`RelayConnector.resolve()`).
2. `system3-relay:api-ready` ist das einzige Signal, nach dem erneut auf die
   API zugegriffen werden darf (`RelayConnector.start()`).

## 3. Versionierung

- Es gibt genau eine Version: `v0`. ✅
- Es gibt **keine** Versionsnummer, keine Feature-Liste und keine
  Kompatibilitätsabfrage. ✅
- `registerTextView` ruft intern `registry.register(pluginId, viewType, 0)` –
  die `version` ist fest `0` und wird nicht gegen die API-Version geprüft. ✅
  (`src/PublicAPI.ts`)

**Konsequenz:** Eine „API-Versionsprüfung“ im Sinne der Aufgabenstellung ist
nicht möglich. Was bleibt, ist eine **strukturelle Fähigkeitsprüfung** zur
Laufzeit: Existiert `api.v0` und ist `unregisterTextView` eine Funktion?
`getCurrentUser` ist optional (Diagnose); `getUsers` und `registerTextView`
werden angezeigt, aber nicht verlangt.
(`RelayCompatibility.inspectRelayPlugin()`).

## 4. `registerTextView` im Detail

| Aspekt | Verhalten | Beleg |
|---|---|---|
| Wirkung | View-Typ in die Menge der Live-Text-Views aufnehmen | ✅ `TextViewRegistry.register` |
| Persistenz | unter `plugins.<pluginId>.views` in Relays Einstellungen, serialisiert | ✅ `TextViewRegistry.persist` |
| Idempotenz | ja, pro (pluginId, viewType) | ✅ `upsertRegistration` |
| Fehlerfall | wirft bei leerem `pluginId` oder `viewType` | ✅ `register()` |
| Nebenwirkung | `refreshLiveViews()` – Relay hängt bereits offene Views neu an | ✅ `src/PublicAPI.ts` |
| Kaltstart | persistierte Registrierungen werden vor dem Ordnerverbinden angewandt | ✅ `TextViewRegistry.load` |
| Aufräumen | Zeilen, deren View-Typ nicht mehr auflöst, werden entfernt | ✅ `load()` |
| Granularität | **pro View-Typ**, nicht pro Datei | ✅ `has(viewType)` |
| Ausnahme | View-Typ `"canvas"` wird immer übersprungen | ✅ `iterateTextFileViews` |

`unregisterTextView` ist das Gegenstück und entfernt die persistierte Zeile;
anders als `registerTextView` ist es `void`, persistiert asynchron und schluckt
Persistenzfehler. ✅ (`src/PublicAPI.ts`, `src/TextViewRegistry.ts`)

### 4.1 Warum dieses Plugin `registerTextView` nicht mehr aufruft

Die Methode ist real und für Markdown/Kanban nützlich. Für einen
Excalidraw-View ist sie wirkungslos, weil drei unabhängige Stellen
zusammenkommen:

1. **Lokale Saves** erreichen Relays `requestSave`-Patch nicht. Excalidraws
   Autosave ruft `ExcalidrawView.save()` auf, nicht
   `TextFileView.requestSave()`. ✅ (Excalidraw 2.29.4,
   `src/view/ExcalidrawView.ts` Zeile 639,
   `src/view/managers/ViewSaveCoordinator.ts` Zeile 533)
2. **Remote-Text** wird von `ExcalidrawView.setViewData` ignoriert, wenn die
   Datei bereits geladen ist. ✅ (Excalidraw 2.29.4,
   `src/view/ExcalidrawView.ts` Zeile 3108)
3. **Platten-Ingest** wird im Zustand `active.tracking` nur als Metadaten
   vermerkt (`storeDiskMetadataOnly`), und genau diesen Zustand erzeugt ein
   registrierter Text-View. ✅ (Relay 0.8.12,
   `src/merge-hsm/machine-definition.ts`, `'active.tracking'`)

Die Registrierung ist deshalb nicht nur nutzlos: Sie verhindert, dass Relays
normaler Idle-Datei-Sync die Saves der offenen Zeichnung übernimmt. Details:
[`relay-excalidraw-limits.md`](relay-excalidraw-limits.md).

Dieses Plugin ruft `registerTextView` **nie** auf. Es ruft
`unregisterTextView("excalidraw-relay-sync", "excalidraw")` idempotent auf, um
die Entfernung der Zeile anzufragen, die Version 0.1.0 persistiert hat. Relay
bestätigt nur den Aufruf, nicht das Ergebnis. Ohne aktive Registrierung bleibt
das Relay-Dokument idle und verarbeitet `DISK_CHANGED` normal. ✅
(`src/relay/RelayTextViewCleanup.ts`)

## 5. Was die API ausdrücklich **nicht** bietet

Alles Folgende ist im öffentlichen Vertrag nicht vorhanden. ⛔

- Zugriff auf ein `Y.Doc`, `Y.Text`, `Y.Map` oder `Y.Array`.
- Registrierung eines **strukturierten** Dokumenttyps (Elemente, Maps, Reihenfolge).
- Beobachtung von Dokumentänderungen (nur Nutzeränderungen sind beobachtbar).
- Senden eigener Updates.
- Awareness / Presence / Cursor / Selektion.
- Abfrage, ob eine Datei in einem geteilten Ordner liegt.
- Abfrage des Verbindungszustands (online/offline/reconnecting).
- Abfrage von Relays Dokument-/Persistenzschicht.
- Ein Save-Hook, der nicht an `TextFileView.requestSave` gebunden ist.

Die Relay-Comments-Spezifikation bestätigt diese Grenze indirekt und nennt sie
als offene Erweiterung: *„A future API should expose operations such as
createThread, reply, editMessage, resolveThread, and observeThreads“* und
*„Relay Comments should not receive or mutate the raw `Y.Doc`“*. ✅
(`Relay-Comments/SPEC.md`, Abschnitt „Optional Relay CRDT Review Store“)

## 6. Abweichung zwischen Spezifikation und ausgeliefertem Vertrag

`Relay-Comments/SPEC.md` beschreibt noch eine ältere/idealisiertes Form:

```ts
interface RelayPublicApi {
  v0: { identity: { users: ObservableMap<string, RelayIdentity>;
                    currentUser: Observable<RelayIdentity | null> } }
}
```

Der **ausgelieferte** `relay-plugin-api.d.ts` hat stattdessen flache Methoden
(`getUsers()`, `getCurrentUser()`) und Events statt Observables. ✅

**Lehre für dieses Projekt:** Nicht aus fremden Beispielen abgeleitete Typen
verwenden, sondern ausschließlich die Datei aus dem Relay-Repository – und zur
Laufzeit strukturell prüfen, weil eine `.d.ts` nichts über die installierte
Version aussagt. Genau das macht `RelayCompatibility`.

## 7. Ergebnis

| Anforderung aus der Aufgabenstellung | Über öffentliche API erreichbar? |
|---|---|
| Relay erkennen | ja ✅ |
| API-Version prüfen | nein; nur Fähigkeitsprüfung ✅ |
| Eigenes kollaboratives Dokument registrieren | **nur ein View-Typ, dessen Dateitext Relay treiben kann**; für Excalidraw nicht anwendbar ⛔ |
| Yjs-Dokumente / Shared Types | nein ⛔ |
| Änderungen abonnieren | nein (nur Nutzer-Events) ⛔ |
| Änderungen übertragen | indirekt über den Datei-Sync: Excalidraw speichert, Relay verarbeitet `DISK_CHANGED` im Idle-Zustand ✅ Quelle / 🟡 Laufzeit |
| Lebensdauer verwalten | ja, über register/unregister + `api-ready` ✅ |
| Korrekt abmelden | ja, `unregisterTextView` ✅ |

Das entscheidende Ergebnis: **Live-Kollaboration für eine offene
Excalidraw-Zeichnung ist über die öffentliche API nicht möglich.** Möglich ist
Datei-Text-Sync: Relay übernimmt den Dateitext, wenn die Zeichnung nicht als
Text-View registriert ist. Die Folgen und Grenzen stehen in
`synchronization-flow.md` und `relay-excalidraw-limits.md`.
