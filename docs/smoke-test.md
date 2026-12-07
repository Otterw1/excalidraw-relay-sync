# Obsidian smoke test: log path, clear log, auto-clear

Use a **copy** of a vault with Relay and Excalidraw enabled. Keep **Show
diagnostics** handy.

## Setup

1. Create `SynqraSmoke/` and `SynqraSmoke/alt/` in a folder Relay shares.
2. **Settings → Synqra Relay → Transport log file**: set
   `SynqraSmoke/synqra-relay-log.md`.
3. Run **Synqra Relay: Open transport view** and leave it open.
4. Open one `.excalidraw.md` drawing and draw a rectangle. Wait for
   `Data lines` to rise, then record the setup column.

## 1. Path picker switches the open view

1. In settings, click **Transport log file**. Pick `SynqraSmoke/alt` from the
   folder list (clear the field and type `SynqraSmoke` if the list is empty).
   The file name stays `synqra-relay-log.md`.
2. Do **not** close or reopen the transport view.
3. Expected: a notice says the path switched; diagnostics shows
   `Log file: SynqraSmoke/alt/synqra-relay-log.md` and `Log loaded: yes`.
4. Click the drawing tab, draw again, and confirm `Data lines` rises.
5. *(two devices)* Point the second device at the same new path and confirm
   both `Applied updates` counters rise when either side draws.

## 2. Clear log command

1. Close every Excalidraw pane; leave the transport view open. Wait 5 seconds
   so the last line is confirmed.
2. Run **Synqra Relay: Clear transport log**. If it says a line is still
   unconfirmed, wait and run it again.
3. Expected: a "transport log compacted" notice; `Data lines` drops to one per
   drawing with state (`Drawings in log`); `Drawings in log` is unchanged;
   `Pending batches` is 0; unreadable/retried/dropped counts do not rise.
4. Reopen the drawing: the scene is intact.
5. Close the transport view, run the command again, and confirm it refuses with
   "open the transport view before clearing the log" and changes nothing.

## 3. Auto-clear when no drawing is open

1. Turn **Clear log when no drawing is open** on.
2. Open **two** drawings and edit both. Close one pane and wait 10 seconds;
   `Data lines` must not collapse while a drawing remains open.
3. Close the last Excalidraw pane and wait 10 seconds. `Data lines` must drop
   to `Drawings in log` without running the command.
4. Reopen a drawing: the scene is intact.

## Diagnostics to record

| Field | Setup | Path switch | Clear log | Auto-clear |
|---|---|---|---|---|
| `Log file` | | | | |
| `Log loaded` | | | | |
| `Data lines` | | | | |
| `Drawings in log` | | | | |
| `Applied updates` | | | | |
| `Pending batches` | | | | |
| `Unreadable lines` | | | | |
| `Dropped lines` | | | | |
| `Auto-clear` | | | | |

A pass means the path switched without reopening, the clear shrank `Data lines`
without losing the scene, and auto-clear ran only after the last drawing pane
closed. Use **Copy diagnostics** if anything fails.
