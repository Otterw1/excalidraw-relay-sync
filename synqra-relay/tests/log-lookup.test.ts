import { describe, expect, test } from "bun:test";
import * as Y from "yjs";
import { LOG_HEADER, encodeLine } from "../src/relay/RelayLogCodec";
import { logFileName } from "../src/relay/LogLocation";
import { findMovedLog, type LogVault } from "../src/relay/LogLookup";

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
const headerOnly = `${LOG_HEADER}\n`;

function vault(files: Record<string, string | null>): LogVault {
  return {
    listMarkdownFiles: () =>
      Object.keys(files).map((path) => ({ path, name: logFileName(path) })),
    read: async (path: string) => files[path] ?? null,
  };
}

describe("findMovedLog", () => {
  test("adopts the one same-named log that carries the header", async () => {
    await expect(
      findMovedLog(
        "old/synqra-relay-log.md",
        vault({ "new/synqra-relay-log.md": logText }),
      ),
    ).resolves.toEqual({ path: "new/synqra-relay-log.md", ambiguous: false });
  });

  test("reports no match when nothing plausible exists", async () => {
    await expect(
      findMovedLog(
        "old/synqra-relay-log.md",
        vault({
          "new/synqra-relay-log.md": "# not a log\n",
          "new/other-log.md": logText,
        }),
      ),
    ).resolves.toEqual({ path: null, ambiguous: false });
  });

  test("prefers the record-bearing log over a header-only stray", async () => {
    await expect(
      findMovedLog(
        "old/synqra-relay-log.md",
        vault({
          "new/synqra-relay-log.md": headerOnly,
          "moved/synqra-relay-log.md": logText,
        }),
      ),
    ).resolves.toEqual({
      path: "moved/synqra-relay-log.md",
      ambiguous: false,
    });
  });

  test("adopts a single header-only moved log", async () => {
    await expect(
      findMovedLog(
        "old/synqra-relay-log.md",
        vault({ "new/synqra-relay-log.md": headerOnly }),
      ),
    ).resolves.toEqual({ path: "new/synqra-relay-log.md", ambiguous: false });
  });

  test("refuses to guess between two plausible logs", async () => {
    await expect(
      findMovedLog(
        "old/synqra-relay-log.md",
        vault({
          "one/synqra-relay-log.md": logText,
          "two/synqra-relay-log.md": logText,
        }),
      ),
    ).resolves.toEqual({ path: null, ambiguous: true });
  });

  test("does not adopt the configured path itself", async () => {
    await expect(
      findMovedLog(
        "old/synqra-relay-log.md",
        vault({ "old/synqra-relay-log.md": logText }),
      ),
    ).resolves.toEqual({ path: null, ambiguous: false });
  });

  test("treats an unreadable or throwing candidate as absent", async () => {
    const read = async (): Promise<string | null> => {
      throw new Error("permission denied");
    };
    await expect(
      findMovedLog("old/synqra-relay-log.md", {
        listMarkdownFiles: () => [
          { path: "new/synqra-relay-log.md", name: "synqra-relay-log.md" },
        ],
        read,
      }),
    ).resolves.toEqual({ path: null, ambiguous: false });
  });
});
