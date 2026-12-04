import type { SceneAnalysis } from "../excalidraw/SceneFormat";
import { compressedWarningText } from "./SyncState";

/**
 * The focused-drawing report as plain text.
 *
 * Kept out of `main.ts` so the formatting is testable and the compression
 * wording stays the one in `compressedWarningText`.
 */
export function drawingReportText(
  path: string,
  analysis: SceneAnalysis,
  autoDecompress: boolean,
): string {
  const lines = [
    path,
    `storage: ${analysis.storage}`,
    `elements: ${analysis.elementCount === null ? "unreadable" : String(analysis.elementCount)}`,
    `text elements: ${analysis.textElementCount}`,
    `embedded files: ${analysis.hasEmbeddedFiles ? "yes" : "no"}`,
    `mergeable through Relay: ${analysis.mergeable ? "yes" : "no"}`,
    `auto-decompress: ${autoDecompress ? "on" : "off"}`,
  ];
  if (analysis.problems.length > 0) lines.push(`problems: ${analysis.problems.join(", ")}`);
  if (analysis.storage === "compressed-json") {
    lines.push("", compressedWarningText(path, autoDecompress));
  }
  return lines.join("\n");
}