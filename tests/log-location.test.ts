import { describe, expect, test } from "bun:test";
import * as Y from "yjs";
import { LOG_HEADER, encodeLine } from "../src/relay/RelayLogCodec";
import {
  hasLogHeader,
  hasLogRecords,
  logFileName,
  movedLogCandidates,
} from "../src/relay/LogLocation";

function recordLine(): string {
  const doc = new Y.Doc();
  const updates: Uint8Array[] = [];
  doc.on("update", (update: Uint8Array) => updates.push(update));
  doc.getText("content").insert(0, "x");
  const update = updates[0];
  if (!update) throw new Error("Yjs produced no update");
  return encodeLine("a.excalidraw.md", update);
}

const logText = `${LOG_HEADER}\n${recordLine()}\n`;

describe("logFileName", () => {
  test("returns the file name of a nested vault path", () => {
    expect(logFileName("SynqraRelayTest/synqra-relay-log.md")).toBe(
      "synqra-relay-log.md",
    );
  });

  test("accepts backslashes and a trailing slash", () => {
    expect(logFileName("Folder\\Sub\\log.md")).toBe("log.md");
    expect(logFileName("Folder/")).toBe("Folder");
  });
});

describe("hasLogHeader", () => {
  test("accepts the header as the first line", () => {
    expect(hasLogHeader(logText)).toBe(true);
  });

  test("tolerates a UTF-8 BOM and CRLF", () => {
    expect(hasLogHeader(`\uFEFF${LOG_HEADER}\r\ndata\r\n`)).toBe(true);
  });

  test("rejects a note that only quotes the header lower down", () => {
    expect(hasLogHeader(`# Notes\n\n${LOG_HEADER}\n`)).toBe(false);
  });

  test("rejects missing or empty text", () => {
    expect(hasLogHeader(null)).toBe(false);
    expect(hasLogHeader("")).toBe(false);
  });
});

describe("hasLogRecords", () => {
  test("recognizes a header followed by a valid record", () => {
    expect(hasLogRecords(logText)).toBe(true);
  });

  test("a header-only or unreadable file has no records", () => {
    expect(hasLogRecords(`${LOG_HEADER}\n`)).toBe(false);
    expect(hasLogRecords(`${LOG_HEADER}\nsome data\n`)).toBe(false);
    expect(hasLogRecords(null)).toBe(false);
  });
});

describe("movedLogCandidates", () => {
  test("finds the only other same-named file with the header", () => {
    expect(
      movedLogCandidates("old/synqra-relay-log.md", [
        { path: "new/synqra-relay-log.md", text: logText },
      ]),
    ).toEqual(["new/synqra-relay-log.md"]);
  });

  test("ignores a header-bearing file with a different name", () => {
    expect(
      movedLogCandidates("old/synqra-relay-log.md", [
        { path: "new/other-log.md", text: logText },
      ]),
    ).toEqual([]);
  });

  test("ignores the configured path, unreadable files and notes", () => {
    expect(
      movedLogCandidates("old/synqra-relay-log.md", [
        { path: "old/synqra-relay-log.md", text: logText },
        { path: "new/synqra-relay-log.md", text: null },
        { path: "notes/log.md", text: "# not a log\n" },
      ]),
    ).toEqual([]);
  });

  test("returns every plausible path so the caller can refuse ambiguity", () => {
    expect(
      movedLogCandidates("old/synqra-relay-log.md", [
        { path: "one/synqra-relay-log.md", text: logText },
        { path: "two/synqra-relay-log.md", text: logText },
      ]),
    ).toEqual(["one/synqra-relay-log.md", "two/synqra-relay-log.md"]);
  });
});
