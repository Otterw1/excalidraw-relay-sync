import { describe, expect, test } from "bun:test";
import { compressToBase64 } from "lz-string";
import {
  AutoDecompressor,
  autoDecompressEnabled,
  DecompressVault,
  MAX_AUTOMATIC_RETRIES,
} from "../src/excalidraw/AutoDecompress";
import type { DecompressProcessResult } from "../src/excalidraw/AutoDecompress";
import type { DrawingViewLike, OpenDrawing } from "../src/excalidraw/ExcalidrawAdapter";
import type { LogSink } from "../src/utils/Logger";

const FENCE = "```";
const PATH = "Skizze.excalidraw.md";

describe("autoDecompressEnabled", () => {
  test("refuses to start or write after unload", () => {
    expect(
      autoDecompressEnabled({
        unloaded: true,
        autoDecompress: true,
        relayInstalled: true,
      }),
    ).toBe(false);
    expect(
      autoDecompressEnabled({
        unloaded: false,
        autoDecompress: false,
        relayInstalled: true,
      }),
    ).toBe(false);
    expect(
      autoDecompressEnabled({
        unloaded: false,
        autoDecompress: true,
        relayInstalled: false,
      }),
    ).toBe(false);
    expect(
      autoDecompressEnabled({
        unloaded: false,
        autoDecompress: true,
        relayInstalled: true,
      }),
    ).toBe(true);
  });
});

const SCENE = {
  type: "excalidraw",
  version: 2,
  elements: [
    { id: "a", type: "rectangle" },
    { id: "b", type: "ellipse" },
  ],
  appState: { scrollX: 10, scrollY: 20 },
  files: {},
};

function markdown(payload: string, fence = "compressed-json"): string {
  return [
    "---",
    "",
    "excalidraw-plugin: parsed",
    "",
    "---",
    "# Excalidraw Data",
    "",
    "## Drawing",
    `${FENCE}${fence}`,
    payload,
    FENCE,
    "%%",
    "",
  ].join("\n");
}

function compressedMarkdown(scene: unknown = SCENE): string {
  return markdown(compressToBase64(JSON.stringify(scene)));
}

function plainMarkdown(scene: unknown = SCENE): string {
  return markdown(JSON.stringify(scene), "json");
}

class FakeVault implements DecompressVault {
  readonly files = new Map<string, string>();
  readonly reads: string[] = [];
  readonly freshReads: string[] = [];
  readonly writes: string[] = [];
  processCalls = 0;
  readError: Error | null = null;
  readFreshError: Error | null = null;
  processError: Error | null = null;
  onRead: ((path: string) => void) | null = null;
  onFreshRead: ((path: string) => void) | null = null;
  beforeProcess: ((path: string) => void) | null = null;
  deferredRead: Promise<string | null> | null = null;

  constructor(files: Record<string, string> = {}) {
    for (const [path, text] of Object.entries(files)) this.files.set(path, text);
  }

  async read(path: string): Promise<string | null> {
    this.reads.push(path);
    this.onRead?.(path);
    if (this.readError) throw this.readError;
    if (this.deferredRead) return this.deferredRead;
    return this.files.get(path) ?? null;
  }

  async readFresh(path: string): Promise<string | null> {
    this.freshReads.push(path);
    this.onFreshRead?.(path);
    if (this.readFreshError) throw this.readFreshError;
    return this.files.get(path) ?? null;
  }

  async process(
    path: string,
    update: (current: string) => string,
  ): Promise<DecompressProcessResult> {
    this.processCalls += 1;
    this.beforeProcess?.(path);
    if (this.processError) throw this.processError;
    const current = this.files.get(path);
    if (current === undefined) return "missing";
    const next = update(current);
    if (next === current) return "unchanged";
    this.files.set(path, next);
    this.writes.push(path);
    return "written";
  }
}

function drawing(
  path: string,
  dirty: boolean | (() => boolean),
  isActive = false,
  withDirtyFlag = true,
): OpenDrawing {
  const isDirty = typeof dirty === "boolean" ? () => dirty : dirty;
  return {
    path,
    isActive,
    views: [withDirtyFlag ? { isDirty } : {}],
  };
}

/** A view that loaded `PATH` at construction time. */
function viewFor(
  vault: FakeVault,
  changes: Partial<DrawingViewLike> = {},
): DrawingViewLike {
  return {
    file: { path: PATH },
    data: vault.files.get(PATH) ?? "",
    isDirty: () => true,
    ...changes,
  };
}

interface Harness {
  vault: FakeVault;
  decompressor: AutoDecompressor;
  plugin: unknown;
  log: LogSink;
  setEnabled(value: boolean): void;
}

function harness(
  files: Record<string, string> = {},
  options: {
    enabled?: boolean;
    plugin?: unknown;
    currentViews?: (path: string) => readonly DrawingViewLike[] | null;
    retryLimit?: () => number;
  } = {},
): Harness {
  const vault = new FakeVault(files);
  const plugin = options.plugin ?? { settings: { compress: false } };
  let enabled = options.enabled ?? true;
  const log: LogSink = {
    debug: () => undefined,
    info: () => undefined,
    error: () => undefined,
  };
  const decompressor = new AutoDecompressor({
    vault,
    getExcalidrawPlugin: () => plugin,
    isEnabled: () => enabled,
    currentViews: options.currentViews,
    retryLimit: options.retryLimit,
    log,
  });
  return {
    vault,
    decompressor,
    plugin,
    log,
    setEnabled: (value) => {
      enabled = value;
    },
  };
}

