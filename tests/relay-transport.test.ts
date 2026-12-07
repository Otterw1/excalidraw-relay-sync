import { describe, expect, test } from "bun:test";
import * as Y from "yjs";
import { LOG_HEADER, encodeLine, parseLog } from "../src/relay/RelayLogCodec";
import {
  RelayTransport,
  type TransportSink,
} from "../src/relay/RelayTransport";

class MemorySink implements TransportSink {
  content = "";
  private open = true;

  append(line: string): void {
    this.content += `${line}\n`;
  }

  replace(text: string): boolean {
    this.content = text;
    return true;
  }

  isOpen(): boolean {
    return this.open;
  }

  text(): string {
    return this.content;
  }
}

/** Simulates Relay's resync overwriting the view right after a local append. */
class DropFirstSink extends MemorySink {
  private dropped = false;

  override append(line: string): void {
    if (!this.dropped) {
      this.dropped = true;
      this.content = "";
      return;
    }
    super.append(line);
  }
}

/** Simulates a read-only document whose requestSave always resyncs. */
class AlwaysDropSink extends MemorySink {
  override append(): void {
    this.content = "";
  }
}

/** Writes part of a replacement, then throws once, like a failed save. */
class PartialThrowSink extends MemorySink {
  private failed = false;

  override replace(text: string): boolean {
    if (!this.failed) {
      this.failed = true;
      this.content = text.slice(0, Math.min(10, text.length));
      throw new Error("write failed");
    }
    this.content = text;
    return true;
  }
}

/** Writes the replacement, then cannot be read back once. */
class ThrowingTextSink extends MemorySink {
  private replaced = false;
  private threw = false;

  override replace(text: string): boolean {
    this.replaced = true;
    return super.replace(text);
  }

  override text(): string {
    if (this.replaced && !this.threw) {
      this.threw = true;
      throw new Error("text unavailable");
    }
    return super.text();
  }
}

/** Acknowledges a replacement but stores different text for a while. */
class TamperSink extends MemorySink {
  private tampersLeft: number;

  constructor(tampers = 1) {
    super();
    this.tampersLeft = tampers;
  }

  override replace(text: string): boolean {
    if (this.tampersLeft > 0) {
      this.tampersLeft -= 1;
      this.content = `${text}<!--tampered-->`;
    } else {
      this.content = text;
    }
    return true;
  }
}

