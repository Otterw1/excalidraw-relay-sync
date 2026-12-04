import { describe, expect, test } from "bun:test";
import { compressToBase64 } from "lz-string";
import { decompressDrawingMarkdown } from "../src/excalidraw/SceneDecompress";

const FENCE = "```";

const SCENE = {
  type: "excalidraw",
  version: 2,
  source: "test",
  elements: [
    { id: "a", type: "rectangle" },
    { id: "b", type: "ellipse" },
  ],
  appState: { scrollX: 10, scrollY: 20 },
  files: {},
};

function compressedBlock(payload: string): string {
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
    "## Embedded Files",
    "file-1: ![[image.png]]",
    "",
    "## Drawing",
    `${FENCE}compressed-json`,
    payload,
    FENCE,
    "%%",
    "",
    "## Back of the note",
    "Keep me.",
  ].join("\n");
}

function payloadFor(value: unknown): string {
  return compressToBase64(JSON.stringify(value));
}

describe("decompressDrawingMarkdown", () => {
  test("turns a compressed drawing into a plain json section", () => {
    const source = compressedBlock(payloadFor(SCENE));
    const result = decompressDrawingMarkdown(source);
    expect(result.status).toBe("decompressed");
    if (result.status !== "decompressed") return;

    expect(result.elementCount).toBe(2);
    expect(result.source).toContain(`${FENCE}json\n${JSON.stringify(SCENE)}\n${FENCE}\n%%`);
    expect(result.source).not.toContain("compressed-json");
    expect(result.source).toContain("## Text Elements\nHello ^abc1234");
    expect(result.source).toContain("## Embedded Files\nfile-1: ![[image.png]]");
    expect(result.source).toContain("## Back of the note\nKeep me.");
  });

  test("removes the chunking newlines Excalidraw writes into the payload", () => {
    const payload = payloadFor(SCENE);
    const chunked = payload.match(/.{1,16}/g)?.join("\n\n") ?? payload;
    const result = decompressDrawingMarkdown(compressedBlock(chunked));
    expect(result.status).toBe("decompressed");
    if (result.status !== "decompressed") return;
    expect(result.elementCount).toBe(2);
  });

  test("finds the compressed fence after a header containing a backtick", () => {
    const source = compressedBlock(payloadFor(SCENE)).replace(
      "Hello ^abc1234",
      "Use `code` ^abc1234",
    );
    const result = decompressDrawingMarkdown(source);
    expect(result.status).toBe("decompressed");
    if (result.status !== "decompressed") return;
    expect(result.elementCount).toBe(2);
    expect(result.source).toContain("Use `code` ^abc1234");
  });

  test("leaves a json drawing alone even if a later block is compressed-json", () => {
    const source = compressedBlock(payloadFor(SCENE)).replace(
      `${FENCE}compressed-json`,
      `${FENCE}json`,
    );
    const withLaterBlock = `${source}\n${FENCE}compressed-json\nnot-the-drawing\n${FENCE}`;
    expect(decompressDrawingMarkdown(withLaterBlock)).toEqual({ status: "not-compressed" });
  });

  test("handles CRLF files", () => {
    const source = compressedBlock(payloadFor(SCENE)).replaceAll("\n", "\r\n");
    const result = decompressDrawingMarkdown(source);
    expect(result.status).toBe("decompressed");
    if (result.status !== "decompressed") return;
    expect(result.elementCount).toBe(2);
    expect(result.source).toContain("Hello ^abc1234");
  });

  test("keeps unicode text intact", () => {
    const scene = {
      ...SCENE,
      elements: [{ id: "text", type: "text", text: "Grüße 🎨 — 你好" }],
    };
    const result = decompressDrawingMarkdown(compressedBlock(payloadFor(scene)));
    expect(result.status).toBe("decompressed");
    if (result.status !== "decompressed") return;
    expect(result.source).toContain("Grüße 🎨 — 你好");
  });

  test("reports a missing compressed section instead of changing the note", () => {
    const source = compressedBlock(payloadFor(SCENE)).replace(
      `${FENCE}compressed-json`,
      `${FENCE}json`,
    );
    expect(decompressDrawingMarkdown(source)).toEqual({ status: "not-compressed" });
  });

  test("rejects a corrupt payload", () => {
    expect(decompressDrawingMarkdown(compressedBlock("not-a-valid-lz-payload"))).toEqual({
      status: "corrupted",
    });
    expect(decompressDrawingMarkdown(compressedBlock(""))).toEqual({ status: "corrupted" });
  });

  test("rejects decompressed data that is not an Excalidraw scene", () => {
    expect(decompressDrawingMarkdown(compressedBlock(payloadFor({ nodes: [] })))).toEqual({
      status: "not-an-excalidraw-scene",
    });
    expect(
      decompressDrawingMarkdown(compressedBlock(payloadFor({ type: "other", elements: [] }))),
    ).toEqual({ status: "not-an-excalidraw-scene" });
  });

  test("rejects elements Excalidraw could not load", () => {
    for (const elements of [[null], [{}], [{ id: "a" }], [{ id: "", type: "text" }]]) {
      expect(
        decompressDrawingMarkdown(
          compressedBlock(payloadFor({ type: "excalidraw", elements })),
        ),
      ).toEqual({ status: "not-an-excalidraw-scene" });
    }
  });

  test("accepts a blank drawing with no elements", () => {
    const result = decompressDrawingMarkdown(
      compressedBlock(payloadFor({ type: "excalidraw", elements: [] })),
    );
    expect(result.status).toBe("decompressed");
    if (result.status !== "decompressed") return;
    expect(result.elementCount).toBe(0);
  });

  test("reads a legacy drawing whose brackets are escaped as &#91;", () => {
    const escaped = JSON.stringify(SCENE).replaceAll("[", "&#91;");
    const result = decompressDrawingMarkdown(compressedBlock(compressToBase64(escaped)));

    expect(result.status).toBe("decompressed");
    if (result.status !== "decompressed") return;
    expect(result.elementCount).toBe(2);
    expect(result.source).toContain(`${FENCE}json\n${JSON.stringify(SCENE)}\n${FENCE}`);
    expect(result.source).not.toContain("&#91;");
  });

  test("parses the scene even when a bad merge appended text after it", () => {
    const payload = compressToBase64(`${JSON.stringify(SCENE)}\ntrailing merge text`);
    const result = decompressDrawingMarkdown(compressedBlock(payload));
    expect(result.status).toBe("decompressed");
    if (result.status !== "decompressed") return;
    expect(result.source).not.toContain("trailing merge text");
    expect(result.elementCount).toBe(2);
  });
});
