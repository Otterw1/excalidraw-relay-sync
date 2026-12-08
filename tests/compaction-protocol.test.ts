import { describe, expect, test } from "bun:test";
import * as Y from "yjs";
import {
  createStateSummary,
  mergeStateSummary,
  repairUpdate,
  summarizeDoc,
  summarizeUpdate,
  unsentSet,
} from "../src/relay/CompactionProtocol";
import { encodeLine, parseLog } from "../src/relay/RelayLogCodec";
import {
  RelayTransport,
  type TransportSink,
} from "../src/relay/RelayTransport";

class MemorySink implements TransportSink {
  content = "";
  /** Accepts appends but keeps nothing, like a view Relay keeps resyncing. */
  dropAppends = false;
  private open = true;

  append(line: string): void {
    if (this.dropAppends) return;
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

/** Accepts appends only after the first `drops` calls, like a late resync. */
class DropFirstAppendsSink extends MemorySink {
  private dropsLeft: number;

  constructor(drops: number) {
    super();
    this.dropsLeft = drops;
  }

  override append(line: string): void {
    if (this.dropsLeft > 0) {
      this.dropsLeft -= 1;
      return;
    }
    super.append(line);
  }
}

function connected(retryMs = 60_000): {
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

function hasElement(doc: Y.Doc, id: string): boolean {
  return doc.getMap<string>("elements").has(id);
}

async function waitFor(
  check: () => boolean,
  timeoutMs = 2000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!check()) {
    if (Date.now() > deadline) {
      throw new Error("timed out waiting for condition");
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

describe("document summaries", () => {
  test("a deletion moves no clock but is reported by the delete set", () => {
    const doc = new Y.Doc();
    const elements = doc.getMap<string>("elements");
    elements.set("a", "1");
    const insert = Y.encodeStateAsUpdate(doc);
    const before = summarizeDoc(doc);

    elements.delete("a");
    const after = summarizeDoc(doc);

    // A device that deleted the element and one that never saw the deletion
    // have the same state vector. The delete set is the only difference.
    expect([...after.sv.entries()]).toEqual([...before.sv.entries()]);
    expect(before.ds).toEqual([]);
    expect(after.ds).toHaveLength(1);

    const text = summarizeUpdate(insert);
    const unsent = unsentSet(after, text);
    expect(unsent.structs).toEqual([]);
    expect(unsent.tombstones).toHaveLength(1);
    expect(unsent.unresolved).toBe(false);
    expect(unsent.empty).toBe(false);

    // The repair delta has no structs and still carries the tombstone.
    const delta = repairUpdate(doc, text);
    const decoded = Y.decodeUpdate(delta);
    expect(
      decoded.structs.filter((struct) => !(struct instanceof Y.Skip)),
    ).toHaveLength(0);
    expect(summarizeUpdate(delta).ds).toHaveLength(1);

    const peer = new Y.Doc();
    Y.applyUpdate(peer, insert);
    expect(hasElement(peer, "a")).toBe(true);
    Y.applyUpdate(peer, delta);
    expect(hasElement(peer, "a")).toBe(false);

    mergeStateSummary(text, summarizeUpdate(delta));
    expect(unsentSet(after, text).empty).toBe(true);
  });

  test("a delete for a struct the document has not seen stays in the full update", () => {
    const source = new Y.Doc();
    source.getMap<string>("elements").set("a", "1");
    const insert = Y.encodeStateAsUpdate(source);

    const sequence = new Y.Doc();
    Y.applyUpdate(sequence, insert);
    sequence.getMap<string>("elements").delete("a");
    const deletion = Y.encodeStateAsUpdate(
      sequence,
      Y.encodeStateVector(source),
    );

    expect(summarizeUpdate(deletion).ds).toHaveLength(1);

    const target = new Y.Doc();
    Y.applyUpdate(target, deletion);
    expect(target.store.pendingDs).not.toBeNull();

    const summary = summarizeDoc(target);
    expect(summary.sv.size).toBe(0);
    expect(summary.ds).toHaveLength(1);
    expect(summary.unresolved).toBe(false);

    // The record already carries the tombstone, so this device has no repair
    // to publish; the text needs the struct the deletion belongs to.
    expect(unsentSet(summary, summarizeUpdate(deletion)).empty).toBe(true);

    // The full encode carries the pending tombstone. Applying it where the
    // element exists removes it, so a snapshot or an ack must use S(d).
    const holder = new Y.Doc();
    Y.applyUpdate(holder, insert);
    expect(hasElement(holder, "a")).toBe(true);
    Y.applyUpdate(holder, Y.encodeStateAsUpdate(target));
    expect(hasElement(holder, "a")).toBe(false);

    // The pending tombstone survives the missing struct's arrival.
    Y.applyUpdate(target, insert);
    expect(hasElement(target, "a")).toBe(false);
  });

  test("a surviving later update does not hide a missing earlier struct", () => {
    const source = new Y.Doc();
    const updates: Uint8Array[] = [];
    source.on("update", (update: Uint8Array) => updates.push(update));
    source.getMap<string>("elements").set("a", "1");
    source.getMap<string>("elements").set("b", "2");
    const first = updates[0]!;
    const second = updates[1]!;

    const target = new Y.Doc();
    Y.applyUpdate(target, first);
    Y.applyUpdate(target, second);
    const summary = summarizeDoc(target);
    const text = summarizeUpdate(second);
    const client = [...summary.sv.keys()][0]!;

    // Both state vectors end at clock 2; only the ranges show the hole.
    expect(summary.sv.get(client)).toBe(2);
    expect(text.sv.get(client)).toBe(2);

    const unsent = unsentSet(summary, text);
    expect(unsent.structs).toHaveLength(1);
    expect(unsent.structs[0]?.client).toBe(client);
    expect(unsent.structs[0]?.clock).toBe(0);
    expect(unsent.empty).toBe(false);

    // The delta starts at the missing clock, so a peer that saw only the later
    // update resolves instead of holding a pending struct forever.
    const delta = repairUpdate(target, text);
    const peer = new Y.Doc();
    Y.applyUpdate(peer, second);
    expect(peer.store.pendingStructs).not.toBeNull();
    Y.applyUpdate(peer, delta);
    expect(peer.store.pendingStructs).toBeNull();
    expect([...peer.getMap<string>("elements").entries()]).toEqual([
      ["a", "1"],
      ["b", "2"],
    ]);
  });

  test("a pending struct is visible to the summary and blocks the unsent set", () => {
    const source = new Y.Doc();
    const updates: Uint8Array[] = [];
    source.on("update", (update: Uint8Array) => updates.push(update));
    source.getMap<string>("elements").set("a", "1");
    source.getMap<string>("elements").set("b", "2");
    const first = updates[0]!;
    const second = updates[1]!;

    const target = new Y.Doc();
    Y.applyUpdate(target, second);
    expect(target.store.pendingStructs).not.toBeNull();

    const summary = summarizeDoc(target);
    expect(summary.sv.size).toBe(0);
    expect(summary.unresolved).toBe(true);

    // The record's struct walk counts the pending struct even though the
    // document's state vector cannot. That is what stops a later resolved
    // document from looking permanently unsent.
    const record = summarizeUpdate(second);
    expect(record.sv.size).toBe(1);
    const withRecord = unsentSet(summary, record);
    expect(withRecord.structs).toEqual([]);
    expect(withRecord.unresolved).toBe(true);
    expect(withRecord.empty).toBe(false);

    // The pending struct is already in the text. Only the missing dependency
    // could resolve the document, so there is nothing to publish.
    expect(repairUpdate(target, record).length).toBeLessThanOrEqual(2);

    // If the record's line was lost instead, the same call publishes it.
    const lost = repairUpdate(target, createStateSummary());
    expect(
      Y.decodeUpdate(lost).structs.filter(
        (struct) => !(struct instanceof Y.Skip),
      ),
    ).toHaveLength(1);

    const peer = new Y.Doc();
    Y.applyUpdate(peer, first);
    Y.applyUpdate(peer, lost);
    expect(peer.store.pendingStructs).toBeNull();
    expect([...peer.getMap<string>("elements").entries()]).toEqual([
      ["a", "1"],
      ["b", "2"],
    ]);

    // The dependency arrives, the document resolves, and the record covers
    // the struct, so the unsent set falls to empty.
    const text = createStateSummary();
    mergeStateSummary(text, summarizeUpdate(first));
    mergeStateSummary(text, record);
    Y.applyUpdate(target, first);

    const resolved = summarizeDoc(target);
    expect(resolved.unresolved).toBe(false);
    expect(unsentSet(resolved, text).empty).toBe(true);
    expect(repairUpdate(target, text).length).toBeLessThanOrEqual(2);
  });
});

describe("repair pass", () => {
  test("a lost local edit is republished from the document", () => {
    const { transport, sink } = connected();
    transport.getDoc("edit.md").text.insert(0, "kept");
    transport.flushNow();

    // A resync replaces the view text and the only line is gone.
    sink.content = "";
    transport.ingest("", true);

    const state = transport.documentState("edit.md");
    expect(state?.unsent.structs).toHaveLength(1);
    expect(state?.unsent.tombstones).toEqual([]);
    expect(state?.unsent.empty).toBe(false);

    const result = transport.repair({ force: true });
    expect(result.published).toEqual(["edit.md"]);
    expect(result.unsent).toEqual([]);
    expect(transport.documentState("edit.md")?.unsent.empty).toBe(true);

    const reader = connected();
    reader.transport.ingest(sink.content, true);
    expect(reader.transport.getDoc("edit.md").text.toString()).toBe("kept");
    transport.destroy();
    reader.transport.destroy();
  });

  test("a line whose retries are exhausted is republished by the repair pass", async () => {
    // The initial append and all three retries disappear; the repair pass is
    // the last writer left.
    const transport = new RelayTransport(0, 5, 10);
    const sink = new DropFirstAppendsSink(4);
    transport.setSink(sink);
    transport.ingest("", true);
    transport.sinkReady(sink);

    transport.getDoc("retry.md").text.insert(0, "kept");
    transport.flushNow();

    await waitFor(() => transport.stats().dropped === 1);
    await waitFor(() => parseLog(sink.content).records.length === 1);

    expect(transport.stats().repaired).toBe(1);
    expect(transport.stats().lines).toBe(1);
    expect(transport.documentState("retry.md")?.unsent.empty).toBe(true);
    transport.destroy();
  });

  test("an edit and deletion made with the view closed survive the reopen", () => {
    const { transport, sink } = connected();
    const elements = transport
      .getDoc("closed.md")
      .doc.getMap<string>("elements");
    elements.set("e", "1");
    transport.flushNow();
    transport.ingest(sink.content, false);
    const base = sink.content;

    transport.setSink(null);
    elements.delete("e");
    transport.flushNow();

    const state = transport.documentState("closed.md");
    expect(state?.unsent.tombstones).toHaveLength(1);
    expect(state?.unsent.structs).toEqual([]);
    expect(state?.unsent.empty).toBe(false);

    // Reopening drains the outbox; the pending line, not a repair, restores
    // it. The design's repair path covers the case where that line is lost.
    const reopened = new MemorySink();
    reopened.content = base;
    transport.setSink(reopened);
    transport.ingest(base, true);
    transport.sinkReady(reopened);

    expect(transport.documentState("closed.md")?.unsent.empty).toBe(true);
    expect(parseLog(reopened.content).records).toHaveLength(2);

    const reader = connected();
    reader.sink.content = base;
    reader.transport.ingest(base, true);
    reader.transport.ingest(reopened.content, false);
    expect(hasElement(reader.transport.getDoc("closed.md").doc, "e")).toBe(
      false,
    );

    transport.destroy();
    reader.transport.destroy();
  });

  test("a lost earlier update is repaired even when a later one survives", () => {
    const source = new Y.Doc();
    const updates: Uint8Array[] = [];
    source.on("update", (update: Uint8Array) => updates.push(update));
    source.getMap<string>("elements").set("a", "1");
    source.getMap<string>("elements").set("b", "2");
    const first = updates[0]!;
    const second = updates[1]!;
    const both = `${encodeLine("gap.md", first)}\n${encodeLine(
      "gap.md",
      second,
    )}\n`;
    const onlySecond = `${encodeLine("gap.md", second)}\n`;

    const b = connected();
    b.sink.content = both;
    b.transport.ingest(both, true);
    expect([
      ...b.transport.getDoc("gap.md").doc.getMap<string>("elements").entries(),
    ]).toEqual([
      ["a", "1"],
      ["b", "2"],
    ]);

    // Relay drops the earlier line. The later line still raises the state
    // vector to clock 2, so only a range comparison can see the hole.
    b.sink.content = onlySecond;
    b.transport.ingest(onlySecond, true);
    const state = b.transport.documentState("gap.md");
    expect(state?.unsent.structs).toHaveLength(1);
    expect(state?.unsent.structs[0]?.clock).toBe(0);
    expect(state?.unsent.empty).toBe(false);

    expect(b.transport.repair({ force: true }).published).toEqual(["gap.md"]);

    const c = connected();
    c.sink.content = onlySecond;
    c.transport.ingest(onlySecond, true);
    expect(c.transport.getDoc("gap.md").doc.store.pendingStructs).not.toBeNull();
    c.transport.ingest(b.sink.content, false);
    expect(c.transport.getDoc("gap.md").doc.store.pendingStructs).toBeNull();
    expect([
      ...c.transport.getDoc("gap.md").doc.getMap<string>("elements").entries(),
    ]).toEqual([
      ["a", "1"],
      ["b", "2"],
    ]);

    b.transport.destroy();
    c.transport.destroy();
  });

  test("a lost tombstone is republished without structs and still deletes", () => {
    const a = connected();
    a.transport
      .getDoc("drawing.md")
      .doc.getMap<string>("elements")
      .set("e", "1");
    a.transport.flushNow();
    const insertText = a.sink.content;

    const b = connected();
    // The view holds the same text every device would see after the insert.
    b.sink.content = insertText;
    b.transport.ingest(insertText, true);
    expect(hasElement(b.transport.getDoc("drawing.md").doc, "e")).toBe(true);
    const beforeDelete = b.sink.content;

    b.transport.getDoc("drawing.md").doc.getMap<string>("elements").delete("e");
    b.transport.flushNow();
    expect(b.sink.content.length).toBeGreaterThan(beforeDelete.length);

    // Relay's resync removes the tombstone's line before any peer sees it.
    b.sink.content = beforeDelete;
    b.transport.ingest(beforeDelete, true);

    const state = b.transport.documentState("drawing.md");
    expect(state?.unsent.tombstones).toHaveLength(1);
    expect(state?.unsent.structs).toEqual([]);
    expect(state?.unsent.empty).toBe(false);

    const recordsBefore = parseLog(b.sink.content).records.length;
    const result = b.transport.repair({ force: true });
    expect(result.published).toEqual(["drawing.md"]);
    expect(result.unsent).toEqual([]);

    const records = parseLog(b.sink.content).records;
    expect(records).toHaveLength(recordsBefore + 1);
    const repairRecord = records[records.length - 1]!;
    const decoded = Y.decodeUpdate(repairRecord.update);
    expect(
      decoded.structs.filter((struct) => !(struct instanceof Y.Skip)),
    ).toHaveLength(0);
    expect(summarizeUpdate(repairRecord.update).ds).toHaveLength(1);
    expect(b.transport.documentState("drawing.md")?.unsent.empty).toBe(true);

    // A third device that still shows the element applies the repair line and
    // loses it, which is the resurrection bug this phase exists to close.
    const c = connected();
    c.sink.content = beforeDelete;
    c.transport.ingest(beforeDelete, true);
    expect(hasElement(c.transport.getDoc("drawing.md").doc, "e")).toBe(true);
    c.transport.ingest(b.sink.content, false);
    expect(hasElement(c.transport.getDoc("drawing.md").doc, "e")).toBe(false);

    expect(b.transport.repair({ force: true }).published).toEqual([]);

    for (const transport of [a.transport, b.transport, c.transport]) {
      transport.destroy();
    }
  });

  test("a lost dependent update is republished and resolves when the dependency arrives", () => {
    const source = new Y.Doc();
    const updates: Uint8Array[] = [];
    source.on("update", (update: Uint8Array) => updates.push(update));
    source.getMap<string>("elements").set("a", "1");
    source.getMap<string>("elements").set("b", "2");
    const first = updates[0]!;
    const second = updates[1]!;

    const { transport, sink } = connected();
    const initial = `${encodeLine("pending.md", second)}\n`;
    sink.content = initial;
    transport.ingest(initial, true);

    const pending = transport.documentState("pending.md");
    expect(pending?.summary.unresolved).toBe(true);
    expect(pending?.unsent.unresolved).toBe(true);
    expect(pending?.unsent.empty).toBe(false);

    // The dependent record is in the text; publishing it again cannot resolve
    // it, so the pass has nothing to do and says so.
    const before = parseLog(sink.content).records.length;
    const nothing = transport.repair({ force: true });
    expect(nothing.published).toEqual([]);
    expect(parseLog(sink.content).records).toHaveLength(before);

    // A resync loses the dependent line: now the pending struct itself has to
    // be republished or only this device's memory holds it.
    sink.content = "";
    transport.ingest("", true);
    const lost = transport.repair({ force: true });
    expect(lost.published).toEqual(["pending.md"]);

    const records = parseLog(sink.content).records;
    expect(records).toHaveLength(1);
    expect(summarizeUpdate(records[0]!.update).sv.size).toBe(1);
    expect(transport.documentState("pending.md")?.summary.unresolved).toBe(true);

    // The dependency arrives by an ordinary append; the document resolves and
    // the repair loop stops because the text now covers every struct.
    sink.content += `${encodeLine("pending.md", first)}\n`;
    transport.ingest(sink.content, false);

    const resolved = transport.documentState("pending.md");
    expect(resolved?.summary.unresolved).toBe(false);
    expect(resolved?.unsent.empty).toBe(true);
    expect(transport.repair({ force: true }).published).toEqual([]);
    expect([
      ...transport.getDoc("pending.md").doc.getMap<string>("elements").entries(),
    ]).toEqual([
      ["a", "1"],
      ["b", "2"],
    ]);

    transport.destroy();
  });

  test("a repair scheduled after a full ingest publishes without a manual call", async () => {
    const transport = new RelayTransport(0, 60_000, 10);
    const sink = new MemorySink();
    transport.setSink(sink);
    transport.ingest("", true);
    transport.sinkReady(sink);

    transport.getDoc("scheduled.md").text.insert(0, "kept");
    transport.flushNow();
    expect(sink.content).toContain("synqra-relay");

    // A resync loses the only line. The full parse schedules a repair check
    // after `repairQuietMs`; nothing calls `repair()` by hand.
    sink.content = "";
    transport.ingest("", true);
    expect(transport.documentState("scheduled.md")?.unsent.empty).toBe(false);

    await waitFor(() => parseLog(sink.content).records.length === 1);
    expect(transport.documentState("scheduled.md")?.unsent.empty).toBe(true);
    expect(transport.stats().repaired).toBe(1);
    transport.destroy();
  });

  test("a compaction rebuilds the text summary, so nothing looks unsent", async () => {
    const { transport, sink } = connected();
    const one = transport.getDoc("one.md").doc.getMap<string>("elements");
    one.set("a", "1");
    transport.getDoc("two.md").doc.getMap<string>("elements").set("b", "2");
    transport.flushNow();
    transport.ingest(sink.content, false);

    one.delete("a");
    transport.flushNow();
    transport.ingest(sink.content, false);

    expect(await transport.compact()).toBe("compacted");
    for (const state of transport.documentStates()) {
      expect(state.unsent.empty).toBe(true);
    }

    const records = parseLog(sink.content).records.length;
    expect(transport.repair({ force: true }).published).toEqual([]);
    expect(parseLog(sink.content).records).toHaveLength(records);
    transport.destroy();
  });

  test("an unconfirmable repair warns once and stops", () => {
    const source = new Y.Doc();
    const updates: Uint8Array[] = [];
    source.on("update", (update: Uint8Array) => updates.push(update));
    source.getMap<string>("elements").set("a", "1");
    source.getMap<string>("elements").set("b", "2");
    const second = updates[1]!;

    const { transport, sink } = connected();
    const initial = `${encodeLine("stuck.md", second)}\n`;
    sink.content = initial;
    transport.ingest(initial, true);

    // Lose the only line, then make every view drop what the repair appends.
    sink.content = "";
    transport.ingest("", true);
    sink.dropAppends = true;

    const reasons: string[] = [];
    transport.onRepairStuck = (_docId, reason) => reasons.push(reason);

    for (let attempt = 0; attempt < 4; attempt += 1) {
      expect(transport.repair({ force: true }).published).toEqual([]);
    }
    // A repair the view dropped must not leave phantom data lines behind.
    expect(transport.stats().lines).toBe(0);
    const final = transport.repair({ force: true });
    expect(final.stuck).toEqual(["stuck.md"]);
    expect(reasons).toEqual(["unconfirmed"]);
    expect(transport.stats().stuckRepairs).toBe(1);

    // Reopening the view must give the document another chance; a stuck
    // document that survives its own recovery is a dead end.
    const reopened = new MemorySink();
    transport.setSink(reopened);
    transport.ingest("", true);
    transport.sinkReady(reopened);

    const recovered = transport.repair({ force: true });
    expect(recovered.stuck).toEqual([]);
    expect(recovered.published).toEqual(["stuck.md"]);
    expect(parseLog(reopened.content).records).toHaveLength(1);

    transport.destroy();
  });
});