describe("AutoDecompressor conversion", () => {
  test("turns a compressed drawing into plain JSON", async () => {
    const { vault, decompressor } = harness({ [PATH]: compressedMarkdown() });

    const result = await decompressor.convert(drawing(PATH, false));

    expect(result.status).toBe("decompressed");
    expect(result.reason).toBeNull();
    expect(result.elementCount).toBe(2);
    expect(result.retried).toBe(false);
    expect(result.source).toContain(`${FENCE}json`);
    expect(vault.writes).toEqual([PATH]);
    expect(vault.files.get(PATH)).toContain(`${FENCE}json`);
    expect(vault.files.get(PATH)).not.toContain("compressed-json");
    // The result reports the text that was actually written, so the status
    // line and diagnostics analyse the file, not a stale read.
    expect(result.source).toBe(vault.files.get(PATH) ?? null);
  });

  test("leaves an already plain drawing alone", async () => {
    const { vault, decompressor } = harness({ [PATH]: plainMarkdown() });

    const result = await decompressor.convert(drawing(PATH, false));

    expect(result).toMatchObject({ status: "skipped", reason: "not-compressed" });
    expect(vault.processCalls).toBe(0);
    expect(vault.writes).toEqual([]);
  });

  test("reports a missing file without writing", async () => {
    const { vault, decompressor } = harness();

    const result = await decompressor.convert(drawing(PATH, false));

    expect(result).toMatchObject({ status: "skipped", reason: "file-missing" });
    expect(vault.processCalls).toBe(0);
  });

  test("does nothing while the feature is disabled", async () => {
    const { vault, decompressor } = harness(
      { [PATH]: compressedMarkdown() },
      { enabled: false },
    );

    const result = await decompressor.convert(drawing(PATH, false));

    expect(result).toMatchObject({ status: "skipped", reason: "disabled" });
    expect(vault.reads).toEqual([]);
    expect(vault.writes).toEqual([]);
  });

  test("converts every open clean drawing, active first", async () => {
    const first = "one.excalidraw.md";
    const second = "two.excalidraw.md";
    const source = compressedMarkdown();
    const { vault, decompressor } = harness({ [first]: source, [second]: source });

    const results = await decompressor.convertAll([
      drawing(first, false),
      drawing(second, false, true),
    ]);

    expect(vault.reads).toEqual([second, first]);
    expect(results.map((result) => result.path)).toEqual([second, first]);
    expect(results.map((result) => result.status)).toEqual(["decompressed", "decompressed"]);
    expect(vault.writes).toEqual([second, first]);
  });

  test("converts a clean background drawing but not a dirty focused one", async () => {
    const focused = "focused.excalidraw.md";
    const background = "background.excalidraw.md";
    const source = compressedMarkdown();
    const { vault, decompressor } = harness({ [focused]: source, [background]: source });

    const results = await decompressor.convertAll([
      drawing(focused, true, true),
      drawing(background, false),
    ]);

    const focusedResult = results.find((result) => result.path === focused);
    const backgroundResult = results.find((result) => result.path === background);
    expect(focusedResult).toMatchObject({ status: "skipped", reason: "dirty" });
    expect(backgroundResult?.status).toBe("decompressed");
    expect(vault.writes).toEqual([background]);
    expect(vault.files.get(focused)).toBe(source);
  });

  test("converts the same path at most once per call", async () => {
    const { vault, decompressor } = harness({ [PATH]: compressedMarkdown() });

    const results = await decompressor.convertAll([
      drawing(PATH, false),
      drawing(PATH, false, true),
    ]);

    expect(results).toHaveLength(1);
    expect(vault.reads).toHaveLength(1);
    expect(vault.writes).toHaveLength(1);
  });

  test("merges the views of a path that is passed twice", async () => {
    const { vault, decompressor } = harness({ [PATH]: compressedMarkdown() });
    const clean = drawing(PATH, false);
    const dirtyPane: OpenDrawing = {
      path: PATH,
      isActive: false,
      views: [{ isDirty: () => true }],
    };

    const results = await decompressor.convertAll([clean, dirtyPane]);

    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ status: "skipped", reason: "dirty" });
    expect(vault.writes).toEqual([]);
  });
});

describe("AutoDecompressor last result", () => {
  test("remembers a conversion for diagnostics", async () => {
    const { decompressor } = harness({ [PATH]: compressedMarkdown() });

    await decompressor.convert(drawing(PATH, false));

    expect(decompressor.lastResult(PATH)).toEqual({
      status: "decompressed",
      reason: null,
    });
  });

  test("remembers a dirty-check-unavailable skip", async () => {
    const { decompressor } = harness({ [PATH]: compressedMarkdown() });

    await decompressor.convert(drawing(PATH, false, true, false));

    expect(decompressor.lastResult(PATH)).toMatchObject({
      status: "skipped",
      reason: "dirty-check-unavailable",
    });
  });

  test("does not let a steady-state plain file erase the last useful attempt", async () => {
    const { vault, decompressor } = harness({ [PATH]: compressedMarkdown() });
    await decompressor.convert(drawing(PATH, false));

    // The next refresh reads the already converted file and reports plain JSON;
    // that says nothing new and must not hide the conversion.
    await decompressor.convert(drawing(PATH, false));

    expect(vault.writes).toHaveLength(1);
    expect(decompressor.lastResult(PATH)?.status).toBe("decompressed");
  });

  test("reset() forgets the remembered result", async () => {
    const { decompressor } = harness({ [PATH]: compressedMarkdown() });
    await decompressor.convert(drawing(PATH, false));

    decompressor.reset();

    expect(decompressor.lastResult(PATH)).toBeNull();
  });
});

