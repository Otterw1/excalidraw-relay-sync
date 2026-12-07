# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

Nothing yet.

## [0.1.1.1] - 2026-12-07

Patch release for the GitHub release with four new settings. The four-part
version is deliberate and is **not** a valid Obsidian plugin update: the
manifest and Community directory require `x.y.z`. Treat 0.1.1.1 as a manual
GitHub download; 0.1.1 remains the normal installable release until a
semver-compliant version is published.

### Added

- **Auto-decompress all open drawings** (default on). Off limits conversion to
  the focused drawing, so background panes are left untouched but stay
  compressed and unmergeable until focused.
- **Automatic decompress retries** (default 2, range 0–5). Controls how many
  times one path may be re-converted in a session after another client
  compresses it again; `0` disables automatic re-conversion. Transient
  Excalidraw save skips do not consume this budget.
- **Show auto-decompress notices** (default on). Off hides conversion, failure
  and unreadable-dirty-check notices; diagnostics still record the focused
  drawing's last attempt.
- **Show ribbon icon** (default on). Off hides the radio-tower icon; the
  `Show Relay sync diagnostics` command remains available.
- Diagnostics rows `Auto-decompress scope` and `Automatic decompress retries`.

### Changed

- `AutoDecompressor` reads the retry limit through `AutoDecompressDeps` on each
  attempt instead of a fixed constant. The default remains 2; invalid or
  non-finite values fall back to it, and the settings adapter clamps stored
  values to whole numbers from 0 to 5.
- The ribbon icon is added and removed at runtime when the setting changes, not
  only on the next Obsidian reload.

### Verification

- `bun run typecheck`: exit 0.
- `bun test tests/*.test.ts`: 208 root tests, 0 failures, 595 `expect()` calls,
  14 files.
- `bun test` (including `synqra-relay`): 344 tests, 0 failures, 912
  `expect()` calls, 27 files.
- `bun run build`: exit 0, `main.js` 45,336 bytes.
- Obsidian with Relay and Excalidraw: not executed in this environment; the
  new controls are unit-tested at the settings and retry-limit level only.

## [0.1.1] - 2026-12-05

Repairs synchronization for everyone who installed 0.1.0. Version 0.1.0
registered the Excalidraw view type with Relay, which **disabled** Relay's file
sync for open drawings instead of enabling live collaboration. 0.1.1 requests
removal of that registration and relies on Relay's normal idle document/file
sync; Relay does not confirm the result.

### Added

- `RelayTextViewCleanup`: requests removal of the view-type registration left
  behind by 0.1.0 through Relay's public `api.v0.unregisterTextView`.
  Idempotent and bounded to two requests per Relay API object; a new API object
  starts a new pair. The plugin never calls `registerTextView` again. Relay
  returns `void` and persists asynchronously, so diagnostics say
  `requested`, not `removed`.
- Diagnostics rows `Sync mode`, `Legacy view registration` and
  `Live drawing collaboration`, plus `relayApiStatus`/`relayUserName` in the
  status state.
- Status states `Relay sync: Relay API incomplete` and
  `Relay sync: decompress off`.
- `docs/relay-excalidraw-limits.md` with the three source-level blockers,
  upgrade steps and the API this plugin would need for real collaboration.

### Changed

- Synchronization model: Excalidraw saves the file → Obsidian `modify` →
  Relay ingests the text while its document is idle → Relay writes the remote
  text to disk → Excalidraw applies the changed elements to the open scene
  (element-level sync, not a full reload). Documented in README,
  `docs/architecture-analysis.md`, `docs/synchronization-flow.md` and
  `docs/user-guide.md`.
- Diagnostics no longer report a view registration. They report whether removal
  was requested, was unavailable or failed; Relay confirms only the call, not
  the row or the detach.
- The settings tab explains that Relay cannot drive an open drawing live and
  that merges happen on the file text.
- `manifest.json`/`package.json` description no longer promises real-time
  collaboration.

### Fixed

- Open Excalidraw drawings no longer get stuck: Relay's HSM treated
  `DISK_CHANGED` in `active.tracking` with `storeDiskMetadataOnly`, so the
  registration had switched off Relay's own file ingest. Without the
  registration the document stays idle and accepts the saved text.
- Auto-decompress keeps `settings.compress` off in memory only while
  Auto-decompress is enabled and Relay is installed; it no longer depends on a
  removed setting.

### Removed

- `liveSync` setting and its toggle.
- `RelayTextViewRegistration` and its tests; the capability check now requires
  only `unregisterTextView` (`getCurrentUser` is optional and used for
  diagnostics).
