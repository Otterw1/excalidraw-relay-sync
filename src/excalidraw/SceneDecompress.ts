/**
 * Convert an Excalidraw `compressed-json` drawing section to plain `json`.
 *
 * Excalidraw stores the scene as `LZString.compressToBase64(JSON.stringify(scene))`
 * inside a fenced block. The algorithm and the fence handling are the ones
 * Excalidraw itself uses:
 *
 * - `src/utils/sceneDataUtils.ts` (`compress`, `decompress`: LZString,
 *   newlines removed from the payload)
 * - `src/shared/excalidrawMarkdownParsing.ts` (`DRAWING_COMPRESSED_REG`,
 *   `getMarkdownDrawingSection`)
 * - `src/core/managers/CommandManager.ts` (`excalidraw-unzip-file`: grows the
 *   `compressed-json` fence into a `json` fence and keeps the rest of the note)
 *
 * The resulting text is what Excalidraw writes for an uncompressed drawing,
 * so Excalidraw can read it without a special path and Relay can merge it as
 * ordinary text. Nothing else in the note (frontmatter, text elements,
 * embedded files, trailing sections) is touched.
 */

import { decompressFromBase64 } from "lz-string";
import { isRecord } from "../utils/records";
import { extractDrawingSection, isSceneElement } from "./SceneFormat";

export type DecompressStatus =
  | "decompressed"
  | "not-compressed"
  | "corrupted"
  | "not-an-excalidraw-scene";

export type DecompressResult =
  | { status: "decompressed"; source: string; elementCount: number }
  | { status: Exclude<DecompressStatus, "decompressed"> };

interface ParsedSceneText {
  scene: Record<string, unknown>;
  json: string;
}

/**
 * Excalidraw reads drawing text through `JSON_parse`, which turns the
 * link-safe `&#91;` escape back into `[` (only that entity; verified in
 * `src/constants/constants.ts`). A file written by an older Excalidraw can
 * still carry it, so the payload is unescaped the same way before parsing.
 */
function unescapeSceneText(text: string): string {
  return text.replaceAll("&#91;", "[");
}

function parseScene(text: string): ParsedSceneText | null {
  const candidates = [text, text.trim()];
  const lastBrace = text.lastIndexOf("}");
  if (lastBrace >= 0) candidates.push(text.slice(0, lastBrace + 1));
  for (const candidate of candidates) {
    // Return the unescaped text: the written fence must be plain JSON for
    // Relay and other readers, not a payload only Excalidraw's reader accepts.
    const unescaped = unescapeSceneText(candidate);
    try {
      const parsed: unknown = JSON.parse(unescaped);
      if (isRecord(parsed) && Array.isArray(parsed.elements)) {
        return { scene: parsed, json: unescaped };
      }
    } catch {
      // Try the next candidate; a merged file may have trailing text after
      // the scene object, which Excalidraw also tolerates.
    }
  }
  return null;
}

/**
 * Decompress the first `compressed-json` drawing section in a note.
 *
 * The payload is not trusted: it may be truncated, produce something other
 * than an Excalidraw scene, or carry trailing text from a bad merge. A
 * failure is reported instead of writing a half-valid drawing.
 */
export function decompressDrawingMarkdown(source: string): DecompressResult {
  const section = extractDrawingSection(source);
  if (section.storage !== "compressed-json") return { status: "not-compressed" };

  const payload = source
    .slice(section.contentStart, section.contentEnd)
    .replaceAll(/\r|\n/g, "");
  if (payload.length === 0) return { status: "corrupted" };

  let decompressed: string;
  try {
    decompressed = decompressFromBase64(payload);
  } catch {
    return { status: "corrupted" };
  }
  if (typeof decompressed !== "string" || decompressed.length === 0) {
    return { status: "corrupted" };
  }

  // Keep the exact JSON text that parsed. This also drops trailing garbage
  // from a bad merge while leaving formatting untouched.
  const parsed = parseScene(decompressed);
  if (!parsed) return { status: "not-an-excalidraw-scene" };
  if (parsed.scene.type !== undefined && parsed.scene.type !== "excalidraw") {
    return { status: "not-an-excalidraw-scene" };
  }
  const elements = parsed.scene.elements;
  if (!Array.isArray(elements)) return { status: "not-an-excalidraw-scene" };
  // A syntactically valid scene with unusable elements would replace a
  // readable file with one Excalidraw cannot load. Validate the core shape;
  // the rest of an element is version-specific and is left to Excalidraw.
  if (!elements.every(isSceneElement)) return { status: "not-an-excalidraw-scene" };

  const updated = `${source.slice(0, section.fenceStart)}\`\`\`json\n${parsed.json}\n\`\`\`${source.slice(
    section.fenceEnd,
  )}`;

  return {
    status: "decompressed",
    source: updated,
    elementCount: elements.length,
  };
}