describe("AutoDecompressor dirty protection", () => {
  test("does not write under unsaved edits", async () => {
    const { vault, decompressor } = harness({ [PATH]: compressedMarkdown() });

    const result = await decompressor.convert(drawing(PATH, true));

    expect(result).toMatchObject({ status: "skipped", reason: "dirty" });
    expect(vault.processCalls).toBe(0);
    expect(vault.writes).toEqual([]);
  });

  test("does not write when another pane of the same path is dirty", async () => {
    const { vault, decompressor } = harness({ [PATH]: compressedMarkdown() });
    const target: OpenDrawing = {
      path: PATH,
      isActive: true,
      views: [{ isDirty: () => false }, { isDirty: () => true }],
    };

    const result = await decompressor.convert(target);

    expect(result).toMatchObject({ status: "skipped", reason: "dirty" });
    expect(vault.writes).toEqual([]);
  });

  test("distinguishes a view without a dirty flag from a dirty view", async () => {
    const { vault, decompressor } = harness({ [PATH]: compressedMarkdown() });

    const result = await decompressor.convert(drawing(PATH, false, true, false));

    expect(result).toMatchObject({
      status: "skipped",
      reason: "dirty-check-unavailable",
    });
    expect(vault.writes).toEqual([]);
  });

  test("distinguishes a throwing dirty check from a dirty view", async () => {
    const { vault, decompressor } = harness({ [PATH]: compressedMarkdown() });
    const target: OpenDrawing = {
      path: PATH,
      isActive: true,
      views: [
        {
          isDirty: () => {
            throw new Error("boom");
          },
        },
      ],
    };

    const result = await decompressor.convert(target);

    expect(result).toMatchObject({
      status: "skipped",
      reason: "dirty-check-unavailable",
    });
    expect(vault.writes).toEqual([]);
  });

  test("re-checks dirty after the asynchronous read", async () => {
    const { vault, decompressor } = harness({ [PATH]: compressedMarkdown() });
    let dirty = false;
    vault.onRead = () => {
      dirty = true;
    };

    const result = await decompressor.convert(drawing(PATH, () => dirty));

    expect(result).toMatchObject({ status: "skipped", reason: "dirty" });
    expect(vault.processCalls).toBe(0);
    expect(vault.writes).toEqual([]);
  });

  test("re-checks dirty inside the write callback", async () => {
    const { vault, decompressor } = harness({ [PATH]: compressedMarkdown() });
    // Clean for the check after the read, dirty for the check at write time.
    let checks = 0;
    const view = {
      isDirty: () => {
        checks += 1;
        return checks > 1;
      },
    };

    const result = await decompressor.convert({ path: PATH, isActive: true, views: [view] });

    expect(result).toMatchObject({ status: "skipped", reason: "dirty" });
    expect(vault.processCalls).toBe(1);
    expect(vault.writes).toEqual([]);
    expect(vault.files.get(PATH)).toContain("compressed-json");
  });

  test("converts after the view was saved and is clean again", async () => {
    const { vault, decompressor } = harness({ [PATH]: compressedMarkdown() });
    let dirty = true;
    const target = drawing(PATH, () => dirty);

    expect(await decompressor.convert(target)).toMatchObject({
      status: "skipped",
      reason: "dirty",
    });
    dirty = false;
    expect((await decompressor.convert(target)).status).toBe("decompressed");
    expect(vault.writes).toEqual([PATH]);
  });
});