async function waitFor(
  check: () => boolean,
  timeoutMs = 2000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!check()) {
    if (Date.now() > deadline) throw new Error("timed out waiting for condition");
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

function connected(retryMs = 5): {
  transport: RelayTransport;
  sink: MemorySink;
} {
  const transport = new RelayTransport(0, retryMs);
  const sink = new MemorySink();
  transport.setSink(sink);
  transport.ingest("", true);
  transport.sinkReady(sink);
  return { transport, sink };
}

describe("local updates", () => {
  test("turn into log lines and replay into another transport", () => {
    const a = connected();
    a.transport.getDoc("A.excalidraw.md").text.insert(0, "hello");
    a.transport.flushNow();

    expect(a.transport.getDoc("A.excalidraw.md").text.toString()).toBe(
      "hello",
    );
    expect(a.sink.content).toContain("synqra-relay");

    const b = connected();
    b.transport.ingest(a.sink.content, false);
    expect(b.transport.getDoc("A.excalidraw.md").text.toString()).toBe(
      "hello",
    );
  });

  test("two transports exchange updates in both directions", () => {
    const a = connected();
    const b = connected();

    a.transport.getDoc("shared.md").text.insert(0, "from A");
    a.transport.flushNow();
    b.transport.ingest(a.sink.content, false);
    expect(b.transport.getDoc("shared.md").text.toString()).toBe("from A");

    b.transport.getDoc("shared.md").text.insert(0, "B+");
    b.transport.flushNow();
    a.transport.ingest(b.sink.content, false);
    expect(a.transport.getDoc("shared.md").text.toString()).toBe("B+from A");
  });

  test("an appended line is applied and counted once", () => {
    const a = connected();
    const b = connected();

    a.transport.getDoc("suffix.md").text.insert(0, "first");
    a.transport.flushNow();
    b.transport.ingest(a.sink.content, true);
    expect(b.transport.getDoc("suffix.md").text.toString()).toBe("first");
    expect(b.transport.stats().lines).toBe(1);

    a.transport.getDoc("suffix.md").text.insert(5, " second");
    a.transport.flushNow();
    b.transport.ingest(a.sink.content, false);

    expect(b.transport.getDoc("suffix.md").text.toString()).toBe(
      "first second",
    );
    expect(b.transport.stats().applied).toBe(2);
    expect(b.transport.stats().lines).toBe(2);
  });

  test("a local append plus a remote suffix is counted once each", () => {
    const a = connected();
    a.transport.getDoc("mixed.md").text.insert(0, "local");
    a.transport.flushNow();
    expect(a.transport.stats().lines).toBe(1);
    expect(a.transport.stats().applied).toBe(0);

    const remote = new Y.Doc();
    const remoteUpdates: Uint8Array[] = [];
    remote.on("update", (update: Uint8Array) => {
      remoteUpdates.push(update);
    });
    remote.getMap<string>("elements").set("remote", "1");
    const remoteLine = encodeLine("mixed.md", remoteUpdates[0]!);
    const combined = `${a.sink.content}${remoteLine}\n`;

    a.transport.ingest(combined, false);
    expect(a.transport.stats().lines).toBe(2);
    expect(a.transport.stats().applied).toBe(1);
    expect(
      a.transport
        .getDoc("mixed.md")
        .doc.getMap<string>("elements")
        .get("remote"),
    ).toBe("1");

    // Re-reading the same text is a full parse; neither count may drift.
    a.transport.ingest(combined, false);
    expect(a.transport.stats().lines).toBe(2);
    expect(a.transport.stats().applied).toBe(1);
  });

  test("an echoed local line is not counted twice", () => {
    const a = connected();
    a.transport.getDoc("count.md").text.insert(0, "x");
    a.transport.flushNow();
    expect(a.transport.stats().lines).toBe(1);

    // Relay may echo the view text back; the line is already in the prefix.
    a.transport.ingest(a.sink.content, false);
    expect(a.transport.stats().lines).toBe(1);
  });

  test("one ingest applies all new lines in one document transaction", () => {
    const source = new Y.Doc();
    const lines: string[] = [];
    source.on("update", (update: Uint8Array) => {
      lines.push(encodeLine("batch.md", update));
    });
    const sourceMap = source.getMap<string>("elements");
    sourceMap.set("a", "1");
    sourceMap.set("b", "2");
    sourceMap.set("c", "3");

    const target = connected();
    const targetMap = target.transport
      .getDoc("batch.md")
      .doc.getMap<string>("elements");
    let changes = 0;
    targetMap.observe(() => {
      changes += 1;
    });

    target.transport.ingest(`${lines.join("\n")}\n`, false);

    expect(targetMap.size).toBe(3);
    expect(changes).toBe(1);
    // Remote updates must not come back out as local lines (an echo loop).
    expect(target.transport.stats().pending).toBe(0);
  });

  test("replaying the same log twice applies nothing new", () => {
    const a = connected();
    const b = connected();
    a.transport.getDoc("dedupe.md").text.insert(0, "once");
    a.transport.flushNow();

    b.transport.ingest(a.sink.content, false);
    const applied = b.transport.stats().applied;
    b.transport.ingest(a.sink.content, false);
    expect(b.transport.stats().applied).toBe(applied);
    expect(b.transport.stats().lines).toBe(1);
  });

});

describe("compaction", () => {
  test("replaces history with one full-state line and replays into a fresh log", async () => {
    const { transport, sink } = connected();
    transport.getDoc("compact.md").doc.getText("content").insert(0, "hello");
    transport.flushNow();
    // Let the echo confirm the line; compaction refuses while one is pending.
    transport.ingest(sink.content, false);
    expect(transport.stats().lines).toBe(1);

    expect(await transport.compact()).toBe("compacted");
    expect(sink.content.startsWith(LOG_HEADER)).toBe(true);
    expect(parseLog(sink.content).records).toHaveLength(1);
    expect(transport.stats().lines).toBe(1);
    expect(transport.stats().docs).toBe(1);

    const reader = connected();
    reader.transport.ingest(sink.content, true);
    expect(
      reader.transport.getDoc("compact.md").doc.getText("content").toString(),
    ).toBe("hello");
  });

  test("a second compaction of unchanged state is a no-op", async () => {
    const { transport, sink } = connected();
    transport.getDoc("same.md").doc.getText("content").insert(0, "x");
    transport.flushNow();
    transport.ingest(sink.content, false);

    expect(await transport.compact()).toBe("compacted");
    const compacted = sink.content;
    expect(await transport.compact()).toBe("already-compact");
    expect(sink.content).toBe(compacted);
  });

  test("Relay's echo of the snapshot is not counted as a remote apply", async () => {
    const { transport, sink } = connected();
    transport.getDoc("echo.md").doc.getText("content").insert(0, "x");
    transport.flushNow();
    transport.ingest(sink.content, false);
    expect(await transport.compact()).toBe("compacted");
    const applied = transport.stats().applied;

    transport.ingest(sink.content, false);

    expect(transport.stats().applied).toBe(applied);
    expect(transport.stats().lines).toBe(1);
  });

  test("refuses while a local line is unconfirmed", async () => {
    const transport = new RelayTransport(0, 60_000);
    const sink = new MemorySink();
    transport.setSink(sink);
    transport.ingest("", true);
    transport.sinkReady(sink);

    transport.getDoc("busy.md").doc.getText("content").insert(0, "x");
    transport.flushNow();

    expect(await transport.compact()).toBe("busy");
    transport.destroy();
  });

  test("backs up the pre-clear text before replacing it", async () => {
    const { transport, sink } = connected();
    transport.getDoc("backup.md").text.insert(0, "x");
    transport.flushNow();
    transport.ingest(sink.content, false);
    const before = sink.content;
    const seen: { value: string | null } = { value: null };

    const outcome = await transport.compact({
      beforeReplace: async (original) => {
        seen.value = original;
      },
    });

    expect(outcome).toBe("compacted");
    expect(seen.value).toBe(before);
  });

  test("a failed backup aborts without touching the log", async () => {
    const { transport, sink } = connected();
    transport.getDoc("unbacked.md").text.insert(0, "x");
    transport.flushNow();
    transport.ingest(sink.content, false);
    const before = sink.content;
    const lines = transport.stats().lines;

    const outcome = await transport.compact({
      beforeReplace: async () => {
        throw new Error("disk full");
      },
    });

    expect(outcome).toBe("backup-failed");
    expect(sink.content).toBe(before);
    expect(transport.stats().lines).toBe(lines);
  });

  test("a stroke that arrives during the backup cancels the clear", async () => {
    const { transport, sink } = connected();
    transport.getDoc("during.md").text.insert(0, "x");
    transport.flushNow();
    transport.ingest(sink.content, false);
    const before = sink.content;

    const outcome = await transport.compact({
      beforeReplace: async () => {
        transport.getDoc("late.md").text.insert(0, "late");
      },
    });

    expect(outcome).toBe("busy");
    expect(sink.content).toBe(before);
    transport.destroy();
  });

  test("a remote line that arrives during the backup cancels the clear", async () => {
    const { transport, sink } = connected();
    transport.getDoc("during-remote.md").text.insert(0, "x");
    transport.flushNow();
    transport.ingest(sink.content, false);

    const remote = new Y.Doc();
    const updates: Uint8Array[] = [];
    remote.on("update", (update: Uint8Array) => {
      updates.push(update);
    });
    remote.getMap<string>("elements").set("remote", "1");
    const remoteLine = encodeLine("remote.md", updates[0]!);

    const outcome = await transport.compact({
      beforeReplace: async () => {
        sink.append(remoteLine);
        transport.ingest(sink.content, false);
      },
    });

    expect(outcome).toBe("busy");
    expect(sink.content).toContain(remoteLine);
    expect(transport.getDoc("remote.md").doc.getMap("elements").get("remote")).toBe(
      "1",
    );
    transport.destroy();
  });

  test("a replacement that throws after writing is rolled back", async () => {
    const transport = new RelayTransport(0, 5);
    const sink = new PartialThrowSink();
    transport.setSink(sink);
    transport.ingest("", true);
    transport.sinkReady(sink);
    transport.getDoc("throw.md").text.insert(0, "x");
    transport.flushNow();
    transport.ingest(sink.content, false);
    const before = sink.content;

    expect(await transport.compact()).toBe("rolled-back");
    expect(sink.content).toBe(before);
    transport.destroy();
  });

  test("a document that arrives during the backup survives a text resync", async () => {
    const { transport, sink } = connected();
    transport.getDoc("local.md").text.insert(0, "local");
    transport.flushNow();
    transport.ingest(sink.content, false);
    const before = sink.content;

    const remote = new Y.Doc();
    const updates: Uint8Array[] = [];
    remote.on("update", (update: Uint8Array) => {
      updates.push(update);
    });
    remote.getMap<string>("elements").set("remote", "1");
    const remoteLine = encodeLine("remote.md", updates[0]!);

    const outcome = await transport.compact({
      beforeReplace: async () => {
        sink.append(remoteLine);
        transport.ingest(sink.content, false);
        // Relay's resync removes the line the backup did not see.
        sink.content = before;
      },
    });

    expect(outcome).toBe("compacted");
    expect(
      parseLog(sink.content)
        .records.map((record) => record.docId)
        .sort(),
    ).toEqual(["local.md", "remote.md"]);

    const reader = connected();
    reader.transport.ingest(sink.content, true);
    expect(
      reader.transport
        .getDoc("remote.md")
        .doc.getMap("elements")
        .get("remote"),
    ).toBe("1");
    expect(reader.transport.getDoc("local.md").text.toString()).toBe("local");
  });

  test("a view that cannot be read after the write is rolled back", async () => {
    const transport = new RelayTransport(0, 5);
    const sink = new ThrowingTextSink();
    transport.setSink(sink);
    transport.ingest("", true);
    transport.sinkReady(sink);
    transport.getDoc("unreadable.md").text.insert(0, "x");
    transport.flushNow();
    transport.ingest(sink.content, false);
    const before = sink.content;

    expect(await transport.compact()).toBe("rolled-back");
    expect(sink.content).toBe(before);
    transport.destroy();
  });

  test("a replacement that does not verify is rolled back", async () => {
    const transport = new RelayTransport(0, 5);
    const sink = new TamperSink(1);
    transport.setSink(sink);
    transport.ingest("", true);
    transport.sinkReady(sink);
    transport.getDoc("rollback.md").text.insert(0, "x");
    transport.flushNow();
    transport.ingest(sink.content, false);
    const before = sink.content;

    expect(await transport.compact()).toBe("rolled-back");
    expect(sink.content).toBe(before);
    transport.destroy();
  });

  test("a sink that keeps corrupting reports rollback-failed", async () => {
    const transport = new RelayTransport(0, 5);
    const sink = new TamperSink(Number.POSITIVE_INFINITY);
    transport.setSink(sink);
    transport.ingest("", true);
    transport.sinkReady(sink);
    transport.getDoc("hopeless.md").text.insert(0, "x");
    transport.flushNow();
    transport.ingest(sink.content, false);

    expect(await transport.compact()).toBe("rollback-failed");
    transport.destroy();
  });
});

describe("restore", () => {
  function backupText(docId: string, value: string): string {
    const doc = new Y.Doc();
    doc.getText("content").insert(0, value);
    return `${LOG_HEADER}\n${encodeLine(docId, Y.encodeStateAsUpdate(doc))}\n`;
  }

  test("merges missing records and applies them to the open drawings", async () => {
    const { transport, sink } = connected();
    transport.getDoc("current.md").text.insert(0, "current");
    transport.flushNow();
    transport.ingest(sink.content, false);
    const before = sink.content;

    const result = await transport.restore(backupText("old.md", "restored"));

    expect(result.outcome).toBe("restored");
    expect(result.added).toBe(1);
    expect(sink.content.startsWith(before)).toBe(true);
    expect(parseLog(sink.content).records).toHaveLength(2);
    expect(transport.getDoc("old.md").text.toString()).toBe("restored");
    expect(transport.getDoc("current.md").text.toString()).toBe("current");
    expect(transport.stats().lines).toBe(2);
    // Restored records are remote updates, not local appends.
    expect(transport.stats().pending).toBe(0);
  });

  test("a backup with unusable Yjs bytes is not appended", async () => {
    const { transport, sink } = connected();
    const before = sink.content;
    const bad = `${LOG_HEADER}\n${encodeLine(
      "bad.md",
      new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]),
    )}\n`;

    const result = await transport.restore(bad);

    expect(result.outcome).toBe("unreadable");
    expect(result.added).toBe(0);
    expect(result.skipped).toBe(1);
    expect(sink.content).toBe(before);
  });

  test("a second restore of the same backup changes nothing", async () => {
    const { transport, sink } = connected();
    const backup = backupText("old.md", "once");

    expect((await transport.restore(backup)).outcome).toBe("restored");
    const once = sink.content;
    expect((await transport.restore(backup)).outcome).toBe("already-present");
    expect(sink.content).toBe(once);
  });

  test("backs up the current log before restoring", async () => {
    const { transport, sink } = connected();
    transport.getDoc("current.md").text.insert(0, "current");
    transport.flushNow();
    transport.ingest(sink.content, false);
    const before = sink.content;
    const seen: { value: string | null } = { value: null };

    const result = await transport.restore(backupText("old.md", "restored"), {
      beforeReplace: async (current) => {
        seen.value = current;
      },
    });

    expect(result.outcome).toBe("restored");
    expect(seen.value).toBe(before);
  });

  test("a remote line that arrives during the backup cancels the restore", async () => {
    const { transport, sink } = connected();
    const before = sink.content;
    const remote = new Y.Doc();
    const updates: Uint8Array[] = [];
    remote.on("update", (update: Uint8Array) => {
      updates.push(update);
    });
    remote.getMap<string>("elements").set("remote", "1");
    const remoteLine = encodeLine("remote.md", updates[0]!);

    const result = await transport.restore(backupText("old.md", "restored"), {
      beforeReplace: async () => {
        sink.append(remoteLine);
        transport.ingest(sink.content, false);
      },
    });

    expect(result.outcome).toBe("busy");
    expect(sink.content).toBe(`${before}${remoteLine}\n`);
    expect(parseLog(sink.content).records).toHaveLength(1);
    transport.destroy();
  });

  test("a restore that throws after writing is rolled back", async () => {
    const transport = new RelayTransport(0, 5);
    const sink = new PartialThrowSink();
    transport.setSink(sink);
    transport.ingest("", true);
    transport.sinkReady(sink);

    const result = await transport.restore(backupText("old.md", "x"));

    expect(result.outcome).toBe("rolled-back");
    expect(sink.content).toBe("");
    transport.destroy();
  });

  test("a failed pre-restore backup leaves the log untouched", async () => {
    const { transport, sink } = connected();
    const before = sink.content;

    const result = await transport.restore(backupText("old.md", "x"), {
      beforeReplace: async () => {
        throw new Error("read only");
      },
    });

    expect(result.outcome).toBe("backup-failed");
    expect(sink.content).toBe(before);
  });

  test("refuses while a local line is unconfirmed", async () => {
    const transport = new RelayTransport(0, 60_000);
    const sink = new MemorySink();
    transport.setSink(sink);
    transport.ingest("", true);
    transport.sinkReady(sink);
    transport.getDoc("busy.md").text.insert(0, "x");
    transport.flushNow();
    const before = sink.content;

    expect((await transport.restore(backupText("old.md", "x"))).outcome).toBe(
      "busy",
    );
    expect(sink.content).toBe(before);
    transport.destroy();
  });
});

describe("document retention", () => {
  test("a drawing reopened after unbind still sees its log state", () => {
    const { transport } = connected();
    transport.getDoc("reopen.md").text.insert(0, "state");
    transport.flushNow();

    // This is what unbind does; releasing the doc here would lose the state.
    transport.flushNow();
    expect(transport.getDoc("reopen.md").text.toString()).toBe("state");
  });
});

describe("corrupt updates", () => {
  test("a valid line with invalid Yjs bytes is skipped", () => {
    const good = connected();
    good.transport.getDoc("good.md").text.insert(0, "ok");
    good.transport.flushNow();

    const bad = encodeLine(
      "bad.md",
      new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]),
    );
    const fresh = connected();
    expect(() =>
      fresh.transport.ingest(`${bad}\n${good.sink.content}`, true),
    ).not.toThrow();

    expect(fresh.transport.getDoc("good.md").text.toString()).toBe("ok");
    expect(fresh.transport.stats().skipped).toBe(1);

    // The bad key is remembered; a later ingest of the same log must not reset
    // the unreadable-line count to zero.
    fresh.transport.ingest(`${bad}\n${good.sink.content}`, false);
    expect(fresh.transport.stats().skipped).toBe(1);
  });
});

