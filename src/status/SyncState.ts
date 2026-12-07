import type { CompatibilityStatus } from "../relay/RelayCompatibility";
import type { SceneAnalysis } from "../excalidraw/SceneFormat";

/**
 * The status line's decision logic, kept pure so every combination of Relay,
 * Excalidraw, settings and drawing format can be unit-tested without Obsidian.
 *
 * The status deliberately never says "live". Relay's public API registers a
 * *text-file view type*, and an open Excalidraw view is not one Relay can
 * drive: its autosave bypasses `TextFileView.requestSave` and its
 * `setViewData` ignores an already-loaded file. What works is Relay's ordinary
 * document sync of the `.excalidraw.md` file text. See
 * `docs/relay-excalidraw-limits.md` for the source evidence.
 */
export type SyncStateKind = "active" | "inactive" | "warning" | "unavailable";

export interface SyncState {
  kind: SyncStateKind;
  text: string;
  tooltip: string;
}

export interface SyncStateInput {
  relayInstalled: boolean;
  relayApiStatus: CompatibilityStatus;
  excalidrawInstalled: boolean;
  relayUserName: string | null;
  /** The user wants compressed drawings converted so Relay can merge their text. */
  autoDecompress: boolean;
  drawing: { path: string; analysis: SceneAnalysis } | null;
}

export function computeSyncState(input: SyncStateInput): SyncState {
  if (!input.excalidrawInstalled) {
    return {
      kind: "unavailable",
      text: "Relay sync: no Excalidraw",
      tooltip: "The Excalidraw plugin is not installed.",
    };
  }
  if (!input.relayInstalled) {
    return {
      kind: "unavailable",
      text: "Relay sync: no Relay",
      tooltip: "Relay is not installed. Drawings work as usual.",
    };
  }
  if (input.relayApiStatus === "missing-api") {
    return {
      kind: "warning",
      text: "Relay sync: Relay not ready",
      tooltip:
        "Relay is installed but has not published its plugin API yet. Relay still syncs the drawing file as text; this plugin cannot read the Relay user or request removal of an old view registration until the API appears.",
    };
  }
  if (input.relayApiStatus === "incomplete-api") {
    return {
      kind: "warning",
      text: "Relay sync: Relay API incomplete",
      tooltip:
        "Relay's plugin API is missing methods. Relay still syncs the drawing file as text, but this plugin cannot request removal of the view registration left by version 0.1.0 until the API is complete.",
    };
  }
  if (!input.autoDecompress) {
    return {
      kind: "inactive",
      text: "Relay sync: decompress off",
      tooltip:
        "Auto-decompress is off. Relay still syncs the file text, but a compressed scene cannot be merged reliably.",
    };
  }
  if (!input.drawing) {
    return {
      kind: "inactive",
      text: "Relay sync: ready",
      tooltip:
        "Open a drawing. Relay syncs the file's text after each Excalidraw save; it cannot drive the open canvas live.",
    };
  }

  const { path, analysis } = input.drawing;
  if (analysis.storage === "compressed-json") {
    return {
      kind: "warning",
      text: "Relay sync: compressed",
      tooltip: compressedWarningText(path, input.autoDecompress),
    };
  }
  if (!analysis.mergeable) {
    return {
      kind: "warning",
      text: "Relay sync: unreadable",
      tooltip: `${path} has no readable Excalidraw scene (${analysis.problems.join(", ") || "unknown format"}). Relay still syncs whatever text is on disk, but this plugin cannot tell whether a merge is safe.`,
    };
  }

  return {
    kind: "active",
    text: input.relayUserName
      ? `Relay · ${input.relayUserName}`
      : "Relay · text",
    tooltip: `${path} · ${analysis.elementCount} elements · Relay syncs the file text after each Excalidraw save; open drawings update after a save, not live`,
  };
}

/**
 * The one wording for "this drawing cannot be merged as text".
 *
 * Shared by the notice, the status tooltip and the check command so the claim
 * cannot drift, and so it stays conditional: nothing here knows whether *this*
 * file sits in a shared folder.
 *
 * The Excalidraw command once named here is deliberately not recommended any
 * more: its `checkCallback` returns false while an Excalidraw view is active
 * (`src/core/managers/CommandManager.ts`, `excalidraw-unzip-file`), which is
 * exactly the situation in which the warning appears.
 */
export function compressedWarningText(path: string, autoDecompress: boolean): string {
  const action = autoDecompress
    ? "This plugin decompresses such drawings automatically (focused drawing first). If the file stays compressed, check for unsaved changes and turn off Excalidraw's \"Compress Excalidraw JSON in Markdown\" setting."
    : "Turn on \"Auto-decompress drawings\" in the Excalidraw Relay Sync settings, or turn off Excalidraw's \"Compress Excalidraw JSON in Markdown\" setting.";
  return [
    `"${path}" stores its scene as compressed JSON.`,
    "Relay syncs a shared drawing by merging its file text; a compressed scene is one LZString blob, so concurrent edits cannot be merged and can be lost.",
    action,
  ].join(" ");
}

export interface CompressedWarningInput {
  storage: SceneAnalysis["storage"];
  /** The user's setting. */
  warnOnCompressed: boolean;
  /** Relay is installed, so a shared drawing could be affected. */
  relayAvailable: boolean;
  alreadyWarned: boolean;
}

/**
 * One notice per drawing and session, and only while Relay is installed:
 * warning about a file that Relay cannot be sharing would be noise, and the
 * message would be false without Relay.
 */
export function shouldWarnCompressed(input: CompressedWarningInput): boolean {
  return (
    input.storage === "compressed-json" &&
    input.warnOnCompressed &&
    input.relayAvailable &&
    !input.alreadyWarned
  );
}
