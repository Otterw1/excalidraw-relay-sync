import { afterAll, describe, expect, test } from "bun:test";
import type { TFile } from "obsidian";
import {
  elementMap,
  FakeApp,
  FakeLogger,
  FakeTransport,
  FakeView,
  installFakeWindow,
  loadBindingModule,
  rectangle,
  restoreFakeWindow,
} from "./harness/fakeObsidian";

// Must run after the harness registered its fake "obsidian" module.
const { ExcalidrawBinding } = await loadBindingModule();

const PATH = "Drawings/Test.excalidraw.md";

function fileAt(path: string): TFile {
  return { path } as unknown as TFile;
}

function setup() {
  const window = installFakeWindow();
  const app = new FakeApp();
  const view = new FakeView(PATH);
  app.views.push(view);
  const transport = new FakeTransport();
  const map = elementMap(transport.getDoc(PATH).doc);
  const binding = new ExcalidrawBinding(
    app.asApp(),
    transport.asTransport(),
    new FakeLogger().asLogger(),
  );
  return { window, view, transport, map, binding };
}

async function activated() {
  const context = setup();
  expect(await context.binding.activateForFile(fileAt(PATH))).toBe(true);
  return context;
}

afterAll(() => {
  restoreFakeWindow();
});

describe("remote apply batching", () => {
  test("two remote map changes become one scene update in a microtask", async () => {
    const { view, map } = await activated();

    map.set("a", JSON.stringify(rectangle("a")));
    map.set("b", JSON.stringify(rectangle("b")));

    // Nothing is applied synchronously: both records wait for the microtask.
    expect(view.api.scenes).toHaveLength(0);

    await Promise.resolve();

    expect(view.api.scenes).toHaveLength(1);
    expect(
      view.api.elements.map((element) => element.id).sort(),
    ).toEqual(["a", "b"]);
  });

  test("a local transaction is not echoed back into the scene", async () => {
    const { view, map, transport } = await activated();
    const doc = transport.docs.get(PATH)?.doc;
    expect(doc).toBeDefined();

    doc?.transact(() => {
      map.set("local", JSON.stringify(rectangle("local")));
    }, "local");

    await Promise.resolve();

    expect(view.api.scenes).toHaveLength(0);
  });
});

describe("pointer interaction", () => {
  test("a remote change waits for pointer-up, then applies once and flushes", async () => {
    const { window, view, transport, map } = await activated();

    // Leave the activation settle window so an empty scene would otherwise
    // apply the remote map inside syncLocalChanges as well.
    window.tick(700);

    const flushesBeforePointerUp = transport.flushCalls;
    view.contentEl.dispatch("pointerdown");
    map.set("stroke", JSON.stringify(rectangle("stroke")));
    await Promise.resolve();
    expect(view.api.scenes).toHaveLength(0);

    window.dispatch("pointerup");

    expect(view.api.scenes).toHaveLength(1);
    expect(transport.flushCalls).toBe(flushesBeforePointerUp + 1);
    expect(view.api.elements.map((element) => element.id)).toContain(
      "stroke",
    );

    // The direct apply covered the pending map; its queued microtask must not
    // render the same scene a second time.
    await Promise.resolve();
    expect(view.api.scenes).toHaveLength(1);
  });
});

describe("binding lifetime", () => {
  test("keeps driving the drawing while a note is the active file", async () => {
    const { view, map, binding } = await activated();

    expect(await binding.activateForFile(fileAt("Notes/todo.md"))).toBe(true);

    map.set("while-note", JSON.stringify(rectangle("while-note")));
    await Promise.resolve();

    expect(view.api.elements.map((element) => element.id)).toContain(
      "while-note",
    );
    expect(view.saveCalls).toBe(0);
  });

  test("a queued remote apply survives switching focus to a note", async () => {
    const { view, map, binding } = await activated();

    map.set("queued", JSON.stringify(rectangle("queued")));
    expect(await binding.activateForFile(null)).toBe(true);

    await Promise.resolve();

    expect(view.api.scenes).toHaveLength(1);
  });

  test("unbinds when the drawing pane is gone and ignores later changes", async () => {
    const { view, map, binding } = await activated();

    view.contentEl.isConnected = false;
    expect(await binding.activateForFile(fileAt("Notes/todo.md"))).toBe(false);
    expect(view.saveCalls).toBe(1);

    map.set("after-unbind", JSON.stringify(rectangle("after-unbind")));
    await Promise.resolve();

    expect(view.api.scenes).toHaveLength(0);
  });

  test("destroy removes the observer and both event targets", async () => {
    const { window, view, map, binding } = await activated();

    binding.destroy();

    expect(window.listenerCount("pointerup")).toBe(0);
    expect(window.listenerCount("blur")).toBe(0);
    expect(view.contentEl.listenerCount("pointerdown")).toBe(0);
    expect(window.pendingTimerCount()).toBe(0);

    map.set("after-destroy", JSON.stringify(rectangle("after-destroy")));
    await Promise.resolve();

    expect(view.api.scenes).toHaveLength(0);
  });
});