describe("AutoDecompressor dirty save through Excalidraw", () => {
  const OTHER = "Other.excalidraw.md";

  test("saves a dirty compressed drawing as plain JSON when compression is off", async () => {
    const { vault, decompressor } = harness({ [PATH]: compressedMarkdown() });
    let dirty = true;
    let saves = 0;
    const view = viewFor(vault, {
      isDirty: () => dirty,
      save: async () => {
        saves += 1;
        vault.files.set(PATH, plainMarkdown());
        dirty = false;
      },
    });

    const result = await decompressor.convert({
      path: PATH,
      isActive: true,
      views: [view],
    });

    expect(result).toMatchObject({
      status: "saved",
      reason: null,
      elementCount: 2,
      retried: false,
    });
    expect(result.source).toContain(`${FENCE}json`);
    expect(saves).toBe(1);
    // Excalidraw wrote the file, not this module's read-modify-write path.
    expect(vault.writes).toEqual([]);
    expect(vault.freshReads).toEqual([PATH, PATH]);
    expect(decompressor.lastResult(PATH)).toEqual({ status: "saved", reason: null });
  });

  test("prefers save with reload suppression and forced persistence", async () => {
    const { vault, decompressor } = harness({ [PATH]: compressedMarkdown() });
    const calls: Array<[boolean | undefined, boolean | undefined]> = [];
    let outcomes = 0;
    const view = viewFor(vault, {
      save: async (
        suppressReloadFromOwnWrite?: boolean,
        forcePersistence?: boolean,
      ) => {
        calls.push([suppressReloadFromOwnWrite, forcePersistence]);
        vault.files.set(PATH, plainMarkdown());
      },
      saveWithOutcome: async () => {
        outcomes += 1;
        return { status: "persisted" };
      },
    });

    const result = await decompressor.convert({ path: PATH, isActive: true, views: [view] });

    expect(result.status).toBe("saved");
    expect(calls).toEqual([[true, true]]);
    expect(outcomes).toBe(0);
  });

  test("falls back to saveWithOutcome and treats persisted as a success", async () => {
    const { vault, decompressor } = harness({ [PATH]: compressedMarkdown() });
    let outcomes = 0;
    const view = viewFor(vault, {
      saveWithOutcome: async () => {
        outcomes += 1;
        vault.files.set(PATH, plainMarkdown());
        return { status: "persisted" };
      },
    });

    const result = await decompressor.convert({ path: PATH, isActive: true, views: [view] });

    expect(result.status).toBe("saved");
    expect(outcomes).toBe(1);
  });

  test("does not save while Excalidraw compression is on", async () => {
    const plugin = { settings: { compress: true } };
    const { vault, decompressor } = harness({ [PATH]: compressedMarkdown() }, { plugin });
    let saves = 0;
    const view = viewFor(vault, {
      save: async () => {
        saves += 1;
      },
    });

    const result = await decompressor.convert({
      path: PATH,
      isActive: true,
      views: [view],
    });

    expect(result).toMatchObject({ status: "skipped", reason: "dirty" });
    expect(saves).toBe(0);
    expect(vault.freshReads).toEqual([]);
    expect(vault.writes).toEqual([]);
  });

  test("does not save when the compression setting cannot be read", async () => {
    const { vault, decompressor } = harness({ [PATH]: compressedMarkdown() }, { plugin: {} });
    let saves = 0;
    const view = viewFor(vault, {
      save: async () => {
        saves += 1;
      },
    });

    const result = await decompressor.convert({
      path: PATH,
      isActive: true,
      views: [view],
    });

    expect(result).toMatchObject({ status: "skipped", reason: "dirty" });
    expect(saves).toBe(0);
  });

  test("leaves two dirty panes alone instead of overwriting one scene", async () => {
    const { vault, decompressor } = harness({ [PATH]: compressedMarkdown() });
    let saves = 0;
    const save = async () => {
      saves += 1;
    };
    const views = [viewFor(vault, { save }), viewFor(vault, { save })];

    const result = await decompressor.convert({ path: PATH, isActive: true, views });

    expect(result).toMatchObject({ status: "skipped", reason: "dirty" });
    expect(saves).toBe(0);
    expect(vault.writes).toEqual([]);
  });

  test("does not save a dirty drawing that is already plain JSON", async () => {
    const { vault, decompressor } = harness({ [PATH]: plainMarkdown() });
    let saves = 0;
    const view = viewFor(vault, {
      save: async () => {
        saves += 1;
      },
    });

    const result = await decompressor.convert({
      path: PATH,
      isActive: true,
      views: [view],
    });

    expect(result).toMatchObject({ status: "skipped", reason: "dirty" });
    expect(saves).toBe(0);
    expect(vault.freshReads).toEqual([]);
  });

  test("rejects a corrupt dirty payload before asking Excalidraw to save it", async () => {
    const corrupt = markdown("not-a-valid-payload");
    const { vault, decompressor } = harness({ [PATH]: corrupt });
    let saves = 0;
    const view = viewFor(vault, {
      save: async () => {
        saves += 1;
        vault.files.set(PATH, plainMarkdown());
      },
    });

    const result = await decompressor.convert({ path: PATH, isActive: true, views: [view] });

    expect(result).toMatchObject({ status: "failed", reason: "corrupted" });
    expect(saves).toBe(0);
    expect(vault.files.get(PATH)).toBe(corrupt);
  });

  test("does not save when the file changed after the read", async () => {
    const { vault, decompressor } = harness({ [PATH]: compressedMarkdown() });
    let saves = 0;
    const view = viewFor(vault, {
      save: async () => {
        saves += 1;
      },
    });
    vault.onFreshRead = () => vault.files.set(PATH, plainMarkdown());

    const result = await decompressor.convert({
      path: PATH,
      isActive: true,
      views: [view],
    });

    expect(result).toMatchObject({ status: "skipped", reason: "changed-during-write" });
    expect(result.source).toBe(plainMarkdown());
    expect(saves).toBe(0);
    expect(vault.writes).toEqual([]);
  });

  test("does not save when compression is turned on during the read", async () => {
    const plugin = { settings: { compress: false } };
    const { vault, decompressor } = harness({ [PATH]: compressedMarkdown() }, { plugin });
    let saves = 0;
    const view = viewFor(vault, {
      save: async () => {
        saves += 1;
      },
    });
    vault.onFreshRead = () => {
      plugin.settings.compress = true;
    };

    const result = await decompressor.convert({
      path: PATH,
      isActive: true,
      views: [view],
    });

    expect(result).toMatchObject({ status: "skipped", reason: "compression-on" });
    expect(saves).toBe(0);
  });

  test("does not save a pane retargeted to another file during the read", async () => {
    const { vault, decompressor } = harness({ [PATH]: compressedMarkdown() });
    let saves = 0;
    const view = viewFor(vault, {
      save: async () => {
        saves += 1;
        vault.files.set(OTHER, plainMarkdown());
      },
    });
    vault.onFreshRead = () => {
      view.file = { path: OTHER };
    };

    const result = await decompressor.convert({
      path: PATH,
      isActive: true,
      views: [view],
    });

    expect(result).toMatchObject({ status: "skipped", reason: "changed-during-write" });
    expect(saves).toBe(0);
    expect(vault.files.get(PATH)).toContain("compressed-json");
    expect(vault.files.has(OTHER)).toBe(false);
  });

  test("skips when a new pane opens while the save is being prepared", async () => {
    const live: DrawingViewLike[] = [];
    const { vault, decompressor } = harness(
      { [PATH]: compressedMarkdown() },
      { currentViews: () => live },
    );
    let saves = 0;
    const view = viewFor(vault, {
      save: async () => {
        saves += 1;
      },
    });
    live.push(view);
    const newView = viewFor(vault, {
      isDirty: () => true,
      save: async () => {
        saves += 1;
      },
    });
    vault.onFreshRead = () => {
      live.push(newView);
    };

    const result = await decompressor.convert({ path: PATH, isActive: true, views: [view] });

    expect(result).toMatchObject({ status: "skipped", reason: "changed-during-write" });
    expect(saves).toBe(0);
  });

  test("skips when the view text changes during the fresh read", async () => {
    const { vault, decompressor } = harness({ [PATH]: compressedMarkdown() });
    let saves = 0;
    const view = viewFor(vault, {
      save: async () => {
        saves += 1;
      },
    });
    vault.onFreshRead = () => {
      view.data = markdown("a-newer-payload");
    };

    const result = await decompressor.convert({ path: PATH, isActive: true, views: [view] });

    expect(result).toMatchObject({ status: "skipped", reason: "changed-during-write" });
    expect(saves).toBe(0);
  });

  test("skips when the feature is disabled during the fresh read", async () => {
    const { vault, decompressor, setEnabled } = harness({ [PATH]: compressedMarkdown() });
    let saves = 0;
    const view = viewFor(vault, {
      save: async () => {
        saves += 1;
      },
    });
    vault.onFreshRead = () => setEnabled(false);

    const result = await decompressor.convert({ path: PATH, isActive: true, views: [view] });

    expect(result).toMatchObject({ status: "skipped", reason: "disabled" });
    expect(saves).toBe(0);
  });

  test("skips when the file disappears before the save", async () => {
    const { vault, decompressor } = harness({ [PATH]: compressedMarkdown() });
    let saves = 0;
    const view = viewFor(vault, {
      save: async () => {
        saves += 1;
      },
    });
    vault.onFreshRead = () => {
      vault.files.delete(PATH);
    };

    const result = await decompressor.convert({ path: PATH, isActive: true, views: [view] });

    expect(result).toMatchObject({ status: "skipped", reason: "file-missing" });
    expect(saves).toBe(0);
  });

  test("skips when the file disappears during the save", async () => {
    const { vault, decompressor } = harness({ [PATH]: compressedMarkdown() });
    let saves = 0;
    const view = viewFor(vault, {
      save: async () => {
        saves += 1;
        vault.files.delete(PATH);
      },
    });

    const result = await decompressor.convert({ path: PATH, isActive: true, views: [view] });

    expect(result).toMatchObject({ status: "skipped", reason: "file-missing" });
    expect(saves).toBe(1);
  });

  test("does not save a view whose loaded text differs from the file", async () => {
    const { vault, decompressor } = harness({ [PATH]: compressedMarkdown() });
    let saves = 0;
    const view = viewFor(vault, {
      data: markdown("a-different-payload"),
      save: async () => {
        saves += 1;
      },
    });

    const result = await decompressor.convert({ path: PATH, isActive: true, views: [view] });

    expect(result).toMatchObject({ status: "skipped", reason: "dirty" });
    expect(saves).toBe(0);
  });

  test("reports a failing Excalidraw save as a hard failure", async () => {
    const { vault, decompressor } = harness({ [PATH]: compressedMarkdown() });
    let saves = 0;
    const view = viewFor(vault, {
      save: async () => {
        saves += 1;
        throw new Error("boom");
      },
    });

    const first = await decompressor.convert({
      path: PATH,
      isActive: true,
      views: [view],
    });
    const second = await decompressor.convert({
      path: PATH,
      isActive: true,
      views: [view],
    });

    expect(first).toMatchObject({ status: "failed", reason: "save-error" });
    expect(second).toMatchObject({ status: "skipped", reason: "failed-earlier" });
    expect(saves).toBe(1);
    expect(vault.writes).toEqual([]);
  });

  test("treats a void save that left the file compressed as transient", async () => {
    const { vault, decompressor } = harness({ [PATH]: compressedMarkdown() });
    const view = viewFor(vault, {
      save: async () => {
        // A void save cannot report whether it wrote or yielded to Relay.
      },
    });

    const result = await decompressor.convert({
      path: PATH,
      isActive: true,
      views: [view],
    });

    expect(result).toMatchObject({ status: "skipped", reason: "save-skipped" });
    expect(vault.writes).toEqual([]);
    expect(decompressor.lastResult(PATH)).toEqual({
      status: "skipped",
      reason: "save-skipped",
    });
  });

  test("does not hard-fail a void save when a pane opens during the save", async () => {
    const live: DrawingViewLike[] = [];
    const { vault, decompressor } = harness(
      { [PATH]: compressedMarkdown() },
      { currentViews: () => live },
    );
    const view = viewFor(vault, {
      save: async () => {
        live.push(viewFor(vault, { isDirty: () => false }));
      },
    });
    live.push(view);

    const result = await decompressor.convert({ path: PATH, isActive: true, views: [view] });

    expect(result).toMatchObject({ status: "skipped", reason: "save-skipped" });
  });

  test("fails when a void save clears dirty but leaves the file compressed", async () => {
    const { vault, decompressor } = harness({ [PATH]: compressedMarkdown() });
    let dirty = true;
    const view = viewFor(vault, {
      isDirty: () => dirty,
      save: async () => {
        // Excalidraw believes it persisted, but wrote a compressed scene.
        dirty = false;
      },
    });

    const result = await decompressor.convert({
      path: PATH,
      isActive: true,
      views: [view],
    });

    expect(result).toMatchObject({ status: "failed", reason: "save-did-not-decompress" });
  });

  test("treats a skipped Excalidraw save as retryable", async () => {
    const { vault, decompressor } = harness({ [PATH]: compressedMarkdown() });
    const view = viewFor(vault, {
      saveWithOutcome: async () => ({ status: "skipped" }),
    });

    const first = await decompressor.convert({ path: PATH, isActive: true, views: [view] });
    const second = await decompressor.convert({ path: PATH, isActive: true, views: [view] });

    expect(first).toMatchObject({ status: "skipped", reason: "save-skipped" });
    expect(second).toMatchObject({ status: "skipped", reason: "save-skipped" });
    expect(vault.freshReads).toHaveLength(4);
    expect(decompressor.lastResult(PATH)).toEqual({
      status: "skipped",
      reason: "save-skipped",
    });
  });

  test("treats a failed save outcome as a hard failure", async () => {
    const { vault, decompressor } = harness({ [PATH]: compressedMarkdown() });
    const view = viewFor(vault, {
      saveWithOutcome: async () => ({ status: "failed" }),
    });

    const result = await decompressor.convert({ path: PATH, isActive: true, views: [view] });

    expect(result).toMatchObject({ status: "failed", reason: "save-error" });
  });

  test("treats unchanged and handed-off outcomes as transient", async () => {
    for (const status of [
      "unchanged",
      "window-migration-handed-off",
      "window-migration-persisted",
      "persistence-handed-off",
    ]) {
      const { vault, decompressor } = harness({ [PATH]: compressedMarkdown() });
      const view = viewFor(vault, {
        saveWithOutcome: async () => ({ status }),
      });

      const result = await decompressor.convert({
        path: PATH,
        isActive: true,
        views: [view],
      });

      expect(result).toMatchObject({ status: "skipped", reason: "save-skipped" });
    }
  });

  test("reports a persisted outcome that did not write plain JSON", async () => {
    const { vault, decompressor } = harness({ [PATH]: compressedMarkdown() });
    const view = viewFor(vault, {
      saveWithOutcome: async () => ({ status: "persisted" }),
    });

    const result = await decompressor.convert({ path: PATH, isActive: true, views: [view] });

    expect(result).toMatchObject({ status: "failed", reason: "save-did-not-decompress" });
  });

  test("reset during a save does not record the old attempt", async () => {
    const { vault, decompressor } = harness({ [PATH]: compressedMarkdown() });
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let started: () => void = () => undefined;
    const startedPromise = new Promise<void>((resolve) => {
      started = resolve;
    });
    const view = viewFor(vault, {
      saveWithOutcome: async () => {
        started();
        await gate;
        vault.files.set(PATH, plainMarkdown());
        return { status: "persisted" };
      },
    });

    const attempt = decompressor.convert({ path: PATH, isActive: true, views: [view] });
    await startedPromise;
    decompressor.reset();
    release();

    expect((await attempt).status).toBe("saved");
    expect(decompressor.lastResult(PATH)).toBeNull();
  });

  test("a reset starts a fresh attempt instead of reusing the stale one", async () => {
    const { vault, decompressor } = harness({ [PATH]: compressedMarkdown() });
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let started: () => void = () => undefined;
    const startedPromise = new Promise<void>((resolve) => {
      started = resolve;
    });
    let starts = 0;
    const view = viewFor(vault, {
      saveWithOutcome: async () => {
        starts += 1;
        started();
        await gate;
        vault.files.set(PATH, plainMarkdown());
        return { status: "persisted" };
      },
    });

    const first = decompressor.convert({ path: PATH, isActive: true, views: [view] });
    await startedPromise;
    decompressor.reset();
    const second = decompressor.convert({ path: PATH, isActive: true, views: [view] });
    release();

    expect((await first).status).toBe("saved");
    expect(await second).toMatchObject({ status: "skipped", reason: "dirty" });
    expect(starts).toBe(1);
  });

  test("treats a fresh-read error as a hard failure", async () => {
    const { vault, decompressor } = harness({ [PATH]: compressedMarkdown() });
    const view = viewFor(vault, {
      save: async () => {
        throw new Error("must not run");
      },
    });
    vault.readFreshError = new Error("permission denied");

    const result = await decompressor.convert({ path: PATH, isActive: true, views: [view] });

    expect(result).toMatchObject({ status: "failed", reason: "read-error" });
  });

  test("does not ask a view without save to save its edits", async () => {
    const { vault, decompressor } = harness({ [PATH]: compressedMarkdown() });
    const view = viewFor(vault);

    const result = await decompressor.convert({ path: PATH, isActive: true, views: [view] });

    expect(result).toMatchObject({ status: "skipped", reason: "dirty" });
    expect(vault.freshReads).toEqual([]);
  });
});

