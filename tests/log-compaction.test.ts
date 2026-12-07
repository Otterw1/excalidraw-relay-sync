import { describe, expect, test } from "bun:test";
import * as Y from "yjs";
import {
  buildCompactedLog,
  verifyCompactedLog,
} from "../src/relay/LogCompaction";
import { LOG_HEADER, parseLog } from "../src/relay/RelayLogCodec";

describe("buildCompactedLog", () => {
  test("writes only the header when no document has state", () => {
    const empty = new Y.Doc();
    const result = buildCompactedLog([{ docId: "empty.md", doc: empty }]);

    expect(result.text).toBe(`${LOG_HEADER}\n`);
    expect(result.records).toHaveLength(0);
  });

  test("writes one full-state record per drawing", () => {
    const first = new Y.Doc();
    first.getText("content").insert(0, "first");
    const second = new Y.Doc();
    second.getMap<string>("excalidraw_elements").set("a", "{}");
    const empty = new Y.Doc();

    const result = buildCompactedLog([
      { docId: "One.excalidraw.md", doc: first },
      { docId: "Two.excalidraw.md", doc: second },
      { docId: "empty.md", doc: empty },
    ]);

    expect(result.records).toHaveLength(2);
    expect(result.records.map((record) => record.docId)).toEqual([
      "One.excalidraw.md",
      "Two.excalidraw.md",
    ]);
  });

  test("the record rebuilds the same state in a fresh document", () => {
    const source = new Y.Doc();
    const elements = source.getMap<string>("excalidraw_elements");
    elements.set("kept", "{\"id\":\"kept\"}");
    elements.set("deleted", "{\"id\":\"deleted\"}");
    elements.delete("deleted");

    const result = buildCompactedLog([{ docId: "scene.md", doc: source }]);
    const parsed = parseLog(result.text);
    const target = new Y.Doc();
    for (const record of parsed.records) {
      Y.applyUpdate(target, record.update);
    }

    const rebuilt = target.getMap<string>("excalidraw_elements");
    expect(rebuilt.get("kept")).toBe("{\"id\":\"kept\"}");
    // Deletions travel as tombstones, so a removed key must stay removed.
    expect(rebuilt.has("deleted")).toBe(false);
  });
});

describe("verifyCompactedLog", () => {
  function scene(value: string): Y.Doc {
    const doc = new Y.Doc({ gc: true });
    const elements = doc.getMap<string>("excalidraw_elements");
    elements.set("kept", value);
    elements.set("deleted", value);
    elements.delete("deleted");
    return doc;
  }

  test("accepts records that rebuild every state vector", () => {
    const docs = [
      { docId: "one.md", doc: scene("one") },
      { docId: "two.md", doc: scene("two") },
      { docId: "empty.md", doc: new Y.Doc() },
    ];
    const compacted = buildCompactedLog(docs);

    expect(verifyCompactedLog(compacted.records, docs)).toBe(true);
  });

  test("rejects a record attributed to the wrong drawing", () => {
    const docs = [
      { docId: "one.md", doc: scene("one") },
      { docId: "two.md", doc: scene("two") },
    ];
    const compacted = buildCompactedLog(docs);
    const swapped = compacted.records.map((record, index) => ({
      ...record,
      docId: index === 0 ? "two.md" : "one.md",
    }));

    expect(verifyCompactedLog(swapped, docs)).toBe(false);
  });

  test("rejects a missing record", () => {
    const docs = [
      { docId: "one.md", doc: scene("one") },
      { docId: "two.md", doc: scene("two") },
    ];

    const compacted = buildCompactedLog(docs);
    expect(verifyCompactedLog(compacted.records.slice(1), docs)).toBe(false);
  });

  test("rejects a repeated record instead of one drawing", () => {
    const docs = [{ docId: "one.md", doc: scene("one") }];
    const compacted = buildCompactedLog(docs);
    const first = compacted.records[0];
    expect(first).toBeDefined();
    if (!first) return;

    expect(verifyCompactedLog([first, first], docs)).toBe(false);
  });
});
