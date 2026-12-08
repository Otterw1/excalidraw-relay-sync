# Synqra Relay

An **Excalidraw-only** fork of
[Synqra](https://github.com/MaksVyte/Synqra-obsidian) (MIT, version 0.1.7,
commit `e6ae5f2`). Its Excalidraw engine uses Relay's public text-view API
instead of Synqra's own WebSocket server. Notes stay with Relay's own
collaboration; this plugin does not bind Markdown editors.

> **Status: 0.1.1, unpublished.** A two-client run reported that live updates
> work but are slow. This revision removes every avoidable delay on the
> plugin's side (see **Latency**) and adds a fake-Obsidian harness for the
> binding's batching and lifetime and for log provisioning. It has not been
> re-tested on two clients since. The code is typechecked and unit-tested
> against an in-memory log sink and a fake Obsidian API, not against Relay.
> Keep testing in a copy of a vault, and use the checklist below before calling
> a run verified.

> **Repository layout:** this is the main branch and contains Synqra Relay. The
> earlier non-Synqra `excalidraw-relay-sync` plugin is preserved on the
> `relay-sync` branch.

## Why this shape

Relay's public plugin API is exactly four methods (`relay-plugin-api.d.ts`,
`src/PublicAPI.ts`):

```ts
getUsers(): User[];
getCurrentUser(): User | null;
registerTextView(pluginId: string, viewType: string): void;
unregisterTextView(pluginId: string, viewType: string): void;
```

There is no document, content, update or presence channel. The only public
**bidirectional** channel is `registerTextView`: Relay attaches to every open
`TextFileView` whose view type is registered and patches that instance's
`setViewData` and `requestSave`
(`src/LiveViews.ts`, `src/TextViewPlugin.ts`, `src/TextViewRegistry.ts`).
This is the same path Relay uses for Kanban and other non-Markdown text views;
for them `TextViewPlugin.install()` patches only those two instance methods and
does not require a CodeMirror editor.
Synqra's own transport is a Yjs WebSocket protocol (`src/syncManager.ts`,
`src/muxProtocol.ts`), which cannot run over those four methods.

So this fork keeps Synqra's element engine and replaces only the transport:

1. One Markdown file in a Relay-shared folder holds an append-only log of Yjs
   updates, one base64 line per update.
2. A custom `TextFileView` (`synqra-relay-transport`) shows that file and is
   registered with Relay through `registerTextView`.
3. Local Excalidraw changes become Yjs updates, are batched, appended to the
   view, and saved through Relay's patched `requestSave`. Relay merges the text
   and sends it to the other client.
4. The other client receives the merged text through `setViewData`, applies the
   Yjs updates to its per-drawing document, and reconciles the open scene.

This is **not** Synqra's note collaboration, not live cursors, and not Relay's
document API. It uses only the public text-view channel.

### What is deliberately missing

| Synqra feature | In this fork | Why |
|---|---|---|
| Markdown live editing + multi-cursor | no | Relay already syncs notes; a second CM6 binding would compete with Relay's own view |
| Excalidraw live elements | **yes**, via the log | the log carries a `Y.Map("excalidraw_elements")` per drawing |
| Server URL / password / room / admin | no | no server exists |
| Manifest, file ops, background sync | no | Relay owns file sync |
| Awareness / remote cursors | no | no awareness channel in Relay's public API |
| Presence list | no | only a user directory is exposed, not who is where |

## How a change travels

```text
Excalidraw view
  └─ Y.Map("excalidraw_elements")        (Synqra's element model)
       └─ Yjs update (batched, at most 50 ms)
            └─ log line appended to the transport view
                 └─ Relay patches requestSave → one Y.Text("contents") in Relay
                      └─ Relay server → other device
                           └─ Relay calls setViewData with the merged text
                                └─ RelayTransport applies the Yjs updates
                                     └─ reconcileExcalidrawElements → updateScene
```

The drawing file itself is still written by Excalidraw and synced by Relay's
normal file sync. The log is the low-latency channel; the file is the durable
one. The plugin never writes the drawing file on a remote update, so there is
no second writer and no echo loop. It asks Excalidraw to save once when it lets
go of a view (switching files or unloading).

### Latency

The plugin's own path is bounded, not instant: the binding notices a scene
change within 40 ms, the transport batches for at most 50 ms, and a completed
stroke is flushed immediately on pointer-up. One incoming Relay text update is
applied to the scene once, not once per log line. After the initial load, only
the newly appended log suffix is parsed; a rewritten or interleaved text falls
back to a full parse. If Relay's resync replaces the text and loses a local
line, the transport re-appends it after 100 ms instead of waiting for the
1.5 s confirmation timer.

