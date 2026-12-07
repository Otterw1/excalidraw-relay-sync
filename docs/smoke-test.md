# Obsidian smoke test: log path, clear log, auto-clear

Use a **copy** of a vault with Relay and Excalidraw enabled, and keep **Show
diagnostics** open.

## Setup

1. Create `SynqraSmoke/` and `SynqraSmoke/alt/` in a folder Relay shares.
2. Set **Settings → Synqra Relay → Transport log file** to
   `SynqraSmoke/synqra-relay-log.md`.
3. Turn **Clear log when no drawing is open** off.
4. Run **Synqra Relay: Open transport view**; leave it open.
5. Open an `.excalidraw.md` drawing and draw a rectangle. Wait for `Data lines`
   to rise.

## 1. Path picker switches the open view

1. Click **Transport log file**, then pick `SynqraSmoke/alt` (clear the field
   and type `SynqraSmoke` if the folder list is empty). The file name stays
   `synqra-relay-log.md`.
2. Do not close or reopen the transport view. Expect a "switched" notice and
   `Log file: SynqraSmoke/alt/synqra-relay-log.md`.
3. Click the drawing tab, draw again, and confirm `Data lines` rises.

## 2. Clear log command

1. Close every Excalidraw pane; leave the transport view open. Wait 5 seconds
   so the last line is confirmed.
2. Run **Synqra Relay: Clear transport log**. If it says a line is unconfirmed,
   wait and run it again.
3. Expect a "transport log compacted" notice; `Data lines` drops to one per
   drawing with state (normally `Drawings in log`, which can be higher for an
   empty document); `Pending batches` is 0; unreadable/dropped counts do not
   rise.
4. Reopen the drawing: the scene is intact.
5. Close the transport view and run the command again. It must refuse and
   change nothing.

## 3. Auto-clear when no drawing is open

1. Reopen the transport view and turn on **Clear log when no drawing is open**.
2. Open two drawings and edit both. Close one pane and wait 10 seconds;
   `Data lines` must not collapse while a drawing remains open.
3. Close the last Excalidraw pane and wait 10 seconds. `Data lines` must drop to
   one per drawing with state without running the command.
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
| `Unreadable + dropped` | | | | |
| `Auto-clear` | | | | |

A pass means the path switched without reopening, the clear shrank `Data lines`
without losing the scene, and auto-clear ran only after the last drawing pane
closed. Use **Copy diagnostics** if anything fails.