describe("dropped lines", () => {
  test("a line overwritten by the view is appended again", async () => {
    const transport = new RelayTransport(0, 5);
    const sink = new DropFirstSink();
    transport.setSink(sink);
    transport.ingest("", true);

    transport.getDoc("retry.md").text.insert(0, "x");
    transport.flushNow();
    expect(sink.content).toBe("");

    await waitFor(() => sink.content.includes("synqra-relay"));
    expect(transport.stats().retries).toBeGreaterThanOrEqual(1);
    transport.destroy();
  });

  test("closing the view mid-confirmation duplicates nothing", async () => {
    const { transport, sink } = connected();
    transport.getDoc("pause.md").text.insert(0, "x");
    transport.flushNow();

    transport.setSink(null);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(transport.stats().retries).toBe(0);
    expect(transport.stats().dropped).toBe(0);
    expect(transport.stats().pending).toBe(0);

    const reopened = new MemorySink();
    reopened.content = sink.content;
    transport.setSink(reopened);
    transport.sinkReady(reopened);
    await new Promise((resolve) => setTimeout(resolve, 30));

    expect(transport.stats().retries).toBe(0);
    expect(transport.stats().dropped).toBe(0);
    expect(parseLog(reopened.content).records).toHaveLength(1);
    expect(transport.stats().lines).toBe(1);
    transport.destroy();
  });

  test("a line dropped by a rewriting ingest is re-appended immediately", async () => {
    // A long confirmation timer proves the re-append came from the ingest
    // check, not from the periodic one.
    const transport = new RelayTransport(0, 60_000);
    const sink = new MemorySink();
    transport.setSink(sink);
    transport.ingest("", true);

    transport.getDoc("rewritten.md").text.insert(0, "x");
    transport.flushNow();
    expect(sink.content).toContain("synqra-relay");

    // Relay's resync replaces the view text on the next ingest.
    sink.content = "";
    transport.ingest("", false);

    await waitFor(() => sink.content.includes("synqra-relay"), 1000);
    expect(transport.stats().retries).toBe(1);
    transport.destroy();
  });

  test("a line that never survives is counted as dropped", async () => {
    const transport = new RelayTransport(0, 5);
    const sink = new AlwaysDropSink();
    transport.setSink(sink);
    transport.ingest("", true);

    transport.getDoc("gone.md").text.insert(0, "x");
    transport.flushNow();

    await waitFor(() => transport.stats().dropped === 1);
    expect(transport.stats().retries).toBeGreaterThanOrEqual(3);
    transport.destroy();
  });
});

