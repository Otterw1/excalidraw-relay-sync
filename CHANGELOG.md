# Changelog

Notable changes to Synqra Relay. The plugin has no tagged release yet.

## [0.1.1] - Unreleased

### Added

- **Transport log file** accepts a typed vault path and now suggests vault
  folders; picking one keeps the current log file name and switches an
  already-open transport view immediately.
- **Clear transport log** command and settings button. Compaction replaces the
  append-only history with one full-state Yjs line per drawing, so the file
  stays small without dropping the current scene or touching drawing files.
- **Clear log when no drawing is open** (default on). Compaction runs three
  seconds after the last Excalidraw pane on this device closes, once a drawing
  has been opened in the session; startup alone does not rewrite the log.

### Changed

- The repository's main branch now carries Synqra Relay. The earlier
  non-Synqra `excalidraw-relay-sync` plugin lives on the `relay-sync` branch.
