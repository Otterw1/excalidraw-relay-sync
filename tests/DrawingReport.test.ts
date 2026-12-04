import { describe, expect, test } from "bun:test";
import { analyzeExcalidrawMarkdown } from "../src/excalidraw/SceneFormat";
import { drawingReportText } from "../src/status/DrawingReport";

const FENCE = "```";

function drawingFile(scene: string, fence = "json"): string {
  return [
    "---",
    "",
    "excalidraw-plugin: parsed",
    "",
    "---",
    "# Excalidraw Data",
    "",
    "## Text Elements",
    "Hello ^abc1234",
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

describe("drawingReportText", () => {
  test("describes a mergeable drawing without a warning", () => {
    const text = drawingReportText(
      "Skizze.excalidraw.md",
      analyzeExcalidrawMarkdown(drawingFile(TWO_ELEMENTS)),
      true,
    );
    expect(text).toContain("Skizze.excalidraw.md");
    expect(text).toContain("storage: json");
    expect(text).toContain("elements: 2");
    expect(text).toContain("mergeable through Relay: yes");
    expect(text).toContain("auto-decompress: on");
    expect(text).not.toContain("compressed scene does not survive");
  });

  test("explains a compressed drawing with the shared warning text", () => {
    const text = drawingReportText(
      "Alt.excalidraw.md",
      analyzeExcalidrawMarkdown(
        drawingFile("N4IgLgngDgpiBcIALgFwAQDsCGBnAQgFwCcANgK4B0IA=", "compressed-json"),
      ),
      false,
    );
    expect(text).toContain("storage: compressed-json");
    expect(text).toContain("elements: unreadable");
    expect(text).toContain("mergeable through Relay: no");
    expect(text).toContain("auto-decompress: off");
    expect(text).toContain("Turn on \"Auto-decompress drawings\"");
  });

  test("names the problems that made a drawing unreadable", () => {
    const text = drawingReportText(
      "Kaputt.excalidraw.md",
      analyzeExcalidrawMarkdown(drawingFile("{ not json }")),
      true,
    );
    expect(text).toContain("problems: invalid-json");
    expect(text).toContain("mergeable through Relay: no");
  });
});