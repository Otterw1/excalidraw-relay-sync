import type { CompatibilityStatus } from "../relay/RelayCompatibility";
import { EXCALIDRAW_VIEW_TYPE } from "../excalidraw/ExcalidrawAdapter";
import type { SceneAnalysis } from "../excalidraw/SceneFormat";

/**
 * The status line's decision logic, kept pure so every combination of Relay,
 * Excalidraw, settings and drawing format can be unit-tested without Obsidian.
 */
export type SyncStateKind =
  | "active"
  | "inactive"
  | "warning"
  | "error"
  | "unavailable";

export interface SyncState {
  kind: SyncStateKind;
  text: string;
  tooltip: string;
}

export interface SyncStateInput {
  relayInstalled: boolean;
  relayApiStatus: CompatibilityStatus;
  canRegisterTextView: boolean;
  excalidrawInstalled: boolean;
  liveSync: boolean;
  /** This session registered the view type against a live Relay API. */
  registrationActive: boolean;
  registrationError: string | null;
  relayUserName: string | null;
  /** The user wants compressed drawings converted before Relay shares them. */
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
      kind: "unavailable",
      text: "Relay sync: Relay not ready",
      tooltip: "Relay is installed but has not published its plugin API yet.",
    };
  }
  if (!input.canRegisterTextView) {
    return {
      kind: "unavailable",
      text: "Relay sync: unsupported Relay",
      tooltip:
        "This Relay build does not expose registerTextView. Relay 0.8.12 or later is required.",
    };
  }
  if (input.registrationError) {
    return {
      kind: "error",
      text: "Relay sync: error",
      tooltip: `Relay rejected the registration: ${input.registrationError}`,
    };
  }
  if (!input.liveSync) {
    return {
      kind: "inactive",
      text: "Relay sync: off",
      tooltip: "Live sync is disabled in the Excalidraw Relay Sync settings.",
    };
  }
  if (!input.drawing) {
    return {
      kind: "inactive",
      text: "Relay sync: ready",
      tooltip: "Relay will drive the next drawing you open.",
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

  const elements =
    analysis.elementCount === null ? "scene unreadable" : `${analysis.elementCount} elements`;
  return {
    kind: input.registrationActive ? "active" : "warning",
    text: input.registrationActive
      ? input.relayUserName
        ? `Relay · ${input.relayUserName}`
        : "Relay · live"
      : "Relay sync: pending",
    tooltip: input.registrationActive
      ? `${path} · ${elements} · view type "${EXCALIDRAW_VIEW_TYPE}" registered with Relay`
      : "Relay has not accepted the view registration yet.",
  };
}

/**
 * The one wording for "this drawing cannot be merged as text".
 *
 * Shared by the notice, the status tooltip and the check command so the claim
 * cannot drift, and so it stays conditional: registration is per view type, so
 * nothing here knows whether *this* file sits in a shared folder.
 *
 * The Excalidraw command once named here is deliberately not recommended any
 * more: its `checkCallback` returns false while an Excalidraw view is active
 * (`src/core/managers/CommandManager.ts`, `excalidraw-unzip-file`), which is
 * exactly the situation in which the warning appears.
 */
export function compressedWarningText(path: string, autoDecompress: boolean): string {
  const action = autoDecompress
    ? "This plugin decompresses such drawings automatically while live sync is active. If the file stays compressed, check for unsaved changes and turn off Excalidraw's \"Compress Excalidraw JSON in Markdown\" setting."
    : "Turn on \"Auto-decompress drawings\" in the Excalidraw Relay Sync settings, or turn off Excalidraw's \"Compress Excalidraw JSON in Markdown\" setting.";
  return [
    `"${path}" stores its scene as compressed JSON.`,
    "If this drawing is in a Relay shared folder, Relay merges the file as text; a compressed scene does not survive that merge, so concurrent edits can be lost.",
    action,
  ].join(" ");
}

export interface CompressedWarningInput {
  storage: SceneAnalysis["storage"];
  /** The user's setting. */
  warnOnCompressed: boolean;
  /** Relay currently drives drawings, i.e. live sync is on and available. */
  syncActive: boolean;
  alreadyWarned: boolean;
}

/**
 * One notice per drawing and session, and only while Relay is actually driving
 * the view type: warning about a file that is not being shared would be noise,
 * and the message would be false with Relay absent or live sync off.
 */
export function shouldWarnCompressed(input: CompressedWarningInput): boolean {
  return (
    input.storage === "compressed-json" &&
    input.warnOnCompressed &&
    input.syncActive &&
    !input.alreadyWarned
  );
}
