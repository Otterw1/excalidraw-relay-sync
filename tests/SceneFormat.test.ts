import { describe, expect, test } from "bun:test";
import { analyzeExcalidrawMarkdown } from "../src/excalidraw/SceneFormat";

const FENCE = "```";

function drawingFile(scene: string, fence = "json"): string {
  return [
    "---",
    "",
    "excalidraw-plugin: parsed",
    "tags: [excalidraw]",
    "",
    "---",
    "==⚠  Switch to EXCALIDRAW VIEW in the MORE OPTIONS menu of this document.",
    "",
    "# Excalidraw Data",
    "",
    "## Text Elements",
    "Hello ^abc1234",
    "",
    "Second line ^def5678",
    "",
    "## Drawing",
    `${FENCE}${fence}`,
    scene,
    FENCE,
    "%%",
  ].join("\n");
}

const TWO_ELEMENTS =
  '{"type":"excalidraw","version":2,"elements":[{"id":"a","type":"rectangle"},{"id":"b","type":"ellipse"}],"appState":{},"files":{}}';

describe("analyzeExcalidrawMarkdown", () => {
  test("recognises an uncompressed drawing and counts elements", () => {
    const analysis = analyzeExcalidrawMarkdown(drawingFile(TWO_ELEMENTS));
    expect(analysis.storage).toBe("json");
    expect(analysis.elementCount).toBe(2);
    expect(analysis.textElementCount).toBe(2);
    expect(analysis.mergeable).toBe(true);
    expect(analysis.problems).toEqual([]);
  });

  test("counts text anchors with nanoid characters", () => {
    const source = drawingFile(TWO_ELEMENTS).replace(
      "Hello ^abc1234",
      "Hello ^V1StGXR8_Z5jdHi6B-myT",
    );
    expect(analyzeExcalidrawMarkdown(source).textElementCount).toBe(2);
  });

  test("treats compressed drawings as not mergeable", () => {
    const analysis = analyzeExcalidrawMarkdown(
      drawingFile("N4IgLgngDgpiBcIALgFwAQDsCGBnAQgFwCcANgK4B0IA=", "compressed-json"),
    );
    expect(analysis.storage).toBe("compressed-json");
    expect(analysis.elementCount).toBeNull();
    expect(analysis.mergeable).toBe(false);
    expect(analysis.problems).toContain("compressed-storage");
  });

  test("unescapes the link-safe bracket escape Excalidraw writes", () => {
    const analysis = analyzeExcalidrawMarkdown(
      drawingFile(
        '{"type":"excalidraw","elements":[],"appState":{"label":"&#91;note]"}}',
      ),
    );
    expect(analysis.storage).toBe("json");
    expect(analysis.elementCount).toBe(0);
    expect(analysis.mergeable).toBe(true);
  });

  test("reports invalid JSON instead of throwing", () => {
    const analysis = analyzeExcalidrawMarkdown(drawingFile("{ not json }"));
    expect(analysis.elementCount).toBeNull();
    expect(analysis.mergeable).toBe(false);
    expect(analysis.problems).toContain("invalid-json");
  });

  test("reports a missing drawing block", () => {
    const analysis = analyzeExcalidrawMarkdown(
      ["---", "excalidraw-plugin: parsed", "---", "", "# Excalidraw Data", ""].join("\n"),
    );
    expect(analysis.storage).toBe("missing");
    expect(analysis.mergeable).toBe(false);
    expect(analysis.problems).toContain("missing-drawing-block");
  });

  test("flags a payload that is not an Excalidraw scene", () => {
    const analysis = analyzeExcalidrawMarkdown(drawingFile('{"nodes":[]}'));
    expect(analysis.problems).toContain("not-an-excalidraw-scene");
    expect(analysis.mergeable).toBe(false);
  });

  test("accepts targets written by Excalidraw without the optional type field", () => {
    const analysis = analyzeExcalidrawMarkdown(drawingFile('{"elements":[]}'));
    expect(analysis.elementCount).toBe(0);
    expect(analysis.mergeable).toBe(true);
  });

  test("does not treat a compressed code block in a later section as the drawing", () => {
    const source = `${drawingFile(TWO_ELEMENTS)}\n## Notes\n${FENCE}compressed-json\nN4IgLgngDgpiBcIALgFwAQDsCGBnAQgFwCcANgK4B0IA=\n${FENCE}`;
    const analysis = analyzeExcalidrawMarkdown(source);
    expect(analysis.storage).toBe("json");
    expect(analysis.elementCount).toBe(2);
    expect(analysis.mergeable).toBe(true);
  });

  test("uses the first fence after the Drawing heading", () => {
    const source = `${drawingFile(TWO_ELEMENTS)}\n${FENCE}compressed-json\nnot-the-drawing\n${FENCE}`;
    const analysis = analyzeExcalidrawMarkdown(source);
    expect(analysis.storage).toBe("json");
    expect(analysis.elementCount).toBe(2);
    expect(analysis.mergeable).toBe(true);
  });

  test("rejects scene elements Excalidraw could not load", () => {
    const analysis = analyzeExcalidrawMarkdown(
      drawingFile('{"type":"excalidraw","elements":[null]}'),
    );
    expect(analysis.problems).toContain("not-an-excalidraw-scene");
    expect(analysis.elementCount).toBeNull();
    expect(analysis.mergeable).toBe(false);
  });

  test("rejects a typed non-Excalidraw scene even with valid elements", () => {
    const analysis = analyzeExcalidrawMarkdown(
      drawingFile('{"type":"other","elements":[{"id":"a","type":"text"}]}'),
    );
    expect(analysis.problems).toContain("not-an-excalidraw-scene");
    expect(analysis.elementCount).toBeNull();
    expect(analysis.mergeable).toBe(false);
  });

  test("reports embedded files", () => {
    const source = `${drawingFile(TWO_ELEMENTS)}\n## Embedded Files\nimage.png`;
    expect(analyzeExcalidrawMarkdown(source).hasEmbeddedFiles).toBe(true);
  });

  test("handles CRLF files", () => {
    const analysis = analyzeExcalidrawMarkdown(drawingFile(TWO_ELEMENTS).replaceAll("\n", "\r\n"));
    expect(analysis.storage).toBe("json");
    expect(analysis.elementCount).toBe(2);
  });

  test("analyses a 10 000 element scene in linear time", () => {
    const elements = Array.from({ length: 10_000 }, (_, index) => ({
      id: `el-${index}`,
      type: "rectangle",
      x: index,
      y: index,
      version: 1,
    }));
    const scene = JSON.stringify({ type: "excalidraw", elements, appState: {}, files: {} });
    const source = drawingFile(scene);
    const started = performance.now();
    const analysis = analyzeExcalidrawMarkdown(source);
    const elapsed = performance.now() - started;
    expect(analysis.elementCount).toBe(10_000);
    expect(analysis.mergeable).toBe(true);
    expect(elapsed).toBeLessThan(2000);
  });
});
