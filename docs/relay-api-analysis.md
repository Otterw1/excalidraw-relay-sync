# Relay – Analyse der öffentlichen Plugin-API

Grundlage: `relay-plugin-api.d.ts` im Relay-Repository (die Datei, die Relay
selbst als Vertrag für Konsumenten bezeichnet), `src/PublicAPI.ts` und
`src/TextViewRegistry.ts`. Die Kopie in `src/relay/relay-plugin-api.d.ts`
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
  `API_UNLOADED_ERROR` („Relay plugin unloaded; resolve … after the next
  system3-relay:api-ready signal“). ✅

Daraus folgen zwei harte Regeln, die dieses Plugin einhält:

1. Das API-Objekt wird **nie gecacht**, sondern bei jedem Zugriff neu über
   `app.plugins.plugins["system3-relay"]?.api` aufgelöst
   (`RelayConnector.resolve()`).
2. `system3-relay:api-ready` ist das einzige Signal, nach dem erneut registriert
   werden darf (`RelayConnector.start()`).

## 3. Versionierung

- Es gibt genau eine Version: `v0`. ✅
- Es gibt **keine** Versionsnummer, keine Feature-Liste und keine
  Kompatibilitätsabfrage. ✅
- `registerTextView` ruft intern `registry.register(pluginId, viewType, 0)` –
  die `version` ist fest `0` und wird nicht gegen die API-Version geprüft. ✅
  (`src/PublicAPI.ts`)

**Konsequenz:** Eine „API-Versionsprüfung“ im Sinne der Aufgabenstellung ist
nicht möglich. Was bleibt, ist eine **strukturelle Fähigkeitsprüfung** zur
Laufzeit: Existiert `api.v0`? Sind die vier Methoden Funktionen?
(`RelayCompatibility.inspectRelayPlugin()`). Das ist ehrlicher als eine
Versionsnummer zu prüfen, die es nicht gibt.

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

`unregisterTextView` ist das Gegenstück und entfernt die persistierte Zeile. ✅

## 5. Was die API ausdrücklich **nicht** bietet

Alles Folgende ist im öffentlichen Vertrag nicht vorhanden. ⛔

- Zugriff auf ein `Y.Doc`, `Y.Text`, `Y.Map` oder `Y.Array`.
- Registrierung eines **strukturierten** Dokumenttyps (Elemente, Maps, Reihenfolge).
- Beobachtung von Dokumentänderungen (nur Nutzeränderungen sind beobachtbar).
- Senden eigener Updates.
- Awareness / Presence / Cursor / Selektion. `src/PublicAPI.ts` (`createApi()`)
  gibt exakt die vier Methoden zurück; `src/AwarenessViewPlugin.ts` und
  `src/client/provider.ts` benutzen `y-protocols/awareness` intern. ✅
- Abfrage, ob eine Datei in einem geteilten Ordner liegt.
- Abfrage des Verbindungszustands (online/offline/reconnecting).
- Abfrage von Relays Dokument-/Persistenzschicht.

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
| Eigenes kollaboratives Dokument registrieren | **nein** – nur ein View-Typ, dessen *Dateitext* geteilt wird ⛔ |
| Yjs-Dokumente / Shared Types | nein ⛔ |
| Änderungen abonnieren | nein (nur Nutzer-Events) ⛔ |
| Änderungen übertragen | indirekt: über Schreibvorgänge in den Dateitext ✅ |
| Lebensdauer verwalten | ja, über register/unregister + `api-ready` ✅ |
| Korrekt abmelden | ja, `unregisterTextView` ✅ |

Das entscheidende Ergebnis: **Echtzeit-Kollaboration ist für Excalidraw über die
öffentliche API möglich – aber auf Dateitext-Ebene, nicht elementweise.** Die
Folgen und Grenzen stehen in `synchronization-flow.md` und
`relay-api-requirements.md`.