Everything after the append belongs to Relay: its text-view CRDT, the server
round trip, and delivery to the other device. The public API exposes no timing
for that leg, so total latency cannot be promised from here.

Use the counters to see which leg is slow:

- **`Applied updates` rises promptly but the canvas changes late.** The log
  arrived; the wait is in Excalidraw or Relay's drawing-file sync. Make sure the
  other device has this plugin enabled: without it, only the drawing file
  carries changes, at Excalidraw's save cadence, not the log's.
- **`Applied updates` itself rises late.** The wait is Relay's text sync. Check
  that both transport views show `<relay name> (connected)` and that the log is
  inside a shared folder.
- **Local `Data lines` rises but the other side's `Applied updates` stays put.**
  Relay did not attach the view or is offline; see the failure table.

The log grows with every batch, and so does the text Relay diffs and sends. A
long session is slower than a fresh log. The plugin can compact the log to one
full-state line per drawing a few seconds after the last Excalidraw pane closes
(**Clear log when no drawing is open**, off by default), and **Synqra Relay:
Clear transport log** forces the same rewrite at any time. A verified local
backup is written before either, and a rewrite that does not verify is rolled
back.

## Requirements

- Obsidian **1.8.7** or newer (the minimum declared by Excalidraw 2.29.4;
  Relay 0.8.12 itself declares 1.6.6).
