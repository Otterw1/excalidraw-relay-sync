import type { SceneStorage } from "../excalidraw/SceneFormat";
import type { AutoDecompressSummary } from "../excalidraw/AutoDecompress";
import type { CompatibilityStatus } from "../relay/RelayCompatibility";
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
  registrationActive: boolean;
  registrationError: string | null;
  liveSync: boolean;
  warnOnCompressed: boolean;
  autoDecompress: boolean;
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
    { label: "View registration", value: input.registrationActive ? "active" : "inactive" },
    { label: "Live sync", value: onOff(input.liveSync) },
    { label: "Auto-decompress drawings", value: onOff(input.autoDecompress) },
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
  if (input.registrationError) {
    rows.push({ label: "Last registration error", value: input.registrationError });
  }
  return rows;
}

/** The same rows as plain text, for the clipboard. */
export function diagnosticsText(rows: readonly DiagnosticsRow[]): string {
  return rows.map((row) => `${row.label}: ${row.value}`).join("\n");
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