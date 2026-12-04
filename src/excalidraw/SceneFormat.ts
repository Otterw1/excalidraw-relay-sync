/**
 * Runtime analysis of a `.excalidraw.md` file.
 *
 * Two questions only:
 *  1. Which storage form does the drawing use (`json` or `compressed-json`)?
 *  2. Is the scene currently readable at all?
 *
 * The storage form matters because Relay merges the *file text* of a text view.
 * A `json` scene is line-addressable, so two collaborators editing different
 * elements touch disjoint regions. A `compressed-json` scene is a single LZ
 * base64 blob: every byte depends on the whole scene, so a text merge cannot
 * preserve either side's drawing.
 *
 * Format facts verified in obsidian-excalidraw-plugin `src/constants/constants.ts`
 * (MD_* section headings, FRONTMATTER) and `src/shared/ExcalidrawData.ts`
 * (`DRAWING_COMPRESSED_REG`, `isCompressedMD`, `JSON_parse` which unescapes
 * `&#91;`).
 */

import { isRecord } from "../utils/records";

export type SceneStorage = "json" | "compressed-json" | "missing";

export type SceneProblem =
  | "missing-frontmatter"
  | "missing-drawing-block"
  | "compressed-storage"
  | "invalid-json"
  | "not-an-excalidraw-scene";

export interface SceneAnalysis {
  storage: SceneStorage;
  /** Element count when the scene could be parsed, otherwise null. */
  elementCount: number | null;
  /** Text elements listed in `## Text Elements`, or 0 when the section is absent. */
  textElementCount: number;
  hasEmbeddedFiles: boolean;
  /**
   * The scene text is mergeable by Relay's text collaboration: parsed JSON that
   * we could read. This says nothing about whether a given edit will merge
   * semantically — only that the text is not an opaque compressed blob.
   */
  mergeable: boolean;
  problems: SceneProblem[];
}

const FRONTMATTER_RE = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;
const DRAWING_HEADING_RE = /^##?[ \t]+Drawing[ \t]*$/m;
const FENCE_LINE_RE = /^[ \t]*```([A-Za-z0-9_-]*)[ \t]*\r?$/gm;
const CLOSING_FENCE_RE = /^[ \t]*```[ \t]*\r?$/m;
const TEXT_ELEMENTS_HEADING_RE = /^##?[ \t]+Text Elements[ \t]*$/m;
const NEXT_HEADING_RE = /^#{1,6}[ \t]+/m;
// Block-reference anchors are nanoid-style; `-` and `_` occur in real IDs
// (`src/core/managers/FileManager.ts` generates short `nanoid()` anchors).
const TEXT_ANCHOR_RE = /\^[A-Za-z0-9_-]{1,32}[ \t]*$/;
const EMBEDDED_FILES_RE = /^##?[ \t]+Embedded Files[ \t]*$/m;

function countTextElements(source: string): number {
  const heading = TEXT_ELEMENTS_HEADING_RE.exec(source);
  if (!heading) return 0;
  const start = heading.index + heading[0].length;
  const rest = source.slice(start);
  const next = NEXT_HEADING_RE.exec(rest);
  const section = next ? rest.slice(0, next.index) : rest;
  let count = 0;
  for (const line of section.split(/\r?\n/)) {
    if (TEXT_ANCHOR_RE.test(line)) count += 1;
  }
  return count;
}

/** Core fields every Excalidraw element needs; the rest is version-specific. */
export function isSceneElement(value: unknown): boolean {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === "string" &&
    value.id.length > 0 &&
    typeof value.type === "string" &&
    value.type.length > 0
  );
}

/**
 * The drawing section's first fenced block, with exact offsets.
 *
 * The first fence after `## Drawing` is the drawing. Searching the rest of the
 * note for `compressed-json` would misclassify a valid `json` drawing followed
 * by a code block in another section. The offsets let `SceneDecompress`
 * replace the fence without re-parsing the heading/fence layout.
 */
