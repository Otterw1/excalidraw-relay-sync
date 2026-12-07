import type { SceneStorage } from "../excalidraw/SceneFormat";
import type { AutoDecompressSummary } from "../excalidraw/AutoDecompress";
import type { CompatibilityStatus } from "../relay/RelayCompatibility";
import type { TextViewCleanupState } from "../relay/RelayTextViewCleanup";
import { conversionReasonLabel } from "./ConversionReport";

/**
 * Everything the diagnostics window and its copyable text show.
 *
 * Kept as data rather than markup so the rows can be tested without Obsidian,
 * and so a row cannot claim something the caller did not check.
 */
export interface DiagnosticsInput {
  pluginVersion: string;
  relayInstalled: boolean;
  relayApiStatus: CompatibilityStatus;
  presentMethods: readonly string[];
  missingMethods: readonly string[];
  relayUser: { name: string; id: string } | null;
  excalidrawInstalled: boolean;
  excalidrawVersion: string | null;
  /** Result of requesting removal of the view-type row written by 0.1.0. */
  legacyRegistration: TextViewCleanupState;
  warnOnCompressed: boolean;
  autoDecompress: boolean;
  /** Whether auto-decompress visits every open drawing or only the focused one. */
  decompressAllOpenDrawings: boolean;
  /** Automatic re-conversions allowed per path and session. */
  decompressRetryLimit: number;
  /** Excalidraw's current "Compress Excalidraw JSON in Markdown" value. */
  excalidrawCompression: boolean | null;
  drawing: DiagnosticsDrawing | null;
}

/** What the window adds when a drawing is focused. */
export interface DiagnosticsDrawing {
  path: string;
  storage: SceneStorage;
  elementCount: number | null;
  mergeable: boolean;
  /** The last auto-decompress attempt that said something, if there was one. */
  autoDecompress?: AutoDecompressSummary | null;
}

export interface DiagnosticsRow {
  label: string;
  value: string;
}

export function diagnosticRows(input: DiagnosticsInput): DiagnosticsRow[] {
  const rows: DiagnosticsRow[] = [
    { label: "Plugin version", value: input.pluginVersion },
    { label: "Relay installed", value: yesNo(input.relayInstalled) },
    { label: "Relay API", value: input.relayApiStatus },
    { label: "Relay API methods", value: joinOrNone(input.presentMethods) },
    { label: "Sync mode", value: "file text after each save (no live view registration)" },
  ];
  if (input.missingMethods.length > 0) {
    rows.push({ label: "Relay API missing", value: joinOrNone(input.missingMethods) });
  }
  rows.push(
    {
      label: "Relay user",
      value: input.relayUser ? `${input.relayUser.name} (${input.relayUser.id})` : "none",
    },
    { label: "Excalidraw installed", value: yesNo(input.excalidrawInstalled) },
    { label: "Excalidraw version", value: input.excalidrawVersion ?? "unknown" },
    {
      label: "Legacy view registration",
      value: cleanupText(input.legacyRegistration),
    },
    { label: "Auto-decompress drawings", value: onOff(input.autoDecompress) },
    {
      label: "Auto-decompress scope",
      value: input.decompressAllOpenDrawings
        ? "all open drawings"
        : "focused drawing only",
    },
    {
      label: "Automatic decompress retries",
      value: String(input.decompressRetryLimit),
    },
    {
      label: "Excalidraw JSON compression",
      value:
        input.excalidrawCompression === null
          ? "unknown"
          : input.excalidrawCompression
            ? "on (Excalidraw recompresses on save)"
            : "off",
    },
    { label: "Compressed-drawing warning", value: onOff(input.warnOnCompressed) },
    {
      label: "Live drawing collaboration",
      value: "not supported by Relay's public API",
    },
    {
      label: "Live cursors",
      value: "not available (Relay's public API has no presence channel)",
    },
  );
  if (input.drawing) {
    rows.push(
      { label: "Focused drawing", value: input.drawing.path },
      { label: "Drawing storage", value: input.drawing.storage },
      {
        label: "Drawing elements",
        value: input.drawing.elementCount === null ? "unreadable" : String(input.drawing.elementCount),
      },
      { label: "Drawing mergeable through Relay", value: yesNo(input.drawing.mergeable) },
    );
    if (input.drawing.autoDecompress) {
      rows.push({
        label: "Auto-decompress last attempt",
        value: conversionStatusText(input.drawing.autoDecompress),
      });
    }
  }
  return rows;
}

/** The same rows as plain text, for the clipboard. */
export function diagnosticsText(rows: readonly DiagnosticsRow[]): string {
  return rows.map((row) => `${row.label}: ${row.value}`).join("\n");
}

function cleanupText(state: TextViewCleanupState): string {
  switch (state.status) {
    case "requested":
      return "requested (Relay does not confirm whether a row existed or the view detached)";
    case "unavailable":
      return "not requested (Relay API unavailable)";
    case "error":
      return `failed: ${state.error ?? "unknown error"}`;
  }
}

function conversionStatusText(attempt: AutoDecompressSummary): string {
  if (!attempt.reason) return attempt.status;
  return `${attempt.status}: ${conversionReasonLabel(attempt.reason)}`;
}

function yesNo(value: boolean): string {
  return value ? "yes" : "no";
}

function onOff(value: boolean): string {
  return value ? "on" : "off";
}

function joinOrNone(values: readonly string[]): string {
  return values.length > 0 ? values.join(", ") : "none";
}