describe("AutoDecompressor concurrent changes", () => {
  test("abandons the write when the file changed after the read", async () => {
    const { vault, decompressor } = harness({ [PATH]: compressedMarkdown() });
    const concurrent = plainMarkdown();
    vault.beforeProcess = () => {
      vault.files.set(PATH, concurrent);
    };

    const result = await decompressor.convert(drawing(PATH, false));

    expect(result).toMatchObject({ status: "skipped", reason: "changed-during-write" });
    expect(vault.writes).toEqual([]);
    expect(vault.files.get(PATH)).toBe(concurrent);
  });

  test("abandons the write when a second dirty pane opens before it", async () => {
    const live: DrawingViewLike[] = [];
    const { vault, decompressor } = harness(
      { [PATH]: compressedMarkdown() },
      { currentViews: () => live },
    );
    const clean = viewFor(vault, { isDirty: () => false });
    live.push(clean);
    vault.beforeProcess = () => {
      live.push(viewFor(vault, { isDirty: () => true }));
    };

    const result = await decompressor.convert({
      path: PATH,
      isActive: true,
      views: [clean],
    });

    expect(result).toMatchObject({ status: "skipped", reason: "changed-during-write" });
    expect(vault.writes).toEqual([]);
    expect(vault.files.get(PATH)).toContain("compressed-json");
  });

  test("reports a file deleted between the read and the write", async () => {
    const { vault, decompressor } = harness({ [PATH]: compressedMarkdown() });
    vault.beforeProcess = () => {
      vault.files.delete(PATH);
    };

    const result = await decompressor.convert(drawing(PATH, false));

    expect(result).toMatchObject({ status: "skipped", reason: "file-missing" });
    expect(vault.writes).toEqual([]);
  });

  test("a concurrent change does not consume the retry budget", async () => {
    const { vault, decompressor } = harness({ [PATH]: compressedMarkdown() });
    vault.beforeProcess = () => {
      vault.files.set(PATH, plainMarkdown());
    };
    await decompressor.convert(drawing(PATH, false));
    vault.beforeProcess = null;
    vault.files.set(PATH, compressedMarkdown());

    const result = await decompressor.convert(drawing(PATH, false));

    expect(result.status).toBe("decompressed");
    expect(result.retried).toBe(false);
  });

  test("overlapping conversions of one path share a single attempt", async () => {
    const { vault, decompressor } = harness({ [PATH]: compressedMarkdown() });
    let release: (text: string) => void = () => undefined;
    vault.deferredRead = new Promise<string>((resolve) => {
      release = resolve;
    });
    const target = drawing(PATH, false);

    const first = decompressor.convert(target);
    const second = decompressor.convert(target);

    expect(second).toBe(first);
    expect(vault.reads).toHaveLength(1);
    release(compressedMarkdown());
    const [firstResult, secondResult] = await Promise.all([first, second]);
    expect(firstResult.status).toBe("decompressed");
    expect(secondResult).toBe(firstResult);
    expect(vault.writes).toHaveLength(1);
  });

  test("stops before the write when the feature is switched off during the read", async () => {
    const { vault, decompressor, setEnabled } = harness({ [PATH]: compressedMarkdown() });
    vault.onRead = () => setEnabled(false);

    const result = await decompressor.convert(drawing(PATH, false));

    expect(result).toMatchObject({ status: "skipped", reason: "disabled" });
    expect(vault.processCalls).toBe(0);
    expect(vault.writes).toEqual([]);
  });
});

