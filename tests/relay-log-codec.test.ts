import { describe, expect, test } from "bun:test";
import {
  CONTROL_DOC_ID,
  LOG_HEADER,
  decodeDocId,
  encodeDocId,
  encodeLine,
  isControlDoc,
  parseLog,
  planReplay,
} from "../src/relay/RelayLogCodec";

describe("document ids", () => {
  test("round-trips paths with spaces and non-ASCII characters", () => {
    const path = "Ordner/Zeichnung ✏️.excalidraw.md";
    expect(decodeDocId(encodeDocId(path))).toBe(path);
  });

  test("rejects malformed base64", () => {
    expect(decodeDocId("%%%")).toBeNull();
  });
});

describe("control document", () => {
  test("has a reserved id that a vault path cannot collide with", () => {
    // A NUL byte cannot occur in an Obsidian vault path.
    expect(CONTROL_DOC_ID.startsWith("\u0000")).toBe(true);
    expect(isControlDoc(CONTROL_DOC_ID)).toBe(true);
    expect(isControlDoc("Drawings/a.excalidraw.md")).toBe(false);
    expect(encodeDocId(CONTROL_DOC_ID)).toBe(
      "AHN5bnFyYS1yZWxheS9jb250cm9s",
    );
    expect(decodeDocId(encodeDocId(CONTROL_DOC_ID))).toBe(CONTROL_DOC_ID);
  });
});

describe("log lines", () => {
  test("encodes a parseable line", () => {
    const update = new Uint8Array([1, 2, 3, 4]);
    const parsed = parseLog(encodeLine("A.excalidraw.md", update));
    expect(parsed.records).toHaveLength(1);
    expect(parsed.records[0]?.docId).toBe("A.excalidraw.md");
    expect([...(parsed.records[0]?.update ?? [])]).toEqual([1, 2, 3, 4]);
    expect(parsed.skipped).toBe(0);
  });

  test("ignores the header and blank lines but counts junk", () => {
    const line = encodeLine("A.md", new Uint8Array([9]));
    const parsed = parseLog(`${LOG_HEADER}\n\n${line}\nnot a record\n`);
    expect(parsed.records).toHaveLength(1);
    expect(parsed.skipped).toBe(1);
  });

  test("empty text has no records", () => {
    expect(parseLog("")).toEqual({ records: [], skipped: 0 });
  });
});

describe("replay planning", () => {
  test("keeps every record for each document in log order", () => {
    const text = [
      encodeLine("A", new Uint8Array([1])),
      encodeLine("A", new Uint8Array([2])),
      encodeLine("A", new Uint8Array([3])),
      encodeLine("B", new Uint8Array([4])),
    ].join("\n");

    const plan = planReplay(parseLog(text).records);
    expect(plan.get("A")?.map((record) => [...record.update])).toEqual([
      [1],
      [2],
      [3],
    ]);
    expect(plan.get("B")?.map((record) => [...record.update])).toEqual([[4]]);
  });
});
