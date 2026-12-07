# Changelog

Notable changes to Synqra Relay. The plugin has no tagged release yet.

## [0.1.1] - Unreleased

### Added

- **Local backups before every compaction and restore.** The whole log is
  written to `<config>/plugins/synqra-relay/backups/`, read back byte for byte,
  and the five newest copies per source log are kept. A backup that cannot be
  verified cancels the operation, so the log is never rewritten unbacked.
- **Verified compaction and rollback.** Snapshot lines are replayed into fresh
  Yjs documents and compared by state vector against the live drawings before
  the log is touched. After the replacement the view must hold exactly the
  compacted text; otherwise the previous text is restored and checked again.
  A clear is cancelled if a local stroke or the view text changes while the
  backup is written. A remote update that arrives during the backup is kept
  even when a resync removes its line, because the snapshot is rebuilt from
  the drawings after the backup.
- **Merge-aware restore**, through the **Restore transport log from backup**
  command and the **Restore from backup** chooser in settings. Restore appends
  only the records the current log is missing, keeps the current text as a
  prefix so Relay sees an insertion, writes a pre-restore backup first, and
  applies the restored records to open drawings immediately. Records with
  unusable Yjs bytes are skipped rather than appended; a backup with none left
  is reported as unreadable. A second restore of the same backup is a no-op.
  The chosen copy is kept even when retention would trim it, so a failed
  restore can be retried; the folder can hold six copies until the next
  backup. Copies taken from a different log path are marked in the chooser,
  because merging them can bring back old drawing state.
- **Transport log file** accepts a typed vault path and now suggests vault
  folders; picking one keeps the current log file name and switches an
  already-open transport view immediately.
- **Clear transport log** command and settings button. Compaction replaces the
  append-only history with one full-state Yjs line per drawing, so the file
  stays small without dropping the current scene or touching drawing files.

### Changed

- **Auto-clear is now off by default.** It rewrites a shared log and cannot see
  other devices, so enabling it now asks for confirmation. When enabled it
  still runs three seconds after the last Excalidraw pane closes, and only on a
  device that opened a drawing this session. A configuration saved under the
  previous default is migrated to off once, with a notice; an explicit
  re-enable after the warning is kept.
- The clear notices now say that the previous log was backed up locally.
- A clear or restore attempted while another is running now says so, and a
  backup file that exists but cannot be read is reported in the restore
  chooser and in diagnostics instead of disappearing.
- The repository's main branch now carries Synqra Relay. The earlier
  non-Synqra `excalidraw-relay-sync` plugin lives on the `relay-sync` branch.
