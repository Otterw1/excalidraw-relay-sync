# Obsidian smoke test: log path, clear log, auto-clear

Run this in a **copy** of a vault with Relay and Excalidraw enabled. Two
devices are optional; steps marked *(two devices)* need both.

## Setup

1. Create `SynqraSmoke/` and `SynqraSmoke/alt/` inside a folder Relay shares.
2. **Settings → Synqra Relay → Transport log file**: set
   `SynqraSmoke/synqra-relay-log.md`.
3. Run **Synqra Relay: Open transport view** and keep it in the sidebar.
4. Open one `.excalidraw.md` drawing and draw a rectangle. Wait until the
   transport status shows a non-zero `Data lines`.
5. Open **Show diagnostics** and record the setup row below.

## 1. Path picker switches the open view

1. In **Settings → Synqra Relay**, click the **Transport log file** field and
   pick `SynqraSmoke/alt` from the folder suggestions. The file name stays
   `synqra-relay-log.md`.
2. Do **not** close or reopen the transport view.
3. Expected: a notice says the path was switched, the transport status returns
   to `Log loaded: yes`, and diagnostics shows
   `Log file: SynqraSmoke/alt/synqra-relay-log.md`.
4. Draw another rectangle; `Data lines` must rise on the new path.
5. *(two devices)* Point the second device at the same new path, draw on each,
   and confirm both `Applied updates` counters rise.

Record: `Log file`, `View`, `Log loaded`, `Data lines`.

## 2. Clear log command

1. Close every Excalidraw pane, but leave the transport view open.
2. Run **Synqra Relay: Clear transport log**.
3. Expected: notice "transport log compacted. Drawing files are unchanged.";
   `Data lines` drops to the number of drawings that have state, while
   `Drawings in log` stays the same. `Pending batches` is 0 and `Unreadable`
   and `Dropped` do not increase.
4. Reopen the drawing; the scene must be intact and `Data lines` must rise
   again after an edit.
5. Close the transport view, run the command again, and confirm it refuses with
   "open the transport view before clearing the log" and changes nothing.

Record `Data lines`, `Drawings in log`, `Applied updates`, `Pending batches`,
`Unreadable lines`, `Retried lines`, `Dropped lines` before and after.

## 3. Auto-clear when no drawing is open

1. Turn **Clear log when no drawing is open** on.
2. Open **two** drawings and make an edit in each. Confirm at least two data
   lines.
3. Close one drawing pane and wait 10 seconds. `Data lines` must not collapse
   while the other drawing is open.
4. Close the last Excalidraw pane and wait 10 seconds. `Data lines` must drop
   to the compacted count (`Drawings in log`), without running the command.
   Diagnostics must show `Auto-clear: when no drawing is open`.
5. Reopen a drawing; the scene must be intact.

Record after each close: `Data lines`, `Drawings in log`, `Pending batches`,
`Auto-clear`.

## Diagnostics values

| Field | Setup | After path switch | After clear | After auto-clear |
|---|---|---|---|---|
| `Log file` | | | | |
| `View` | | | | |
| `Log loaded` | | | | |
| `Data lines` | | | | |
| `Drawings in log` | | | | |
| `Applied updates` | | | | |
| `Pending batches` | | | | |
| `Unreadable lines` | | | | |
| `Retried lines` | | | | |
| `Dropped lines` | | | | |
| `Auto-clear` | | | | |

A pass means the path switches without reopening, the clear shrinks `Data lines`
without losing the scene, and auto-clear runs only after the last drawing pane
closes. Capture the diagnostics text with **Copy diagnostics** if anything
fails.
