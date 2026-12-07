import { describe, expect, test } from "bun:test";
import type { SceneAnalysis } from "../src/excalidraw/SceneFormat";
import {
  compressedWarningText,
  computeSyncState,
  shouldWarnCompressed,
  SyncStateInput,
} from "../src/status/SyncState";

function analysis(overrides: Partial<SceneAnalysis> = {}): SceneAnalysis {
  return {
    storage: "json",
    elementCount: 2,
    textElementCount: 1,
    hasEmbeddedFiles: false,
    mergeable: true,
    problems: [],
    ...overrides,
  };
}

function input(overrides: Partial<SyncStateInput> = {}): SyncStateInput {
  return {
    relayInstalled: true,
    relayApiStatus: "available",
    excalidrawInstalled: true,
    relayUserName: "Anna",
    autoDecompress: true,
    drawing: null,
    ...overrides,
  };
}

function withDrawing(source: SceneAnalysis): SyncStateInput {
  return input({ drawing: { path: "Skizze.excalidraw.md", analysis: source } });
}

describe("computeSyncState", () => {
  test("reports a missing Excalidraw plugin", () => {
    const state = computeSyncState(input({ excalidrawInstalled: false }));
    expect(state.kind).toBe("unavailable");
    expect(state.text).toContain("no Excalidraw");
  });

  test("reports a missing Relay plugin", () => {
    const state = computeSyncState(input({ relayInstalled: false }));
    expect(state.kind).toBe("unavailable");
    expect(state.text).toContain("no Relay");
  });

  test("reports Relay before it has published an API without claiming sync is off", () => {
    const state = computeSyncState(input({ relayApiStatus: "missing-api" }));
    expect(state.kind).toBe("warning");
    expect(state.text).toBe("Relay sync: Relay not ready");
    expect(state.tooltip).toContain("still syncs the drawing file as text");
  });

  test("warns about an incomplete Relay API", () => {
    const state = computeSyncState(input({ relayApiStatus: "incomplete-api" }));
    expect(state.kind).toBe("warning");
    expect(state.text).toBe("Relay sync: Relay API incomplete");
    expect(state.tooltip).toContain("cannot request removal of the view registration");
  });

  test("says decompress is off when the user disabled it", () => {
    const state = computeSyncState(
      input({
        autoDecompress: false,
        drawing: { path: "a.md", analysis: analysis({ storage: "compressed-json" }) },
      }),
    );
    expect(state.kind).toBe("inactive");
    expect(state.text).toBe("Relay sync: decompress off");
  });

  test("is ready when no drawing is focused", () => {
    const state = computeSyncState(input({ drawing: null }));
    expect(state.kind).toBe("inactive");
    expect(state.text).toBe("Relay sync: ready");
    expect(state.tooltip).toContain("after each Excalidraw save");
  });

  test("warns about a compressed drawing", () => {
    const state = computeSyncState(
      withDrawing(analysis({ storage: "compressed-json", elementCount: null, mergeable: false })),
    );
    expect(state.kind).toBe("warning");
    expect(state.text).toBe("Relay sync: compressed");
    expect(state.tooltip).toContain("decompresses such drawings automatically");
  });

  test("shows the Relay user for a mergeable drawing and never says live", () => {
    const state = computeSyncState(withDrawing(analysis()));
    expect(state.kind).toBe("active");
    expect(state.text).toBe("Relay · Anna");
    expect(state.tooltip).toContain("2 elements");
    expect(state.tooltip).toContain("after each Excalidraw save");
    expect(state.tooltip).toContain("not live");
    expect(state.text).not.toContain("live");
  });

  test("falls back to a neutral label without a Relay user", () => {
    const state = computeSyncState({ ...withDrawing(analysis()), relayUserName: null });
    expect(state.text).toBe("Relay · text");
  });

  test("warns instead of claiming an active merge when the scene is unreadable", () => {
    const state = computeSyncState(
      withDrawing(analysis({ elementCount: null, mergeable: false, problems: ["invalid-json"] })),
    );
    expect(state.kind).toBe("warning");
    expect(state.text).toBe("Relay sync: unreadable");
    expect(state.tooltip).toContain("invalid-json");
    expect(state.tooltip).toContain("cannot tell whether a merge is safe");
  });

  test("warns for a missing drawing block instead of claiming an active merge", () => {
    const state = computeSyncState(
      withDrawing(analysis({ storage: "missing", elementCount: null, mergeable: false, problems: ["missing-drawing-block"] })),
    );
    expect(state.text).toBe("Relay sync: unreadable");
  });
});

describe("compressedWarningText", () => {
  test("offers auto-decompress and names the text-merge risk", () => {
    const text = compressedWarningText("Skizze.excalidraw.md", true);
    expect(text).toContain("Relay syncs a shared drawing by merging its file text");
    expect(text).toContain("concurrent edits cannot be merged and can be lost");
    expect(text).toContain("decompresses such drawings automatically");
    expect(text).not.toContain("Decompress current Excalidraw file");
    expect(text).toContain("Skizze.excalidraw.md");
  });

  test("points to the setting when auto-decompress is off", () => {
    const text = compressedWarningText("Skizze.excalidraw.md", false);
    expect(text).toContain('Turn on "Auto-decompress drawings"');
    expect(text).toContain("Compress Excalidraw JSON in Markdown");
  });
});

describe("shouldWarnCompressed", () => {
  const base = {
    storage: "compressed-json" as const,
    warnOnCompressed: true,
    relayAvailable: true,
    alreadyWarned: false,
  };

  test("warns for a compressed drawing once", () => {
    expect(shouldWarnCompressed(base)).toBe(true);
    expect(shouldWarnCompressed({ ...base, alreadyWarned: true })).toBe(false);
  });

  test("is silent when the setting is off", () => {
    expect(shouldWarnCompressed({ ...base, warnOnCompressed: false })).toBe(false);
  });

  test("is silent when Relay is not installed", () => {
    expect(shouldWarnCompressed({ ...base, relayAvailable: false })).toBe(false);
  });

  test("is silent for mergeable formats", () => {
    expect(shouldWarnCompressed({ ...base, storage: "json" })).toBe(false);
    expect(shouldWarnCompressed({ ...base, storage: "missing" })).toBe(false);
  });
});
