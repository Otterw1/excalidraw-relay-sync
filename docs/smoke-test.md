# Obsidian smoke test: log path, clearing, backups and restore

Use a **copy** of a vault with Relay and Excalidraw enabled, and keep **Show
diagnostics** open.

## Setup

1. Create `SynqraSmoke/` and `SynqraSmoke/alt/` in a folder Relay shares.
2. Set **Settings → Synqra Relay → Transport log file** to
   `SynqraSmoke/synqra-relay-log.md`.
3. Leave **Clear log when no drawing is open** **off** (the default).
4. Run **Synqra Relay: Open transport view**; leave it open.
5. Open an `.excalidraw.md` drawing and draw a rectangle. Wait for `Data lines`
   to rise, then wait about 5 seconds so the last line is confirmed.

## 1. Path picker switches the open view

1. Click **Transport log file**, then pick `SynqraSmoke/alt` (clear the field
   and type `SynqraSmoke` if the folder list is empty). The file name stays
   `synqra-relay-log.md`.
2. Do not close or reopen the transport view. Expect a "switched" notice and
   `Log file: SynqraSmoke/alt/synqra-relay-log.md`.
3. Click the drawing tab, draw again, and confirm `Data lines` rises.

## 2. Clear log command, backup and refusal

1. Close every Excalidraw pane; leave the transport view open. Wait 5 seconds
   so the last line is confirmed.
2. Run **Synqra Relay: Clear transport log**. If it says the log is still
   settling, wait and run it again.
3. Expect "transport log compacted; the previous log is backed up locally";
   `Data lines` drops to one per drawing with state (normally `Drawings in
   log`, which can be higher for an empty document); `Pending batches` is 0;
   unreadable/dropped counts do not rise.
4. Reopen the drawing: the scene is intact.
5. In **Settings → Synqra Relay → Backups**, click **Choose backup...**. There
   must be at least one entry marked "before a clear", with a record count and
   size. Cancel the chooser.
6. Close the transport view and run the command again. It must refuse and
   change nothing.

## 3. Auto-clear when no drawing is open

1. Reopen the transport view. Turn on **Clear log when no drawing is open**:
   a confirmation modal must appear. Cancel it once and confirm the toggle
   stays off; turn it on again and confirm.
2. Open two drawings and edit both. Close one pane and wait 10 seconds;
   `Data lines` must not collapse while a drawing remains open.
3. Close the last Excalidraw pane and wait 10 seconds. `Data lines` must drop to
   one per drawing with state without running the command, and a new "before a
   clear" backup must appear in the chooser.
4. Reopen a drawing: the scene is intact.
5. Turn the setting off again after the test.

## 4. Merge-aware restore

1. Open the backup chooser and **Merge** the newest "before a clear" entry.
   Expect a "merged N record(s) from the backup into the log; the current log
   was kept" notice; `Data lines` rises by N, the scene is unchanged, and
   unreadable/dropped counts do not rise.
2. Merge the same backup again. Expect "the log already contains every usable
   record in that backup" and an unchanged `Data lines`.
3. Close the transport view, then run **Restore transport log from backup**.
   It must refuse because the view is not loaded.
4. Reopen the view and the drawing: the scene is still intact.

## Diagnostics to record

| Field | Setup | Path switch | Clear log | Auto-clear | Restore |
|---|---|---|---|---|---|
| `Log file` | | | | | |
| `Log loaded` | | | | | |
| `Data lines` | | | | | |
| `Drawings in log` | | | | | |
| `Applied updates` | | | | | |
| `Pending batches` | | | | | |
| `Unreadable + dropped` | | | | | |
| `Auto-clear` | | | | | |
| `Backups` | | | | | |
| `Latest backup` | | | | | |

A pass means the path switched without reopening, every clear wrote a backup
before shrinking `Data lines` without losing the scene, auto-clear ran only
after the last drawing pane closed and after its confirmation, and a merge
restore added the backup's missing records without changing the current scene
or duplicating records on a second merge. Use **Copy diagnostics** if anything
fails.