export interface DrawingSection {
  storage: SceneStorage;
  /** JSON text for `storage: "json"`; `null` otherwise. */
  text: string | null;
  /** Start of the opening fence line. */
  fenceStart: number;
  /** Start of the payload (after the opening fence and its line break). */
  contentStart: number;
  /** Start of the closing fence line. */
  contentEnd: number;
  /** Just after the closing fence token. */
  fenceEnd: number;
}

function missingSection(): DrawingSection {
  return {
    storage: "missing",
    text: null,
    fenceStart: -1,
    contentStart: -1,
    contentEnd: -1,
    fenceEnd: -1,
  };
}

export function extractDrawingSection(source: string): DrawingSection {
  const heading = DRAWING_HEADING_RE.exec(source);
  if (!heading) return missingSection();

  const sectionStart = heading.index + heading[0].length;
  const rest = source.slice(sectionStart);
  const nextHeading = NEXT_HEADING_RE.exec(rest);
  const sectionEnd = nextHeading ? sectionStart + nextHeading.index : source.length;
  const section = source.slice(sectionStart, sectionEnd);

  // `FENCE_LINE_RE` is global; reset its cursor so repeated analyses agree.
  FENCE_LINE_RE.lastIndex = 0;
  const opening = FENCE_LINE_RE.exec(section);
  if (!opening) return missingSection();
  const language = opening[1] ?? "";
  if (language !== "json" && language !== "compressed-json") {
    return missingSection();
  }

  const fenceStart = sectionStart + opening.index;
  const openingLineEnd = sectionStart + opening.index + opening[0].length;
  const newlineLength = source.startsWith("\r\n", openingLineEnd)
    ? 2
    : source.startsWith("\n", openingLineEnd)
      ? 1
      : 0;
  const contentStart = openingLineEnd + newlineLength;

  const closing = CLOSING_FENCE_RE.exec(source.slice(contentStart, sectionEnd));
  if (!closing) return missingSection();
  const contentEnd = contentStart + closing.index;
  const fenceEnd = contentEnd + closing[0].length;

  return {
    storage: language === "compressed-json" ? "compressed-json" : "json",
    text: language === "json" ? source.slice(contentStart, contentEnd) : null,
    fenceStart,
    contentStart,
    contentEnd,
    fenceEnd,
  };
}

export function analyzeExcalidrawMarkdown(source: string): SceneAnalysis {
  const problems: SceneProblem[] = [];
  const frontmatter = FRONTMATTER_RE.exec(source);
  const frontmatterBody = frontmatter?.[1] ?? "";
  const declaresPlugin = /(?:^|\n)[ \t]*excalidraw-plugin[ \t]*:/.test(frontmatterBody);
  if (!frontmatter || !declaresPlugin) problems.push("missing-frontmatter");

  const { text, storage } = extractDrawingSection(source);
  if (storage === "missing") problems.push("missing-drawing-block");
  if (storage === "compressed-json") problems.push("compressed-storage");

  let elementCount: number | null = null;
  if (text !== null) {
    try {
      const parsed: unknown = JSON.parse(text.replaceAll("&#91;", "["));
      if (!isRecord(parsed) || !Array.isArray(parsed.elements)) {
        problems.push("not-an-excalidraw-scene");
      } else if (!parsed.elements.every(isSceneElement)) {
        problems.push("not-an-excalidraw-scene");
      } else {
        if (parsed.type !== undefined && parsed.type !== "excalidraw") {
          problems.push("not-an-excalidraw-scene");
        } else {
          elementCount = parsed.elements.length;
        }
      }
    } catch {
      problems.push("invalid-json");
    }
  }

  return {
    storage,
    elementCount,
    textElementCount: countTextElements(source),
    hasEmbeddedFiles: EMBEDDED_FILES_RE.test(source),
    mergeable: storage === "json" && elementCount !== null,
    problems,
  };
}
