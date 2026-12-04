# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

Nothing yet.

## [0.1.0] - 2026-12-04

First release. The plugin is an external Obsidian plugin; it has not been
published in the Obsidian community directory yet.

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

### Known limitations

- Relay merges the drawing file as one text document. Concurrent edits to the
  same Excalidraw element can lose one side; this is not an element-level CRDT.
- Live cursors, remote selections and presence are not available through
  Relay's public API.
- A remote update reloads the whole scene through `setViewData`; selection and
  undo history are not merged.
- The Relay document may adopt the decompressed text only on the next or
  next-but-one save, because `requestSave` reads `getViewData()` before the
  native save.
- No live verification was possible in this environment: Obsidian with Relay
  and Excalidraw, two devices, and the Relay server were not available. See
  `README.md` and `docs/compatibility.md` for the exact list of unexecuted
  checks.
