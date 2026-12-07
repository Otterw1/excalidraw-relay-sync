import { describe, expect, test } from "bun:test";
import type { TFile, WorkspaceLeaf } from "obsidian";
import type { RelayTransport, TransportSink } from "../src/relay/RelayTransport";
import {
  FakeTextFileView,
  loadLogViewModule,
} from "./harness/fakeObsidian";

// Must run after the harness registered its fake "obsidian" module.
const { RelayLogView } = await loadLogViewModule();

const PATH = "SynqraRelayTest/synqra-relay-log.md";

function fileAt(path: string): TFile {
  return { path } as unknown as TFile;
}

class FakeTransport {
  source: string | null = null;
  sink: TransportSink | null = null;
  readonly ingested: { text: string; clear: boolean }[] = [];
  ready = 0;

  setSource(path: string | null): void {
    this.source = path;
  }

  setSink(sink: TransportSink | null): void {
    this.sink = sink;
  }

  ingest(text: string, clear: boolean): void {
    this.ingested.push({ text, clear });
  }

  sinkReady(_sink: TransportSink): void {
    this.ready += 1;
  }

  isSink(sink: TransportSink): boolean {
    return this.sink === sink;
  }

  clearSink(sink: TransportSink): void {
    if (this.sink === sink) this.sink = null;
  }

  stats() {
    return {
      docs: 0,
      pending: 0,
      lines: 0,
      applied: 0,
      skipped: 0,
      retries: 0,
      dropped: 0,
      loaded: true,
      sinkOpen: true,
    };
  }

  asTransport(): RelayTransport {
    return this as unknown as RelayTransport;
  }
}

type View = InstanceType<typeof RelayLogView>;

function makeView(transport: FakeTransport, onLoaded?: () => void): View {
  const view = new RelayLogView(
    {} as unknown as WorkspaceLeaf,
    transport.asTransport(),
    onLoaded,
  );
  view.file = fileAt(PATH);
  return view;
}

function saves(view: View) {
  return (view as unknown as FakeTextFileView).saves;
}

describe("RelayLogView save guard", () => {
  test("does not save before the file has loaded", async () => {
    const view = makeView(new FakeTransport());

    await view.save(false);

    expect(saves(view)).toHaveLength(0);
  });

  test("saves the loaded log", async () => {
    const transport = new FakeTransport();
    const view = makeView(transport);
    await view.onLoadFile(fileAt(PATH));
    view.data = "OLD LOG\n";

    await view.save(false);

    expect(saves(view)).toEqual([{ clear: false, data: "OLD LOG\n" }]);
    expect(transport.source).toBe(PATH);
    expect(transport.ready).toBe(1);
  });

  test("clear invalidates the guard so an empty view cannot overwrite the log", async () => {
    const view = makeView(new FakeTransport());
    await view.onLoadFile(fileAt(PATH));
    view.data = "OLD LOG\n";
    await view.save(false);

    view.clear();
    expect(view.data).toBe("");
    const before = saves(view).length;
    await view.save(false);

    expect(saves(view)).toHaveLength(before);
  });

  test("a switched file saves only after its own load", async () => {
    const view = makeView(new FakeTransport());
    const first = fileAt("Logs/first.md");
    const second = fileAt("Logs/second.md");
    await view.onLoadFile(first);
    view.data = "FIRST\n";
    view.clear();

    view.file = second;
    view.data = "SECOND\n";
    await view.save(false);
    expect(saves(view)).toHaveLength(0);

    await view.onLoadFile(second);
    await view.save(false);
    expect(saves(view).at(-1)?.data).toBe("SECOND\n");
  });

  test("onOpen does not replay old data under a different file path", async () => {
    const transport = new FakeTransport();
    const view = makeView(transport);
    await view.onLoadFile(fileAt(PATH));
    view.data = "OLD\n";
    const readyBefore = transport.ready;
    view.file = fileAt("Logs/other.md");

    await view.onOpen();

    expect(transport.ingested).toHaveLength(0);
    expect(transport.ready).toBe(readyBefore);
    expect(transport.source).toBe("Logs/other.md");
  });

  test("onOpen replays when the loaded path is still the view's file", async () => {
    const transport = new FakeTransport();
    const view = makeView(transport);
    await view.onLoadFile(fileAt(PATH));
    view.data = "READY\n";

    await view.onOpen();

    expect(transport.ingested).toEqual([{ text: "READY\n", clear: true }]);
    expect(transport.ready).toBe(2);
  });

  test("replace swaps the log data and requests a save", async () => {
    const view = makeView(new FakeTransport());
    await view.onLoadFile(fileAt(PATH));

    expect(view.replace("COMPACTED\n")).toBe(true);

    expect(view.data).toBe("COMPACTED\n");
    expect((view as unknown as FakeTextFileView).saveRequests).toBe(1);
  });

  test("replace is ignored before the file has loaded", async () => {
    const view = makeView(new FakeTransport());

    expect(view.replace("COMPACTED\n")).toBe(false);

    expect(view.data).toBe("");
  });

  test("onLoadFile calls the load callback for idle clearing", async () => {
    let loaded = 0;
    const view = makeView(new FakeTransport(), () => {
      loaded += 1;
    });

    await view.onLoadFile(fileAt(PATH));

    expect(loaded).toBe(1);
  });

  test("onUnloadFile saves before invalidating the guard", async () => {
    const view = makeView(new FakeTransport());
    await view.onLoadFile(fileAt(PATH));
    view.data = "UNLOAD\n";

    await view.onUnloadFile(fileAt(PATH));

    expect(saves(view).at(-1)?.data).toBe("UNLOAD\n");
    const afterUnload = saves(view).length;
    await view.save(false);
    expect(saves(view)).toHaveLength(afterUnload);
  });

  test("onClose saves, releases the sink and blocks a later empty save", async () => {
    const transport = new FakeTransport();
    const view = makeView(transport);
    await view.onLoadFile(fileAt(PATH));
    view.data = "CLOSE\n";
    transport.setSink(view);

    await view.onClose();

    expect(saves(view).at(-1)?.data).toBe("CLOSE\n");
    expect(transport.sink).toBeNull();
    const afterClose = saves(view).length;
    await view.save(false);
    expect(saves(view)).toHaveLength(afterClose);
  });
});