- Registration-related status states (`off`, `pending`, `unsupported`,
  `error`) and the `Last registration error` diagnostics row.

### Known limitations

- No live drawing: Excalidraw's autosave calls `save()`, not Relay's patched
  `requestSave()`; `ExcalidrawView.setViewData()` returns early for an already
  loaded file; Relay's roadmap lists Excalidraw collaboration as uncommitted.
- Merging is line-based on JSON text. Concurrent edits to the same element or
  drawing region can lose one side.
- No presence, cursors or selections.
- A remote update is applied element by element; only a long-inactive view
  takes Excalidraw's `full-reload` path. Selection and undo history are not
  merged.
- The two-device runtime path is derived from source but has **not** been
  executed here; see `docs/compatibility.md` §5.

## [0.1.0] - 2026-12-04

First release. The plugin is an external Obsidian plugin; it has not been
published in the Obsidian community directory yet.

> **Broken for open drawings.** The live-view registration described below
> prevented Relay from ingesting the drawing file at all. Do not use 0.1.0;
> upgrade to 0.1.1, which requests removal of the view registration. The
> description is kept as the historical record.

### Added

- Registers the Excalidraw view type (`excalidraw`) with Relay 0.8.12+ through
  Relay's public `api.v0.registerTextView`, so Relay can merge the drawing
  file's text live between collaborators.
- Structural Relay capability check (`api.v0`, `getUsers`, `getCurrentUser`,
  `registerTextView`, `unregisterTextView`) instead of a version check, because
  Relay's public API has no version number to compare.
- Status bar entry with honest states for missing Relay, missing Excalidraw,
  unavailable API, unsupported Relay, registration errors, live sync off,
  compressed drawings, pending registration and active sync.
- Ribbon icon and two commands: `Check the focused drawing's relay
  compatibility` (only shown while a drawing is focused) and `Show Relay sync
  diagnostics`.
- Diagnostics window with Relay API status, present/missing methods, Relay
  user, Excalidraw version, view registration, all plugin settings, the focused
  drawing's storage format and element count, the last auto-decompress attempt,
  and a copy-to-clipboard button.
- `Auto-decompress drawings` (default on): converts the first
  `compressed-json` drawing fence of every open `.excalidraw.md` file to `json`
  by using the same LZString algorithm as Excalidraw, while leaving the rest of
  the note untouched.
- Dirty-view protection: a clean drawing is written through `vault.process`
  with an unchanged-text guard; when exactly one view of a compressed drawing
  is dirty, Excalidraw's own `save(true, true)` is used so unsaved edits are
  kept and the file becomes plain JSON; several dirty views are left alone.
- Live-view re-check immediately before a dirty save, so a second pane opened
  during conversion blocks the write.
- Per-path retry budget for external recompression, transient skips that do not
  consume the budget, and hard failures for corrupt or invalid payloads.
- Session-only override of Excalidraw's `Compress Excalidraw JSON in Markdown`
  setting while Auto-decompress and Live sync are active, including
  re-assertion on every refresh. The plugin never writes the setting and never
  turns compression back on automatically.
- Compressed-drawing warning once per file and session, shown only while Relay
  is actually driving the view type.
- English UI, German technical documentation with explicit evidence markers.

### Fixed

- Compressed drawings no longer remain permanently skipped when Excalidraw
  marks a view dirty because `settings.compress` does not match the file
  format; that view now saves itself through Excalidraw.
- Status and report text no longer claims a file is unreadable when only the
  Excalidraw view has not prepared a save yet; the vault file is read instead.
- Settings loading is total: a missing, hand-edited or foreign `data.json`
  cannot break plugin startup.
- Relay API objects are never cached across a Relay reload; a new
  `system3-relay:api-ready` event re-asserts the registration.

### Known limitations (0.1.0)

- The live-view registration does not work and disables file sync for open
  drawings; fixed in 0.1.1.
- Relay merges the drawing file as one text document. Concurrent edits to the
  same Excalidraw element can lose one side; this is not an element-level CRDT.
- Live cursors, remote selections and presence are not available through
  Relay's public API.
- 0.1.0 expected a remote update to reload the whole scene through
  `setViewData`; that call returns early for an already loaded file, so remote
  changes did not reach the scene. 0.1.1 uses element-level sync instead.
- 0.1.0 expected decompressed text to be adopted only on a later save because
  `requestSave` reads `getViewData()`; without the registration Relay ingests
  the saved file directly, so that delay no longer applies.
- No live verification was possible in this environment: Obsidian with Relay
  and Excalidraw, two devices, and the Relay server were not available. See
  `README.md` and `docs/compatibility.md` for the exact list of unexecuted
  checks.