describe("AutoDecompressor retries", () => {
  test("allows exactly two re-conversions after external recompression", async () => {
    const source = compressedMarkdown();
    const { vault, decompressor } = harness({ [PATH]: source });

    expect((await decompressor.convert(drawing(PATH, false))).retried).toBe(false);

    for (let attempt = 1; attempt <= MAX_AUTOMATIC_RETRIES; attempt += 1) {
      vault.files.set(PATH, source);
      const retry = await decompressor.convert(drawing(PATH, false));
      expect(retry.status).toBe("decompressed");
      expect(retry.retried).toBe(true);
    }

    vault.files.set(PATH, source);
    const limited = await decompressor.convert(drawing(PATH, false));
    expect(limited).toMatchObject({ status: "skipped", reason: "retry-limit" });
    expect(vault.writes).toHaveLength(1 + MAX_AUTOMATIC_RETRIES);
    expect(vault.files.get(PATH)).toContain("compressed-json");
  });

  test("honors a custom retry limit", async () => {
    const source = compressedMarkdown();
    const { vault, decompressor } = harness(
      { [PATH]: source },
      { retryLimit: () => 1 },
    );

    expect((await decompressor.convert(drawing(PATH, false))).retried).toBe(false);

    vault.files.set(PATH, source);
    const retry = await decompressor.convert(drawing(PATH, false));
    expect(retry.status).toBe("decompressed");
    expect(retry.retried).toBe(true);

    vault.files.set(PATH, source);
    const limited = await decompressor.convert(drawing(PATH, false));
    expect(limited).toMatchObject({ status: "skipped", reason: "retry-limit" });
    expect(vault.writes).toHaveLength(2);
  });

  test("a zero retry limit disables re-conversion", async () => {
    const source = compressedMarkdown();
    const { vault, decompressor } = harness(
      { [PATH]: source },
      { retryLimit: () => 0 },
    );

    expect((await decompressor.convert(drawing(PATH, false))).status).toBe(
      "decompressed",
    );

    vault.files.set(PATH, source);
    const limited = await decompressor.convert(drawing(PATH, false));
    expect(limited).toMatchObject({ status: "skipped", reason: "retry-limit" });
    expect(vault.writes).toHaveLength(1);
  });

  test("does not fight Excalidraw when its compression is back on", async () => {
    const source = compressedMarkdown();
    const plugin = { settings: { compress: false } };
    const { vault, decompressor } = harness({ [PATH]: source }, { plugin });

    expect((await decompressor.convert(drawing(PATH, false))).status).toBe("decompressed");
    plugin.settings.compress = true;
    vault.files.set(PATH, source);

    const result = await decompressor.convert(drawing(PATH, false));

    expect(result).toMatchObject({ status: "skipped", reason: "compression-on" });
    expect(vault.writes).toHaveLength(1);
  });

  test("does not retry when the compression setting cannot be read", async () => {
    const source = compressedMarkdown();
    const { vault, decompressor } = harness({ [PATH]: source }, { plugin: {} });

    expect((await decompressor.convert(drawing(PATH, false))).status).toBe("decompressed");
    vault.files.set(PATH, source);

    const result = await decompressor.convert(drawing(PATH, false));

    expect(result).toMatchObject({ status: "skipped", reason: "compression-on" });
    expect(vault.writes).toHaveLength(1);
  });

  test("reset() during an in-flight attempt does not re-block the path", async () => {
    const { vault, decompressor } = harness({ [PATH]: markdown("not-a-valid-payload") });
    let release: (text: string) => void = () => undefined;
    vault.deferredRead = new Promise<string>((resolve) => {
      release = resolve;
    });

    const first = decompressor.convert(drawing(PATH, false));
    decompressor.reset();
    release(markdown("not-a-valid-payload"));
    expect((await first).status).toBe("failed");

    vault.deferredRead = null;
    vault.files.set(PATH, compressedMarkdown());
    const second = await decompressor.convert(drawing(PATH, false));
    expect(second).toMatchObject({ status: "decompressed", retried: false });
  });

  test("reset() restores the retry budget after the user toggles the feature", async () => {
    const source = compressedMarkdown();
    const { vault, decompressor } = harness({ [PATH]: source });
    await decompressor.convert(drawing(PATH, false));
    for (let attempt = 0; attempt < MAX_AUTOMATIC_RETRIES; attempt += 1) {
      vault.files.set(PATH, source);
      await decompressor.convert(drawing(PATH, false));
    }
    vault.files.set(PATH, source);
    expect((await decompressor.convert(drawing(PATH, false))).reason).toBe("retry-limit");

    decompressor.reset();
    const afterReset = await decompressor.convert(drawing(PATH, false));

    expect(afterReset.status).toBe("decompressed");
    expect(afterReset.retried).toBe(false);
  });
});

