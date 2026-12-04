import { describe, expect, test } from "bun:test";
import {
  EXCALIDRAW_VIEW_TYPE,
  inspectExcalidrawPlugin,
  dirtyDrawingViews,
  drawingDirtyState,
  drawingViewData,
  drawingViewPath,
  drawingViewSaveRequest,
  listOpenDrawings,
  OpenDrawing,
  WorkspaceLike,
} from "../src/excalidraw/ExcalidrawAdapter";

interface FakeView {
  getViewType(): string;
  file: { path: string };
  isDirty?: () => unknown;
  save?: (
    suppressReloadFromOwnWrite?: boolean,
    forcePersistence?: boolean,
  ) => unknown;
  saveWithOutcome?: () => unknown;
  data?: unknown;
}

function drawingView(path: string): FakeView {
  return {
    getViewType: () => EXCALIDRAW_VIEW_TYPE,
    file: { path },
  };
}

function markdownView(path: string): FakeView {
  return {
    getViewType: () => "markdown",
    file: { path },
  };
}

function workspaceWith(views: FakeView[], active?: FakeView): WorkspaceLike {
  return {
    iterateAllLeaves: (callback) => {
      for (const view of views) callback({ view });
    },
    activeLeaf: active ? { view: active } : null,
  };
}

describe("listOpenDrawings", () => {
  test("accepts an Excalidraw view with a file", () => {
    const drawings = listOpenDrawings(workspaceWith([drawingView("a.excalidraw.md")]));
    expect(drawings.map((drawing) => drawing.path)).toEqual(["a.excalidraw.md"]);
  });

  test("rejects other view types, missing files and non-views", () => {
    const drawings = listOpenDrawings(
      workspaceWith([
        markdownView("a.md"),
        { getViewType: () => EXCALIDRAW_VIEW_TYPE } as unknown as FakeView,
        { getViewType: "excalidraw" } as unknown as FakeView,
      ]),
    );
    expect(drawings).toEqual([]);
  });

  test("lists only drawings and marks the active one", () => {
    const first = drawingView("one.excalidraw.md");
    const second = drawingView("two.excalidraw.md");
    const drawings = listOpenDrawings(
      workspaceWith([first, markdownView("note.md"), second], second),
    );
    expect(drawings.map((drawing) => drawing.path)).toEqual([
      "one.excalidraw.md",
      "two.excalidraw.md",
    ]);
    expect(drawings.find((drawing) => drawing.path === "two.excalidraw.md")?.isActive).toBe(true);
    expect(drawings.find((drawing) => drawing.path === "one.excalidraw.md")?.isActive).toBe(false);
  });

  test("the same drawing open in two panes appears once with both views", () => {
    const drawings = listOpenDrawings(
      workspaceWith([drawingView("same.excalidraw.md"), drawingView("same.excalidraw.md")]),
    );
    expect(drawings).toHaveLength(1);
    expect(drawings[0]?.views).toHaveLength(2);
  });

  test("the active pane comes first when a path is open twice", () => {
    const active = {
      ...drawingView("same.excalidraw.md"),
      isDirty: () => true,
    };
    const background = {
      ...drawingView("same.excalidraw.md"),
      isDirty: () => false,
    };
    const drawings = listOpenDrawings(workspaceWith([active, background], active));
    expect(drawings).toHaveLength(1);
    expect(drawings[0]?.views[0]).toBe(active);
    expect(drawings[0]?.views[1]).toBe(background);
    expect(drawingDirtyState(drawings[0] as OpenDrawing)).toBe("dirty");
  });

  test("the active view is moved first when a background pane is visited first", () => {
    const background = drawingView("same.excalidraw.md");
    const active = {
      ...drawingView("same.excalidraw.md"),
      isDirty: () => true,
    };
    const drawings = listOpenDrawings(workspaceWith([background, active], active));
    expect(drawings).toHaveLength(1);
    expect(drawings[0]?.views[0]).toBe(active);
    expect(drawings[0]?.views[1]).toBe(background);
    expect(drawings[0]?.isActive).toBe(true);
  });

  test("a dirty background pane protects the path even when the active view is clean", () => {
    const background = {
      ...drawingView("same.excalidraw.md"),
      isDirty: () => true,
    };
    const active = {
      ...drawingView("same.excalidraw.md"),
      isDirty: () => false,
    };
    const drawings = listOpenDrawings(workspaceWith([background, active], active));
    expect(drawings).toHaveLength(1);
    expect(drawings[0]?.views[0]).toBe(active);
    expect(drawingDirtyState(drawings[0] as OpenDrawing)).toBe("dirty");
  });

  test("returns nothing when no drawing is open", () => {
    expect(listOpenDrawings(workspaceWith([markdownView("note.md")]))).toEqual([]);
  });
});

function openDrawing(view: FakeView): OpenDrawing {
  return { path: view.file.path, isActive: true, views: [view] };
}

