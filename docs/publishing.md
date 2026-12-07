# Veröffentlichung: GitHub-Repository und Obsidian-Einreichung

Diese Seite beschreibt, wie aus diesem Arbeitsstand ein öffentliches
GitHub-Repository und ein Eintrag im offiziellen Obsidian-Community-Verzeichnis
wird. Sie ist für Maintainer geschrieben und enthält den aktuellen Stand,
damit niemand einen Schritt für erledigt hält, der es nicht ist.

## 1. Aktueller Stand (7. Dezember 2026)

| Schritt | Stand |
|---|---|
| Quellcode, Tests, Build | fertig; 208 Root-Tests (344 inkl. `synqra-relay`), Typecheck und Build grün (Arbeitsstand 0.1.1.1) |
| README, LICENSE, Manifest, Versionsdatei | fertig |
| Release-Workflow | für 0.1.1 am 7. Dezember 2026 (Lauf [47777078156](https://github.com/Otterw1/excalidraw-relay-sync/actions/runs/47777078156)) und für 0.1.1.1 (Lauf [47822941054](https://github.com/Otterw1/excalidraw-relay-sync/actions/runs/47822941054)) ausgeführt; Notizen aus dem passenden `CHANGELOG.md`-Abschnitt ✅ |
| lokales Git-Repository | angelegt und committet |
| öffentliches GitHub-Repository | ✅ [Otterw1/excalidraw-relay-sync](https://github.com/Otterw1/excalidraw-relay-sync), Standardbranch `main` |
| GitHub-Release 0.1.0 | ✅ [Release 0.1.0](https://github.com/Otterw1/excalidraw-relay-sync/releases/tag/0.1.0) mit `main.js`, `manifest.json`, `styles.css` – **funktional fehlerhaft**, siehe 0.1.1 |
| GitHub-Release 0.1.1 | ✅ [Release 0.1.1](https://github.com/Otterw1/excalidraw-relay-sync/releases/tag/0.1.1) mit `main.js`, `manifest.json`, `styles.css`; Arbeitsstand 0.1.1 committet, gepusht und veröffentlicht |
| GitHub-Release 0.1.1.1 | ✅ [Release 0.1.1.1](https://github.com/Otterw1/excalidraw-relay-sync/releases/tag/0.1.1.1) mit vier neuen Einstellungen; Tag `0.1.1.1`, `main.js` 45.336 Bytes. Vierstellige Version, **nicht** für das Community-Verzeichnis (`x.y.z`) |
| Einreichung bei Obsidian | **noch nicht erfolgt** |
| Review durch Obsidian | **noch nicht erfolgt** |

Diese Tabelle ist der maßgebliche Stand; README und Installationsseite fassen
ihn zusammen und verweisen hierher. Repository und Release entstanden am
5. Dezember 2026 über den
GitHub-Gerätefluss der GitHub CLI mit dem Konto `Otterw1`; 0.1.1 folgte am
7. Dezember 2026 über den Tag-Workflow, 0.1.1.1 am selben Tag als Patch. Der Beleg ist der
[Commit-Verlauf](https://github.com/Otterw1/excalidraw-relay-sync/commits/main).
Offen ist nur die Einreichung im Community-Verzeichnis: Sie verlangt ein
angemeldetes Obsidian-Konto mit verknüpftem GitHub-Konto, und ein solches Konto
lässt sich nicht für den Nutzer anlegen. Die Formularwerte in §5 sind
vollständig vorbereitet; §3 und §4 dokumentieren den ausgeführten Weg und
bleiben für spätere Versionen gültig.

## 2. Was Obsidian für die Einreichung verlangt

Offizielle Quellen: [Submit your plugin](https://docs.obsidian.md/Plugins/Releasing/Submit%20your%20plugin),
[Submission requirements for plugins](https://docs.obsidian.md/Plugins/Releasing/Submission%20requirements%20for%20plugins)
und [Release your plugin with GitHub Actions](https://docs.obsidian.md/Plugins/Releasing/Release%20your%20plugin%20with%20GitHub%20Actions).

| Anforderung | Umsetzung in diesem Repository | Status |
|---|---|---|
| öffentliches GitHub-Repository mit Quellcode | [Otterw1/excalidraw-relay-sync](https://github.com/Otterw1/excalidraw-relay-sync) | ✅ |
| `README.md` im Wurzelverzeichnis, Zweck und Benutzung | `README.md` | ✅ |
| `LICENSE` im Wurzelverzeichnis | `LICENSE` (MIT) | ✅ |
| `manifest.json` im Wurzelverzeichnis | `manifest.json` | ✅ |
| `version` im Format `x.y.z` | `0.1.0` und `0.1.1` sind konform; `0.1.1.1` ist eine vierstellige Patch-Version für den GitHub-Release und **kein gültiges Obsidian-Update**. Manueller GitHub-Download, nicht BRAT/Pluginmanager | ⚠️ |
| Release-Tag exakt gleich `version` | `0.1.0`/`0.1.1` ohne `v`; `0.1.1.1` folgt derselben Regel | ✅ |
| Release-Assets `main.js`, `manifest.json`, `styles.css` | drei Assets an den Releases 0.1.0, 0.1.1 und 0.1.1.1 | ✅ |
| Beschreibung ≤ 250 Zeichen, endet mit `.` | 101 Zeichen | ✅ |
| `id` einzigartig, ohne `obsidian` | `excalidraw-relay-sync` | ✅ |
| Name ohne „Obsidian“, nicht endend auf „Plugin“ | `Excalidraw Relay Sync` | ✅ |
| `fundingUrl` nur für Spenden | nicht gesetzt | ✅ |
| `isDesktopOnly` korrekt | `false`; keine Node-/Electron-API | ✅ |
| Befehls-IDs ohne Plugin-ID | `check-current-drawing`, `show-relay-diagnostics` | ✅ |
| kein Beispielcode aus dem Template | keiner | ✅ |
| Quellcode und Release-Assets passen zusammen | Workflow baut aus dem Tag | ✅ im Lauf [47777078156](https://github.com/Otterw1/excalidraw-relay-sync/actions/runs/47777078156) (Tag `0.1.1`, `main.js` 42197 Bytes) und im Lauf [47822941054](https://github.com/Otterw1/excalidraw-relay-sync/actions/runs/47822941054) (Tag `0.1.1.1`, `main.js` 45336 Bytes); Notizen aus `CHANGELOG.md` |

Die Version im Manifest ist die Version, die Obsidian für die Installation
verwendet. Sie muss zum Tag und zu `versions.json` passen.

## 3. GitHub-Repository anlegen

### 3.1 Variante A: GitHub CLI

```bash
gh auth login
gh repo create excalidraw-relay-sync \
  --public \
  --source=. \
  --remote=origin \
  --description "Keeps Excalidraw drawings mergeable through Relay's file sync, using Relay's public plugin API." \
  --push
```

`gh` war auf diesem Rechner nicht installiert; die CLI wurde portabel unter
`%TEMP%\ghdl` entpackt und über den Gerätefluss angemeldet, ohne
Systeminstallation. Danach prüfen:

```bash
git remote -v
git log --oneline -1
gh repo view --web
```

### 3.2 Variante B: Weboberfläche

1. [github.com/new](https://github.com/new) öffnen.
2. Owner wählen, Repository-Name `excalidraw-relay-sync`.
3. **Public** wählen.
4. **Kein** README, **keine** `.gitignore`, **keine** Lizenz initialisieren:
   Diese Dateien sind bereits im lokalen Repository; ein Initial-Commit würde
   den ersten Push ablehnen.
5. **Create repository**.
6. Lokal verbinden und pushen:

```bash
git remote add origin https://github.com/<owner>/excalidraw-relay-sync.git
git branch -M main
git push -u origin main
```

Beim ersten Push fragt Git nach Zugangsdaten. Ein Personal Access Token
(classic mit `repo`, oder fine-grained mit `Contents: Read and write` für
dieses Repository) oder ein SSH-Schlüssel funktioniert. Das Token gehört
**nicht** in eine Datei im Repository und nicht in die Dokumentation.

### 3.3 Repository-Beschreibung und Topics

Beschreibung (GitHub, ≤ 350 Zeichen):

```text
Keeps Excalidraw drawings mergeable through Relay's file sync, using Relay's public plugin API. Converts compressed drawings to mergeable JSON and reports honestly what Relay can and cannot merge in real time.
```

Topics:

```text
obsidian, obsidian-plugin, excalidraw, relay, collaboration, yjs, typescript
```

### 3.4 Was im Repository liegen muss

```text
.
├── .github/workflows/release.yml
├── .gitattributes
├── .gitignore
├── CHANGELOG.md
├── LICENSE
├── README.md
├── bun.lock                # Tests mit Bun
├── docs/
├── main.js                 # gebaut, nicht ignoriert
├── manifest.json
├── package-lock.json       # Build mit npm
├── package.json
├── src/
├── styles.css
├── tests/
├── tsconfig.json
└── versions.json
```

`node_modules/` bleibt ignoriert. `main.js` wird bewusst mitversioniert, damit
das Repository auch ohne Build vollständig ist; BRAT und Obsidian laden die
Release-Assets, nicht die Datei aus dem Repository. ✅

## 4. Release 0.1.1.1 bauen

### 4.1 Version prüfen

`manifest.json`:

```json
{
  "id": "excalidraw-relay-sync",
  "name": "Excalidraw Relay Sync",
  "version": "0.1.1.1",
  "minAppVersion": "1.5.0",
  "description": "Keep Excalidraw drawings mergeable through Relay by syncing their file text after each save.",
  "author": "Excalidraw Relay Sync contributors",
  "isDesktopOnly": false
}
```

`versions.json`:

```json
{
  "0.1.0": "1.5.0",
  "0.1.1": "1.5.0",
  "0.1.1.1": "1.5.0"
}
```

Bei jeder neuen Version kommt ein Eintrag hinzu; alte Einträge bleiben, damit
Obsidian für ältere App-Versionen die passende Plugin-Version findet. ✅
(Obsidian-Dokumentation „How community plugins are pulled“)

### 4.2 Bauen und prüfen

```bash
npm ci
npm run typecheck
bun test
npm run build
wc -c main.js   # 45336 bei 0.1.1.1
```

Der Build ist minifiziert und wird aus dem Quellcode dieses Tags erzeugt.
`main.js` muss dazu passen; Obsidian prüft das im Review.

### 4.3 Tag und Workflow

```bash
git add main.js manifest.json versions.json package.json package-lock.json CHANGELOG.md
git commit -m "Release 0.1.1.1"
git tag -a 0.1.1.1 -m "0.1.1.1"
git push origin main
git push origin 0.1.1.1
```

Der Workflow `.github/workflows/release.yml` läuft bei jedem Tag:

1. prüft, dass Tag und `manifest.json`-Version gleich sind,
2. installiert mit Node 22 und `npm ci`,
3. führt die Bun-Tests aus,
4. baut `main.js` mit esbuild,
5. erzeugt eine Build-Attestation für die drei Assets,
6. legt einen **Draft**-Release mit `main.js`, `manifest.json` und
   `styles.css` an; die Notizen stammen aus dem passenden Abschnitt von
   `CHANGELOG.md`.

Danach auf GitHub **Releases → Draft → Edit** die Notizen prüfen und
**Publish release** wählen. Der Draft ist noch kein Release; ohne
Veröffentlichung findet Obsidian ihn nicht.

Falls der Workflow nicht laufen darf, in **Settings → Actions → General →
Workflow permissions** „Read and write permissions“ setzen. Der Workflow
deklariert `contents: write` selbst; die Repository-Einstellung kann ihn
trotzdem blockieren. ✅ (offizielle Anleitung)

### 4.4 Manuell ohne Workflow

```bash
npm run build
# nur den Abschnitt dieser Version aus CHANGELOG.md nach release-notes.md
# kopieren – nicht die ganze Datei, sonst stehen alle Versionen im Release
gh release create 0.1.1.1 \
  --title "0.1.1.1" \
  --notes-file release-notes.md \
  main.js manifest.json styles.css
```

Prüfen:

- Tag ist `0.1.1.1`, nicht `v0.1.1.1`.
- Alle drei Assets sind angehängt und nicht nur verlinkt.
- `manifest.json` im Release hat `version: "0.1.1.1"`.
- `main.js` ist nicht leer (45.336 Bytes bei 0.1.1.1).

## 5. Bei Obsidian einreichen

### 5.1 Voraussetzungen

- GitHub-Konto, das das Repository besitzt.
- Obsidian-Konto.
- Das GitHub-Konto ist im Obsidian-Profil verknüpft; die Directory-Prüfung
  muss die Repository-Inhaberschaft sehen können. ✅
  ([Set up and claim](https://docs.obsidian.md/community-directory/set-up-and-claim))

### 5.2 Ablauf

1. [community.obsidian.md](https://community.obsidian.md) öffnen und mit dem
   Obsidian-Konto anmelden.
2. GitHub-Konto verknüpfen.
3. **Plugins → New plugin**.
4. Repository-URL eintragen:
   `https://github.com/<owner>/excalidraw-relay-sync`.
5. Owner wählen (der eigene Account oder eine Organisation).
6. Die Developer Policies und die Bestätigung zur weiteren Betreuung
   akzeptieren.
7. **Submit**.

Die Directory liest `manifest.json` am **HEAD des Standard-Branches**.
Deshalb muss der Stand vor der Einreichung gepusht sein; ein lokaler Commit
genügt nicht. ✅

Der aktuelle offizielle Ablauf ist das Formular; ein Pull Request an
`community-plugins.json` ist darin nicht vorgesehen und wäre ein veralteter
Weg. ✅ (offizielle Dokumentation, Stand Dezember 2026)

### 5.3 Automatisches Review

Das Review prüft Manifest, Releases, Quellcode und Build. Ergebnisse sind
Error, Warning, Recommendation oder Pass. Fehler werden im Directory angezeigt;
das Plugin ist erst installierbar, wenn die Errors behoben sind. ✅

Typische Punkte für dieses Plugin:

| Prüfung | Erwartung |
|---|---|
| Manifest-Felder | alle Pflichtfelder, `id` ohne `obsidian`, Beschreibung ≤ 250 |
| Release | Tag = Version, drei Assets vorhanden |
| Quellcode | öffentlich, kein obfuscated Code, kein `eval`, keine Secrets |
| Build | `npm run build` erzeugt das Release-`main.js` |
| Netzwerk | keine Requests des Plugins; Relay bleibt separat |
| Mobile | keine Node-/Electron-API, daher `isDesktopOnly: false` |
| Befehle | IDs ohne Plugin-Präfix |

Nach einer Korrektur wird eine **neue Version** veröffentlicht (z. B. 0.1.1);
das Review liest den neuen Stand. Nur die Erstversion wird eingereicht,
Updates laufen über GitHub-Releases. ✅

### 5.4 Nach der Veröffentlichung

- Nutzer installieren über **Einstellungen → Community-Plugins → Durchsuchen**.
- Updates kommen aus GitHub-Releases; die Directory muss nicht erneut
  kontaktiert werden.
- Ankündigung: Obsidian-Forum „Share & showcase“ und Discord `#updates` (dafür
  braucht es die Developer-Rolle). ✅

## 6. BRAT als externer Installationsweg

BRAT kann das Plugin direkt aus dem Repository installieren, sobald ein
Release existiert. Es liest die Repository-Adresse, lädt das Release und legt
den Plugin-Ordner an. ✅ ([BRAT](https://github.com/TfTHacker/obsidian42-brat));
`0.1.1.1` ist wegen `x.y.z` **nicht** als BRAT-Update vorgesehen; für BRAT
bleibt 0.1.1 die installierbare Version. Der Ablauf selbst wurde hier nicht in
Obsidian ausgeführt 🟡.

Das ist der schnellste Weg für Beta-Tester, bevor die Directory-Einreichung
durch ist. Die Release-Assets müssen auch hier stimmen; BRAT ist kein Ersatz
für den Release.

## 7. Checkliste für jede Version

Für 0.1.1.1 sind alle technischen Punkte erfüllt und das Release ist
veröffentlicht; den Stand führt §1. `0.1.1.1` ist bewusst vierstellig und
nicht für die Community-Einreichung gedacht.

- [ ] `npm run typecheck` grün
- [ ] `bun test` grün (208 Root-Tests, 344 inkl. `synqra-relay`, bei 0.1.1.1)
- [ ] `npm run build` grün; `main.js` nicht leer
- [ ] `manifest.json` und `versions.json` haben dieselbe Version
- [ ] `README.md` beschreibt Zweck, Installation, Benutzung und Grenzen
- [ ] `LICENSE` vorhanden
- [ ] keine Tokens, `.env`-Dateien, `node_modules` oder Screenshots mit
      persönlichen Daten im Commit
- [ ] `git status` sauber
- [ ] Repository ist **public**
- [ ] Release-Tag exakt gleich der Manifest-Version
- [ ] Release-Assets `main.js`, `manifest.json`, `styles.css`
- [ ] Manifest am HEAD des Standard-Branches gepusht
- [ ] Draft-Release veröffentlicht, nicht nur angelegt

Nur bei der ersten Einreichung:

- [ ] GitHub-Konto im Obsidian-Profil verknüpft
- [ ] Einreichung abgeschickt und Review-Status geprüft

## 8. Wenn das Review Fehler meldet

| Meldung | Ursache | Lösung |
|---|---|---|
| `invalid identifier` | `id` enthält `obsidian` oder ist ungültig | ID ändern, Version erhöhen, neues Release |
| `manifest version` / `release tag` | Tag ≠ Manifest-Version | Tag neu setzen oder Version erhöhen; Tag ohne `v` |
| `missing main.js` | Asset fehlt | Release neu bauen und Asset anhängen |
| `description too long` | > 250 Zeichen | Manifest kürzen, Version erhöhen |
| Build-Fehler | `npm run build` scheitert | lokal reproduzieren, korrigieren, neu release |
| „unable to verify build“ | Build-Ausgabe passt nicht zum Quellcode | aus dem Tag bauen, `main.js` committen, neu release |

Nach jeder Änderung: Version erhöhen, bauen, committen, taggen, Release
veröffentlichen, im Directory erneut prüfen lassen.

## 9. Was noch offen ist

Abgeschlossen sind Repository, Push, Tag und Release **von 0.1.0, 0.1.1 und
0.1.1.1**; maßgeblich bleibt die Tabelle in §1. 0.1.0 ist für offene Zeichnungen
fehlerhaft, 0.1.1 repariert das, 0.1.1.1 ergänzt die Einstellungen. Offen ist
nur die Einreichung im
Community-Verzeichnis: Sie braucht ein angemeldetes
Obsidian-Konto mit verknüpftem GitHub-Konto. Ohne dieses Konto lässt sich das
Formular in §5 nicht abschicken, und ein Konto für den Nutzer anzulegen ist
keine Aufgabe, die ein Agent übernehmen kann.

Der Weg für spätere Versionen bleibt derselbe:

```bash
npm run build
git add main.js manifest.json versions.json package.json package-lock.json CHANGELOG.md
git commit -m "Release 0.1.1.1"
git tag -a 0.1.1.1 -m "0.1.1.1"
git push origin main
git push origin 0.1.1.1
```

Danach den vom Workflow angelegten Draft prüfen und veröffentlichen
(`gh release edit 0.1.1.1 --draft=false`). Bei Updates entfällt die Einreichung
in §5; Obsidian liest neue Releases selbst. ✅