describe("sink lifecycle", () => {
  test("queues updates until the view has loaded, then appends them", () => {
    const transport = new RelayTransport(0, 5);
    transport.ingest("", true);
    transport.getDoc("outbox.md").text.insert(0, "queued");
    transport.flushNow();

    expect(transport.stats().pending).toBeGreaterThan(0);

    const sink = new MemorySink();
    transport.setSink(sink);
    expect(sink.content).toBe("");

    transport.sinkReady(sink);
    expect(sink.content).toContain("synqra-relay");

    const reader = connected();
    reader.transport.ingest(sink.content, true);
    expect(reader.transport.getDoc("outbox.md").text.toString()).toBe(
      "queued",
    );
  });

  test("closing the view stops appending but keeps the outbox", () => {
    const { transport, sink } = connected();
    transport.setSink(null);
    transport.getDoc("closed.md").text.insert(0, "later");
    transport.flushNow();

    expect(sink.content).toBe("");
    expect(transport.stats().pending).toBeGreaterThan(0);
  });
});

describe("source switching", () => {
  test("a different log path resets documents after the view was closed", () => {
    const { transport, sink } = connected();
    transport.getDoc("old.md").text.insert(0, "old");
    transport.flushNow();
    expect(transport.stats().docs).toBe(1);

    transport.setSink(null);
    transport.setSource("other-log.md");

    expect(transport.stats().docs).toBe(0);
    expect(transport.stats().loaded).toBe(false);
    expect(transport.stats().pending).toBe(0);

    const next = new MemorySink();
    transport.setSink(next);
    transport.ingest("", true);
    transport.sinkReady(next);
    expect(transport.stats().loaded).toBe(true);
    expect(transport.stats().docs).toBe(0);
    expect(sink.content).toContain("synqra-relay");
  });

  test("reopening the same path keeps the session document", () => {
    const transport = new RelayTransport(0, 5);
    const sink = new MemorySink();
    transport.setSource("same-log.md");
    transport.setSink(sink);
    transport.ingest("", true);
    transport.sinkReady(sink);

    transport.getDoc("same.md").text.insert(0, "state");
    transport.flushNow();
    transport.setSink(null);
    transport.setSource("same-log.md");

    expect(transport.stats().docs).toBe(1);
    expect(transport.getDoc("same.md").text.toString()).toBe("state");
  });

  test("closing a replaced view leaves the current sink alone", () => {
    const transport = new RelayTransport(0, 5);
    const first = new MemorySink();
    const second = new MemorySink();
    transport.setSink(first);
    transport.ingest("", true);
    transport.sinkReady(first);
    transport.setSink(second);
    transport.ingest("", true);
    transport.sinkReady(second);

    transport.clearSink(first);
    expect(transport.stats().sinkOpen).toBe(true);
  });
});