- [Relay](https://github.com/No-Instructions/Relay) with the transport log
  inside a **shared folder**. Relay's API cannot report which folders are
  shared; this is a manual requirement.
- [Excalidraw](https://github.com/zsviczian/obsidian-excalidraw-plugin) 2.29.4
  (the version whose public `excalidrawAPI`, `save` and view type this fork
  targets).
- Both devices run this plugin for live element updates. A device running only
  Relay + Excalidraw still receives the drawing through Relay's file sync, with
  the usual save latency.
- The checklist uses `.excalidraw.md` drawings. A `.excalidraw` file is a Relay
  **attachment**, so its drawing-file sync also needs attachment storage; the
  transport log is still a Markdown document. Test `.excalidraw` separately.

## Install

```text
<vault>/.obsidian/plugins/synqra-relay/
├── main.js
├── manifest.json
└── styles.css
```

Build `main.js` with `npm run build`, copy the three files, reload Obsidian and
enable **Synqra Relay**. Then:

1. In **Settings → Synqra Relay**, set **Transport log file** to a Markdown
   file inside a folder Relay shares. Type the path or pick a vault folder from
   the suggestion list; the current file name is kept. Do this before opening
   the transport view. If that file is missing at startup, the plugin looks for
   a moved copy before it creates a new one (see below).
2. Run **Synqra Relay: Open transport view**. It opens in the right sidebar.
3. Keep that view open. Closing it stops live updates.
4. Draw in an `.excalidraw.md` file and open the same drawing on the second
   device. A `.excalidraw` file works as a drawing, but it is a Relay
   attachment and needs attachment storage; the checklist below tests the
   `.excalidraw.md` path.

### Moving the log

The plugin stores only the path. When that path is missing or holds only a
stale header at startup, it looks for another Markdown file in the vault with
the same name that opens with the transport header
(`<!-- synqra-relay transport v1 ... -->`). If exactly one such file exists,
the plugin adopts it, updates **Transport log file**, and shows a notice. Moving the log to another folder therefore keeps its history
instead of creating a second, empty log at the old path.

Keep the file name; a rename is not detected. If several same-name logs exist,
the plugin refuses to guess and asks you to set the right path in settings; it
does not create another log. The adopted file must still be inside a folder
Relay shares. A header-only file left at the old path by an earlier reload does
not block adoption: the moved log replaces it in the setting, and the stray
file is left untouched. Among same-name candidates, the one with actual
records wins over header-only strays; two record-bearing logs are still
ambiguous. A configured file that lacks the transport header is refused rather
than appended to, so a mistyped path cannot corrupt a note.

A configured file that already contains records is used as-is: the plugin
cannot tell a moved original from a regenerated copy with records. If an
earlier regeneration left a full log at the old path, set **Transport log
file** to the moved log once; later moves are followed automatically.

A view that has not loaded its file yet, or whose content was cleared for a
file switch, is never allowed to overwrite the log. An early close or a plugin
reload therefore cannot replace a full log with an empty one.

### Log size, clearing and backups

Every batched update appends a line, so the text Relay diffs grows with the
session. Compaction replaces that history with the transport header plus one
full-state Yjs update per drawing. Yjs updates are idempotent, so a client that
already has the history applies the snapshot as a no-op; a client that starts
from the compacted text rebuilds the same elements. Drawing files are not
touched.

A clear rewrites a shared document, so it is deliberately conservative:

- **Clear log when no drawing is open** is **off by default**. When enabled, it
  runs three seconds after the last Excalidraw pane on this device closes, only
  after a drawing has been opened this session. It is skipped while a line is
  unconfirmed or the transport view is closed or still loading. Turning it on
  asks for confirmation.
- Before anything is replaced, the whole log is written to a local backup under
  `<config>/plugins/synqra-relay/backups/` and read back byte for byte. If that
  verification fails, the clear does not happen.
- The compacted text is verified against the live Yjs documents: each snapshot
  line is replayed into a fresh document and its state vector must equal the
  source. If the view does not hold exactly the compacted text after the
  replacement, the previous text is put back and checked. When even that
  rollback cannot be verified, the plugin says so and points to **Restore from
  backup**.
- A local stroke or any change to the view text while the backup is being
  written cancels the clear. A remote update whose line a resync removes is
  still kept, because the snapshot is rebuilt from the drawings after the
  backup rather than from the pre-backup text.
- **Synqra Relay: Clear transport log** and the **Clear log** button run the
  same sequence immediately. The transport view must be open and loaded.
- Five backups per source log are kept, newest first. A restore keeps the
  copy it is restoring even when retention would drop it, so the folder can
  briefly hold six until the next backup. They live in this
  plugin's configuration folder, which normally sits outside every folder Relay
  shares; the plugin cannot verify which folders those are, so do not share the
  configuration folder. Relay carries only files inside the folders it shares.
  They are plain text, like the log itself, and removing the plugin removes
  them.

**Restore is merge-aware.** It never writes a backup over the current log. It
appends only the records the current log is missing, keeps the current text as
a prefix (Relay sees an insertion), writes a pre-restore backup first, and
applies the appended records to the open drawings immediately. Run **Synqra
Relay: Restore transport log from backup** or use **Restore from backup** in
settings; the chooser lists the timestamp, reason, record count and size, and
marks a copy taken from a different log path as **from a different log path**.
Such a merge adds that log's old drawing state to this one, so use it only to
recover that log. A restore is refused while a line is unconfirmed, just like a
clear.

**Other devices still cannot be observed.** Default-off is the multi-device
protection: a deliberate clear is your statement that the other clients are
idle. Local backups make a mistaken clear recoverable on this device, but they
cannot recover an edit that existed only in another device's unsent Relay
buffer. The log now repairs its own unsent history: each drawing is summarised
with its Yjs delete set, and an edit, tombstone or pending update whose line a
resync removed is published again from this device's copy. That recovers the
losses a resync can cause on a device that still holds the state, including the
tombstone that used to resurrect a deleted element. It does not make a clear
safe: a clear on another device can still replace the log before that device
repairs it. Epochs, acknowledgements and the fenced clear are still designed,
not shipped, in [docs/compaction-protocol.md](docs/compaction-protocol.md).
The rules above still apply.

A compaction does not shrink the drawing files and does not remove elements:
the current scene and its tombstones stay in the snapshot. It does remove the
append-only history, so even a restored backup cannot bring back a change that
never reached a drawing file or another device.

## Two-client test checklist

This is the gate. "Built and unit-tested" is not "working"; this checklist is
what turns one into the other. Run it on two devices. Two Obsidian windows on
one machine do not exercise Relay's transport.

### 0. Prepare the test vault

- [ ] **Copy the vault.** Test the copy, not the only copy, and keep a ZIP
  backup. The log carries base64 drawing data and a bad test can leave a
  confusing scene.
- [ ] Both devices run Obsidian 1.8.7+, Relay 0.8.12+, Excalidraw 2.29.4+ and
  the same `main.js`, `manifest.json` and `styles.css`.
- [ ] Both devices are signed in to Relay. Ideally use two Relay users: A owns
  the relay, B joins with its share key. The same account on two devices is a
  weaker smoke test.
- [ ] A folder named `SynqraRelayTest` is added to the relay on A and joined on
  B. Both devices show it as a shared, connected Relay folder.
- [ ] Turn off every other file sync for the test copy (Obsidian Sync, iCloud,
  Dropbox, Syncthing, ...). If another sync writes `SynqraRelayTest`, a
  "working" result may come from that sync instead of Relay.
- [ ] In **Settings → Synqra Relay**, set **Transport log file** to a
  **fresh** path such as `SynqraRelayTest/synqra-relay-log-run1.md` on both
  devices. Do not reuse a path from an earlier run: Relay may still hold a
  document for it. Leave **Open transport view on startup** on.
- [ ] Never open the log as a normal note and never type in it. It must stay in
  the custom transport view.
- [ ] Relay's own **satellite button** in the transport view header is the
  external attachment gate. Hover it and read the tooltip; it must say
  `<relay name> (connected)`. It is Relay's view action, not this plugin's UI.
  A missing or disconnected button means Relay did not attach the log, so the
  transport counters below prove nothing.

### 1. Establish a clean shared log

1. On B, disable the **Synqra Relay** plugin (not Relay itself) in
   **Settings → Community plugins**. Leave Relay enabled. On A, leave Synqra
   Relay enabled.
2. Close the transport view on both devices (close the sidebar tab), then
   **quit and reopen Obsidian on both.** The plugin keeps parsed documents for
   the session; without a restart, an old in-memory log can survive into the
   new run and `Drawings` will not return to 0.
3. Start A first. With **Open transport view on startup** on, its view opens by
   itself; otherwise run **Synqra Relay: Open transport view**. A creates the
   fresh log. Hover Relay's satellite button and wait for
   `<relay name> (connected)`.
4. Start B with Synqra Relay still disabled. Wait until
   `SynqraRelayTest/synqra-relay-log-run1.md` appears in B's file explorer. That
   file came from Relay; B's disabled plugin did not create it.
5. Enable **Synqra Relay** on B. Its transport view opens and loads the synced
   file (or run **Open transport view**). Hover the satellite button and wait
   for `<relay name> (connected)`.
6. Expected on both: the view says `Log loaded: yes`, `Data lines: 0`,
   `Drawings: 0`; the status bar says `Synqra Relay: log open, 0 drawings`.
   Diagnostics show **API: available**, **Text-view registration: requested**
   and **View: open**.

If you reuse a path, delete the log on A, wait for the deletion to reach B,
quit and reopen both, then start A before B. A fresh path is more reliable
because Relay may retain a document for a deleted path.

If A cannot create the file, or B never receives it, stop and fix the shared
folder first. The rest of the checklist cannot prove anything.

### 2. Seed one drawing from A

1. On A only, create `SynqraRelayTest/Test.excalidraw.md`. Draw one rectangle,
   label it `A1`, and let Excalidraw save (wait for its save indicator, or press
   `Ctrl/Cmd+S`).
2. Wait until B sees the drawing file in the file explorer. Do **not** open it
   on B yet.
3. On B, open `Test.excalidraw.md`.
4. Expected on B: the rectangle is visible, and diagnostics show `Data lines`
   ≥ 1, `Drawings in log` ≥ 1 and `Applied updates` ≥ 1. The file alone could
   show the rectangle; the log counters are what show replay.

### 3. Core delivery checks

Record B's `Applied updates` from **Show diagnostics** (or a glance at the
transport view) before each check. Do not reopen or reload the drawing during a
check: the point is to watch an open view change. Keep the drawing pane open on
both devices; switching to a note or to the transport view keeps it bound, but
closing the pane unbinds it. Read the transport view's live status block, or
close and reopen **Show diagnostics** for each snapshot: the modal does not
update itself.

| # | Do this | Pass when |
|---|---|---|
| **T1** A → B | Both drawings and both transport views are open. On both, confirm Relay's satellite button reads `<relay name> (connected)`. On A, draw a new ellipse. Poll B for up to 10 s. A line that Relay rewrites before its save guard exits is re-appended within about 100 ms; the 1.5 s timer is only a fallback. Inspect B without reloading the drawing or reopening the transport view (opening **Show diagnostics** is fine). | The satellite stays connected, B shows the ellipse **and** B's `Applied updates` increased; after the merge settles, `Data lines` also increased. If only the canvas changed, that was Relay's normal file sync, not this plugin; it is not a pass. A counter increase while the satellite is missing or disconnected is not evidence either: Obsidian may have reloaded the log from disk. |
| **T2** B → A | Repeat T1 in the other direction with a new star on B, including the connected-satellite check on both. | A shows the star **and** A's `Applied updates` increased while the satellite stayed connected. |
| **T3** Concurrent different elements | Confirm both satellites are connected. Within about 1 s, draw a rectangle on A and an ellipse on B. Wait up to 10 s. | Both scenes contain both new elements, both `Applied updates` counts increased while the satellites stayed connected, and after another 10 s both transport views report the same `Data lines`. |
| **T4** Same element conflict | Confirm both satellites are connected. Both show the same rectangle. A moves it while B changes its color, as close together as possible. Wait up to 10 s. | Both devices show the same final rectangle, with the same position and color, and the satellites stayed connected. One edit may be lost; that is expected because one element is one Y.Map value. Divergence is a failure. |
| **T5** Deletion | On A, delete the rectangle. Confirm both satellites are connected, then poll B for up to 10 s. | B removes it without reopening, and B's `Applied updates` increased while the satellite stayed connected. Reopen B's drawing; the rectangle must not return. |
| **T6** Closed transport view | Close B's transport view; B's status must say `transport closed` and the satellite button disappears. Draw a star on A and wait 10 s. Reopen B's transport view and wait for the satellite; the drawing pane should still be open and bound. | While B's view is closed, B's `Applied updates` does **not** change. (B's canvas may still update from Relay's file sync; that is not the log path.) After reopening and clicking the drawing tab, the satellite reads connected, the log loads, `Applied updates` catches up and the scenes match. |
| **T7** Restart | Before quitting, confirm both diagnostics show no `Unreadable` or `Dropped` lines. Quit and reopen Obsidian on both; open both transport views and the drawing, then click each drawing tab so it is active. | Both report the same `Data lines`; the drawing is unchanged; the satellites read connected; one more edit on A still reaches B live. (Counters reset on restart, so the pre-quit check is the one that counts.) |
| **T8** Negative control (recommended) | On B only, change the transport log path to a folder **outside every Relay-shared folder**, e.g. `NotShared/synqra-relay-log-b.md`, and run **Open transport view**. Confirm in Relay settings that no shared folder contains `NotShared`. If the vault root is the only shared folder, skip T8 or use a separate test vault whose root is not shared. Draw on A and wait 10 s. Then revert B's path and reopen the shared log. | B's satellite button disappears, and B's `Applied updates` does **not** increase while pointed at the unshared file. Its `Data lines` may rise once because B's own drawing is seeded into that local file; ignore that. After reverting, the satellite returns and `Applied updates` catches up. If B receives A's lines from an unshared file, something else is syncing it and the test setup is invalid. |
| **T9** Read-only share (optional) | With the shared log already on B, make B a read-only member (if your Relay plan supports it) and draw on B. Wait about 10 s. | B's `Dropped lines` rises after retries and A receives no B element through the log. Relay may or may not render the satellite in reader mode depending on its version, so use `Dropped` here, not the satellite. The drawing file may still fail to save through Relay; that is a limitation, not a live-update pass. |

### Recording a T1/T2 latency run

Use this when the question is whether the remaining delay is Relay's text leg
or the drawing file's own save/sync. Counters reset on reload; record them, do
not compare across a restart.

1. Install the same `main.js`, `manifest.json` and `styles.css` on both
   devices. Quit Obsidian completely before copying on Windows; a running app
   keeps `main.js` open.
2. In **Settings → Synqra Relay**, set both devices to the same **fresh** path
   inside a folder Relay shares, for example
   `SynqraRelayTest/synqra-relay-log-run2.md`. Do not rely on moved-log
   adoption for a timed run. If a header-only file from an earlier run sits at
   the old path, leave it alone; the explicit path is what matters. For a fresh
   path, run section 1 first with B's plugin disabled until A's log appears on
   B; otherwise B can create an empty file before Relay delivers A's.
3. Quit and reopen Obsidian on both so the counters start at zero. Start A,
   then B. On both, open the drawing and the transport view, and click the
   drawing tab so it is active. Hover Relay's satellite button on the
   transport view; it must read `<relay name> (connected)`.
4. On the receiving device, run **Show diagnostics** and record the "before"
   row, then close it. The modal is a snapshot and does not update itself.
5. On the sending device, draw one ellipse. Start a stopwatch when the stroke
   ends.
6. On the receiver, reopen **Show diagnostics** for each reading (or watch the
   transport view's live status block) and note the seconds until
   **`Applied updates`** rises and the separate seconds until the canvas shows
   the ellipse.
7. Wait until both transport views report the same **`Data lines`** (up to
   10 s), then record the "after" reading and the sender's `Data lines`.
8. Repeat in the other direction with a star: T2.

| Reading | T1 before | T1 after | T2 before | T2 after |
|---|---|---|---|---|
| Receiver `Applied updates` | | | | |
| `Data lines` on sender / receiver | | | | |
| `Retried lines` | | | | |
| `Dropped lines` | | | | |
| `Unreadable lines` | | | | |
| `Pending batches` | | | | |
| satellite connected throughout? | | | | |
| seconds until `Applied updates` rose | | | | |
| seconds until the canvas changed | | | | |

What the two timings mean:

- **`Applied updates` rises within about a second and the canvas changes at the
  same moment.** The transport leg is healthy. Any visible delay after that is
  the drawing file's own save/sync, not the log.
- **`Applied updates` rises, but the canvas does not.** The log arrived; the
  wait is in reconciliation, `updateScene` or Excalidraw rendering. Record
  whether the drawing pane is open and active, and any console warnings.
- **`Applied updates` rises late (seconds).** Relay's text leg is the delay:
  its CRDT merge, server round trip and `setViewData` delivery. The plugin's
  own budget before the append is at most 40 ms detection + 50 ms batching.
- **The canvas changes, but `Applied updates` does not.** That was Relay's
  drawing-file sync, not this plugin. It is not a pass.
- **`Data lines` grows, but `Applied updates` stays flat.** The records were
  already seen or unreadable; check `Unreadable lines`.
- **`Retried lines` rises.** Relay rewrote the text before its tracking flag
  was set and a line was re-appended; that costs about 100 ms, not seconds.
- **`Pending batches` stays above 0.** The view is not accepting lines; it is
  closed or not loaded.

The run passes only when `Applied updates` increased **and** both `Data lines`
converged, with the satellite connected throughout.

**Pass gate:** the live path is observed working only when T1–T7 pass (T8 and
T9 as available), each live check has Relay's satellite button reading
`<relay name> (connected)`, no check except T9 reports dropped or unreadable
lines (T9's drop is the expected read-only result), and both transport views
converge on the same `Data lines`. Two matching canvas screenshots are not
enough: Relay's file sync can produce that without this plugin.

### 4. If something fails

| Symptom | What it means | Check |
|---|---|---|
| `Relay not found` | `api.v0` is not published | Relay is installed, enabled, version ≥ 0.8.12 and has fired `system3-relay:api-ready`; reload Obsidian. |
| `Relay registration missing` | `registerTextView` is missing or returned false | Relay version (≥ 0.8.12); reload Relay. The console shows `[Synqra Relay] registering the transport view failed` only if the call threw. |
| `transport closed` | The sidebar view is not open | Run **Open transport view** and keep it open. |
| No Relay satellite button, or it says disconnected | Relay did not attach the log | The log is outside a shared folder, Relay is logged out or offline, the folder is read-only, or registration is missing. Fix the folder/login first; local counters are not delivery evidence. |
| `loading log` never clears | The view did not load the file | Check the path, that it is a `.md` file and that the file exists; reopen the view. |
| No new `Data lines` on A while drawing | The drawing is not bound to the transport | Click the drawing tab to rebind it; reopen the pane if it was closed. Confirm Excalidraw 2.29.4 and check the console for binding warnings. |
| A's `Dropped lines` rises | Relay attached and then discarded lines after retries | The folder is read-only, or Relay's resync keeps overwriting the line. Check folder permissions and Relay's own status. |
| A's counters rise, B's `Applied updates` stays 0, A's `Dropped` stays 0 | Relay never attached; the line stayed in A's local view and looked confirmed | The log is probably outside a shared folder. Check the configured path and the folder's Relay membership; A's local `Data lines` is not proof of delivery. |
| B's `Applied updates` rises but the canvas does not | The log arrives; reconciliation or `updateScene` does not | Keep the drawing pane open (switching to a note is fine), use Excalidraw 2.29.4+, and check the console for `[Synqra Relay]` warnings. |
| The canvas changes but `Applied updates` does not | Relay's normal file sync, not this plugin | Do not count it. Repeat T1 and watch `Applied updates`. |
| `Unreadable lines` rises | A log line is malformed or its Yjs bytes are unusable | Do not edit the log. With all clients closed, delete and recreate it; saved drawings are unaffected, live session state is lost. |
| `Data lines` differ after 10 s | Relay is not merging the transport text | Check Relay login, folder connection and that B's view is on the same path. Stop until this converges. |
| The log grows quickly | Expected between compactions: one line per batched update | Run **Clear transport log** after closing the drawings, or enable **Clear log when no drawing is open** to compact after the last pane closes. |

### 5. What to report after the run

Copy diagnostics from both devices (**Show diagnostics** → **Copy
diagnostics**) and include:

- Obsidian, Relay, Excalidraw and Synqra Relay versions plus platform;
- each test result and, for T1/T2, the `Applied updates` before and after;
- both final `Data lines` counts;
- whether B changed while nothing was reopened;
- console warnings or errors, if any.

Without these, a "works" report cannot be separated from Relay's file sync.

## Settings

| Setting | Default | Meaning |
|---|---|---|
| Transport log file | `synqra-relay-log.md` | Markdown file carrying the Yjs log. Type a path or pick a vault folder from the suggestions; it must be in a shared folder. |
| Open transport view on startup | on | Opens the sidebar view Relay drives. |
| Show status bar | on | Shows `Synqra Relay: log open/...`; it never claims that Relay attached. |
| Clear log when no drawing is open | **off** | Compacts the log three seconds after the last Excalidraw pane closes, once a drawing has been opened this session. Off for multi-device safety; enabling asks for confirmation. A verified local backup is written first. |

Commands: **Synqra Relay: Open transport view**, **Show diagnostics**,
**Clear transport log**, and **Restore transport log from backup**. The
settings tab has the same **Clear log** button and a **Restore from backup**
chooser. Backups are stored under
`<config>/plugins/synqra-relay/backups/`; the newest five per log are kept.

## Limits and risks

- **Relay does not confirm attachment.** `registerTextView` only accepts the
  registration; it does not say whether a document was found or a view attached.
  The diagnostics say `requested`, never `attached`. If the log is outside a
  shared folder, it saves locally and syncs nothing.
- **The log grows until it is compacted.** Every batched update appends a
  line. Compaction replaces the history with one full-state line per drawing,
  keeping the current scene and its tombstones. It is opt-in (**Clear log when
  no drawing is open** is off by default) and available on demand through
  **Clear transport log**. It cannot see other devices: if another client is
  mid-session, its unsent history can be replaced by this device's snapshot, so
  clear when the other clients are idle. The summaries and the repair pass are
  shipped, so a lost line is published again; the fenced clear that would close
  this gap is designed, not shipped. See
  [docs/compaction-protocol.md](docs/compaction-protocol.md). Every clear
  writes and verifies a local backup, verifies the compacted text against the
  live documents, and rolls back when the view does not hold it. The
  append-only history is discarded; the drawing files are unchanged.
- **Backups are local to this device.** They are written to the plugin's
  configuration folder, which normally sits outside the folders Relay shares;
  the plugin cannot verify that, so keep the configuration folder unshared.
  They protect against a bad clear or restore, not against losing the device:
  a change that existed only in the log and never reached a drawing file is
  still gone if the device is lost. Five per source log are kept, and removing
  the plugin removes them.
- **Restore validation runs on the main thread.** Every candidate backup record
  is applied to a scratch Yjs document, then the appended records are replayed
  into the live drawings. A very large backup can briefly freeze Obsidian, so
  restore when the vault is idle.
- **Every drawing in the log is materialized as a Y.Doc when the log loads,
  and stays for the session.** A log with many large drawings uses memory in
  proportion; reset the file and reload Obsidian to release it. Keeping the
  document is deliberate: releasing it on unbind would lose the log state when
  the drawing is reopened.
- **A read-only shared folder receives but cannot send live updates.** Relay
  can keep the document in reading mode; its `requestSave` then resyncs
  instead of sending. The transport retries the line three times, then counts
  it as dropped. The drawing file still syncs through Relay's normal file
  sync, and the status bar and diagnostics show dropped lines.
- **Lines are retried only when Relay discards them.** While Relay's internal
  `tracking` flag is false, its patched `requestSave` calls `resync()` instead
  of sending the diff. A rewriting `setViewData` that no longer contains a
  just-appended line triggers a re-append after 100 ms, and a periodic check
  covers the rest. Yjs updates are idempotent, so a duplicate line is harmless.
  This detects lines Relay overwrote after attaching. If Relay never attached
  (log outside a shared folder), the line stays in the local view, is confirmed
  locally, and `Dropped` stays 0; only the other client's missing `Applied
  updates` reveals it.
- **The log path can be switched through the plugin.** Changing it in
  settings switches an already-open transport view immediately: the plugin
  releases the active drawing, resets parsed documents, loads the new file and
  rebinds. With the view closed, the setting applies when the view is opened.
  Moving the file to another folder is detected on the next load when the
  configured path is missing or holds only a stale header, and exactly one
  same-name log exists. A rename is not detected, so update **Transport log
  file** instead. Do not move the file while a drawing is bound; change the
  setting so the switch is controlled.
- **The log is plaintext base64 scene data.** It sits in a shared note. Anyone
  who can read the shared folder can decode the drawing.
- **One view per drawing is driven.** If the same drawing is open in two panes,
  the active pane's view wins; the other pane is not updated by this plugin.
- **The binding follows the drawing pane, not the active file.** Switching to a
  note or to the transport view keeps remote elements arriving while the
  drawing pane stays open. Closing that pane unbinds it.
- **The view must stay open.** Closing it stops the sink. Local Yjs docs keep
  working, but updates queue until the view is reopened.
- **No note binding, no cursors, no presence.** Those are Relay's or nobody's.
- **Attachment and delivery are unverified by the plugin.** Relay's API does
  not confirm attachment, so the checklist uses Relay's own satellite button;
  if a future Relay version changes it, replace the gate with another external
  signal. Unit tests use an in-memory sink. A status bar that says `log open`
  proves only that the plugin's own view loaded, never that Relay attached.

## Evidence

Relay 0.8.12 / `main` (`4ac4c16`):

- `relay-plugin-api.d.ts`, `src/PublicAPI.ts`: the four `api.v0` methods.
- `src/LiveViews.ts`: `getViews()` creates a `LiveView` for a `TextFileView`
  whose file is in a shared folder and whose view type is registered;
  `LiveView.attach()` creates a `TextFileViewPlugin` for a non-Markdown view
  and `setConnectionDot()` mounts Relay's view action in that view's header.
- `src/components/ViewActions.svelte`: the satellite button's `aria-label` is
  `${relay name} (connected)` or `${relay name} (disconnected)`. This is the
  checklist's attachment gate.
- `src/TextViewPlugin.ts`: `install()` patches `setViewData` and `requestSave`;
  `applyDataToView()` calls `setViewData`; `requestSave` sends `CM6_CHANGE` and
  falls back to `resync()` while not tracking.
- `src/TextViewRegistry.ts`: `iterateTextFileViews()` visits every open
  `TextFileView` whose view type is registered; `canvas` is excluded.

Synqra 0.1.7 (`e6ae5f2`):

- `src/editor/excalidrawBinding.ts`: `Y.Map("excalidraw_elements")`, 40 ms
  change detection, active-element protection.
- `src/editor/excalidrawReconcile.ts`: the version/nonce reconciliation ported
  to `src/excalidraw/Reconcile.ts` (MIT, attribution kept in the file).

Excalidraw 2.29.4 (`198b85d`):

- `src/view/ExcalidrawView.ts`: `excalidrawAPI`, `save`, `updateScene`, and the
  `setViewData` guard for an already loaded file.
- `src/core/managers/fileModifyRouting.ts`: external file changes use
  `incremental-sync` for `.md` drawings and `raw-reload` for `.excalidraw`.

## Development

```bash
npm install
npm run typecheck   # tsc --noEmit, strict, no any
bun test            # unit tests
npm run build       # typecheck + minified main.js
```

The 226 tests cover the log codec, document summaries with delete sets and
struct ranges, the unsent check and repair scheduling (including retry
exhaustion, a lost earlier update and reopening a closed view), transport
batching, full replay and
suffix-only ingestion, document retention, source switching, corrupt-update
skipping, dropped-line retry/counting, close-mid-retry pausing, reset, element
reconciliation, remote-winner tracking, API inspection, settings
normalization and migration, diagnostics text, moved-log detection, the
moved-log vault lookup, full-state log compaction with tombstone round-trips,
compaction verification and rollback (including a view that writes and then
throws or becomes unreadable), the resync race during backup, rejection of
unusable backup records, backup creation/verification/retention per source
log, the vault-adapter backup seam, merge-aware restore, the restore and clear
guards for in-flight or newly arrived lines, and the idle clear scheduler
(closed, loading, ready, busy, bounded retries and cancellation). The binding suite uses a fake Obsidian module, a virtual
window/timer clock and a fake Excalidraw API to exercise microtask coalescing,
pointer-up suppression, keep-bound lifetime and teardown. The view suite uses a
fake `TextFileView` to prove an unloaded, cleared or switched view cannot save
an empty log. The provisioning suite drives a fake vault through adopt, refuse
and create, including a moved log that disappears mid-flow. They still do not
cover the real Obsidian view lifecycle, the folder picker or Relay.

Tests live in `tests/` at the repository root; `bun test` runs the whole suite.
For a short manual check of the path picker, **Clear transport log**, the
opt-in idle auto-clear and backup restore, see
[docs/smoke-test.md](docs/smoke-test.md).

## License

MIT. See [LICENSE](LICENSE). Synqra is MIT, copyright MaksVyte; the element
reconciler and the binding structure are derived from it. `relay-plugin-api.d.ts`
is copied from Relay (MIT). This project is not affiliated with Obsidian,
Relay, Excalidraw or Synqra.