describe("AutoDecompressor failures", () => {
  test("does not retry a corrupted payload until reset", async () => {
    const { vault, decompressor } = harness({ [PATH]: markdown("not-a-valid-payload") });

    const first = await decompressor.convert(drawing(PATH, false));
    expect(first).toMatchObject({ status: "failed", reason: "corrupted" });
    expect(vault.writes).toEqual([]);

    vault.files.set(PATH, compressedMarkdown());
    const blocked = await decompressor.convert(drawing(PATH, false));
    expect(blocked).toMatchObject({ status: "skipped", reason: "failed-earlier" });
    expect(vault.reads).toHaveLength(1);

    decompressor.reset();
    expect((await decompressor.convert(drawing(PATH, false))).status).toBe("decompressed");
  });

  test("rejects a payload that is not an Excalidraw scene", async () => {
    const payload = compressToBase64(JSON.stringify({ nodes: [] }));
    const { decompressor } = harness({ [PATH]: markdown(payload) });

    const result = await decompressor.convert(drawing(PATH, false));

    expect(result).toMatchObject({ status: "failed", reason: "not-an-excalidraw-scene" });
  });

  test("treats a read error as a hard failure", async () => {
    const { vault, decompressor } = harness({ [PATH]: compressedMarkdown() });
    vault.readError = new Error("permission denied");

    const first = await decompressor.convert(drawing(PATH, false));
    expect(first).toMatchObject({ status: "failed", reason: "read-error" });

    vault.readError = null;
    const second = await decompressor.convert(drawing(PATH, false));
    expect(second).toMatchObject({ status: "skipped", reason: "failed-earlier" });
  });

  test("treats a write error as a hard failure", async () => {
    const { vault, decompressor } = harness({ [PATH]: compressedMarkdown() });
    vault.processError = new Error("disk full");

    const first = await decompressor.convert(drawing(PATH, false));
    expect(first).toMatchObject({ status: "failed", reason: "write-error" });

    vault.processError = null;
    const second = await decompressor.convert(drawing(PATH, false));
    expect(second).toMatchObject({ status: "skipped", reason: "failed-earlier" });
  });
});