describe("reset", () => {
  test("clears parsed documents so the next log starts clean", () => {
    const { transport } = connected();
    transport.getDoc("old.md").text.insert(0, "old");
    transport.flushNow();

    transport.reset();
    expect(transport.stats().docs).toBe(0);
    expect(transport.stats().loaded).toBe(false);

    const next = connected();
    next.transport.getDoc("new.md").text.insert(0, "new");
    next.transport.flushNow();
    transport.setSink(new MemorySink());
    transport.ingest(next.sink.content, true);

    expect(transport.getDoc("new.md").text.toString()).toBe("new");
  });
});

describe("waitForSync", () => {
  test("resolves after the log loads", async () => {
    const transport = new RelayTransport(0, 5);
    const waiting = transport.waitForSync(100);
    transport.ingest("", true);
    await expect(waiting).resolves.toBeUndefined();
  });

  test("rejects when no view ever loads", async () => {
    const transport = new RelayTransport(0, 5);
    await expect(transport.waitForSync(10)).rejects.toThrow("not open");
  });

  test("rejects waiters on destroy", async () => {
    const transport = new RelayTransport(0, 5);
    const waiting = transport.waitForSync(1000);
    transport.destroy();
    await expect(waiting).rejects.toThrow("destroyed");
    expect(transport.stats().docs).toBe(0);
  });

  test("rejects waiters when the view closes", async () => {
    const transport = new RelayTransport(0, 5);
    const waiting = transport.waitForSync(1000);
    transport.setSink(null);
    await expect(waiting).rejects.toThrow("closed");
  });

  test("destroy refuses new documents and clears the sink", () => {
    const { transport } = connected();
    expect(transport.stats().sinkOpen).toBe(true);
    transport.destroy();
    expect(transport.stats().sinkOpen).toBe(false);
    expect(() => transport.getDoc("late.md")).toThrow("destroyed");
  });
});