describe("drawing view save request", () => {
  test("prefers save with reload suppression and forced persistence", async () => {
    const calls: Array<[boolean | undefined, boolean | undefined]> = [];
    let outcomes = 0;
    const view = {
      ...drawingView("a.excalidraw.md"),
      save: async (
        suppressReloadFromOwnWrite?: boolean,
        forcePersistence?: boolean,
      ) => {
        calls.push([suppressReloadFromOwnWrite, forcePersistence]);
      },
      saveWithOutcome: async () => {
        outcomes += 1;
        return { status: "persisted" };
      },
    };

    const request = drawingViewSaveRequest(view);
    expect(request).not.toBeNull();
    await request?.();
    expect(calls).toEqual([[true, true]]);
    expect(outcomes).toBe(0);
  });

  test("falls back to saveWithOutcome and returns null without either", async () => {
    const calls: string[] = [];
    const view = {
      ...drawingView("a.excalidraw.md"),
      saveWithOutcome: async () => {
        calls.push("outcome");
        return { status: "persisted" };
      },
    };

    const request = drawingViewSaveRequest(view);
    expect(request).not.toBeNull();
    await request?.();
    expect(calls).toEqual(["outcome"]);
    expect(drawingViewSaveRequest(drawingView("a.excalidraw.md"))).toBeNull();
  });

  test("reads the path and loaded text only when the view exposes them", () => {
    const view = { ...drawingView("a.excalidraw.md"), data: "source" };
    expect(drawingViewPath(view)).toBe("a.excalidraw.md");
    expect(drawingViewData(view)).toBe("source");
    expect(drawingViewPath({})).toBeNull();
    expect(drawingViewData({})).toBeNull();
  });
});

describe("dirtyDrawingViews", () => {
  test("returns only the dirty views of a drawing", () => {
    const dirty = { ...drawingView("a.excalidraw.md"), isDirty: () => true };
    const clean = { ...drawingView("a.excalidraw.md"), isDirty: () => false };
    const drawing: OpenDrawing = {
      path: "a.excalidraw.md",
      isActive: true,
      views: [dirty, clean],
    };
    expect(dirtyDrawingViews(drawing)).toEqual([dirty]);
  });

  test("returns an empty list only when every view is clean", () => {
    const first = { ...drawingView("a.excalidraw.md"), isDirty: () => false };
    const second = { ...drawingView("a.excalidraw.md"), isDirty: () => false };
    expect(
      dirtyDrawingViews({ path: "a.excalidraw.md", isActive: true, views: [first, second] }),
    ).toEqual([]);
  });

  test("returns null when a view cannot report", () => {
    const clean = { ...drawingView("a.excalidraw.md"), isDirty: () => false };
    const unknown = { ...drawingView("a.excalidraw.md"), data: "source" };
    expect(
      dirtyDrawingViews({ path: "a.excalidraw.md", isActive: true, views: [clean, unknown] }),
    ).toBeNull();
  });
});

describe("drawingDirtyState", () => {
  test("trusts Excalidraw's isDirty flag", () => {
    const view = { ...drawingView("a.excalidraw.md"), isDirty: () => true };
    expect(drawingDirtyState(openDrawing(view))).toBe("dirty");

    const clean = { ...drawingView("a.excalidraw.md"), isDirty: () => false, data: "other" };
    expect(drawingDirtyState(openDrawing(clean))).toBe("clean");
  });

  test("reports a throwing dirty check as unknown, not dirty", () => {
    const view = {
      ...drawingView("a.excalidraw.md"),
      isDirty: () => {
        throw new Error("boom");
      },
    };
    expect(drawingDirtyState(openDrawing(view))).toBe("unknown");
  });

  test("reports a view without a dirty flag as unknown", () => {
    const view = { ...drawingView("a.excalidraw.md"), data: "source" };
    expect(drawingDirtyState(openDrawing(view))).toBe("unknown");
  });

  test("reports any pane without a dirty flag as unknown", () => {
    const clean = { ...drawingView("a.excalidraw.md"), isDirty: () => false };
    const unknown = { ...drawingView("a.excalidraw.md"), data: "source" };
    const drawing: OpenDrawing = {
      path: "a.excalidraw.md",
      isActive: true,
      views: [clean, unknown],
    };
    expect(drawingDirtyState(drawing)).toBe("unknown");
  });

  test("reports a drawing without any open view as unknown", () => {
    expect(
      drawingDirtyState({ path: "a.excalidraw.md", isActive: false, views: [] }),
    ).toBe("unknown");
  });
});

describe("inspectExcalidrawPlugin", () => {
  test("reports installation and version", () => {
    expect(inspectExcalidrawPlugin({ manifest: { version: "2.21.0" } })).toEqual({
      installed: true,
      version: "2.21.0",
    });
    expect(inspectExcalidrawPlugin({})).toEqual({ installed: true, version: null });
    expect(inspectExcalidrawPlugin(undefined)).toEqual({ installed: false, version: null });
  });
});
