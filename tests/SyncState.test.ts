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
    canRegisterTextView: true,
    excalidrawInstalled: true,
    liveSync: true,
    registrationActive: true,
    registrationError: null,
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

  test("reports Relay before it has published an API", () => {
    const state = computeSyncState(input({ relayApiStatus: "missing-api" }));
    expect(state.kind).toBe("unavailable");
    expect(state.text).toBe("Relay sync: Relay not ready");
  });

  test("reports an unsupported Relay build", () => {
    const state = computeSyncState(
      input({ relayApiStatus: "incomplete-api", canRegisterTextView: false }),
    );
    expect(state.kind).toBe("unavailable");
    expect(state.text).toContain("unsupported");
  });

  test("surfaces a rejected registration", () => {
    const state = computeSyncState(input({ registrationError: "relay is unloading" }));
    expect(state.kind).toBe("error");
    expect(state.tooltip).toContain("relay is unloading");
  });

  test("says off when live sync is disabled, even for a compressed drawing", () => {
    const state = computeSyncState(
      input({ liveSync: false, drawing: { path: "a.md", analysis: analysis({ storage: "compressed-json" }) } }),
    );
    expect(state.kind).toBe("inactive");
    expect(state.text).toBe("Relay sync: off");
  });

  test("is ready when no drawing is focused", () => {
    const state = computeSyncState(input({ drawing: null }));
    expect(state.kind).toBe("inactive");
    expect(state.text).toBe("Relay sync: ready");
  });

  test("warns about a compressed drawing", () => {
    const state = computeSyncState(
      withDrawing(analysis({ storage: "compressed-json", elementCount: null, mergeable: false })),
    );
    expect(state.kind).toBe("warning");
    expect(state.text).toBe("Relay sync: compressed");
    expect(state.tooltip).toContain("decompresses such drawings automatically");
  });

  test("shows the Relay user for a mergeable drawing", () => {
    const state = computeSyncState(withDrawing(analysis()));
    expect(state.kind).toBe("active");
    expect(state.text).toBe("Relay · Anna");
    expect(state.tooltip).toContain("2 elements");
  });

  test("falls back to a neutral label without a Relay user", () => {
    const state = computeSyncState(withDrawing(analysis()));
    expect(state.text).toBe("Relay · Anna");
    expect(computeSyncState({ ...withDrawing(analysis()), relayUserName: null }).text).toBe(
      "Relay · live",
    );
  });

  test("does not claim success before Relay accepts the registration", () => {
    const state = computeSyncState({ ...withDrawing(analysis()), registrationActive: false });
    expect(state.kind).toBe("warning");
    expect(state.text).toBe("Relay sync: pending");
  });

  test("marks an unreadable scene instead of reporting zero elements", () => {
    const state = computeSyncState(
      withDrawing(analysis({ elementCount: null, mergeable: false, problems: ["invalid-json"] })),
    );
    expect(state.tooltip).toContain("scene unreadable");
  });
});

describe("compressedWarningText", () => {
  test("offers auto-decompress instead of the unavailable Excalidraw command", () => {
    const text = compressedWarningText("Skizze.excalidraw.md", true);
    expect(text).toContain("If this drawing is in a Relay shared folder");
    expect(text).toContain("compressed scene does not survive");
    expect(text).toContain("decompresses such drawings automatically");
    expect(text).not.toContain("Decompress current Excalidraw file");
    expect(text).toContain("Skizze.excalidraw.md");
  });

  test("points to the setting when auto-decompress is off", () => {
    const text = compressedWarningText("Skizze.excalidraw.md", false);
    expect(text).toContain("Turn on \"Auto-decompress drawings\"");
    expect(text).toContain("Compress Excalidraw JSON in Markdown");
  });
});

describe("shouldWarnCompressed", () => {
  const base = {
    storage: "compressed-json" as const,
    warnOnCompressed: true,
    syncActive: true,
    alreadyWarned: false,
  };

  test("warns for a compressed drawing once", () => {
    expect(shouldWarnCompressed(base)).toBe(true);
    expect(shouldWarnCompressed({ ...base, alreadyWarned: true })).toBe(false);
  });

  test("is silent when the setting is off", () => {
    expect(shouldWarnCompressed({ ...base, warnOnCompressed: false })).toBe(false);
  });

  test("is silent when Relay is not driving drawings", () => {
    // Relay absent, live sync off, or registration rejected.
    expect(shouldWarnCompressed({ ...base, syncActive: false })).toBe(false);
  });

  test("is silent for mergeable formats", () => {
    expect(shouldWarnCompressed({ ...base, storage: "json" })).toBe(false);
    expect(shouldWarnCompressed({ ...base, storage: "missing" })).toBe(false);
  });
});
