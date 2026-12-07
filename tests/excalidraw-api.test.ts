import { describe, expect, test } from "bun:test";
import { countExcalidrawViews } from "../src/excalidraw/ExcalidrawApi";
import { FakeApp, FakeView } from "./harness/fakeObsidian";

describe("countExcalidrawViews", () => {
  test("counts every Excalidraw pane, including background panes", () => {
    const app = new FakeApp();
    app.views.push(new FakeView("one.excalidraw.md"));
    app.views.push(new FakeView("two.excalidraw.md"));
    expect(countExcalidrawViews(app.asApp())).toBe(2);
  });

  test("returns zero when only non-Excalidraw views are open", () => {
    const app = new FakeApp();
    expect(countExcalidrawViews(app.asApp())).toBe(0);
  });
});
